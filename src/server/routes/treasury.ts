import { Router } from 'express';
import { getDb, withTransaction } from '../db/connection.ts';
import { logActivity, requireRole, type AuthedRequest } from '../auth.ts';
import { createJournalEntry } from '../services/accountingService.ts';
import { getTodayJalali } from '../../utils/jalali.ts';

export const treasuryRouter = Router();

treasuryRouter.get('/treasury/overview', (_req, res) => {
  const db = getDb();
  const cashboxes = db.prepare('SELECT * FROM cashboxes WHERE is_active = 1 ORDER BY id ASC').all();
  const banks = db.prepare('SELECT * FROM bank_accounts WHERE is_active = 1 ORDER BY id ASC').all();
  const transactions = db
    .prepare(`
      SELECT t.*, p.full_name as party_name
      FROM treasury_transactions t
      LEFT JOIN parties p ON p.id = t.party_id
      WHERE t.status = 'CONFIRMED'
      ORDER BY t.id DESC LIMIT 150
    `)
    .all();
  const cheques = db
    .prepare(`
      SELECT c.*, p.full_name as party_name, b.bank_name as target_bank_name
      FROM cheques c
      LEFT JOIN parties p ON p.id = c.party_id
      LEFT JOIN bank_accounts b ON b.id = c.bank_account_id
      ORDER BY c.due_date_jalali ASC, c.id DESC
    `)
    .all();
  res.json({ cashboxes, banks, transactions, cheques });
});

treasuryRouter.post('/treasury/cashboxes', requireRole(['ADMIN', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const initialBalance = Number(req.body.initial_balance || 0);
    if (!name) {
      res.status(400).json({ error: 'نام صندوق الزامی است.' });
      return;
    }
    const db = getDb();
    const result = db
      .prepare('INSERT INTO cashboxes (name, initial_balance, current_balance) VALUES (?, ?, ?)')
      .run(name, initialBalance, initialBalance);
    logActivity(req.user, 'CREATE', 'CASHBOX', Number(result.lastInsertRowid), `ایجاد صندوق: ${name}`);
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'صندوق با موفقیت ایجاد شد.' });
  } catch {
    res.status(400).json({ error: 'نام صندوق تکراری یا نامعتبر است.' });
  }
});

treasuryRouter.post('/treasury/banks', requireRole(['ADMIN', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const bankName = String(b.bank_name || '').trim();
    const accountNumber = String(b.account_number || '').trim();
    const initialBalance = Number(b.initial_balance || 0);
    if (!bankName || !accountNumber) {
      res.status(400).json({ error: 'نام بانک و شماره حساب الزامی است.' });
      return;
    }
    const db = getDb();
    const result = db
      .prepare(`
        INSERT INTO bank_accounts (bank_name, account_number, card_number, iban, initial_balance, current_balance)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(bankName, accountNumber, String(b.card_number || ''), String(b.iban || ''), initialBalance, initialBalance);
    logActivity(req.user, 'CREATE', 'BANK', Number(result.lastInsertRowid), `تعریف حساب بانکی: ${bankName}`);
    res.status(201).json({ id: Number(result.lastInsertRowid), message: 'حساب بانکی با موفقیت ثبت شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت حساب بانکی' });
  }
});

// Receipt / Payment / Transfer
treasuryRouter.post('/treasury/transaction', requireRole(['ADMIN', 'ACCOUNTANT', 'CASHIER']), (req: AuthedRequest, res) => {
  try {
    const {
      txType,
      accountKind,
      accountId,
      targetKind,
      targetId,
      partyId,
      amount,
      paymentMethod,
      jalaliDate,
      description,
      partyRole,
    } = req.body as {
      txType: 'RECEIPT' | 'PAYMENT' | 'TRANSFER';
      accountKind: 'CASHBOX' | 'BANK';
      accountId: number;
      targetKind?: 'CASHBOX' | 'BANK';
      targetId?: number;
      partyId?: number | null;
      partyRole?: 'CUSTOMER' | 'SUPPLIER' | 'EXPENSE';
      amount: number;
      paymentMethod?: string;
      jalaliDate?: string;
      description?: string;
    };

    const numAmount = Math.round(Number(amount));
    if (numAmount <= 0) {
      res.status(400).json({ error: 'مبلغ تراکنش باید بزرگ‌تر از صفر باشد.' });
      return;
    }

    withTransaction((db) => {
      const jDate = jalaliDate || getTodayJalali();
      const desc = description?.trim() || (txType === 'RECEIPT' ? 'دریافت وجه' : txType === 'PAYMENT' ? 'پرداخت وجه' : 'انتقال وجه بین حساب‌ها');

      if (txType === 'TRANSFER') {
        if (!targetKind || !targetId || (accountKind === targetKind && accountId === targetId)) {
          throw new Error('حساب مبدأ و مقصد انتقال باید متفاوت و معتبر باشد.');
        }
        // Deduct from source
        if (accountKind === 'CASHBOX') {
          const cb = db.prepare('SELECT current_balance FROM cashboxes WHERE id = ?').get(accountId) as { current_balance: number };
          if (!cb || cb.current_balance < numAmount) throw new Error('موجودی صندوق مبدأ کافی نیست.');
          db.prepare('UPDATE cashboxes SET current_balance = current_balance - ? WHERE id = ?').run(numAmount, accountId);
        } else {
          const bk = db.prepare('SELECT current_balance FROM bank_accounts WHERE id = ?').get(accountId) as { current_balance: number };
          if (!bk || bk.current_balance < numAmount) throw new Error('موجودی حساب بانکی مبدأ کافی نیست.');
          db.prepare('UPDATE bank_accounts SET current_balance = current_balance - ? WHERE id = ?').run(numAmount, accountId);
        }
        // Add to target
        if (targetKind === 'CASHBOX') {
          db.prepare('UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?').run(numAmount, targetId);
        } else {
          db.prepare('UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?').run(numAmount, targetId);
        }

        const txRes = db
          .prepare(`
            INSERT INTO treasury_transactions (tx_type, source_type, source_id, target_type, target_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('TRANSFER', ?, ?, ?, ?, ?, 'TRANSFER', ?, ?, ?)
          `)
          .run(accountKind, accountId, targetKind, targetId, numAmount, jDate, desc, req.user?.id ?? null);

        const srcCode = accountKind === 'CASHBOX' ? '1101' : '1102';
        const dstCode = targetKind === 'CASHBOX' ? '1101' : '1102';
        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: 'AUTO_TREASURY',
          refType: 'TREASURY',
          refId: Number(txRes.lastInsertRowid),
          description: desc,
          lines: [
            { accountCode: dstCode, debit: numAmount, credit: 0, description: desc },
            { accountCode: srcCode, debit: 0, credit: numAmount, description: desc },
          ],
          userId: req.user?.id ?? null,
        });
      } else if (txType === 'RECEIPT') {
        if (accountKind === 'CASHBOX') {
          db.prepare('UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?').run(numAmount, accountId);
        } else {
          db.prepare('UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?').run(numAmount, accountId);
        }

        const txRes = db
          .prepare(`
            INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('RECEIPT', ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(accountKind, accountId, partyId ?? null, numAmount, paymentMethod || 'CASH', jDate, desc, req.user?.id ?? null);

        const accCode = accountKind === 'CASHBOX' ? '1101' : '1102';
        const counterCode = partyId ? (partyRole === 'SUPPLIER' ? '2101' : '1103') : '4103';
        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: 'AUTO_TREASURY',
          refType: 'TREASURY',
          refId: Number(txRes.lastInsertRowid),
          description: desc,
          lines: [
            { accountCode: accCode, debit: numAmount, credit: 0, description: desc },
            { accountCode: counterCode, partyId: partyId ?? null, debit: 0, credit: numAmount, description: desc },
          ],
          userId: req.user?.id ?? null,
        });
      } else {
        // PAYMENT
        if (accountKind === 'CASHBOX') {
          const cb = db.prepare('SELECT current_balance FROM cashboxes WHERE id = ?').get(accountId) as { current_balance: number };
          if (!cb || cb.current_balance < numAmount) throw new Error('موجودی صندوق کافی نیست.');
          db.prepare('UPDATE cashboxes SET current_balance = current_balance - ? WHERE id = ?').run(numAmount, accountId);
        } else {
          const bk = db.prepare('SELECT current_balance FROM bank_accounts WHERE id = ?').get(accountId) as { current_balance: number };
          if (!bk || bk.current_balance < numAmount) throw new Error('موجودی حساب بانکی کافی نیست.');
          db.prepare('UPDATE bank_accounts SET current_balance = current_balance - ? WHERE id = ?').run(numAmount, accountId);
        }

        const txRes = db
          .prepare(`
            INSERT INTO treasury_transactions (tx_type, source_type, source_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('PAYMENT', ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(accountKind, accountId, partyId ?? null, numAmount, paymentMethod || 'CASH', jDate, desc, req.user?.id ?? null);

        const accCode = accountKind === 'CASHBOX' ? '1101' : '1102';
        const counterCode = partyId ? (partyRole === 'CUSTOMER' ? '1103' : '2101') : '5202';
        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: 'AUTO_TREASURY',
          refType: 'TREASURY',
          refId: Number(txRes.lastInsertRowid),
          description: desc,
          lines: [
            { accountCode: counterCode, partyId: partyId ?? null, debit: numAmount, credit: 0, description: desc },
            { accountCode: accCode, debit: 0, credit: numAmount, description: desc },
          ],
          userId: req.user?.id ?? null,
        });
      }

      logActivity(req.user, txType, 'TREASURY', null, `${desc} - مبلغ ${numAmount}`);
    });

    res.json({ message: 'تراکنش خزانه و سند حسابداری مربوطه با موفقیت ثبت شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت تراکنش خزانه' });
  }
});

// Bank reconciliation toggle (مغایرت‌گیری بانکی)
treasuryRouter.post('/treasury/transactions/:id/reconcile', requireRole(['ADMIN', 'ACCOUNTANT']), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const row = db.prepare('SELECT is_reconciled FROM treasury_transactions WHERE id = ?').get(id) as
    | { is_reconciled: number }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'تراکنش یافت نشد.' });
    return;
  }
  const nextVal = row.is_reconciled ? 0 : 1;
  db.prepare('UPDATE treasury_transactions SET is_reconciled = ? WHERE id = ?').run(nextVal, id);
  res.json({ is_reconciled: nextVal });
});

// Register Cheque
treasuryRouter.post('/cheques', requireRole(['ADMIN', 'ACCOUNTANT', 'CASHIER']), (req: AuthedRequest, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const chequeType = String(b.cheque_type || 'RECEIVABLE') as 'RECEIVABLE' | 'PAYABLE';
    const chequeNo = String(b.cheque_no || '').trim();
    const bankName = String(b.bank_name || '').trim();
    const amount = Math.round(Number(b.amount || 0));
    const dueDate = String(b.due_date_jalali || '').trim();
    const issueDate = String(b.issue_date_jalali || getTodayJalali()).trim();
    const partyId = b.party_id ? Number(b.party_id) : null;
    const bankAccountId = b.bank_account_id ? Number(b.bank_account_id) : 1;

    if (!chequeNo || !bankName || amount <= 0 || !dueDate) {
      res.status(400).json({ error: 'شماره چک، بانک، مبلغ و تاریخ سررسید الزامی است.' });
      return;
    }

    withTransaction((db) => {
      const ins = db
        .prepare(`
          INSERT INTO cheques (cheque_type, cheque_no, sayadi_id, bank_name, branch, amount, issue_date_jalali, due_date_jalali, party_id, status, bank_account_id, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
        `)
        .run(
          chequeType,
          chequeNo,
          String(b.sayadi_id || ''),
          bankName,
          String(b.branch || ''),
          amount,
          issueDate,
          dueDate,
          partyId,
          bankAccountId,
          String(b.note || '')
        );

      const chequeId = Number(ins.lastInsertRowid);
      if (partyId) {
        if (chequeType === 'RECEIVABLE') {
          createJournalEntry(db, {
            jalaliDate: issueDate,
            entryType: 'AUTO_TREASURY',
            refType: 'CHEQUE',
            refId: chequeId,
            description: `ثبت چک دریافتی شماره ${chequeNo}`,
            lines: [
              { accountCode: '1104', debit: amount, credit: 0, description: `اسناد دریافتنی چک ${chequeNo}` },
              { accountCode: '1103', partyId, debit: 0, credit: amount, description: `تسویه با چک ${chequeNo}` },
            ],
            userId: req.user?.id ?? null,
          });
        } else {
          createJournalEntry(db, {
            jalaliDate: issueDate,
            entryType: 'AUTO_TREASURY',
            refType: 'CHEQUE',
            refId: chequeId,
            description: `صدور چک پرداختی شماره ${chequeNo}`,
            lines: [
              { accountCode: '2101', partyId, debit: amount, credit: 0, description: `تسویه بدهی با چک ${chequeNo}` },
              { accountCode: '2102', debit: 0, credit: amount, description: `اسناد پرداختنی چک ${chequeNo}` },
            ],
            userId: req.user?.id ?? null,
          });
        }
      }

      logActivity(req.user, 'CREATE', 'CHEQUE', chequeId, `ثبت چک ${chequeNo} به مبلغ ${amount}`);
    });

    res.status(201).json({ message: 'چک با موفقیت ثبت شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت چک' });
  }
});

// Update Cheque Status (وصول / برگشت / ابطال)
treasuryRouter.post('/cheques/:id/status', requireRole(['ADMIN', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body as { status: 'CLEARED' | 'BOUNCED' | 'VOIDED' };

    withTransaction((db) => {
      const ch = db.prepare('SELECT * FROM cheques WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!ch) throw new Error('چک یافت نشد.');
      if (ch.status !== 'PENDING') throw new Error('فقط چک‌های در جریان قابل تغییر وضعیت هستند.');

      const amount = Number(ch.amount);
      const bankId = Number(ch.bank_account_id || 1);
      const partyId = ch.party_id ? Number(ch.party_id) : null;
      const chequeNo = String(ch.cheque_no);
      const jDate = getTodayJalali();

      if (status === 'CLEARED') {
        if (ch.cheque_type === 'RECEIVABLE') {
          db.prepare('UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?').run(amount, bankId);
          db.prepare(`
            INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('RECEIPT', 'BANK', ?, ?, ?, 'CHEQUE', ?, ?, ?)
          `).run(bankId, partyId, amount, jDate, `وصول چک دریافتی ${chequeNo}`, req.user?.id ?? null);

          if (partyId) {
            createJournalEntry(db, {
              jalaliDate: jDate,
              entryType: 'AUTO_TREASURY',
              refType: 'CHEQUE_CLEAR',
              refId: id,
              description: `وصول چک دریافتی ${chequeNo}`,
              lines: [
                { accountCode: '1102', debit: amount, credit: 0, description: `واریز وجه چک ${chequeNo} به بانک` },
                { accountCode: '1104', debit: 0, credit: amount, description: `بستن سند دریافتنی چک ${chequeNo}` },
              ],
              userId: req.user?.id ?? null,
            });
          }
        } else {
          const bk = db.prepare('SELECT current_balance FROM bank_accounts WHERE id = ?').get(bankId) as { current_balance: number };
          if (bk.current_balance < amount) throw new Error('موجودی حساب بانکی برای پاس کردن چک کافی نیست.');
          db.prepare('UPDATE bank_accounts SET current_balance = current_balance - ? WHERE id = ?').run(amount, bankId);
          db.prepare(`
            INSERT INTO treasury_transactions (tx_type, source_type, source_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('PAYMENT', 'BANK', ?, ?, ?, 'CHEQUE', ?, ?, ?)
          `).run(bankId, partyId, amount, jDate, `پاس شدن چک پرداختی ${chequeNo}`, req.user?.id ?? null);

          if (partyId) {
            createJournalEntry(db, {
              jalaliDate: jDate,
              entryType: 'AUTO_TREASURY',
              refType: 'CHEQUE_CLEAR',
              refId: id,
              description: `پاس شدن چک پرداختی ${chequeNo}`,
              lines: [
                { accountCode: '2102', debit: amount, credit: 0, description: `بستن سند پرداختنی چک ${chequeNo}` },
                { accountCode: '1102', debit: 0, credit: amount, description: `برداشت از بانک بابت چک ${chequeNo}` },
              ],
              userId: req.user?.id ?? null,
            });
          }
        }
      } else if (status === 'BOUNCED' && partyId) {
        if (ch.cheque_type === 'RECEIVABLE') {
          createJournalEntry(db, {
            jalaliDate: jDate,
            entryType: 'AUTO_TREASURY',
            refType: 'CHEQUE_BOUNCE',
            refId: id,
            description: `برگشت خوردن چک دریافتی ${chequeNo}`,
            lines: [
              { accountCode: '1103', partyId, debit: amount, credit: 0, description: `برگشت بدهی بابت چک برگشتی ${chequeNo}` },
              { accountCode: '1104', debit: 0, credit: amount, description: `خروج از اسناد دریافتنی ${chequeNo}` },
            ],
            userId: req.user?.id ?? null,
          });
        }
      }

      db.prepare('UPDATE cheques SET status = ? WHERE id = ?').run(status, id);
      logActivity(req.user, 'CHEQUE_STATUS', 'CHEQUE', id, `تغییر وضعیت چک ${chequeNo} به ${status}`);
    });

    res.json({ message: 'وضعیت چک با موفقیت به‌روزرسانی شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تغییر وضعیت چک' });
  }
});
