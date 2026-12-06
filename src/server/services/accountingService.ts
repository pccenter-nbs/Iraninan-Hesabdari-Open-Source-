import type { DatabaseSync } from 'node:sqlite';

export interface JournalLineInput {
  accountCode: string;
  partyId?: number | null;
  debit: number;
  credit: number;
  description?: string;
}

export function getAccountIdByCode(db: DatabaseSync, code: string): number {
  const row = db.prepare('SELECT id FROM accounts WHERE code = ?').get(code) as { id: number } | undefined;
  if (!row) {
    throw new Error(`حساب با کد ${code} در کدینگ حسابداری یافت نشد.`);
  }
  return row.id;
}

export function getActiveFiscalYearId(db: DatabaseSync): number {
  const settings = db.prepare('SELECT active_fiscal_year_id FROM store_settings WHERE id = 1').get() as
    | { active_fiscal_year_id: number }
    | undefined;
  if (settings?.active_fiscal_year_id) {
    const fy = db.prepare('SELECT id, is_closed FROM fiscal_years WHERE id = ?').get(settings.active_fiscal_year_id) as
      | { id: number; is_closed: number }
      | undefined;
    if (fy && !fy.is_closed) return fy.id;
    if (fy && fy.is_closed) {
      throw new Error('سال مالی فعال بسته شده است و امکان ثبت سند در آن وجود ندارد.');
    }
  }
  const active = db.prepare('SELECT id FROM fiscal_years WHERE is_active = 1 AND is_closed = 0 ORDER BY id DESC LIMIT 1').get() as
    | { id: number }
    | undefined;
  if (!active) {
    throw new Error('هیچ سال مالی فعالی برای ثبت سند تعریف نشده است.');
  }
  return active.id;
}

export function createJournalEntry(
  db: DatabaseSync,
  params: {
    jalaliDate: string;
    entryType: 'MANUAL' | 'AUTO_SALE' | 'AUTO_PURCHASE' | 'AUTO_TREASURY' | 'CLOSING' | 'OPENING';
    refType?: string;
    refId?: number | null;
    description: string;
    lines: JournalLineInput[];
    userId?: number | null;
  }
): number {
  const validLines = params.lines.filter((l) => Math.round(l.debit) > 0 || Math.round(l.credit) > 0);
  if (validLines.length < 2) {
    throw new Error('سند حسابداری باید حداقل دارای دو ردیف بدهکار و بستانکار باشد.');
  }

  const totalDebit = validLines.reduce((sum, l) => sum + Math.round(l.debit), 0);
  const totalCredit = validLines.reduce((sum, l) => sum + Math.round(l.credit), 0);

  if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 1) {
    throw new Error(`سند حسابداری تراز نیست (جمع بدهکار: ${totalDebit}، جمع بستانکار: ${totalCredit}).`);
  }

  const fiscalYearId = getActiveFiscalYearId(db);
  const lastNo = db
    .prepare('SELECT COALESCE(MAX(entry_no), 0) as max_no FROM journal_entries WHERE fiscal_year_id = ?')
    .get(fiscalYearId) as { max_no: number };
  const nextNo = lastNo.max_no + 1;

  const res = db
    .prepare(
      `INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, ref_id, description, status, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?)`
    )
    .run(
      nextNo,
      params.jalaliDate,
      fiscalYearId,
      params.entryType,
      params.refType ?? '',
      params.refId ?? null,
      params.description,
      params.userId ?? null
    );

  const entryId = Number(res.lastInsertRowid);
  const insertLine = db.prepare(
    `INSERT INTO journal_lines (entry_id, account_id, party_id, debit, credit, description)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  for (const line of validLines) {
    const accountId = getAccountIdByCode(db, line.accountCode);
    insertLine.run(
      entryId,
      accountId,
      line.partyId ?? null,
      Math.round(line.debit),
      Math.round(line.credit),
      line.description ?? params.description
    );
  }

  return entryId;
}
