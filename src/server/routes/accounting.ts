import { Router } from 'express';
import { getDb, withTransaction } from '../db/connection.ts';
import { logActivity, requireRole, type AuthedRequest } from '../auth.ts';
import { createJournalEntry, getActiveFiscalYearId } from '../services/accountingService.ts';
import { getTodayJalali } from '../../utils/jalali.ts';

export const accountingRouter = Router();

// List Chart of Accounts
accountingRouter.get('/accounting/accounts', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        a.*,
        COALESCE((SELECT SUM(jl.debit) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id WHERE jl.account_id = a.id AND je.status = 'POSTED'), 0) as total_debit,
        COALESCE((SELECT SUM(jl.credit) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id WHERE jl.account_id = a.id AND je.status = 'POSTED'), 0) as total_credit
      FROM accounts a
      ORDER BY a.code ASC
    `)
    .all();
  res.json(rows);
});

// Add custom account
accountingRouter.post('/accounting/accounts', requireRole(['ADMIN', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const { code, parent_code, level, name, account_type } = req.body as {
      code: string;
      parent_code?: string;
      level?: number;
      name: string;
      account_type: string;
    };
    if (!code || !name || !account_type) {
      res.status(400).json({ error: 'کد حساب، نام و ماهیت حساب الزامی است.' });
      return;
    }
    const db = getDb();
    const resIns = db
      .prepare('INSERT INTO accounts (code, parent_code, level, name, account_type, is_system) VALUES (?, ?, ?, ?, ?, 0)')
      .run(code.trim(), parent_code || '', level || 3, name.trim(), account_type);
    logActivity(req.user, 'CREATE', 'ACCOUNT', Number(resIns.lastInsertRowid), `تعریف حساب ${code} - ${name}`);
    res.status(201).json({ id: Number(resIns.lastInsertRowid), message: 'حساب جدید در کدینگ ثبت شد.' });
  } catch {
    res.status(400).json({ error: 'کد حساب تکراری یا نامعتبر است.' });
  }
});

// List Journal Entries (دفتر روزنامه)
accountingRouter.get('/accounting/journals', (req, res) => {
  const db = getDb();
  const type = req.query.type ? String(req.query.type) : '';
  let sql = `SELECT * FROM journal_entries WHERE 1=1`;
  const params: string[] = [];
  if (type) {
    sql += ' AND entry_type = ?';
    params.push(type);
  }
  sql += ' ORDER BY id DESC LIMIT 200';
  const entries = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  const lines = db
    .prepare(`
      SELECT jl.*, a.code as account_code, a.name as account_name, p.full_name as party_name
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      LEFT JOIN parties p ON p.id = jl.party_id
      ORDER BY jl.id ASC
    `)
    .all() as Array<Record<string, unknown>>;

  const lineMap = new Map<number, Array<Record<string, unknown>>>();
  for (const l of lines) {
    const eid = Number(l.entry_id);
    const arr = lineMap.get(eid) ?? [];
    arr.push(l);
    lineMap.set(eid, arr);
  }

  res.json(
    entries.map((e) => ({
      ...e,
      lines: lineMap.get(Number(e.id)) ?? [],
    }))
  );
});

// Post Manual Journal Entry
accountingRouter.post('/accounting/journals', requireRole(['ADMIN', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const { jalaliDate, description, lines } = req.body as {
      jalaliDate?: string;
      description: string;
      lines: Array<{ accountCode: string; partyId?: number | null; debit: number; credit: number; description?: string }>;
    };

    if (!description?.trim()) {
      res.status(400).json({ error: 'شرح سند حسابداری الزامی است.' });
      return;
    }

    const entryId = withTransaction((db) => {
      const id = createJournalEntry(db, {
        jalaliDate: jalaliDate || getTodayJalali(),
        entryType: 'MANUAL',
        refType: 'MANUAL',
        description: description.trim(),
        lines,
        userId: req.user?.id ?? null,
      });
      logActivity(req.user, 'CREATE', 'JOURNAL', id, `ثبت سند دستی: ${description}`);
      return id;
    });

    res.status(201).json({ id: entryId, message: 'سند حسابداری با موفقیت ثبت و تراز شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت سند حسابداری' });
  }
});

// Void manual journal entry
accountingRouter.post('/accounting/journals/:id/void', requireRole(['ADMIN', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const row = db.prepare('SELECT entry_no, entry_type, status FROM journal_entries WHERE id = ?').get(id) as
      | { entry_no: number; entry_type: string; status: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'سند یافت نشد.' });
      return;
    }
    if (row.entry_type !== 'MANUAL' && row.entry_type !== 'CLOSING') {
      res.status(400).json({ error: 'اسناد خودکار فقط از طریق ابطال فاکتور یا سند مرجع قابل ابطال هستند.' });
      return;
    }
    if (row.status === 'VOIDED') {
      res.status(400).json({ error: 'این سند قبلاً ابطال شده است.' });
      return;
    }
    db.prepare(`UPDATE journal_entries SET status = 'VOIDED' WHERE id = ?`).run(id);
    logActivity(req.user, 'VOID', 'JOURNAL', id, `ابطال سند دستی شماره ${row.entry_no}`);
    res.json({ message: 'سند حسابداری ابطال شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ابطال سند' });
  }
});

// Account Ledger (دفتر کل و معین / گردش حساب)
accountingRouter.get('/accounting/ledger', (req, res) => {
  const db = getDb();
  const accountId = Number(req.query.accountId || 0);
  if (!accountId) {
    res.json({ account: null, lines: [] });
    return;
  }
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
  const lines = db
    .prepare(`
      SELECT jl.*, je.entry_no, je.jalali_date, je.description as entry_description, p.full_name as party_name
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      LEFT JOIN parties p ON p.id = jl.party_id
      WHERE jl.account_id = ? AND je.status = 'POSTED'
      ORDER BY je.entry_no ASC, jl.id ASC
    `)
    .all(accountId);
  res.json({ account, lines });
});

// Trial Balance, Profit & Loss, Balance Sheet
accountingRouter.get('/accounting/statements', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        a.id, a.code, a.name, a.level, a.account_type,
        COALESCE(SUM(CASE WHEN je.status = 'POSTED' THEN jl.debit ELSE 0 END), 0) as debit,
        COALESCE(SUM(CASE WHEN je.status = 'POSTED' THEN jl.credit ELSE 0 END), 0) as credit
      FROM accounts a
      LEFT JOIN journal_lines jl ON jl.account_id = a.id
      LEFT JOIN journal_entries je ON je.id = jl.entry_id
      WHERE a.level = 3
      GROUP BY a.id
      ORDER BY a.code ASC
    `)
    .all() as Array<{ id: number; code: string; name: string; level: number; account_type: string; debit: number; credit: number }>;

  const trialBalance = rows.map((r) => ({
    ...r,
    debit_balance: r.debit > r.credit ? r.debit - r.credit : 0,
    credit_balance: r.credit > r.debit ? r.credit - r.debit : 0,
  }));

  const sumByType = (types: string[]) =>
    rows
      .filter((r) => types.includes(r.account_type))
      .reduce((s, r) => s + (r.credit - r.debit), 0);

  const revenue = sumByType(['REVENUE']); // credit-normal
  const cogsAndExpenses = -sumByType(['COGS', 'EXPENSE']); // debit-normal
  const netProfit = revenue - cogsAndExpenses;

  const assets = rows
    .filter((r) => r.account_type === 'ASSET')
    .map((r) => ({ ...r, balance: r.debit - r.credit }));
  const liabilities = rows
    .filter((r) => r.account_type === 'LIABILITY')
    .map((r) => ({ ...r, balance: r.credit - r.debit }));
  const equity = rows
    .filter((r) => r.account_type === 'EQUITY')
    .map((r) => ({ ...r, balance: r.credit - r.debit }));

  const totalAssets = assets.reduce((s, r) => s + r.balance, 0);
  const totalLiabilities = liabilities.reduce((s, r) => s + r.balance, 0);
  const totalEquity = equity.reduce((s, r) => s + r.balance, 0) + netProfit;

  res.json({
    trialBalance,
    pnl: {
      revenueAccounts: rows.filter((r) => r.account_type === 'REVENUE').map((r) => ({ ...r, balance: r.credit - r.debit })),
      expenseAccounts: rows.filter((r) => r.account_type === 'COGS' || r.account_type === 'EXPENSE').map((r) => ({ ...r, balance: r.debit - r.credit })),
      totalRevenue: revenue,
      totalExpense: cogsAndExpenses,
      netProfit,
    },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      netProfit,
      totalAssets,
      totalLiabilities,
      totalEquity,
    },
  });
});

// Close Temporary Accounts & Open New Fiscal Year (بستن حساب‌های موقت و افتتاح سال مالی جدید)
accountingRouter.post('/accounting/close-fiscal-year', requireRole(['ADMIN']), (req: AuthedRequest, res) => {
  try {
    const { newFiscalTitle, startDateJalali, endDateJalali } = req.body as {
      newFiscalTitle: string;
      startDateJalali: string;
      endDateJalali: string;
    };

    if (!newFiscalTitle?.trim() || !startDateJalali?.trim() || !endDateJalali?.trim()) {
      res.status(400).json({ error: 'عنوان، تاریخ شروع و پایان سال مالی جدید الزامی است.' });
      return;
    }

    const result = withTransaction((db) => {
      const currentFyId = getActiveFiscalYearId(db);
      const jDate = getTodayJalali();

      // Compute balances of temporary accounts (REVENUE, COGS, EXPENSE)
      const tempRows = db
        .prepare(`
          SELECT a.code, a.name, a.account_type,
            COALESCE(SUM(jl.debit), 0) as debit,
            COALESCE(SUM(jl.credit), 0) as credit
          FROM accounts a
          JOIN journal_lines jl ON jl.account_id = a.id
          JOIN journal_entries je ON je.id = jl.entry_id
          WHERE je.status = 'POSTED' AND je.fiscal_year_id = ? AND a.account_type IN ('REVENUE', 'COGS', 'EXPENSE')
          GROUP BY a.id
        `)
        .all(currentFyId) as Array<{ code: string; name: string; account_type: string; debit: number; credit: number }>;

      const closingLines: Array<{ accountCode: string; debit: number; credit: number; description: string }> = [];
      let netProfit = 0;

      for (const r of tempRows) {
        const diff = r.credit - r.debit;
        if (Math.abs(diff) < 1) continue;
        netProfit += diff;
        if (diff > 0) {
          // Credit balance -> Debit to close
          closingLines.push({ accountCode: r.code, debit: diff, credit: 0, description: `بستن حساب ${r.name}` });
        } else {
          // Debit balance -> Credit to close
          closingLines.push({ accountCode: r.code, debit: 0, credit: -diff, description: `بستن حساب ${r.name}` });
        }
      }

      if (closingLines.length > 0 && Math.abs(netProfit) > 0) {
        closingLines.push({
          accountCode: '3102',
          debit: netProfit < 0 ? -netProfit : 0,
          credit: netProfit > 0 ? netProfit : 0,
          description: 'انتقال سود/زیان دوره به سود و زیان انباشته',
        });

        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: 'CLOSING',
          refType: 'FISCAL_CLOSE',
          refId: currentFyId,
          description: 'سند بستن حساب‌های موقت و انتقال به سود و زیان انباشته',
          lines: closingLines,
          userId: req.user?.id ?? null,
        });
      }

      // Compute permanent account balances to carry forward
      const permRows = db
        .prepare(`
          SELECT a.code, a.name,
            COALESCE(SUM(jl.debit - jl.credit), 0) as net
          FROM accounts a
          JOIN journal_lines jl ON jl.account_id = a.id
          JOIN journal_entries je ON je.id = jl.entry_id
          WHERE je.status = 'POSTED' AND a.account_type IN ('ASSET', 'LIABILITY', 'EQUITY')
          GROUP BY a.id
        `)
        .all() as Array<{ code: string; name: string; net: number }>;

      db.prepare('UPDATE fiscal_years SET is_closed = 1, is_active = 0 WHERE id = ?').run(currentFyId);
      const newFyRes = db
        .prepare('INSERT INTO fiscal_years (title, start_date_jalali, end_date_jalali, is_closed, is_active) VALUES (?, ?, ?, 0, 1)')
        .run(newFiscalTitle.trim(), startDateJalali.trim(), endDateJalali.trim());
      const newFyId = Number(newFyRes.lastInsertRowid);
      db.prepare('UPDATE store_settings SET active_fiscal_year_id = ? WHERE id = 1').run(newFyId);

      // Post opening entry in new fiscal year
      const openLines = permRows
        .filter((r) => Math.abs(r.net) >= 1)
        .map((r) => ({
          accountCode: r.code,
          debit: r.net > 0 ? r.net : 0,
          credit: r.net < 0 ? -r.net : 0,
          description: `مانده انتقالی ${r.name}`,
        }));

      if (openLines.length >= 2) {
        createJournalEntry(db, {
          jalaliDate: startDateJalali.trim(),
          entryType: 'OPENING',
          refType: 'FISCAL_OPEN',
          refId: newFyId,
          description: `سند افتتاحیه ${newFiscalTitle}`,
          lines: openLines,
          userId: req.user?.id ?? null,
        });
      }

      logActivity(req.user, 'FISCAL_CLOSE', 'FISCAL_YEAR', newFyId, `بستن سال مالی قبلی و افتتاح ${newFiscalTitle}`);
      return { newFiscalYearId: newFyId };
    });

    res.json({ ...result, message: 'حساب‌های موقت بسته شد و سال مالی جدید با سند افتتاحیه آغاز گردید.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در بستن سال مالی' });
  }
});
