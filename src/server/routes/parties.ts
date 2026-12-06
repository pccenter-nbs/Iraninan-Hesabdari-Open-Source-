import { Router } from 'express';
import { getDb } from '../db/connection.ts';
import { logActivity, requireRole, type AuthedRequest } from '../auth.ts';

export const partiesRouter = Router();

// List parties with computed AR / AP balances
partiesRouter.get('/parties', (req, res) => {
  const db = getDb();
  const type = req.query.type ? String(req.query.type) : '';
  const q = String(req.query.q || '').trim();

  let sql = `
    SELECT
      p.*,
      COALESCE((
        SELECT SUM(jl.debit - jl.credit)
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
        JOIN journal_entries je ON je.id = jl.entry_id
        WHERE jl.party_id = p.id AND a.code = '1103' AND je.status = 'POSTED'
      ), 0) as receivable_balance,
      COALESCE((
        SELECT SUM(jl.credit - jl.debit)
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
        JOIN journal_entries je ON je.id = jl.entry_id
        WHERE jl.party_id = p.id AND a.code = '2101' AND je.status = 'POSTED'
      ), 0) as payable_balance
    FROM parties p
    WHERE p.is_active = 1
  `;
  const params: string[] = [];
  if (type === 'CUSTOMER') {
    sql += " AND p.party_type IN ('CUSTOMER', 'BOTH')";
  } else if (type === 'SUPPLIER') {
    sql += " AND p.party_type IN ('SUPPLIER', 'BOTH')";
  }
  if (q) {
    sql += ' AND (p.full_name LIKE ? OR p.code LIKE ? OR p.phone LIKE ?)';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY p.id ASC';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const enriched = rows.map((r) => {
    const ar = Number(r.receivable_balance || 0);
    const ap = Number(r.payable_balance || 0);
    // net_balance > 0 means party owes store (بدهکار), < 0 means store owes party (بستانکار)
    return { ...r, net_balance: ar - ap };
  });
  res.json(enriched);
});

// Create party
partiesRouter.post('/parties', requireRole(['ADMIN', 'CASHIER', 'ACCOUNTANT', 'WAREHOUSE']), (req: AuthedRequest, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const fullName = String(b.full_name || '').trim();
    const partyType = String(b.party_type || 'CUSTOMER');
    if (!fullName) {
      res.status(400).json({ error: 'نام و نام خانوادگی طرف حساب الزامی است.' });
      return;
    }

    const db = getDb();
    const count = (db.prepare('SELECT COUNT(*) as cnt FROM parties').get() as { cnt: number }).cnt;
    const prefix = partyType === 'SUPPLIER' ? 'S' : 'C';
    const code = String(b.code || '').trim() || `${prefix}-${100 + count + 1}`;
    const dup = db.prepare('SELECT id FROM parties WHERE code = ?').get(code);
    if (dup) {
      res.status(400).json({ error: 'کد طرف حساب تکراری است.' });
      return;
    }

    const ins = db
      .prepare(`
        INSERT INTO parties (party_type, code, full_name, phone, address, national_id, economic_code, credit_limit, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        partyType,
        code,
        fullName,
        String(b.phone || ''),
        String(b.address || ''),
        String(b.national_id || ''),
        String(b.economic_code || ''),
        Number(b.credit_limit || 0),
        String(b.notes || '')
      );

    const id = Number(ins.lastInsertRowid);
    logActivity(req.user, 'CREATE', 'PARTY', id, `ثبت طرف حساب: ${fullName}`);
    res.status(201).json({ id, code, message: 'طرف حساب با موفقیت ثبت شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت طرف حساب' });
  }
});

// Update party
partiesRouter.put('/parties/:id', requireRole(['ADMIN', 'CASHIER', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const fullName = String(b.full_name || '').trim();
    if (!fullName) {
      res.status(400).json({ error: 'نام طرف حساب الزامی است.' });
      return;
    }
    const db = getDb();
    db.prepare(`
      UPDATE parties SET
        party_type = ?, full_name = ?, phone = ?, address = ?,
        national_id = ?, economic_code = ?, credit_limit = ?, notes = ?
      WHERE id = ?
    `).run(
      String(b.party_type || 'CUSTOMER'),
      fullName,
      String(b.phone || ''),
      String(b.address || ''),
      String(b.national_id || ''),
      String(b.economic_code || ''),
      Number(b.credit_limit || 0),
      String(b.notes || ''),
      id
    );
    logActivity(req.user, 'UPDATE', 'PARTY', id, `ویرایش اطلاعات طرف حساب: ${fullName}`);
    res.json({ message: 'اطلاعات طرف حساب به‌روزرسانی شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ویرایش طرف حساب' });
  }
});

// Party full statement / ledger (سوابق خرید، پرداخت‌ها و کاردکس حساب شخص)
partiesRouter.get('/parties/:id/ledger', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const party = db.prepare('SELECT * FROM parties WHERE id = ?').get(id);
  if (!party) {
    res.status(404).json({ error: 'طرف حساب یافت نشد.' });
    return;
  }

  const invoices = db
    .prepare(`SELECT * FROM invoices WHERE party_id = ? ORDER BY id DESC LIMIT 100`)
    .all(id);

  const payments = db
    .prepare(`SELECT * FROM treasury_transactions WHERE party_id = ? AND status = 'CONFIRMED' ORDER BY id DESC LIMIT 100`)
    .all(id);

  const ledgerLines = db
    .prepare(`
      SELECT je.entry_no, je.jalali_date, jl.debit, jl.credit, jl.description, a.code as account_code, a.name as account_name
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE jl.party_id = ? AND je.status = 'POSTED'
      ORDER BY je.id ASC, jl.id ASC
    `)
    .all(id);

  res.json({ party, invoices, payments, ledgerLines });
});
