// server.ts
import crypto2 from "node:crypto";
import path3 from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

// src/server/db/connection.ts
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
var DATA_DIR = process.env.NEGINHESAB_DATA_DIR ? path.resolve(process.env.NEGINHESAB_DATA_DIR) : path.resolve(process.cwd(), "data");
var DB_PATH = path.resolve(DATA_DIR, "neginhesab.db");
var BACKUPS_DIR = path.resolve(DATA_DIR, "backups");
var dbInstance = null;
function ensureDataDirectories() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}
function getDb() {
  if (dbInstance) {
    return dbInstance;
  }
  ensureDataDirectories();
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  dbInstance = db;
  return db;
}
function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
function reopenDb() {
  closeDb();
  return getDb();
}
function withTransaction(fn) {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = fn(db);
    db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
    }
    throw err;
  }
}
function resolveSafeBackupPath(filename) {
  const cleanName = path.basename(filename);
  const resolved = path.resolve(BACKUPS_DIR, cleanName);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    throw new Error("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  return resolved;
}

// src/server/db/schema.ts
function initializeSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'ADMIN',
      permissions_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      jalali_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fiscal_years (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      start_date_jalali TEXT NOT NULL,
      end_date_jalali TEXT NOT NULL,
      is_closed INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      store_name TEXT NOT NULL DEFAULT '\u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0646\u0645\u0648\u0646\u0647 \u0646\u06AF\u06CC\u0646',
      economic_code TEXT DEFAULT '',
      national_id TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      currency_unit TEXT NOT NULL DEFAULT '\u062A\u0648\u0645\u0627\u0646',
      tax_rate REAL NOT NULL DEFAULT 10,
      negative_stock_allowed INTEGER NOT NULL DEFAULT 0,
      auto_lock_minutes INTEGER NOT NULL DEFAULT 15,
      active_fiscal_year_id INTEGER DEFAULT 1,
      invoice_footer TEXT DEFAULT '\u0628\u0627 \u062A\u0634\u06A9\u0631 \u0627\u0632 \u062E\u0631\u06CC\u062F \u0634\u0645\u0627 \u2014 \u0645\u0631\u062C\u0648\u0639\u06CC \u06A9\u0627\u0644\u0627 \u062A\u0646\u0647\u0627 \u0628\u0627 \u0627\u0631\u0627\u0626\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062A\u0627 \u06F4\u06F8 \u0633\u0627\u0639\u062A \u0627\u0645\u06A9\u0627\u0646\u200C\u067E\u0630\u06CC\u0631 \u0627\u0633\u062A.'
    );

    CREATE TABLE IF NOT EXISTS warehouses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      parent_id INTEGER
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      symbol TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      barcode TEXT,
      name TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id),
      unit_id INTEGER REFERENCES units(id),
      buy_price REAL NOT NULL DEFAULT 0,
      sell_price REAL NOT NULL DEFAULT 0,
      wholesale_price REAL NOT NULL DEFAULT 0,
      vip_price REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 5,
      has_serial INTEGER NOT NULL DEFAULT 0,
      has_expiry INTEGER NOT NULL DEFAULT 0,
      image_url TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);

    CREATE TABLE IF NOT EXISTS product_stocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      quantity REAL NOT NULL DEFAULT 0,
      UNIQUE(product_id, warehouse_id)
    );

    CREATE TABLE IF NOT EXISTS product_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      serial_no TEXT DEFAULT '',
      expiry_date TEXT DEFAULT '',
      qty REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'AVAILABLE'
    );

    CREATE TABLE IF NOT EXISTS inventory_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      movement_type TEXT NOT NULL,
      qty REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      ref_type TEXT DEFAULT '',
      ref_id INTEGER,
      note TEXT DEFAULT '',
      jalali_date TEXT NOT NULL,
      user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_movements_product ON inventory_movements(product_id, jalali_date);

    CREATE TABLE IF NOT EXISTS parties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      party_type TEXT NOT NULL CHECK (party_type IN ('CUSTOMER', 'SUPPLIER', 'BOTH')),
      code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      national_id TEXT DEFAULT '',
      economic_code TEXT DEFAULT '',
      credit_limit REAL NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cashboxes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      initial_balance REAL NOT NULL DEFAULT 0,
      current_balance REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_name TEXT NOT NULL,
      account_number TEXT NOT NULL,
      card_number TEXT DEFAULT '',
      iban TEXT DEFAULT '',
      initial_balance REAL NOT NULL DEFAULT 0,
      current_balance REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      invoice_type TEXT NOT NULL CHECK (invoice_type IN ('SALE', 'PROFORMA', 'SALE_RETURN', 'PURCHASE', 'PURCHASE_RETURN', 'PURCHASE_ORDER')),
      is_official INTEGER NOT NULL DEFAULT 0,
      party_id INTEGER REFERENCES parties(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      jalali_date TEXT NOT NULL,
      subtotal REAL NOT NULL DEFAULT 0,
      discount_percent REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      shipping_cost REAL NOT NULL DEFAULT 0,
      extra_costs REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_cash REAL NOT NULL DEFAULT 0,
      paid_pos REAL NOT NULL DEFAULT 0,
      paid_bank REAL NOT NULL DEFAULT 0,
      credit_amount REAL NOT NULL DEFAULT 0,
      cashbox_id INTEGER REFERENCES cashboxes(id),
      bank_account_id INTEGER REFERENCES bank_accounts(id),
      status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'DRAFT', 'VOIDED')),
      note TEXT DEFAULT '',
      user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(jalali_date, invoice_type);
    CREATE INDEX IF NOT EXISTS idx_invoices_party ON invoices(party_id);

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      qty REAL NOT NULL,
      unit_price REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total_price REAL NOT NULL,
      cost_price_at_sale REAL NOT NULL DEFAULT 0,
      serial_no TEXT DEFAULT '',
      expiry_date TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS treasury_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tx_type TEXT NOT NULL CHECK (tx_type IN ('RECEIPT', 'PAYMENT', 'TRANSFER')),
      source_type TEXT DEFAULT '',
      source_id INTEGER,
      target_type TEXT DEFAULT '',
      target_id INTEGER,
      party_id INTEGER REFERENCES parties(id),
      invoice_id INTEGER REFERENCES invoices(id),
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'CASH',
      jalali_date TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_reconciled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'CONFIRMED',
      user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cheques (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cheque_type TEXT NOT NULL CHECK (cheque_type IN ('RECEIVABLE', 'PAYABLE')),
      cheque_no TEXT NOT NULL,
      sayadi_id TEXT DEFAULT '',
      bank_name TEXT NOT NULL,
      branch TEXT DEFAULT '',
      amount REAL NOT NULL,
      issue_date_jalali TEXT NOT NULL,
      due_date_jalali TEXT NOT NULL,
      party_id INTEGER REFERENCES parties(id),
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CLEARED', 'BOUNCED', 'ENDORSED', 'VOIDED')),
      bank_account_id INTEGER REFERENCES bank_accounts(id),
      cashbox_id INTEGER REFERENCES cashboxes(id),
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      parent_code TEXT DEFAULT '',
      level INTEGER NOT NULL DEFAULT 2 CHECK (level IN (1, 2, 3)),
      name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE', 'COGS')),
      is_system INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS journal_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_no INTEGER NOT NULL,
      jalali_date TEXT NOT NULL,
      fiscal_year_id INTEGER NOT NULL REFERENCES fiscal_years(id),
      entry_type TEXT NOT NULL DEFAULT 'MANUAL',
      ref_type TEXT DEFAULT '',
      ref_id INTEGER,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'VOIDED')),
      user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS journal_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      party_id INTEGER REFERENCES parties(id),
      debit REAL NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 0,
      description TEXT DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account_id);
    CREATE INDEX IF NOT EXISTS idx_journal_lines_party ON journal_lines(party_id);
  `);
}

// src/utils/jalali.ts
function toEnglishDigits(input) {
  return input.replace(/[۰-۹]/g, (d) => String("\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9".indexOf(d))).replace(/[٠-٩]/g, (d) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d)));
}
function gregorianToJalali(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) + gd + gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return { jy, jm, jd };
}
function jalaliToGregorian(jy, jm, jd) {
  jy += 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor((jy % 33 + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal_a = [0, 31, gy % 4 === 0 && gy % 100 !== 0 || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) {
    gd -= sal_a[gm];
  }
  return { gy, gm, gd };
}
function formatJalaliParts(jy, jm, jd) {
  const mm = String(jm).padStart(2, "0");
  const dd = String(jd).padStart(2, "0");
  return `${jy}/${mm}/${dd}`;
}
function dateToJalali(date) {
  const { jy, jm, jd } = gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return formatJalaliParts(jy, jm, jd);
}
function getTodayJalali() {
  return dateToJalali(/* @__PURE__ */ new Date());
}
function addDaysJalali(jalaliDate, deltaDays) {
  const cleaned = toEnglishDigits(jalaliDate).trim();
  const [jy, jm, jd] = cleaned.split("/").map(Number);
  if (!jy || !jm || !jd) return getTodayJalali();
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  const d = new Date(gy, gm - 1, gd);
  d.setDate(d.getDate() + deltaDays);
  return dateToJalali(d);
}

// src/server/db/seed.ts
function seedInitialData(db) {
  const existingAccounts = db.prepare("SELECT COUNT(*) as cnt FROM accounts").get();
  if (existingAccounts.cnt > 0) {
    return;
  }
  const today = getTodayJalali();
  const jy = Number(toEnglishDigits(today).split("/")[0]) || 1405;
  db.prepare(`
    INSERT INTO fiscal_years (id, title, start_date_jalali, end_date_jalali, is_closed, is_active)
    VALUES (1, ?, ?, ?, 0, 1)
  `).run(`\u0633\u0627\u0644 \u0645\u0627\u0644\u06CC ${jy}`, `${jy}/01/01`, `${jy}/12/29`);
  db.prepare(`
    INSERT INTO store_settings (id, store_name, economic_code, national_id, phone, address, currency_unit, tax_rate, negative_stock_allowed, auto_lock_minutes, active_fiscal_year_id)
    VALUES (1, '\u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0648 \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0646\u06AF\u06CC\u0646 \u067E\u0627\u0631\u0633', '\u06F4\u06F1\u06F1\u06F1\u06F2\u06F2\u06F3\u06F3\u06F4\u06F4\u06F5\u06F5', '\u06F1\u06F0\u06F1\u06F0\u06F9\u06F9\u06F8\u06F8\u06F7\u06F7\u06F6', '\u06F0\u06F2\u06F1-\u06F8\u06F8\u06F7\u06F7\u06F6\u06F6\u06F5\u06F5', '\u062A\u0647\u0631\u0627\u0646\u060C \u062E\u06CC\u0627\u0628\u0627\u0646 \u0648\u0644\u06CC\u0639\u0635\u0631\u060C \u067E\u0644\u0627\u06A9 \u06F4\u06F1\u06F2', '\u062A\u0648\u0645\u0627\u0646', 10, 0, 15, 1)
  `).run();
  const accountsData = [
    ["1", "", 1, "\u062F\u0627\u0631\u0627\u06CC\u06CC\u200C\u0647\u0627", "ASSET", 1],
    ["11", "1", 2, "\u062F\u0627\u0631\u0627\u06CC\u06CC\u200C\u0647\u0627\u06CC \u062C\u0627\u0631\u06CC", "ASSET", 1],
    ["1101", "11", 3, "\u0635\u0646\u062F\u0648\u0642 \u0648 \u062A\u0646\u062E\u0648\u0627\u0647", "ASSET", 1],
    ["1102", "11", 3, "\u0645\u0648\u062C\u0648\u062F\u06CC \u0628\u0627\u0646\u06A9\u200C\u0647\u0627", "ASSET", 1],
    ["1103", "11", 3, "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A\u0646\u06CC (\u0628\u062F\u0647\u06A9\u0627\u0631\u0627\u0646 \u062A\u062C\u0627\u0631\u06CC)", "ASSET", 1],
    ["1104", "11", 3, "\u0627\u0633\u0646\u0627\u062F \u062F\u0631\u06CC\u0627\u0641\u062A\u0646\u06CC (\u0686\u06A9\u200C\u0647\u0627\u06CC \u0646\u0632\u062F \u0635\u0646\u062F\u0648\u0642)", "ASSET", 1],
    ["1105", "11", 3, "\u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627 \u062F\u0631 \u0627\u0646\u0628\u0627\u0631", "ASSET", 1],
    ["2", "", 1, "\u0628\u062F\u0647\u06CC\u200C\u0647\u0627", "LIABILITY", 1],
    ["21", "2", 2, "\u0628\u062F\u0647\u06CC\u200C\u0647\u0627\u06CC \u062C\u0627\u0631\u06CC", "LIABILITY", 1],
    ["2101", "21", 3, "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u067E\u0631\u062F\u0627\u062E\u062A\u0646\u06CC (\u062A\u0623\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u06AF\u0627\u0646)", "LIABILITY", 1],
    ["2102", "21", 3, "\u0627\u0633\u0646\u0627\u062F \u067E\u0631\u062F\u0627\u062E\u062A\u0646\u06CC (\u0686\u06A9\u200C\u0647\u0627\u06CC \u0635\u0627\u062F\u0631\u0647)", "LIABILITY", 1],
    ["2103", "21", 3, "\u0645\u0627\u0644\u06CC\u0627\u062A \u0628\u0631 \u0627\u0631\u0632\u0634 \u0627\u0641\u0632\u0648\u062F\u0647 \u067E\u0631\u062F\u0627\u062E\u062A\u0646\u06CC", "LIABILITY", 1],
    ["3", "", 1, "\u062D\u0642\u0648\u0642 \u0635\u0627\u062D\u0628\u0627\u0646 \u0633\u0631\u0645\u0627\u06CC\u0647", "EQUITY", 1],
    ["31", "3", 2, "\u0633\u0631\u0645\u0627\u06CC\u0647 \u0648 \u0627\u0646\u062F\u0648\u062E\u062A\u0647", "EQUITY", 1],
    ["3101", "31", 3, "\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647", "EQUITY", 1],
    ["3102", "31", 3, "\u0633\u0648\u062F \u0648 \u0632\u06CC\u0627\u0646 \u0627\u0646\u0628\u0627\u0634\u062A\u0647", "EQUITY", 1],
    ["4", "", 1, "\u062F\u0631\u0622\u0645\u062F\u0647\u0627", "REVENUE", 1],
    ["41", "4", 2, "\u062F\u0631\u0622\u0645\u062F \u0639\u0645\u0644\u06CC\u0627\u062A \u0627\u0635\u0644\u06CC", "REVENUE", 1],
    ["4101", "41", 3, "\u0641\u0631\u0648\u0634 \u06A9\u0627\u0644\u0627", "REVENUE", 1],
    ["4102", "41", 3, "\u0628\u0631\u06AF\u0634\u062A \u0627\u0632 \u0641\u0631\u0648\u0634 \u0648 \u062A\u062E\u0641\u06CC\u0641\u0627\u062A", "REVENUE", 1],
    ["4103", "41", 3, "\u062F\u0631\u0622\u0645\u062F \u062D\u0645\u0644 \u0648 \u062E\u062F\u0645\u0627\u062A \u062C\u0627\u0646\u0628\u06CC", "REVENUE", 1],
    ["5", "", 1, "\u0628\u0647\u0627\u06CC \u062A\u0645\u0627\u0645\u200C\u0634\u062F\u0647 \u0648 \u0647\u0632\u06CC\u0646\u0647\u200C\u0647\u0627", "COGS", 1],
    ["51", "5", 2, "\u0628\u0647\u0627\u06CC \u062A\u0645\u0627\u0645\u200C\u0634\u062F\u0647 \u06A9\u0627\u0644\u0627\u06CC \u0641\u0631\u0648\u0634\u200C\u0631\u0641\u062A\u0647", "COGS", 1],
    ["5101", "51", 3, "\u0628\u0647\u0627\u06CC \u062A\u0645\u0627\u0645\u200C\u0634\u062F\u0647 \u06A9\u0627\u0644\u0627\u06CC \u0641\u0631\u0648\u0634\u200C\u0631\u0641\u062A\u0647", "COGS", 1],
    ["52", "5", 2, "\u0647\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u0639\u0645\u0644\u06CC\u0627\u062A\u06CC \u0648 \u0639\u0645\u0648\u0645\u06CC", "EXPENSE", 1],
    ["5201", "52", 3, "\u0647\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u062D\u0645\u0644 \u0648 \u0628\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u062E\u0631\u06CC\u062F", "EXPENSE", 1],
    ["5202", "52", 3, "\u0647\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u062C\u0627\u0631\u06CC \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 (\u0627\u062C\u0627\u0631\u0647\u060C \u062D\u0642\u0648\u0642\u060C \u0642\u0628\u0648\u0636)", "EXPENSE", 1]
  ];
  const insertAccount = db.prepare(`
    INSERT INTO accounts (code, parent_code, level, name, account_type, is_system)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const acc of accountsData) {
    insertAccount.run(...acc);
  }
  db.prepare(`INSERT INTO warehouses (id, code, name, address, is_default) VALUES (1, 'WH-01', '\u0627\u0646\u0628\u0627\u0631 \u0645\u0631\u06A9\u0632\u06CC \u0641\u0631\u0648\u0634\u06AF\u0627\u0647', '\u0637\u0628\u0642\u0647 \u0647\u0645\u06A9\u0641 - \u0642\u0641\u0633\u0647 \u0627\u0635\u0644\u06CC', 1)`).run();
  db.prepare(`INSERT INTO warehouses (id, code, name, address, is_default) VALUES (2, 'WH-02', '\u0627\u0646\u0628\u0627\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 (\u062A\u0648\u0632\u06CC\u0639)', '\u0633\u0648\u0644\u0647 \u0634\u0645\u0627\u0631\u0647 \u06F2', 0)`).run();
  const categories = ["\u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644", "\u0644\u0648\u0627\u0632\u0645 \u062C\u0627\u0646\u0628\u06CC", "\u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0627\u062F\u0627\u0631\u06CC \u0648 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u06CC", "\u06A9\u0627\u0644\u0627\u06CC \u0645\u0635\u0631\u0641\u06CC"];
  for (const c of categories) {
    db.prepare(`INSERT INTO categories (name) VALUES (?)`).run(c);
  }
  const units = [
    ["\u0639\u062F\u062F", "\u0639\u062F\u062F"],
    ["\u0628\u0633\u062A\u0647", "\u0628\u0633\u062A\u0647"],
    ["\u06A9\u0627\u0631\u062A\u0646", "\u06A9\u0627\u0631\u062A\u0646"],
    ["\u06A9\u06CC\u0644\u0648\u06AF\u0631\u0645", "\u06A9\u06CC\u0644\u0648"],
    ["\u0645\u062A\u0631", "\u0645\u062A\u0631"]
  ];
  for (const [name, symbol] of units) {
    db.prepare(`INSERT INTO units (name, symbol) VALUES (?, ?)`).run(name, symbol);
  }
  db.prepare(`INSERT INTO cashboxes (id, name, initial_balance, current_balance) VALUES (1, '\u0635\u0646\u062F\u0648\u0642 \u0627\u0635\u0644\u06CC \u0641\u0631\u0648\u0634', 25000000, 25000000)`).run();
  db.prepare(`INSERT INTO bank_accounts (id, bank_name, account_number, card_number, iban, initial_balance, current_balance) VALUES (1, '\u0628\u0627\u0646\u06A9 \u0645\u0644\u062A - \u062D\u0633\u0627\u0628 \u062C\u0627\u0631\u06CC', '4455889912', '6104-3378-1122-4455', 'IR120120000000004455889912', 145000000, 145000000)`).run();
  db.prepare(`INSERT INTO bank_accounts (id, bank_name, account_number, card_number, iban, initial_balance, current_balance) VALUES (2, '\u0628\u0627\u0646\u06A9 \u0633\u0627\u0645\u0627\u0646 - \u0645\u062A\u0635\u0644 \u0628\u0647 \u06A9\u0627\u0631\u062A\u200C\u062E\u0648\u0627\u0646', '8812003341', '6219-8610-5544-9900', 'IR450560000000008812003341', 62000000, 62000000)`).run();
  const parties = [
    ["CUSTOMER", "C-100", "\u0645\u0634\u062A\u0631\u06CC \u0646\u0642\u062F\u06CC / \u0639\u0628\u0648\u0631\u06CC", "", "\u062A\u0647\u0631\u0627\u0646", "", "", 0, "\u062D\u0633\u0627\u0628 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u0641\u0631\u0648\u0634 \u0646\u0642\u062F\u06CC"],
    ["CUSTOMER", "C-101", "\u0634\u0631\u06A9\u062A \u0641\u0646\u0627\u0648\u0631\u06CC \u0622\u0631\u06CC\u0627\u06AF\u0633\u062A\u0631", "09123456789", "\u062A\u0647\u0631\u0627\u0646\u060C \u0633\u0639\u0627\u062F\u062A\u200C\u0622\u0628\u0627\u062F\u060C \u0628\u0644\u0648\u0627\u0631 \u062F\u0631\u06CC\u0627", "0078899112", "411334455667", 2e8, "\u0645\u0634\u062A\u0631\u06CC \u0648\u06CC\u0698\u0647 \u0647\u0645\u06A9\u0627\u0631"],
    ["CUSTOMER", "C-102", "\u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0632\u0646\u062C\u06CC\u0631\u0647\u200C\u0627\u06CC \u0633\u067E\u0647\u0631", "09127778899", "\u06A9\u0631\u062C\u060C \u0628\u0644\u0648\u0627\u0631 \u0645\u0637\u0647\u0631\u06CC", "0321122334", "", 12e7, "\u062A\u0633\u0648\u06CC\u0647 \u0645\u0627\u0647\u0627\u0646\u0647"],
    ["CUSTOMER", "C-103", "\u0645\u0647\u0646\u062F\u0633 \u0631\u0636\u0627 \u0645\u062D\u0645\u062F\u06CC", "09195554433", "\u062A\u0647\u0631\u0627\u0646\u060C \u067E\u0648\u0646\u06A9", "0065544332", "", 4e7, ""],
    ["SUPPLIER", "S-201", "\u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0642\u0637\u0639\u0627\u062A \u0631\u0627\u06CC\u0627\u0646", "02166778899", "\u062A\u0647\u0631\u0627\u0646\u060C \u067E\u0627\u0633\u0627\u0698 \u0631\u0636\u0627\u060C \u0637\u0628\u0642\u0647 \u06F3", "", "411998877665", 5e8, "\u062A\u0623\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647 \u0627\u0635\u0644\u06CC \u0628\u0627\u0631\u06A9\u062F\u062E\u0648\u0627\u0646 \u0648 \u062A\u062C\u0647\u06CC\u0632\u0627\u062A"],
    ["SUPPLIER", "S-202", "\u062A\u0648\u0644\u06CC\u062F\u06CC \u0648 \u067E\u062E\u0634 \u06A9\u0627\u063A\u0630 \u067E\u0627\u0631\u0633", "02155443322", "\u062C\u0627\u062F\u0647 \u0645\u062E\u0635\u0648\u0635\u060C \u06A9\u06CC\u0644\u0648\u0645\u062A\u0631 \u06F1\u06F2", "", "14008877665", 3e8, "\u0631\u0648\u0644 \u062D\u0631\u0627\u0631\u062A\u06CC \u0648 \u0645\u0644\u0632\u0648\u0645\u0627\u062A"]
  ];
  const insertParty = db.prepare(`
    INSERT INTO parties (party_type, code, full_name, phone, address, national_id, economic_code, credit_limit, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const p of parties) {
    insertParty.run(...p);
  }
  const products = [
    ["1001", "6260010010011", "\u0628\u0627\u0631\u06A9\u062F\u062E\u0648\u0627\u0646 \u0644\u06CC\u0632\u0631\u06CC \u0647\u0627\u0646\u06CC\u200C\u0648\u0644 \u0645\u062F\u0644 \u06F1\u06F2\u06F5\u06F0", 3, 1, 24e5, 315e4, 295e4, 285e4, 4, 1, 0, 18],
    ["1002", "6260010010028", "\u0641\u06CC\u0634\u200C\u067E\u0631\u06CC\u0646\u062A\u0631 \u062D\u0631\u0627\u0631\u062A\u06CC \u0627\u067E\u0633\u0648\u0646 \u06F8\u06F0 \u0645\u06CC\u0644\u06CC\u200C\u0645\u062A\u0631\u06CC", 3, 1, 68e5, 84e5, 795e4, 77e5, 3, 1, 0, 11],
    ["1003", "6260010010035", "\u0631\u0648\u0644 \u06A9\u0627\u063A\u0630 \u062D\u0631\u0627\u0631\u062A\u06CC \u06F8\u06F0\xD7\u06F8\u06F0 (\u0628\u0633\u062A\u0647 \u06F1\u06F0 \u0639\u062F\u062F\u06CC)", 4, 2, 39e4, 52e4, 48e4, 46e4, 15, 0, 0, 46],
    ["1004", "6260010010042", "\u06A9\u0634\u0648\u06CC \u067E\u0648\u0644 \u0641\u0644\u0632\u06CC \u06F5 \u062E\u0627\u0646\u0647 \u0628\u0631\u0642\u06CC", 3, 1, 31e5, 395e4, 37e5, 36e5, 3, 0, 0, 9],
    ["1005", "6260010010059", "\u062A\u0631\u0627\u0632\u0648\u06CC \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647\u06CC \u06F3\u06F0 \u06A9\u06CC\u0644\u0648\u06CC\u06CC \u067E\u0646\u062F", 3, 1, 95e5, 118e5, 112e5, 109e5, 2, 1, 0, 5],
    ["1006", "6260010010066", "\u06A9\u06CC\u0628\u0648\u0631\u062F \u0645\u06A9\u0627\u0646\u06CC\u06A9\u06CC \u0627\u062F\u0627\u0631\u06CC \u0644\u0627\u062C\u06CC\u062A\u06A9 K120", 2, 1, 68e4, 92e4, 86e4, 83e4, 8, 0, 0, 24],
    ["1007", "6260010010073", "\u0645\u0627\u0648\u0633 \u0628\u06CC\u200C\u0633\u06CC\u0645 \u0627\u0631\u06AF\u0648\u0646\u0648\u0645\u06CC\u06A9 \u0631\u06CC\u067E\u0648", 2, 1, 49e4, 69e4, 64e4, 61e4, 10, 0, 0, 3],
    ["1008", "6260010010080", "\u06A9\u0627\u0628\u0644 \u0634\u0628\u06A9\u0647 Cat6 \u0644\u06AF\u0631\u0627\u0646\u062F (\u0645\u062A\u0631\u06CC)", 2, 5, 28e3, 42e3, 38e3, 35e3, 50, 0, 0, 220],
    ["1009", "6260010010097", "\u0645\u0648\u062F\u0645 \u0631\u0648\u062A\u0631 \u0628\u06CC\u200C\u0633\u06CC\u0645 \u062A\u06CC\u200C\u067E\u06CC\u200C\u0644\u06CC\u0646\u06A9 Archer", 1, 1, 215e4, 275e4, 26e5, 25e5, 5, 1, 0, 2],
    ["1010", "6260010010103", "\u0628\u0627\u062A\u0631\u06CC \u0642\u0644\u0645\u06CC \u0622\u0644\u06A9\u0627\u0644\u0627\u06CC\u0646 \u06A9\u0645\u0644\u06CC\u0648\u0646 (\u06A9\u0627\u0631\u062A\u0646 \u06F2\u06F4 \u0639\u062F\u062F\u06CC)", 4, 3, 62e4, 82e4, 77e4, 74e4, 6, 0, 1, 14]
  ];
  const insertProd = db.prepare(`
    INSERT INTO products (code, barcode, name, category_id, unit_id, buy_price, sell_price, wholesale_price, vip_price, min_stock, has_serial, has_expiry)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertStock = db.prepare(`
    INSERT INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, ?)
  `);
  const insertMove = db.prepare(`
    INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date)
    VALUES (?, 1, 'INITIAL', ?, ?, 'OPENING', '\u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0648\u0644\u06CC\u0647 \u0627\u0641\u062A\u062A\u0627\u062D\u06CC\u0647', ?)
  `);
  let totalInventoryValue = 0;
  for (const p of products) {
    const [code, barcode, name, catId, unitId, buy, sell, wholesale, vip, minStock, hasSerial, hasExpiry, initQty] = p;
    const res = insertProd.run(code, barcode, name, catId, unitId, buy, sell, wholesale, vip, minStock, hasSerial, hasExpiry);
    const prodId = Number(res.lastInsertRowid);
    insertStock.run(prodId, 1, initQty);
    insertStock.run(prodId, 2, initQty > 10 ? 4 : 0);
    insertMove.run(prodId, initQty, buy, addDaysJalali(today, -14));
    totalInventoryValue += buy * (initQty + (initQty > 10 ? 4 : 0));
  }
  const accCash = db.prepare("SELECT id FROM accounts WHERE code='1101'").get().id;
  const accBank = db.prepare("SELECT id FROM accounts WHERE code='1102'").get().id;
  const accInv = db.prepare("SELECT id FROM accounts WHERE code='1105'").get().id;
  const accCapital = db.prepare("SELECT id FROM accounts WHERE code='3101'").get().id;
  const openingTotal = 25e6 + 145e6 + 62e6 + totalInventoryValue;
  const entryRes = db.prepare(`
    INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, description, status)
    VALUES (1, ?, 1, 'OPENING', 'OPENING', '\u0633\u0646\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u06CC\u0647 \u0633\u0627\u0644 \u0645\u0627\u0644\u06CC \u2014 \u0645\u0648\u062C\u0648\u062F\u06CC \u0646\u0642\u062F\u060C \u0628\u0627\u0646\u06A9 \u0648 \u0627\u0646\u0628\u0627\u0631', 'POSTED')
  `).run(addDaysJalali(today, -14));
  const openEntryId = Number(entryRes.lastInsertRowid);
  const insertJLine = db.prepare(`INSERT INTO journal_lines (entry_id, account_id, party_id, debit, credit, description) VALUES (?, ?, NULL, ?, ?, ?)`);
  insertJLine.run(openEntryId, accCash, 25e6, 0, "\u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0648\u0644\u06CC\u0647 \u0635\u0646\u062F\u0648\u0642");
  insertJLine.run(openEntryId, accBank, 207e6, 0, "\u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0648\u0644\u06CC\u0647 \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0628\u0627\u0646\u06A9\u06CC");
  insertJLine.run(openEntryId, accInv, totalInventoryValue, 0, "\u0627\u0631\u0632\u0634 \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0648\u0644\u06CC\u0647 \u0627\u0646\u0628\u0627\u0631");
  insertJLine.run(openEntryId, accCapital, 0, openingTotal, "\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647");
  const accAr = db.prepare("SELECT id FROM accounts WHERE code='1103'").get().id;
  const accAp = db.prepare("SELECT id FROM accounts WHERE code='2101'").get().id;
  const accVat = db.prepare("SELECT id FROM accounts WHERE code='2103'").get().id;
  const accSales = db.prepare("SELECT id FROM accounts WHERE code='4101'").get().id;
  const accCogs = db.prepare("SELECT id FROM accounts WHERE code='5101'").get().id;
  const sampleSales = [
    { daysAgo: 6, invNo: "F-1001", partyId: 2, prodId: 2, qty: 2, price: 84e5, buy: 68e5, cash: 5e6, pos: 1e7, credit: 348e4 },
    { daysAgo: 4, invNo: "F-1002", partyId: 1, prodId: 1, qty: 3, price: 315e4, buy: 24e5, cash: 3395e3, pos: 7e6, credit: 0 },
    { daysAgo: 2, invNo: "F-1003", partyId: 3, prodId: 5, qty: 1, price: 118e5, buy: 95e5, cash: 0, pos: 6e6, credit: 698e4 },
    { daysAgo: 1, invNo: "F-1004", partyId: 1, prodId: 3, qty: 12, price: 52e4, buy: 39e4, cash: 6864e3, pos: 0, credit: 0 },
    { daysAgo: 0, invNo: "F-1005", partyId: 4, prodId: 4, qty: 2, price: 395e4, buy: 31e5, cash: 269e4, pos: 6e6, credit: 0 }
  ];
  let entryNo = 2;
  for (const s of sampleSales) {
    const sDate = addDaysJalali(today, -s.daysAgo);
    const subtotal = s.qty * s.price;
    const tax = Math.round(subtotal * 0.1);
    const total = subtotal + tax;
    const invRes = db.prepare(`
      INSERT INTO invoices (invoice_no, invoice_type, is_official, party_id, warehouse_id, jalali_date, subtotal, discount_percent, discount_amount, tax_amount, shipping_cost, extra_costs, total_amount, paid_cash, paid_pos, paid_bank, credit_amount, cashbox_id, bank_account_id, status, note)
      VALUES (?, 'SALE', 1, ?, 1, ?, ?, 0, 0, ?, 0, 0, ?, ?, ?, 0, ?, 1, 2, 'CONFIRMED', '\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634 \u0646\u0645\u0648\u0646\u0647')
    `).run(s.invNo, s.partyId, sDate, subtotal, tax, total, s.cash, s.pos, s.credit);
    const invId = Number(invRes.lastInsertRowid);
    db.prepare(`
      INSERT INTO invoice_items (invoice_id, product_id, qty, unit_price, discount_amount, tax_amount, total_price, cost_price_at_sale)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?)
    `).run(invId, s.prodId, s.qty, s.price, tax, total, s.buy);
    db.prepare(`UPDATE product_stocks SET quantity = quantity - ? WHERE product_id = ? AND warehouse_id = 1`).run(s.qty, s.prodId);
    db.prepare(`
      INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, ref_id, note, jalali_date)
      VALUES (?, 1, 'SALE', ?, ?, 'INVOICE', ?, ?, ?)
    `).run(s.prodId, -s.qty, s.buy, invId, `\u0641\u0631\u0648\u0634 \u0637\u0628\u0642 \u0641\u0627\u06A9\u062A\u0648\u0631 ${s.invNo}`, sDate);
    if (s.cash > 0) {
      db.prepare(`UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = 1`).run(s.cash);
      db.prepare(`
        INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, invoice_id, amount, payment_method, jalali_date, description)
        VALUES ('RECEIPT', 'CASHBOX', 1, ?, ?, ?, 'CASH', ?, ?)
      `).run(s.partyId, invId, s.cash, sDate, `\u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0642\u062F\u06CC \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${s.invNo}`);
    }
    if (s.pos > 0) {
      db.prepare(`UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = 2`).run(s.pos);
      db.prepare(`
        INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, invoice_id, amount, payment_method, jalali_date, description)
        VALUES ('RECEIPT', 'BANK', 2, ?, ?, ?, 'POS', ?, ?)
      `).run(s.partyId, invId, s.pos, sDate, `\u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0627\u0631\u062A\u200C\u062E\u0648\u0627\u0646 \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${s.invNo}`);
    }
    const jRes = db.prepare(`
      INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, ref_id, description, status)
      VALUES (?, ?, 1, 'AUTO_SALE', 'INVOICE', ?, ?, 'POSTED')
    `).run(entryNo++, sDate, invId, `\u0633\u0646\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0641\u0631\u0648\u0634 \u0641\u0627\u06A9\u062A\u0648\u0631 ${s.invNo}`);
    const jId = Number(jRes.lastInsertRowid);
    const jLine = db.prepare(`INSERT INTO journal_lines (entry_id, account_id, party_id, debit, credit, description) VALUES (?, ?, ?, ?, ?, ?)`);
    if (s.cash > 0) jLine.run(jId, accCash, null, s.cash, 0, `\u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0642\u062F\u06CC ${s.invNo}`);
    if (s.pos > 0) jLine.run(jId, accBank, null, s.pos, 0, `\u0648\u0627\u0631\u06CC\u0632 \u06A9\u0627\u0631\u062A\u200C\u062E\u0648\u0627\u0646 ${s.invNo}`);
    if (s.credit > 0) jLine.run(jId, accAr, s.partyId, s.credit, 0, `\u0645\u0627\u0646\u062F\u0647 \u0646\u0633\u06CC\u0647 ${s.invNo}`);
    jLine.run(jId, accSales, null, 0, subtotal, `\u062F\u0631\u0622\u0645\u062F \u0641\u0631\u0648\u0634 ${s.invNo}`);
    if (tax > 0) jLine.run(jId, accVat, null, 0, tax, `\u0645\u0627\u0644\u06CC\u0627\u062A \u0641\u0631\u0648\u0634 ${s.invNo}`);
    const cogs = s.qty * s.buy;
    jLine.run(jId, accCogs, null, cogs, 0, `\u0628\u0647\u0627\u06CC \u062A\u0645\u0627\u0645\u200C\u0634\u062F\u0647 ${s.invNo}`);
    jLine.run(jId, accInv, null, 0, cogs, `\u062E\u0631\u0648\u062C \u06A9\u0627\u0644\u0627 \u0627\u0632 \u0627\u0646\u0628\u0627\u0631 ${s.invNo}`);
  }
  const pDate = addDaysJalali(today, -3);
  const pSub = 156e5;
  const pTax = 156e4;
  const pTotal = pSub + pTax;
  const pInvRes = db.prepare(`
    INSERT INTO invoices (invoice_no, invoice_type, is_official, party_id, warehouse_id, jalali_date, subtotal, tax_amount, total_amount, paid_bank, credit_amount, bank_account_id, status, note)
    VALUES ('P-2001', 'PURCHASE', 1, 5, 1, ?, ?, ?, ?, 7160000, 10000000, 1, 'CONFIRMED', '\u062E\u0631\u06CC\u062F \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0628\u0627\u0631\u06A9\u062F\u062E\u0648\u0627\u0646')
  `).run(pDate, pSub, pTax, pTotal);
  const pInvId = Number(pInvRes.lastInsertRowid);
  db.prepare(`
    INSERT INTO invoice_items (invoice_id, product_id, qty, unit_price, tax_amount, total_price, cost_price_at_sale)
    VALUES (?, 3, 40, 390000, ?, ?, 390000)
  `).run(pInvId, pTax, pTotal);
  db.prepare(`UPDATE product_stocks SET quantity = quantity + 40 WHERE product_id = 3 AND warehouse_id = 1`).run();
  db.prepare(`UPDATE bank_accounts SET current_balance = current_balance - 7160000 WHERE id = 1`).run();
  db.prepare(`
    INSERT INTO treasury_transactions (tx_type, source_type, source_id, party_id, invoice_id, amount, payment_method, jalali_date, description)
    VALUES ('PAYMENT', 'BANK', 1, 5, ?, 7160000, 'TRANSFER', ?, '\u067E\u0631\u062F\u0627\u062E\u062A \u067E\u06CC\u0634\u200C\u067E\u0631\u062F\u0627\u062E\u062A \u062E\u0631\u06CC\u062F P-2001')
  `).run(pInvId, pDate);
  const pJRes = db.prepare(`
    INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, ref_id, description, status)
    VALUES (?, ?, 1, 'AUTO_PURCHASE', 'INVOICE', ?, '\u0633\u0646\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u062E\u0631\u06CC\u062F \u0641\u0627\u06A9\u062A\u0648\u0631 P-2001', 'POSTED')
  `).run(entryNo++, pDate, pInvId);
  const pJId = Number(pJRes.lastInsertRowid);
  const pLine = db.prepare(`INSERT INTO journal_lines (entry_id, account_id, party_id, debit, credit, description) VALUES (?, ?, ?, ?, ?, ?)`);
  pLine.run(pJId, accInv, null, pTotal, 0, "\u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0627\u0646\u0628\u0627\u0631 P-2001");
  pLine.run(pJId, accBank, null, 0, 716e4, "\u067E\u0631\u062F\u0627\u062E\u062A \u0628\u0627\u0646\u06A9\u06CC \u062E\u0631\u06CC\u062F P-2001");
  pLine.run(pJId, accAp, 5, 0, 1e7, "\u0628\u062F\u0647\u06CC \u0646\u0633\u06CC\u0647 \u0628\u0647 \u062A\u0623\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647 P-2001");
  db.prepare(`
    INSERT INTO cheques (cheque_type, cheque_no, sayadi_id, bank_name, branch, amount, issue_date_jalali, due_date_jalali, party_id, status, bank_account_id, note)
    VALUES ('RECEIVABLE', '458912', '1234567890123456', '\u0628\u0627\u0646\u06A9 \u0645\u0644\u062A', '\u0634\u0639\u0628\u0647 \u0648\u0646\u06A9', 3480000, ?, ?, 2, 'PENDING', 1, '\u0686\u06A9 \u0628\u0627\u0628\u062A \u0645\u0627\u0646\u062F\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 F-1001')
  `).run(addDaysJalali(today, -6), addDaysJalali(today, 2));
  db.prepare(`
    INSERT INTO cheques (cheque_type, cheque_no, sayadi_id, bank_name, branch, amount, issue_date_jalali, due_date_jalali, party_id, status, bank_account_id, note)
    VALUES ('PAYABLE', '991024', '6543210987654321', '\u0628\u0627\u0646\u06A9 \u0645\u0644\u062A', '\u0634\u0639\u0628\u0647 \u0645\u0631\u06A9\u0632\u06CC', 10000000, ?, ?, 5, 'PENDING', 1, '\u0686\u06A9 \u062A\u0636\u0645\u06CC\u0646 \u062E\u0631\u06CC\u062F P-2001')
  `).run(pDate, addDaysJalali(today, 15));
}

// src/server/auth.ts
import crypto from "node:crypto";
var EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
function getSessionSecret() {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16 ? process.env.SESSION_SECRET : EPHEMERAL_SECRET;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, stored) {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
function signSessionToken(user) {
  const payload = {
    ...user,
    exp: Date.now() + 1e3 * 60 * 60 * 24
    // 24h
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifySessionToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "\u0644\u0637\u0641\u0627\u064B \u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u062E\u0648\u062F \u0634\u0648\u06CC\u062F." });
    return;
  }
  const token = header.slice(7).trim();
  const user = verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0634\u0645\u0627 \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F." });
    return;
  }
  req.user = user;
  next();
}
function requireRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      res.status(401).json({ error: "\u062F\u0633\u062A\u0631\u0633\u06CC \u063A\u06CC\u0631\u0645\u062C\u0627\u0632" });
      return;
    }
    if (req.user.role === "ADMIN" || allowedRoles.includes(req.user.role)) {
      next();
      return;
    }
    res.status(403).json({ error: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0627\u0646\u062C\u0627\u0645 \u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
  };
}
function logActivity(user, action, entityType, entityId, details) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO activity_logs (user_id, username, action, entity_type, entity_id, details, jalali_date)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(user?.id ?? null, user?.username ?? "system", action, entityType, entityId, details, getTodayJalali());
  } catch {
  }
}

// src/server/routes/inventory.ts
import { Router } from "express";
var inventoryRouter = Router();
inventoryRouter.get("/products", (req, res) => {
  const db = getDb();
  const q = String(req.query.q || "").trim();
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
  const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;
  const lowStockOnly = req.query.lowStockOnly === "1";
  let sql = `
    SELECT
      p.*,
      c.name as category_name,
      u.name as unit_name,
      COALESCE((
        SELECT SUM(ps.quantity) FROM product_stocks ps
        WHERE ps.product_id = p.id ${warehouseId ? "AND ps.warehouse_id = ?" : ""}
      ), 0) as total_stock
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN units u ON u.id = p.unit_id
    WHERE p.is_active = 1
  `;
  const params = [];
  if (warehouseId) params.push(warehouseId);
  if (q) {
    sql += ` AND (p.name LIKE ? OR p.code LIKE ? OR p.barcode LIKE ?)`;
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (categoryId) {
    sql += ` AND p.category_id = ?`;
    params.push(categoryId);
  }
  sql += ` ORDER BY p.id DESC`;
  let rows = db.prepare(sql).all(...params);
  if (lowStockOnly) {
    rows = rows.filter((r) => Number(r.total_stock) <= Number(r.min_stock));
  }
  const stockRows = db.prepare(`
      SELECT ps.product_id, ps.warehouse_id, w.name as warehouse_name, ps.quantity
      FROM product_stocks ps
      JOIN warehouses w ON w.id = ps.warehouse_id
    `).all();
  const stockMap = /* @__PURE__ */ new Map();
  for (const sr of stockRows) {
    const arr = stockMap.get(sr.product_id) ?? [];
    arr.push(sr);
    stockMap.set(sr.product_id, arr);
  }
  const enriched = rows.map((r) => ({
    ...r,
    warehouse_stocks: stockMap.get(Number(r.id)) ?? []
  }));
  res.json(enriched);
});
inventoryRouter.get("/products/lookup", (req, res) => {
  const db = getDb();
  const q = String(req.query.q || "").trim();
  const warehouseId = Number(req.query.warehouseId || 1);
  if (!q) {
    res.json([]);
    return;
  }
  const exact = db.prepare(`
      SELECT p.*, c.name as category_name, u.name as unit_name,
        COALESCE((SELECT quantity FROM product_stocks WHERE product_id = p.id AND warehouse_id = ?), 0) as stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.is_active = 1 AND (p.barcode = ? OR p.code = ?)
      LIMIT 1
    `).get(warehouseId, q, q);
  if (exact) {
    res.json([exact]);
    return;
  }
  const matches = db.prepare(`
      SELECT p.*, c.name as category_name, u.name as unit_name,
        COALESCE((SELECT quantity FROM product_stocks WHERE product_id = p.id AND warehouse_id = ?), 0) as stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.is_active = 1 AND (p.name LIKE ? OR p.code LIKE ? OR p.barcode LIKE ?)
      ORDER BY p.name ASC
      LIMIT 20
    `).all(warehouseId, `%${q}%`, `%${q}%`, `%${q}%`);
  res.json(matches);
});
inventoryRouter.post("/products", requireRole(["ADMIN", "WAREHOUSE", "ACCOUNTANT"]), (req, res) => {
  try {
    const body = req.body;
    const name = String(body.name || "").trim();
    const code = String(body.code || "").trim();
    if (!name || !code) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0644\u0627 \u0648 \u06A9\u062F \u06A9\u0627\u0644\u0627 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const createdId = withTransaction((db) => {
      const dupCode = db.prepare("SELECT id FROM products WHERE code = ?").get(code);
      if (dupCode) {
        throw new Error("\u06A9\u062F \u06A9\u0627\u0644\u0627 \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A.");
      }
      const barcode = String(body.barcode || "").trim() || `626${code.padStart(10, "0")}`;
      const resInsert = db.prepare(`
          INSERT INTO products (code, barcode, name, category_id, unit_id, buy_price, sell_price, wholesale_price, vip_price, min_stock, has_serial, has_expiry, image_url)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
        code,
        barcode,
        name,
        body.category_id ? Number(body.category_id) : 1,
        body.unit_id ? Number(body.unit_id) : 1,
        Number(body.buy_price || 0),
        Number(body.sell_price || 0),
        Number(body.wholesale_price || 0),
        Number(body.vip_price || 0),
        Number(body.min_stock || 0),
        body.has_serial ? 1 : 0,
        body.has_expiry ? 1 : 0,
        String(body.image_url || "")
      );
      const productId = Number(resInsert.lastInsertRowid);
      const warehouseId = Number(body.warehouse_id || 1);
      const initialStock = Number(body.initial_stock || 0);
      const warehouses = db.prepare("SELECT id FROM warehouses WHERE is_active = 1").all();
      const insStock = db.prepare("INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, ?)");
      for (const w of warehouses) {
        insStock.run(productId, w.id, w.id === warehouseId ? initialStock : 0);
      }
      if (initialStock > 0) {
        db.prepare(`
          INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date, user_id)
          VALUES (?, ?, 'INITIAL', ?, ?, 'PRODUCT_CREATE', '\u062B\u0628\u062A \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0648\u0644\u06CC\u0647 \u06A9\u0627\u0644\u0627', ?, ?)
        `).run(productId, warehouseId, initialStock, Number(body.buy_price || 0), getTodayJalali(), req.user?.id ?? null);
      }
      logActivity(req.user, "CREATE", "PRODUCT", productId, `\u062B\u0628\u062A \u06A9\u0627\u0644\u0627\u06CC \u062C\u062F\u06CC\u062F: ${name} (${code})`);
      return productId;
    });
    res.status(201).json({ id: createdId, message: "\u06A9\u0627\u0644\u0627 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u06A9\u0627\u0644\u0627" });
  }
});
inventoryRouter.put("/products/:id", requireRole(["ADMIN", "WAREHOUSE", "ACCOUNTANT"]), (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body;
    const name = String(body.name || "").trim();
    const code = String(body.code || "").trim();
    if (!name || !code) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0644\u0627 \u0648 \u06A9\u062F \u06A9\u0627\u0644\u0627 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const dup = db.prepare("SELECT id FROM products WHERE code = ? AND id != ?").get(code, id);
    if (dup) {
      res.status(400).json({ error: "\u06A9\u062F \u06A9\u0627\u0644\u0627 \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A." });
      return;
    }
    db.prepare(`
      UPDATE products SET
        code = ?, barcode = ?, name = ?, category_id = ?, unit_id = ?,
        buy_price = ?, sell_price = ?, wholesale_price = ?, vip_price = ?,
        min_stock = ?, has_serial = ?, has_expiry = ?, image_url = ?
      WHERE id = ?
    `).run(
      code,
      String(body.barcode || ""),
      name,
      body.category_id ? Number(body.category_id) : 1,
      body.unit_id ? Number(body.unit_id) : 1,
      Number(body.buy_price || 0),
      Number(body.sell_price || 0),
      Number(body.wholesale_price || 0),
      Number(body.vip_price || 0),
      Number(body.min_stock || 0),
      body.has_serial ? 1 : 0,
      body.has_expiry ? 1 : 0,
      String(body.image_url || ""),
      id
    );
    logActivity(req.user, "UPDATE", "PRODUCT", id, `\u0648\u06CC\u0631\u0627\u06CC\u0634 \u06A9\u0627\u0644\u0627: ${name}`);
    res.json({ message: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u06A9\u0627\u0644\u0627 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06A9\u0627\u0644\u0627" });
  }
});
inventoryRouter.delete("/products/:id", requireRole(["ADMIN", "WAREHOUSE"]), (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const used = db.prepare("SELECT COUNT(*) as cnt FROM invoice_items WHERE product_id = ?").get(id);
    if (used.cnt > 0) {
      db.prepare("UPDATE products SET is_active = 0 WHERE id = ?").run(id);
      logActivity(req.user, "ARCHIVE", "PRODUCT", id, "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u06A9\u0627\u0644\u0627 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0633\u0627\u0628\u0642\u0647 \u062F\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627");
      res.json({ message: "\u0627\u06CC\u0646 \u06A9\u0627\u0644\u0627 \u062F\u0627\u0631\u0627\u06CC \u0633\u0627\u0628\u0642\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0627\u0633\u062A\u061B \u062C\u0647\u062A \u062D\u0641\u0638 \u06CC\u06A9\u067E\u0627\u0631\u0686\u06AF\u06CC \u0645\u0627\u0644\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F." });
      return;
    }
    db.prepare("DELETE FROM inventory_movements WHERE product_id = ?").run(id);
    db.prepare("DELETE FROM products WHERE id = ?").run(id);
    logActivity(req.user, "DELETE", "PRODUCT", id, "\u062D\u0630\u0641 \u06A9\u0627\u0645\u0644 \u06A9\u0627\u0644\u0627");
    res.json({ message: "\u06A9\u0627\u0644\u0627 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062D\u0630\u0641 \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062D\u0630\u0641 \u06A9\u0627\u0644\u0627" });
  }
});
inventoryRouter.post("/inventory/adjust", requireRole(["ADMIN", "WAREHOUSE", "ACCOUNTANT"]), (req, res) => {
  try {
    const { productId, warehouseId, movementType, qty, note, jalaliDate, serialNo, expiryDate } = req.body;
    const numericQty = Number(qty);
    if (!productId || !warehouseId || numericQty <= 0) {
      res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u06A9\u0627\u0644\u0627\u060C \u0627\u0646\u0628\u0627\u0631 \u0648 \u062A\u0639\u062F\u0627\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      return;
    }
    withTransaction((db) => {
      const product = db.prepare("SELECT id, name, buy_price FROM products WHERE id = ?").get(productId);
      if (!product) throw new Error("\u06A9\u0627\u0644\u0627 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      const settings = db.prepare("SELECT negative_stock_allowed FROM store_settings WHERE id = 1").get();
      db.prepare("INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)").run(
        productId,
        warehouseId
      );
      const stockRow = db.prepare("SELECT quantity FROM product_stocks WHERE product_id = ? AND warehouse_id = ?").get(productId, warehouseId);
      const delta = movementType === "OUT" ? -numericQty : numericQty;
      if (movementType === "OUT" && !settings.negative_stock_allowed && stockRow.quantity + delta < 0) {
        throw new Error(`\u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627\u06CC "${product.name}" \u062F\u0631 \u0627\u0646\u0628\u0627\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A (\u0645\u0648\u062C\u0648\u062F\u06CC \u0641\u0639\u0644\u06CC: ${stockRow.quantity}).`);
      }
      if (movementType === "INITIAL") {
        db.prepare("UPDATE product_stocks SET quantity = ? WHERE product_id = ? AND warehouse_id = ?").run(
          numericQty,
          productId,
          warehouseId
        );
      } else {
        db.prepare("UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?").run(
          delta,
          productId,
          warehouseId
        );
      }
      if (serialNo || expiryDate) {
        db.prepare(`
          INSERT INTO product_batches (product_id, warehouse_id, serial_no, expiry_date, qty, status)
          VALUES (?, ?, ?, ?, ?, 'AVAILABLE')
        `).run(productId, warehouseId, serialNo || "", expiryDate || "", delta);
      }
      db.prepare(`
        INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date, user_id)
        VALUES (?, ?, ?, ?, ?, 'MANUAL', ?, ?, ?)
      `).run(
        productId,
        warehouseId,
        movementType,
        delta,
        product.buy_price,
        note || (movementType === "IN" ? "\u0648\u0631\u0648\u062F \u062F\u0633\u062A\u06CC \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0627\u0646\u0628\u0627\u0631" : movementType === "OUT" ? "\u062E\u0631\u0648\u062C \u062F\u0633\u062A\u06CC \u06A9\u0627\u0644\u0627 \u0627\u0632 \u0627\u0646\u0628\u0627\u0631" : "\u0627\u0635\u0644\u0627\u062D \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0648\u0644\u06CC\u0647"),
        jalaliDate || getTodayJalali(),
        req.user?.id ?? null
      );
      logActivity(req.user, "STOCK_ADJUST", "PRODUCT", productId, `${movementType} \u0628\u0647 \u062A\u0639\u062F\u0627\u062F ${numericQty} \u062F\u0631 \u0627\u0646\u0628\u0627\u0631 ${warehouseId}`);
    });
    res.json({ message: "\u06AF\u0631\u062F\u0634 \u0627\u0646\u0628\u0627\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u06AF\u0631\u062F\u0634 \u0627\u0646\u0628\u0627\u0631" });
  }
});
inventoryRouter.post("/inventory/transfer", requireRole(["ADMIN", "WAREHOUSE"]), (req, res) => {
  try {
    const { productId, fromWarehouseId, toWarehouseId, qty, note, jalaliDate } = req.body;
    const numericQty = Number(qty);
    if (!productId || !fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId || numericQty <= 0) {
      res.status(400).json({ error: "\u0627\u0646\u0628\u0627\u0631 \u0645\u0628\u062F\u0623\u060C \u0627\u0646\u0628\u0627\u0631 \u0645\u0642\u0635\u062F \u0648 \u062A\u0639\u062F\u0627\u062F \u0628\u0627\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0648 \u0645\u062A\u0641\u0627\u0648\u062A \u0628\u0627\u0634\u0646\u062F." });
      return;
    }
    withTransaction((db) => {
      const product = db.prepare("SELECT id, name, buy_price FROM products WHERE id = ?").get(productId);
      if (!product) throw new Error("\u06A9\u0627\u0644\u0627 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      const settings = db.prepare("SELECT negative_stock_allowed FROM store_settings WHERE id = 1").get();
      db.prepare("INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)").run(
        productId,
        fromWarehouseId
      );
      db.prepare("INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)").run(
        productId,
        toWarehouseId
      );
      const src = db.prepare("SELECT quantity FROM product_stocks WHERE product_id = ? AND warehouse_id = ?").get(productId, fromWarehouseId);
      if (!settings.negative_stock_allowed && src.quantity < numericQty) {
        throw new Error(`\u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631 \u0645\u0628\u062F\u0623 \u0628\u0631\u0627\u06CC "${product.name}" \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A (\u0645\u0648\u062C\u0648\u062F\u06CC: ${src.quantity}).`);
      }
      db.prepare("UPDATE product_stocks SET quantity = quantity - ? WHERE product_id = ? AND warehouse_id = ?").run(
        numericQty,
        productId,
        fromWarehouseId
      );
      db.prepare("UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?").run(
        numericQty,
        productId,
        toWarehouseId
      );
      const jDate = jalaliDate || getTodayJalali();
      const desc = note || `\u0627\u0646\u062A\u0642\u0627\u0644 \u0628\u06CC\u0646 \u0627\u0646\u0628\u0627\u0631 (${fromWarehouseId} \u0628\u0647 ${toWarehouseId})`;
      db.prepare(`
        INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date, user_id)
        VALUES (?, ?, 'TRANSFER_OUT', ?, ?, 'TRANSFER', ?, ?, ?)
      `).run(productId, fromWarehouseId, -numericQty, product.buy_price, desc, jDate, req.user?.id ?? null);
      db.prepare(`
        INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date, user_id)
        VALUES (?, ?, 'TRANSFER_IN', ?, ?, 'TRANSFER', ?, ?, ?)
      `).run(productId, toWarehouseId, numericQty, product.buy_price, desc, jDate, req.user?.id ?? null);
      logActivity(req.user, "TRANSFER", "PRODUCT", productId, `\u0627\u0646\u062A\u0642\u0627\u0644 ${numericQty} \u0639\u062F\u062F \u0627\u0632 \u0627\u0646\u0628\u0627\u0631 ${fromWarehouseId} \u0628\u0647 ${toWarehouseId}`);
    });
    res.json({ message: "\u0627\u0646\u062A\u0642\u0627\u0644 \u06A9\u0627\u0644\u0627 \u0628\u06CC\u0646 \u0627\u0646\u0628\u0627\u0631\u0647\u0627 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0646\u062A\u0642\u0627\u0644 \u06A9\u0627\u0644\u0627" });
  }
});
inventoryRouter.get("/inventory/movements", (req, res) => {
  const db = getDb();
  const productId = req.query.productId ? Number(req.query.productId) : null;
  const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;
  let sql = `
    SELECT m.*, p.name as product_name, p.code as product_code, w.name as warehouse_name
    FROM inventory_movements m
    JOIN products p ON p.id = m.product_id
    JOIN warehouses w ON w.id = m.warehouse_id
    WHERE 1=1
  `;
  const params = [];
  if (productId) {
    sql += " AND m.product_id = ?";
    params.push(productId);
  }
  if (warehouseId) {
    sql += " AND m.warehouse_id = ?";
    params.push(warehouseId);
  }
  sql += " ORDER BY m.id DESC LIMIT 200";
  res.json(db.prepare(sql).all(...params));
});
inventoryRouter.get("/inventory/profitability", (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
      SELECT
        p.id, p.code, p.name, p.buy_price, p.sell_price,
        COALESCE(SUM(CASE WHEN inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED' THEN ii.qty ELSE 0 END), 0) as sold_qty,
        COALESCE(SUM(CASE WHEN inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED' THEN (ii.total_price - ii.tax_amount) ELSE 0 END), 0) as sales_revenue,
        COALESCE(SUM(CASE WHEN inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED' THEN (ii.qty * ii.cost_price_at_sale) ELSE 0 END), 0) as total_cost
      FROM products p
      LEFT JOIN invoice_items ii ON ii.product_id = p.id
      LEFT JOIN invoices inv ON inv.id = ii.invoice_id
      WHERE p.is_active = 1
      GROUP BY p.id
      ORDER BY (sales_revenue - total_cost) DESC
    `).all();
  res.json(rows);
});
inventoryRouter.get("/meta/inventory", (_req, res) => {
  const db = getDb();
  res.json({
    categories: db.prepare("SELECT * FROM categories ORDER BY id ASC").all(),
    units: db.prepare("SELECT * FROM units ORDER BY id ASC").all(),
    warehouses: db.prepare("SELECT * FROM warehouses WHERE is_active = 1 ORDER BY id ASC").all()
  });
});
inventoryRouter.post("/categories", requireRole(["ADMIN", "WAREHOUSE"]), (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const result = db.prepare("INSERT INTO categories (name) VALUES (?)").run(name);
    res.status(201).json({ id: Number(result.lastInsertRowid), name });
  } catch {
    res.status(400).json({ error: "\u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u062A\u06A9\u0631\u0627\u0631\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
  }
});
inventoryRouter.post("/units", requireRole(["ADMIN", "WAREHOUSE"]), (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const symbol = String(req.body.symbol || name).trim();
    if (!name) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0648\u0627\u062D\u062F \u0627\u0646\u062F\u0627\u0632\u0647\u200C\u06AF\u06CC\u0631\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const result = db.prepare("INSERT INTO units (name, symbol) VALUES (?, ?)").run(name, symbol);
    res.status(201).json({ id: Number(result.lastInsertRowid), name, symbol });
  } catch {
    res.status(400).json({ error: "\u0648\u0627\u062D\u062F \u062A\u06A9\u0631\u0627\u0631\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
  }
});
inventoryRouter.post("/warehouses", requireRole(["ADMIN"]), (req, res) => {
  try {
    const code = String(req.body.code || "").trim();
    const name = String(req.body.name || "").trim();
    const address = String(req.body.address || "").trim();
    if (!code || !name) {
      res.status(400).json({ error: "\u06A9\u062F \u0648 \u0646\u0627\u0645 \u0627\u0646\u0628\u0627\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const result = db.prepare("INSERT INTO warehouses (code, name, address) VALUES (?, ?, ?)").run(code, name, address);
    const whId = Number(result.lastInsertRowid);
    db.prepare("INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) SELECT id, ?, 0 FROM products").run(whId);
    res.status(201).json({ id: whId, code, name, address });
  } catch {
    res.status(400).json({ error: "\u06A9\u062F \u0627\u0646\u0628\u0627\u0631 \u062A\u06A9\u0631\u0627\u0631\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
  }
});

// src/server/routes/invoices.ts
import { Router as Router2 } from "express";

// src/server/services/accountingService.ts
function getAccountIdByCode(db, code) {
  const row = db.prepare("SELECT id FROM accounts WHERE code = ?").get(code);
  if (!row) {
    throw new Error(`\u062D\u0633\u0627\u0628 \u0628\u0627 \u06A9\u062F ${code} \u062F\u0631 \u06A9\u062F\u06CC\u0646\u06AF \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.`);
  }
  return row.id;
}
function getActiveFiscalYearId(db) {
  const settings = db.prepare("SELECT active_fiscal_year_id FROM store_settings WHERE id = 1").get();
  if (settings?.active_fiscal_year_id) {
    const fy = db.prepare("SELECT id, is_closed FROM fiscal_years WHERE id = ?").get(settings.active_fiscal_year_id);
    if (fy && !fy.is_closed) return fy.id;
    if (fy && fy.is_closed) {
      throw new Error("\u0633\u0627\u0644 \u0645\u0627\u0644\u06CC \u0641\u0639\u0627\u0644 \u0628\u0633\u062A\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A \u0648 \u0627\u0645\u06A9\u0627\u0646 \u062B\u0628\u062A \u0633\u0646\u062F \u062F\u0631 \u0622\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
    }
  }
  const active = db.prepare("SELECT id FROM fiscal_years WHERE is_active = 1 AND is_closed = 0 ORDER BY id DESC LIMIT 1").get();
  if (!active) {
    throw new Error("\u0647\u06CC\u0686 \u0633\u0627\u0644 \u0645\u0627\u0644\u06CC \u0641\u0639\u0627\u0644\u06CC \u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u0633\u0646\u062F \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  return active.id;
}
function createJournalEntry(db, params) {
  const validLines = params.lines.filter((l) => Math.round(l.debit) > 0 || Math.round(l.credit) > 0);
  if (validLines.length < 2) {
    throw new Error("\u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u062F\u0627\u0631\u0627\u06CC \u062F\u0648 \u0631\u062F\u06CC\u0641 \u0628\u062F\u0647\u06A9\u0627\u0631 \u0648 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631 \u0628\u0627\u0634\u062F.");
  }
  const totalDebit = validLines.reduce((sum, l) => sum + Math.round(l.debit), 0);
  const totalCredit = validLines.reduce((sum, l) => sum + Math.round(l.credit), 0);
  if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 1) {
    throw new Error(`\u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u062A\u0631\u0627\u0632 \u0646\u06CC\u0633\u062A (\u062C\u0645\u0639 \u0628\u062F\u0647\u06A9\u0627\u0631: ${totalDebit}\u060C \u062C\u0645\u0639 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631: ${totalCredit}).`);
  }
  const fiscalYearId = getActiveFiscalYearId(db);
  const lastNo = db.prepare("SELECT COALESCE(MAX(entry_no), 0) as max_no FROM journal_entries WHERE fiscal_year_id = ?").get(fiscalYearId);
  const nextNo = lastNo.max_no + 1;
  const res = db.prepare(
    `INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, ref_id, description, status, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?)`
  ).run(
    nextNo,
    params.jalaliDate,
    fiscalYearId,
    params.entryType,
    params.refType ?? "",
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

// src/server/routes/invoices.ts
var invoicesRouter = Router2();
function generateInvoiceNo(db, type) {
  const prefixMap = {
    SALE: "F",
    PROFORMA: "PF",
    SALE_RETURN: "SR",
    PURCHASE: "P",
    PURCHASE_RETURN: "PR",
    PURCHASE_ORDER: "PO"
  };
  const prefix = prefixMap[type];
  const row = db.prepare(`SELECT COUNT(*) as cnt FROM invoices WHERE invoice_type = ?`).get(type);
  let candidate = `${prefix}-${1001 + row.cnt}`;
  while (db.prepare("SELECT id FROM invoices WHERE invoice_no = ?").get(candidate)) {
    candidate = `${prefix}-${1001 + row.cnt + Math.floor(Math.random() * 900 + 1)}`;
  }
  return candidate;
}
function postConfirmedInvoiceEffects(db, invoiceId, invoiceNo, payload, computed, items, userId) {
  const settings = db.prepare("SELECT negative_stock_allowed FROM store_settings WHERE id = 1").get();
  const cashboxId = payload.cashboxId || 1;
  const bankAccountId = payload.bankAccountId || 1;
  if (payload.invoiceType === "SALE" || payload.invoiceType === "PURCHASE_RETURN") {
    for (const item of items) {
      db.prepare("INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)").run(
        item.productId,
        payload.warehouseId
      );
      const stock = db.prepare("SELECT quantity FROM product_stocks WHERE product_id = ? AND warehouse_id = ?").get(item.productId, payload.warehouseId);
      if (!settings.negative_stock_allowed && stock.quantity < item.qty) {
        throw new Error(`\u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627\u06CC "${item.productName}" \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A (\u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631: ${stock.quantity}).`);
      }
      db.prepare("UPDATE product_stocks SET quantity = quantity - ? WHERE product_id = ? AND warehouse_id = ?").run(
        item.qty,
        item.productId,
        payload.warehouseId
      );
      db.prepare(`
        INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, ref_id, note, jalali_date, user_id)
        VALUES (?, ?, ?, ?, ?, 'INVOICE', ?, ?, ?, ?)
      `).run(
        item.productId,
        payload.warehouseId,
        payload.invoiceType,
        -item.qty,
        item.buyPrice,
        invoiceId,
        `${payload.invoiceType === "SALE" ? "\u0641\u0631\u0648\u0634" : "\u0628\u0631\u06AF\u0634\u062A \u0627\u0632 \u062E\u0631\u06CC\u062F"} \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
        computed.jalaliDate,
        userId
      );
    }
  } else if (payload.invoiceType === "PURCHASE" || payload.invoiceType === "SALE_RETURN") {
    const extraPerUnitDenominator = items.reduce((s, i) => s + i.qty, 0) || 1;
    const allocatedExtra = payload.invoiceType === "PURCHASE" ? computed.shippingCost + computed.extraCosts : 0;
    for (const item of items) {
      db.prepare("INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)").run(
        item.productId,
        payload.warehouseId
      );
      db.prepare("UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?").run(
        item.qty,
        item.productId,
        payload.warehouseId
      );
      const effectiveUnitCost = payload.invoiceType === "PURCHASE" ? Math.round(item.unitPrice + allocatedExtra / extraPerUnitDenominator) : item.buyPrice;
      if (payload.invoiceType === "PURCHASE") {
        db.prepare("UPDATE products SET buy_price = ? WHERE id = ?").run(effectiveUnitCost, item.productId);
      }
      db.prepare(`
        INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, ref_id, note, jalali_date, user_id)
        VALUES (?, ?, ?, ?, ?, 'INVOICE', ?, ?, ?, ?)
      `).run(
        item.productId,
        payload.warehouseId,
        payload.invoiceType,
        item.qty,
        effectiveUnitCost,
        invoiceId,
        `${payload.invoiceType === "PURCHASE" ? "\u062E\u0631\u06CC\u062F" : "\u0645\u0631\u062C\u0648\u0639\u06CC \u0641\u0631\u0648\u0634"} \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
        computed.jalaliDate,
        userId
      );
    }
  }
  if (payload.invoiceType === "SALE" && computed.creditAmount > 0) {
    const party = db.prepare("SELECT full_name, credit_limit FROM parties WHERE id = ?").get(payload.partyId);
    if (party && party.credit_limit > 0) {
      const arBal = db.prepare(`
          SELECT COALESCE(SUM(jl.debit - jl.credit), 0) as balance
          FROM journal_lines jl
          JOIN accounts a ON a.id = jl.account_id
          JOIN journal_entries je ON je.id = jl.entry_id
          WHERE jl.party_id = ? AND a.code = '1103' AND je.status = 'POSTED'
        `).get(payload.partyId);
      if (arBal.balance + computed.creditAmount > party.credit_limit) {
        throw new Error(
          `\u0641\u0631\u0648\u0634 \u0646\u0633\u06CC\u0647 \u0628\u0647 "${party.full_name}" \u0627\u0632 \u0633\u0642\u0641 \u0627\u0639\u062A\u0628\u0627\u0631 \u0645\u062C\u0627\u0632 (${party.credit_limit.toLocaleString("en-US")}) \u0628\u06CC\u0634\u062A\u0631 \u0627\u0633\u062A.`
        );
      }
    }
  }
  const isIncoming = payload.invoiceType === "SALE" || payload.invoiceType === "PURCHASE_RETURN";
  const sign = isIncoming ? 1 : -1;
  const txType = isIncoming ? "RECEIPT" : "PAYMENT";
  if (computed.paidCash > 0) {
    db.prepare("UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?").run(
      sign * computed.paidCash,
      cashboxId
    );
    db.prepare(`
      INSERT INTO treasury_transactions (tx_type, ${isIncoming ? "target_type, target_id" : "source_type, source_id"}, party_id, invoice_id, amount, payment_method, jalali_date, description, user_id)
      VALUES (?, 'CASHBOX', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txType,
      cashboxId,
      payload.partyId,
      invoiceId,
      computed.paidCash,
      "CASH",
      computed.jalaliDate,
      `${isIncoming ? "\u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0642\u062F\u06CC" : "\u067E\u0631\u062F\u0627\u062E\u062A \u0646\u0642\u062F\u06CC"} \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
      userId
    );
  }
  if (computed.paidPos > 0) {
    db.prepare("UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?").run(
      sign * computed.paidPos,
      bankAccountId
    );
    db.prepare(`
      INSERT INTO treasury_transactions (tx_type, ${isIncoming ? "target_type, target_id" : "source_type, source_id"}, party_id, invoice_id, amount, payment_method, jalali_date, description, user_id)
      VALUES (?, 'BANK', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txType,
      bankAccountId,
      payload.partyId,
      invoiceId,
      computed.paidPos,
      "POS",
      computed.jalaliDate,
      `${isIncoming ? "\u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0627\u0631\u062A\u200C\u062E\u0648\u0627\u0646" : "\u067E\u0631\u062F\u0627\u062E\u062A \u06A9\u0627\u0631\u062A\u200C\u062E\u0648\u0627\u0646"} \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
      userId
    );
  }
  if (computed.paidBank > 0) {
    db.prepare("UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?").run(
      sign * computed.paidBank,
      bankAccountId
    );
    db.prepare(`
      INSERT INTO treasury_transactions (tx_type, ${isIncoming ? "target_type, target_id" : "source_type, source_id"}, party_id, invoice_id, amount, payment_method, jalali_date, description, user_id)
      VALUES (?, 'BANK', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txType,
      bankAccountId,
      payload.partyId,
      invoiceId,
      computed.paidBank,
      "TRANSFER",
      computed.jalaliDate,
      `${isIncoming ? "\u0648\u0627\u0631\u06CC\u0632 \u0628\u0627\u0646\u06A9\u06CC" : "\u067E\u0631\u062F\u0627\u062E\u062A \u062D\u0648\u0627\u0644\u0647 \u0628\u0627\u0646\u06A9\u06CC"} \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
      userId
    );
  }
  const bankTotal = computed.paidPos + computed.paidBank;
  if (payload.invoiceType === "SALE") {
    const netSales = computed.subtotal - computed.totalDiscount;
    const lines = [];
    if (computed.paidCash > 0) lines.push({ accountCode: "1101", debit: computed.paidCash, credit: 0, description: `\u0646\u0642\u062F\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: "1102", debit: bankTotal, credit: 0, description: `\u06A9\u0627\u0631\u062A\u200C\u062E\u0648\u0627\u0646/\u0628\u0627\u0646\u06A9 \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: "1103", partyId: payload.partyId, debit: computed.creditAmount, credit: 0, description: `\u0646\u0633\u06CC\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}` });
    if (netSales > 0) lines.push({ accountCode: "4101", debit: 0, credit: netSales, description: `\u062F\u0631\u0622\u0645\u062F \u0641\u0631\u0648\u0634 ${invoiceNo}` });
    if (computed.taxAmount > 0) lines.push({ accountCode: "2103", debit: 0, credit: computed.taxAmount, description: `\u0645\u0627\u0644\u06CC\u0627\u062A \u0641\u0631\u0648\u0634 ${invoiceNo}` });
    if (computed.shippingCost + computed.extraCosts > 0) {
      lines.push({ accountCode: "4103", debit: 0, credit: computed.shippingCost + computed.extraCosts, description: `\u062D\u0645\u0644 \u0648 \u062E\u062F\u0645\u0627\u062A ${invoiceNo}` });
    }
    if (computed.totalCogs > 0) {
      lines.push({ accountCode: "5101", debit: computed.totalCogs, credit: 0, description: `\u0628\u0647\u0627\u06CC \u062A\u0645\u0627\u0645\u200C\u0634\u062F\u0647 ${invoiceNo}` });
      lines.push({ accountCode: "1105", debit: 0, credit: computed.totalCogs, description: `\u06A9\u0627\u0647\u0634 \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631 ${invoiceNo}` });
    }
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: "AUTO_SALE",
      refType: "INVOICE",
      refId: invoiceId,
      description: `\u0633\u0646\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0641\u0631\u0648\u0634 \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
      lines,
      userId
    });
  } else if (payload.invoiceType === "SALE_RETURN") {
    const netReturn = computed.subtotal - computed.totalDiscount;
    const lines = [];
    if (netReturn > 0) lines.push({ accountCode: "4102", debit: netReturn, credit: 0, description: `\u0628\u0631\u06AF\u0634\u062A \u0627\u0632 \u0641\u0631\u0648\u0634 ${invoiceNo}` });
    if (computed.taxAmount > 0) lines.push({ accountCode: "2103", debit: computed.taxAmount, credit: 0, description: `\u0628\u0631\u06AF\u0634\u062A \u0645\u0627\u0644\u06CC\u0627\u062A ${invoiceNo}` });
    if (computed.paidCash > 0) lines.push({ accountCode: "1101", debit: 0, credit: computed.paidCash, description: `\u0627\u0633\u062A\u0631\u062F\u0627\u062F \u0646\u0642\u062F\u06CC ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: "1102", debit: 0, credit: bankTotal, description: `\u0627\u0633\u062A\u0631\u062F\u0627\u062F \u0628\u0627\u0646\u06A9\u06CC ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: "1103", partyId: payload.partyId, debit: 0, credit: computed.creditAmount, description: `\u06A9\u0627\u0647\u0634 \u0628\u062F\u0647\u06CC \u0645\u0634\u062A\u0631\u06CC ${invoiceNo}` });
    if (computed.totalCogs > 0) {
      lines.push({ accountCode: "1105", debit: computed.totalCogs, credit: 0, description: `\u0628\u0627\u0632\u06AF\u0634\u062A \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0627\u0646\u0628\u0627\u0631 ${invoiceNo}` });
      lines.push({ accountCode: "5101", debit: 0, credit: computed.totalCogs, description: `\u06A9\u0627\u0647\u0634 \u0628\u0647\u0627\u06CC \u062A\u0645\u0627\u0645\u200C\u0634\u062F\u0647 ${invoiceNo}` });
    }
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: "AUTO_SALE",
      refType: "INVOICE",
      refId: invoiceId,
      description: `\u0633\u0646\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0631\u06AF\u0634\u062A \u0627\u0632 \u0641\u0631\u0648\u0634 ${invoiceNo}`,
      lines,
      userId
    });
  } else if (payload.invoiceType === "PURCHASE") {
    const lines = [];
    lines.push({ accountCode: "1105", debit: computed.totalAmount, credit: 0, description: `\u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627\u06CC \u062E\u0631\u06CC\u062F\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 ${invoiceNo}` });
    if (computed.paidCash > 0) lines.push({ accountCode: "1101", debit: 0, credit: computed.paidCash, description: `\u067E\u0631\u062F\u0627\u062E\u062A \u0646\u0642\u062F\u06CC \u062E\u0631\u06CC\u062F ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: "1102", debit: 0, credit: bankTotal, description: `\u067E\u0631\u062F\u0627\u062E\u062A \u0628\u0627\u0646\u06A9\u06CC \u062E\u0631\u06CC\u062F ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: "2101", partyId: payload.partyId, debit: 0, credit: computed.creditAmount, description: `\u0645\u0627\u0646\u062F\u0647 \u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631\u06CC \u062A\u0623\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647 ${invoiceNo}` });
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: "AUTO_PURCHASE",
      refType: "INVOICE",
      refId: invoiceId,
      description: `\u0633\u0646\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u062E\u0631\u06CC\u062F \u0641\u0627\u06A9\u062A\u0648\u0631 ${invoiceNo}`,
      lines,
      userId
    });
  } else if (payload.invoiceType === "PURCHASE_RETURN") {
    const lines = [];
    if (computed.paidCash > 0) lines.push({ accountCode: "1101", debit: computed.paidCash, credit: 0, description: `\u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0642\u062F\u06CC \u0628\u0631\u06AF\u0634\u062A \u062E\u0631\u06CC\u062F ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: "1102", debit: bankTotal, credit: 0, description: `\u062F\u0631\u06CC\u0627\u0641\u062A \u0628\u0627\u0646\u06A9\u06CC \u0628\u0631\u06AF\u0634\u062A \u062E\u0631\u06CC\u062F ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: "2101", partyId: payload.partyId, debit: computed.creditAmount, credit: 0, description: `\u06A9\u0627\u0647\u0634 \u0628\u062F\u0647\u06CC \u0628\u0647 \u062A\u0623\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647 ${invoiceNo}` });
    lines.push({ accountCode: "1105", debit: 0, credit: computed.totalAmount, description: `\u062E\u0631\u0648\u062C \u06A9\u0627\u0644\u0627 \u0628\u0627\u0628\u062A \u0628\u0631\u06AF\u0634\u062A \u0627\u0632 \u062E\u0631\u06CC\u062F ${invoiceNo}` });
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: "AUTO_PURCHASE",
      refType: "INVOICE",
      refId: invoiceId,
      description: `\u0633\u0646\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0631\u06AF\u0634\u062A \u0627\u0632 \u062E\u0631\u06CC\u062F ${invoiceNo}`,
      lines,
      userId
    });
  }
}
invoicesRouter.get("/invoices", (req, res) => {
  const db = getDb();
  const type = req.query.type ? String(req.query.type) : "";
  const q = String(req.query.q || "").trim();
  let sql = `
    SELECT i.*, p.full_name as party_name, p.phone as party_phone, w.name as warehouse_name
    FROM invoices i
    LEFT JOIN parties p ON p.id = i.party_id
    LEFT JOIN warehouses w ON w.id = i.warehouse_id
    WHERE 1=1
  `;
  const params = [];
  if (type) {
    sql += " AND i.invoice_type = ?";
    params.push(type);
  }
  if (q) {
    sql += " AND (i.invoice_no LIKE ? OR p.full_name LIKE ?)";
    params.push(`%${q}%`, `%${q}%`);
  }
  sql += " ORDER BY i.id DESC LIMIT 200";
  res.json(db.prepare(sql).all(...params));
});
invoicesRouter.get("/invoices/:id", (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const invoice = db.prepare(`
      SELECT i.*, p.full_name as party_name, p.phone as party_phone, p.address as party_address,
             p.national_id as party_national_id, p.economic_code as party_economic_code,
             w.name as warehouse_name
      FROM invoices i
      LEFT JOIN parties p ON p.id = i.party_id
      LEFT JOIN warehouses w ON w.id = i.warehouse_id
      WHERE i.id = ?
    `).get(id);
  if (!invoice) {
    res.status(404).json({ error: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
    return;
  }
  const items = db.prepare(`
      SELECT ii.*, pr.code as product_code, pr.barcode, pr.name as product_name, u.name as unit_name
      FROM invoice_items ii
      JOIN products pr ON pr.id = ii.product_id
      LEFT JOIN units u ON u.id = pr.unit_id
      WHERE ii.invoice_id = ?
    `).all(id);
  const settings = db.prepare("SELECT * FROM store_settings WHERE id = 1").get();
  res.json({ invoice, items, store: settings });
});
invoicesRouter.post("/invoices", requireRole(["ADMIN", "CASHIER", "ACCOUNTANT", "WAREHOUSE"]), (req, res) => {
  try {
    const payload = req.body;
    if (!payload.items || payload.items.length === 0) {
      res.status(400).json({ error: "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u06A9\u0627\u0644\u0627 \u0628\u0627\u06CC\u062F \u0628\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0627\u0636\u0627\u0641\u0647 \u0634\u0648\u062F." });
      return;
    }
    const result = withTransaction((db) => {
      const settings = db.prepare("SELECT tax_rate FROM store_settings WHERE id = 1").get();
      const jalaliDate = payload.jalaliDate || getTodayJalali();
      const invoiceNo = generateInvoiceNo(db, payload.invoiceType);
      const isDraftOnly = payload.invoiceType === "PROFORMA" || payload.invoiceType === "PURCHASE_ORDER";
      const enrichedItems = [];
      let subtotal = 0;
      let totalLineDiscount = 0;
      let totalCogs = 0;
      for (const item of payload.items) {
        const qty = Number(item.qty);
        const unitPrice = Number(item.unitPrice);
        const itemDisc = Number(item.discountAmount || 0);
        if (qty <= 0 || unitPrice < 0) {
          throw new Error("\u062A\u0639\u062F\u0627\u062F \u0648 \u0642\u06CC\u0645\u062A \u06A9\u0627\u0644\u0627 \u0628\u0627\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F.");
        }
        const prod = db.prepare("SELECT id, name, buy_price FROM products WHERE id = ?").get(item.productId);
        if (!prod) throw new Error("\u06CC\u06A9\u06CC \u0627\u0632 \u06A9\u0627\u0644\u0627\u0647\u0627\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
        const gross = Math.round(qty * unitPrice);
        const lineNet = Math.max(0, gross - itemDisc);
        subtotal += gross;
        totalLineDiscount += itemDisc;
        totalCogs += Math.round(qty * prod.buy_price);
        enrichedItems.push({
          ...item,
          qty,
          unitPrice,
          discountAmount: itemDisc,
          buyPrice: prod.buy_price,
          productName: prod.name,
          lineNet,
          lineTax: 0,
          lineTotal: lineNet
        });
      }
      const discPercent = Number(payload.discountPercent || 0);
      const headerDisc = Math.round(Number(payload.discountAmount || 0) + (subtotal - totalLineDiscount) * discPercent / 100);
      const totalDiscount = totalLineDiscount + headerDisc;
      const taxableBase = Math.max(0, subtotal - totalDiscount);
      const taxAmount = payload.applyTax ? Math.round(taxableBase * (settings.tax_rate || 0) / 100) : 0;
      const shippingCost = Math.round(Number(payload.shippingCost || 0));
      const extraCosts = Math.round(Number(payload.extraCosts || 0));
      const totalAmount = taxableBase + taxAmount + shippingCost + extraCosts;
      const paidCash = isDraftOnly ? 0 : Math.round(Number(payload.paidCash || 0));
      const paidPos = isDraftOnly ? 0 : Math.round(Number(payload.paidPos || 0));
      const paidBank = isDraftOnly ? 0 : Math.round(Number(payload.paidBank || 0));
      const totalPaid = paidCash + paidPos + paidBank;
      if (totalPaid > totalAmount + 1) {
        throw new Error("\u0645\u0628\u0644\u063A \u067E\u0631\u062F\u0627\u062E\u062A\u06CC \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0627\u0632 \u062C\u0645\u0639 \u06A9\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u06CC\u0634\u062A\u0631 \u0628\u0627\u0634\u062F.");
      }
      const creditAmount = Math.max(0, totalAmount - totalPaid);
      const invRes = db.prepare(`
          INSERT INTO invoices (
            invoice_no, invoice_type, is_official, party_id, warehouse_id, jalali_date,
            subtotal, discount_percent, discount_amount, tax_amount, shipping_cost, extra_costs, total_amount,
            paid_cash, paid_pos, paid_bank, credit_amount, cashbox_id, bank_account_id, status, note, user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
        invoiceNo,
        payload.invoiceType,
        payload.isOfficial ? 1 : 0,
        payload.partyId || 1,
        payload.warehouseId || 1,
        jalaliDate,
        subtotal,
        discPercent,
        totalDiscount,
        taxAmount,
        shippingCost,
        extraCosts,
        totalAmount,
        paidCash,
        paidPos,
        paidBank,
        creditAmount,
        payload.cashboxId || 1,
        payload.bankAccountId || 1,
        isDraftOnly ? "DRAFT" : "CONFIRMED",
        payload.note || "",
        req.user?.id ?? null
      );
      const invoiceId = Number(invRes.lastInsertRowid);
      const insItem = db.prepare(`
        INSERT INTO invoice_items (invoice_id, product_id, qty, unit_price, discount_amount, tax_amount, total_price, cost_price_at_sale, serial_no, expiry_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const it of enrichedItems) {
        const proportionalTax = taxableBase > 0 ? Math.round(it.lineNet / taxableBase * taxAmount) : 0;
        insItem.run(
          invoiceId,
          it.productId,
          it.qty,
          it.unitPrice,
          it.discountAmount || 0,
          proportionalTax,
          it.lineNet + proportionalTax,
          it.buyPrice,
          it.serialNo || "",
          it.expiryDate || ""
        );
      }
      if (!isDraftOnly) {
        postConfirmedInvoiceEffects(
          db,
          invoiceId,
          invoiceNo,
          payload,
          {
            subtotal,
            totalDiscount,
            taxAmount,
            shippingCost,
            extraCosts,
            totalAmount,
            paidCash,
            paidPos,
            paidBank,
            creditAmount,
            totalCogs,
            jalaliDate
          },
          enrichedItems,
          req.user?.id ?? null
        );
      }
      logActivity(req.user, "CREATE", "INVOICE", invoiceId, `\u0635\u062F\u0648\u0631 ${payload.invoiceType} \u0634\u0645\u0627\u0631\u0647 ${invoiceNo} \u0628\u0647 \u0645\u0628\u0644\u063A ${totalAmount}`);
      return { id: invoiceId, invoiceNo, totalAmount };
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0635\u062F\u0648\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631" });
  }
});
invoicesRouter.post("/invoices/:id/convert", requireRole(["ADMIN", "CASHIER", "ACCOUNTANT"]), (req, res) => {
  try {
    const id = Number(req.params.id);
    const { paidCash, paidPos, paidBank, cashboxId, bankAccountId } = req.body;
    const result = withTransaction((db) => {
      const inv = db.prepare("SELECT * FROM invoices WHERE id = ?").get(id);
      if (!inv) throw new Error("\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      if (inv.status !== "DRAFT") throw new Error("\u0641\u0642\u0637 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u0633\u0641\u0627\u0631\u0634 \u062E\u0631\u06CC\u062F \u0642\u0627\u0628\u0644 \u062A\u0628\u062F\u06CC\u0644 \u0627\u0633\u062A.");
      const targetType = inv.invoice_type === "PROFORMA" ? "SALE" : inv.invoice_type === "PURCHASE_ORDER" ? "PURCHASE" : null;
      if (!targetType) throw new Error("\u0627\u06CC\u0646 \u0646\u0648\u0639 \u0633\u0646\u062F \u0642\u0627\u0628\u0644 \u062A\u0628\u062F\u06CC\u0644 \u0646\u06CC\u0633\u062A.");
      const newNo = generateInvoiceNo(db, targetType);
      const totalAmount = Number(inv.total_amount);
      const pCash = Math.round(Number(paidCash || 0));
      const pPos = Math.round(Number(paidPos || 0));
      const pBank = Math.round(Number(paidBank || 0));
      const totalPaid = pCash + pPos + pBank;
      if (totalPaid > totalAmount + 1) throw new Error("\u0645\u0628\u0644\u063A \u067E\u0631\u062F\u0627\u062E\u062A\u06CC \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u0645\u0628\u0644\u063A \u06A9\u0644 \u0627\u0633\u062A.");
      const creditAmount = Math.max(0, totalAmount - totalPaid);
      const jalaliDate = getTodayJalali();
      db.prepare(`
        UPDATE invoices SET
          invoice_no = ?, invoice_type = ?, jalali_date = ?,
          paid_cash = ?, paid_pos = ?, paid_bank = ?, credit_amount = ?,
          cashbox_id = ?, bank_account_id = ?, status = 'CONFIRMED'
        WHERE id = ?
      `).run(
        newNo,
        targetType,
        jalaliDate,
        pCash,
        pPos,
        pBank,
        creditAmount,
        cashboxId || Number(inv.cashbox_id) || 1,
        bankAccountId || Number(inv.bank_account_id) || 1,
        id
      );
      const items = db.prepare(`
          SELECT ii.*, p.name as product_name, p.buy_price
          FROM invoice_items ii JOIN products p ON p.id = ii.product_id
          WHERE ii.invoice_id = ?
        `).all(id);
      const totalCogs = items.reduce((s, i) => s + Math.round(i.qty * i.buy_price), 0);
      postConfirmedInvoiceEffects(
        db,
        id,
        newNo,
        {
          invoiceType: targetType,
          partyId: Number(inv.party_id),
          warehouseId: Number(inv.warehouse_id),
          cashboxId: cashboxId || 1,
          bankAccountId: bankAccountId || 1,
          items: []
        },
        {
          subtotal: Number(inv.subtotal),
          totalDiscount: Number(inv.discount_amount),
          taxAmount: Number(inv.tax_amount),
          shippingCost: Number(inv.shipping_cost),
          extraCosts: Number(inv.extra_costs),
          totalAmount,
          paidCash: pCash,
          paidPos: pPos,
          paidBank: pBank,
          creditAmount,
          totalCogs,
          jalaliDate
        },
        items.map((i) => ({
          productId: i.product_id,
          qty: i.qty,
          unitPrice: i.unit_price,
          buyPrice: i.buy_price,
          productName: i.product_name
        })),
        req.user?.id ?? null
      );
      logActivity(req.user, "CONVERT", "INVOICE", id, `\u062A\u0628\u062F\u06CC\u0644 \u0633\u0646\u062F \u0628\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0642\u0637\u0639\u06CC ${newNo}`);
      return { id, invoiceNo: newNo };
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062A\u0628\u062F\u06CC\u0644 \u0633\u0646\u062F" });
  }
});
invoicesRouter.post("/invoices/:id/void", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  try {
    const id = Number(req.params.id);
    withTransaction((db) => {
      const inv = db.prepare("SELECT * FROM invoices WHERE id = ?").get(id);
      if (!inv) throw new Error("\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      if (inv.status === "VOIDED") throw new Error("\u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0642\u0628\u0644\u0627\u064B \u0627\u0628\u0637\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A.");
      if (inv.status === "CONFIRMED") {
        const items = db.prepare("SELECT * FROM invoice_items WHERE invoice_id = ?").all(id);
        const type = String(inv.invoice_type);
        const stockMult = type === "SALE" || type === "PURCHASE_RETURN" ? 1 : -1;
        const whId = Number(inv.warehouse_id);
        for (const it of items) {
          db.prepare("UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?").run(
            stockMult * it.qty,
            it.product_id,
            whId
          );
          db.prepare(`
            INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, ref_id, note, jalali_date, user_id)
            VALUES (?, ?, 'VOID', ?, ?, 'INVOICE_VOID', ?, ?, ?, ?)
          `).run(
            it.product_id,
            whId,
            stockMult * it.qty,
            it.cost_price_at_sale,
            id,
            `\u0627\u0628\u0637\u0627\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 ${String(inv.invoice_no)}`,
            getTodayJalali(),
            req.user?.id ?? null
          );
        }
        const isIncoming = type === "SALE" || type === "PURCHASE_RETURN";
        const cashMult = isIncoming ? -1 : 1;
        const pCash = Number(inv.paid_cash || 0);
        const pBank = Number(inv.paid_pos || 0) + Number(inv.paid_bank || 0);
        if (pCash > 0) {
          db.prepare("UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?").run(
            cashMult * pCash,
            Number(inv.cashbox_id || 1)
          );
        }
        if (pBank > 0) {
          db.prepare("UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?").run(
            cashMult * pBank,
            Number(inv.bank_account_id || 1)
          );
        }
        db.prepare(`UPDATE treasury_transactions SET status = 'VOIDED' WHERE invoice_id = ?`).run(id);
        db.prepare(`UPDATE journal_entries SET status = 'VOIDED' WHERE ref_type = 'INVOICE' AND ref_id = ?`).run(id);
      }
      db.prepare(`UPDATE invoices SET status = 'VOIDED' WHERE id = ?`).run(id);
      logActivity(req.user, "VOID", "INVOICE", id, `\u0627\u0628\u0637\u0627\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 ${String(inv.invoice_no)}`);
    });
    res.json({ message: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0628\u0637\u0627\u0644 \u0648 \u062A\u0645\u0627\u0645\u06CC \u0622\u062B\u0627\u0631 \u0627\u0646\u0628\u0627\u0631 \u0648 \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0622\u0646 \u0645\u0639\u06A9\u0648\u0633 \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0628\u0637\u0627\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631" });
  }
});

// src/server/routes/parties.ts
import { Router as Router3 } from "express";
var partiesRouter = Router3();
partiesRouter.get("/parties", (req, res) => {
  const db = getDb();
  const type = req.query.type ? String(req.query.type) : "";
  const q = String(req.query.q || "").trim();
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
  const params = [];
  if (type === "CUSTOMER") {
    sql += " AND p.party_type IN ('CUSTOMER', 'BOTH')";
  } else if (type === "SUPPLIER") {
    sql += " AND p.party_type IN ('SUPPLIER', 'BOTH')";
  }
  if (q) {
    sql += " AND (p.full_name LIKE ? OR p.code LIKE ? OR p.phone LIKE ?)";
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += " ORDER BY p.id ASC";
  const rows = db.prepare(sql).all(...params);
  const enriched = rows.map((r) => {
    const ar = Number(r.receivable_balance || 0);
    const ap = Number(r.payable_balance || 0);
    return { ...r, net_balance: ar - ap };
  });
  res.json(enriched);
});
partiesRouter.post("/parties", requireRole(["ADMIN", "CASHIER", "ACCOUNTANT", "WAREHOUSE"]), (req, res) => {
  try {
    const b = req.body;
    const fullName = String(b.full_name || "").trim();
    const partyType = String(b.party_type || "CUSTOMER");
    if (!fullName) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const count = db.prepare("SELECT COUNT(*) as cnt FROM parties").get().cnt;
    const prefix = partyType === "SUPPLIER" ? "S" : "C";
    const code = String(b.code || "").trim() || `${prefix}-${100 + count + 1}`;
    const dup = db.prepare("SELECT id FROM parties WHERE code = ?").get(code);
    if (dup) {
      res.status(400).json({ error: "\u06A9\u062F \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A." });
      return;
    }
    const ins = db.prepare(`
        INSERT INTO parties (party_type, code, full_name, phone, address, national_id, economic_code, credit_limit, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
      partyType,
      code,
      fullName,
      String(b.phone || ""),
      String(b.address || ""),
      String(b.national_id || ""),
      String(b.economic_code || ""),
      Number(b.credit_limit || 0),
      String(b.notes || "")
    );
    const id = Number(ins.lastInsertRowid);
    logActivity(req.user, "CREATE", "PARTY", id, `\u062B\u0628\u062A \u0637\u0631\u0641 \u062D\u0633\u0627\u0628: ${fullName}`);
    res.status(201).json({ id, code, message: "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0637\u0631\u0641 \u062D\u0633\u0627\u0628" });
  }
});
partiesRouter.put("/parties/:id", requireRole(["ADMIN", "CASHIER", "ACCOUNTANT"]), (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body;
    const fullName = String(b.full_name || "").trim();
    if (!fullName) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    db.prepare(`
      UPDATE parties SET
        party_type = ?, full_name = ?, phone = ?, address = ?,
        national_id = ?, economic_code = ?, credit_limit = ?, notes = ?
      WHERE id = ?
    `).run(
      String(b.party_type || "CUSTOMER"),
      fullName,
      String(b.phone || ""),
      String(b.address || ""),
      String(b.national_id || ""),
      String(b.economic_code || ""),
      Number(b.credit_limit || 0),
      String(b.notes || ""),
      id
    );
    logActivity(req.user, "UPDATE", "PARTY", id, `\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0637\u0631\u0641 \u062D\u0633\u0627\u0628: ${fullName}`);
    res.json({ message: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0637\u0631\u0641 \u062D\u0633\u0627\u0628" });
  }
});
partiesRouter.get("/parties/:id/ledger", (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const party = db.prepare("SELECT * FROM parties WHERE id = ?").get(id);
  if (!party) {
    res.status(404).json({ error: "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
    return;
  }
  const invoices = db.prepare(`SELECT * FROM invoices WHERE party_id = ? ORDER BY id DESC LIMIT 100`).all(id);
  const payments = db.prepare(`SELECT * FROM treasury_transactions WHERE party_id = ? AND status = 'CONFIRMED' ORDER BY id DESC LIMIT 100`).all(id);
  const ledgerLines = db.prepare(`
      SELECT je.entry_no, je.jalali_date, jl.debit, jl.credit, jl.description, a.code as account_code, a.name as account_name
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      JOIN accounts a ON a.id = jl.account_id
      WHERE jl.party_id = ? AND je.status = 'POSTED'
      ORDER BY je.id ASC, jl.id ASC
    `).all(id);
  res.json({ party, invoices, payments, ledgerLines });
});

// src/server/routes/treasury.ts
import { Router as Router4 } from "express";
var treasuryRouter = Router4();
treasuryRouter.get("/treasury/overview", (_req, res) => {
  const db = getDb();
  const cashboxes = db.prepare("SELECT * FROM cashboxes WHERE is_active = 1 ORDER BY id ASC").all();
  const banks = db.prepare("SELECT * FROM bank_accounts WHERE is_active = 1 ORDER BY id ASC").all();
  const transactions = db.prepare(`
      SELECT t.*, p.full_name as party_name
      FROM treasury_transactions t
      LEFT JOIN parties p ON p.id = t.party_id
      WHERE t.status = 'CONFIRMED'
      ORDER BY t.id DESC LIMIT 150
    `).all();
  const cheques = db.prepare(`
      SELECT c.*, p.full_name as party_name, b.bank_name as target_bank_name
      FROM cheques c
      LEFT JOIN parties p ON p.id = c.party_id
      LEFT JOIN bank_accounts b ON b.id = c.bank_account_id
      ORDER BY c.due_date_jalali ASC, c.id DESC
    `).all();
  res.json({ cashboxes, banks, transactions, cheques });
});
treasuryRouter.post("/treasury/cashboxes", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const initialBalance = Number(req.body.initial_balance || 0);
    if (!name) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0635\u0646\u062F\u0648\u0642 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const result = db.prepare("INSERT INTO cashboxes (name, initial_balance, current_balance) VALUES (?, ?, ?)").run(name, initialBalance, initialBalance);
    logActivity(req.user, "CREATE", "CASHBOX", Number(result.lastInsertRowid), `\u0627\u06CC\u062C\u0627\u062F \u0635\u0646\u062F\u0648\u0642: ${name}`);
    res.status(201).json({ id: Number(result.lastInsertRowid), message: "\u0635\u0646\u062F\u0648\u0642 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u06CC\u062C\u0627\u062F \u0634\u062F." });
  } catch {
    res.status(400).json({ error: "\u0646\u0627\u0645 \u0635\u0646\u062F\u0648\u0642 \u062A\u06A9\u0631\u0627\u0631\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
  }
});
treasuryRouter.post("/treasury/banks", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  try {
    const b = req.body;
    const bankName = String(b.bank_name || "").trim();
    const accountNumber = String(b.account_number || "").trim();
    const initialBalance = Number(b.initial_balance || 0);
    if (!bankName || !accountNumber) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u0628\u0627\u0646\u06A9 \u0648 \u0634\u0645\u0627\u0631\u0647 \u062D\u0633\u0627\u0628 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const result = db.prepare(`
        INSERT INTO bank_accounts (bank_name, account_number, card_number, iban, initial_balance, current_balance)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(bankName, accountNumber, String(b.card_number || ""), String(b.iban || ""), initialBalance, initialBalance);
    logActivity(req.user, "CREATE", "BANK", Number(result.lastInsertRowid), `\u062A\u0639\u0631\u06CC\u0641 \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC: ${bankName}`);
    res.status(201).json({ id: Number(result.lastInsertRowid), message: "\u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC" });
  }
});
treasuryRouter.post("/treasury/transaction", requireRole(["ADMIN", "ACCOUNTANT", "CASHIER"]), (req, res) => {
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
      partyRole
    } = req.body;
    const numAmount = Math.round(Number(amount));
    if (numAmount <= 0) {
      res.status(400).json({ error: "\u0645\u0628\u0644\u063A \u062A\u0631\u0627\u06A9\u0646\u0634 \u0628\u0627\u06CC\u062F \u0628\u0632\u0631\u06AF\u200C\u062A\u0631 \u0627\u0632 \u0635\u0641\u0631 \u0628\u0627\u0634\u062F." });
      return;
    }
    withTransaction((db) => {
      const jDate = jalaliDate || getTodayJalali();
      const desc = description?.trim() || (txType === "RECEIPT" ? "\u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647" : txType === "PAYMENT" ? "\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647" : "\u0627\u0646\u062A\u0642\u0627\u0644 \u0648\u062C\u0647 \u0628\u06CC\u0646 \u062D\u0633\u0627\u0628\u200C\u0647\u0627");
      if (txType === "TRANSFER") {
        if (!targetKind || !targetId || accountKind === targetKind && accountId === targetId) {
          throw new Error("\u062D\u0633\u0627\u0628 \u0645\u0628\u062F\u0623 \u0648 \u0645\u0642\u0635\u062F \u0627\u0646\u062A\u0642\u0627\u0644 \u0628\u0627\u06CC\u062F \u0645\u062A\u0641\u0627\u0648\u062A \u0648 \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F.");
        }
        if (accountKind === "CASHBOX") {
          const cb = db.prepare("SELECT current_balance FROM cashboxes WHERE id = ?").get(accountId);
          if (!cb || cb.current_balance < numAmount) throw new Error("\u0645\u0648\u062C\u0648\u062F\u06CC \u0635\u0646\u062F\u0648\u0642 \u0645\u0628\u062F\u0623 \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A.");
          db.prepare("UPDATE cashboxes SET current_balance = current_balance - ? WHERE id = ?").run(numAmount, accountId);
        } else {
          const bk = db.prepare("SELECT current_balance FROM bank_accounts WHERE id = ?").get(accountId);
          if (!bk || bk.current_balance < numAmount) throw new Error("\u0645\u0648\u062C\u0648\u062F\u06CC \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC \u0645\u0628\u062F\u0623 \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A.");
          db.prepare("UPDATE bank_accounts SET current_balance = current_balance - ? WHERE id = ?").run(numAmount, accountId);
        }
        if (targetKind === "CASHBOX") {
          db.prepare("UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?").run(numAmount, targetId);
        } else {
          db.prepare("UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?").run(numAmount, targetId);
        }
        const txRes = db.prepare(`
            INSERT INTO treasury_transactions (tx_type, source_type, source_id, target_type, target_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('TRANSFER', ?, ?, ?, ?, ?, 'TRANSFER', ?, ?, ?)
          `).run(accountKind, accountId, targetKind, targetId, numAmount, jDate, desc, req.user?.id ?? null);
        const srcCode = accountKind === "CASHBOX" ? "1101" : "1102";
        const dstCode = targetKind === "CASHBOX" ? "1101" : "1102";
        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: "AUTO_TREASURY",
          refType: "TREASURY",
          refId: Number(txRes.lastInsertRowid),
          description: desc,
          lines: [
            { accountCode: dstCode, debit: numAmount, credit: 0, description: desc },
            { accountCode: srcCode, debit: 0, credit: numAmount, description: desc }
          ],
          userId: req.user?.id ?? null
        });
      } else if (txType === "RECEIPT") {
        if (accountKind === "CASHBOX") {
          db.prepare("UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?").run(numAmount, accountId);
        } else {
          db.prepare("UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?").run(numAmount, accountId);
        }
        const txRes = db.prepare(`
            INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('RECEIPT', ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(accountKind, accountId, partyId ?? null, numAmount, paymentMethod || "CASH", jDate, desc, req.user?.id ?? null);
        const accCode = accountKind === "CASHBOX" ? "1101" : "1102";
        const counterCode = partyId ? partyRole === "SUPPLIER" ? "2101" : "1103" : "4103";
        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: "AUTO_TREASURY",
          refType: "TREASURY",
          refId: Number(txRes.lastInsertRowid),
          description: desc,
          lines: [
            { accountCode: accCode, debit: numAmount, credit: 0, description: desc },
            { accountCode: counterCode, partyId: partyId ?? null, debit: 0, credit: numAmount, description: desc }
          ],
          userId: req.user?.id ?? null
        });
      } else {
        if (accountKind === "CASHBOX") {
          const cb = db.prepare("SELECT current_balance FROM cashboxes WHERE id = ?").get(accountId);
          if (!cb || cb.current_balance < numAmount) throw new Error("\u0645\u0648\u062C\u0648\u062F\u06CC \u0635\u0646\u062F\u0648\u0642 \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A.");
          db.prepare("UPDATE cashboxes SET current_balance = current_balance - ? WHERE id = ?").run(numAmount, accountId);
        } else {
          const bk = db.prepare("SELECT current_balance FROM bank_accounts WHERE id = ?").get(accountId);
          if (!bk || bk.current_balance < numAmount) throw new Error("\u0645\u0648\u062C\u0648\u062F\u06CC \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A.");
          db.prepare("UPDATE bank_accounts SET current_balance = current_balance - ? WHERE id = ?").run(numAmount, accountId);
        }
        const txRes = db.prepare(`
            INSERT INTO treasury_transactions (tx_type, source_type, source_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('PAYMENT', ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(accountKind, accountId, partyId ?? null, numAmount, paymentMethod || "CASH", jDate, desc, req.user?.id ?? null);
        const accCode = accountKind === "CASHBOX" ? "1101" : "1102";
        const counterCode = partyId ? partyRole === "CUSTOMER" ? "1103" : "2101" : "5202";
        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: "AUTO_TREASURY",
          refType: "TREASURY",
          refId: Number(txRes.lastInsertRowid),
          description: desc,
          lines: [
            { accountCode: counterCode, partyId: partyId ?? null, debit: numAmount, credit: 0, description: desc },
            { accountCode: accCode, debit: 0, credit: numAmount, description: desc }
          ],
          userId: req.user?.id ?? null
        });
      }
      logActivity(req.user, txType, "TREASURY", null, `${desc} - \u0645\u0628\u0644\u063A ${numAmount}`);
    });
    res.json({ message: "\u062A\u0631\u0627\u06A9\u0646\u0634 \u062E\u0632\u0627\u0646\u0647 \u0648 \u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0645\u0631\u0628\u0648\u0637\u0647 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u062A\u0631\u0627\u06A9\u0646\u0634 \u062E\u0632\u0627\u0646\u0647" });
  }
});
treasuryRouter.post("/treasury/transactions/:id/reconcile", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const row = db.prepare("SELECT is_reconciled FROM treasury_transactions WHERE id = ?").get(id);
  if (!row) {
    res.status(404).json({ error: "\u062A\u0631\u0627\u06A9\u0646\u0634 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
    return;
  }
  const nextVal = row.is_reconciled ? 0 : 1;
  db.prepare("UPDATE treasury_transactions SET is_reconciled = ? WHERE id = ?").run(nextVal, id);
  res.json({ is_reconciled: nextVal });
});
treasuryRouter.post("/cheques", requireRole(["ADMIN", "ACCOUNTANT", "CASHIER"]), (req, res) => {
  try {
    const b = req.body;
    const chequeType = String(b.cheque_type || "RECEIVABLE");
    const chequeNo = String(b.cheque_no || "").trim();
    const bankName = String(b.bank_name || "").trim();
    const amount = Math.round(Number(b.amount || 0));
    const dueDate = String(b.due_date_jalali || "").trim();
    const issueDate = String(b.issue_date_jalali || getTodayJalali()).trim();
    const partyId = b.party_id ? Number(b.party_id) : null;
    const bankAccountId = b.bank_account_id ? Number(b.bank_account_id) : 1;
    if (!chequeNo || !bankName || amount <= 0 || !dueDate) {
      res.status(400).json({ error: "\u0634\u0645\u0627\u0631\u0647 \u0686\u06A9\u060C \u0628\u0627\u0646\u06A9\u060C \u0645\u0628\u0644\u063A \u0648 \u062A\u0627\u0631\u06CC\u062E \u0633\u0631\u0631\u0633\u06CC\u062F \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    withTransaction((db) => {
      const ins = db.prepare(`
          INSERT INTO cheques (cheque_type, cheque_no, sayadi_id, bank_name, branch, amount, issue_date_jalali, due_date_jalali, party_id, status, bank_account_id, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
        `).run(
        chequeType,
        chequeNo,
        String(b.sayadi_id || ""),
        bankName,
        String(b.branch || ""),
        amount,
        issueDate,
        dueDate,
        partyId,
        bankAccountId,
        String(b.note || "")
      );
      const chequeId = Number(ins.lastInsertRowid);
      if (partyId) {
        if (chequeType === "RECEIVABLE") {
          createJournalEntry(db, {
            jalaliDate: issueDate,
            entryType: "AUTO_TREASURY",
            refType: "CHEQUE",
            refId: chequeId,
            description: `\u062B\u0628\u062A \u0686\u06A9 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC \u0634\u0645\u0627\u0631\u0647 ${chequeNo}`,
            lines: [
              { accountCode: "1104", debit: amount, credit: 0, description: `\u0627\u0633\u0646\u0627\u062F \u062F\u0631\u06CC\u0627\u0641\u062A\u0646\u06CC \u0686\u06A9 ${chequeNo}` },
              { accountCode: "1103", partyId, debit: 0, credit: amount, description: `\u062A\u0633\u0648\u06CC\u0647 \u0628\u0627 \u0686\u06A9 ${chequeNo}` }
            ],
            userId: req.user?.id ?? null
          });
        } else {
          createJournalEntry(db, {
            jalaliDate: issueDate,
            entryType: "AUTO_TREASURY",
            refType: "CHEQUE",
            refId: chequeId,
            description: `\u0635\u062F\u0648\u0631 \u0686\u06A9 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC \u0634\u0645\u0627\u0631\u0647 ${chequeNo}`,
            lines: [
              { accountCode: "2101", partyId, debit: amount, credit: 0, description: `\u062A\u0633\u0648\u06CC\u0647 \u0628\u062F\u0647\u06CC \u0628\u0627 \u0686\u06A9 ${chequeNo}` },
              { accountCode: "2102", debit: 0, credit: amount, description: `\u0627\u0633\u0646\u0627\u062F \u067E\u0631\u062F\u0627\u062E\u062A\u0646\u06CC \u0686\u06A9 ${chequeNo}` }
            ],
            userId: req.user?.id ?? null
          });
        }
      }
      logActivity(req.user, "CREATE", "CHEQUE", chequeId, `\u062B\u0628\u062A \u0686\u06A9 ${chequeNo} \u0628\u0647 \u0645\u0628\u0644\u063A ${amount}`);
    });
    res.status(201).json({ message: "\u0686\u06A9 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0686\u06A9" });
  }
});
treasuryRouter.post("/cheques/:id/status", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;
    withTransaction((db) => {
      const ch = db.prepare("SELECT * FROM cheques WHERE id = ?").get(id);
      if (!ch) throw new Error("\u0686\u06A9 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      if (ch.status !== "PENDING") throw new Error("\u0641\u0642\u0637 \u0686\u06A9\u200C\u0647\u0627\u06CC \u062F\u0631 \u062C\u0631\u06CC\u0627\u0646 \u0642\u0627\u0628\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0648\u0636\u0639\u06CC\u062A \u0647\u0633\u062A\u0646\u062F.");
      const amount = Number(ch.amount);
      const bankId = Number(ch.bank_account_id || 1);
      const partyId = ch.party_id ? Number(ch.party_id) : null;
      const chequeNo = String(ch.cheque_no);
      const jDate = getTodayJalali();
      if (status === "CLEARED") {
        if (ch.cheque_type === "RECEIVABLE") {
          db.prepare("UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?").run(amount, bankId);
          db.prepare(`
            INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('RECEIPT', 'BANK', ?, ?, ?, 'CHEQUE', ?, ?, ?)
          `).run(bankId, partyId, amount, jDate, `\u0648\u0635\u0648\u0644 \u0686\u06A9 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC ${chequeNo}`, req.user?.id ?? null);
          if (partyId) {
            createJournalEntry(db, {
              jalaliDate: jDate,
              entryType: "AUTO_TREASURY",
              refType: "CHEQUE_CLEAR",
              refId: id,
              description: `\u0648\u0635\u0648\u0644 \u0686\u06A9 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC ${chequeNo}`,
              lines: [
                { accountCode: "1102", debit: amount, credit: 0, description: `\u0648\u0627\u0631\u06CC\u0632 \u0648\u062C\u0647 \u0686\u06A9 ${chequeNo} \u0628\u0647 \u0628\u0627\u0646\u06A9` },
                { accountCode: "1104", debit: 0, credit: amount, description: `\u0628\u0633\u062A\u0646 \u0633\u0646\u062F \u062F\u0631\u06CC\u0627\u0641\u062A\u0646\u06CC \u0686\u06A9 ${chequeNo}` }
              ],
              userId: req.user?.id ?? null
            });
          }
        } else {
          const bk = db.prepare("SELECT current_balance FROM bank_accounts WHERE id = ?").get(bankId);
          if (bk.current_balance < amount) throw new Error("\u0645\u0648\u062C\u0648\u062F\u06CC \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC \u0628\u0631\u0627\u06CC \u067E\u0627\u0633 \u06A9\u0631\u062F\u0646 \u0686\u06A9 \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A.");
          db.prepare("UPDATE bank_accounts SET current_balance = current_balance - ? WHERE id = ?").run(amount, bankId);
          db.prepare(`
            INSERT INTO treasury_transactions (tx_type, source_type, source_id, party_id, amount, payment_method, jalali_date, description, user_id)
            VALUES ('PAYMENT', 'BANK', ?, ?, ?, 'CHEQUE', ?, ?, ?)
          `).run(bankId, partyId, amount, jDate, `\u067E\u0627\u0633 \u0634\u062F\u0646 \u0686\u06A9 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC ${chequeNo}`, req.user?.id ?? null);
          if (partyId) {
            createJournalEntry(db, {
              jalaliDate: jDate,
              entryType: "AUTO_TREASURY",
              refType: "CHEQUE_CLEAR",
              refId: id,
              description: `\u067E\u0627\u0633 \u0634\u062F\u0646 \u0686\u06A9 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC ${chequeNo}`,
              lines: [
                { accountCode: "2102", debit: amount, credit: 0, description: `\u0628\u0633\u062A\u0646 \u0633\u0646\u062F \u067E\u0631\u062F\u0627\u062E\u062A\u0646\u06CC \u0686\u06A9 ${chequeNo}` },
                { accountCode: "1102", debit: 0, credit: amount, description: `\u0628\u0631\u062F\u0627\u0634\u062A \u0627\u0632 \u0628\u0627\u0646\u06A9 \u0628\u0627\u0628\u062A \u0686\u06A9 ${chequeNo}` }
              ],
              userId: req.user?.id ?? null
            });
          }
        }
      } else if (status === "BOUNCED" && partyId) {
        if (ch.cheque_type === "RECEIVABLE") {
          createJournalEntry(db, {
            jalaliDate: jDate,
            entryType: "AUTO_TREASURY",
            refType: "CHEQUE_BOUNCE",
            refId: id,
            description: `\u0628\u0631\u06AF\u0634\u062A \u062E\u0648\u0631\u062F\u0646 \u0686\u06A9 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC ${chequeNo}`,
            lines: [
              { accountCode: "1103", partyId, debit: amount, credit: 0, description: `\u0628\u0631\u06AF\u0634\u062A \u0628\u062F\u0647\u06CC \u0628\u0627\u0628\u062A \u0686\u06A9 \u0628\u0631\u06AF\u0634\u062A\u06CC ${chequeNo}` },
              { accountCode: "1104", debit: 0, credit: amount, description: `\u062E\u0631\u0648\u062C \u0627\u0632 \u0627\u0633\u0646\u0627\u062F \u062F\u0631\u06CC\u0627\u0641\u062A\u0646\u06CC ${chequeNo}` }
            ],
            userId: req.user?.id ?? null
          });
        }
      }
      db.prepare("UPDATE cheques SET status = ? WHERE id = ?").run(status, id);
      logActivity(req.user, "CHEQUE_STATUS", "CHEQUE", id, `\u062A\u063A\u06CC\u06CC\u0631 \u0648\u0636\u0639\u06CC\u062A \u0686\u06A9 ${chequeNo} \u0628\u0647 ${status}`);
    });
    res.json({ message: "\u0648\u0636\u0639\u06CC\u062A \u0686\u06A9 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062A\u063A\u06CC\u06CC\u0631 \u0648\u0636\u0639\u06CC\u062A \u0686\u06A9" });
  }
});

// src/server/routes/accounting.ts
import { Router as Router5 } from "express";
var accountingRouter = Router5();
accountingRouter.get("/accounting/accounts", (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
      SELECT
        a.*,
        COALESCE((SELECT SUM(jl.debit) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id WHERE jl.account_id = a.id AND je.status = 'POSTED'), 0) as total_debit,
        COALESCE((SELECT SUM(jl.credit) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id WHERE jl.account_id = a.id AND je.status = 'POSTED'), 0) as total_credit
      FROM accounts a
      ORDER BY a.code ASC
    `).all();
  res.json(rows);
});
accountingRouter.post("/accounting/accounts", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  try {
    const { code, parent_code, level, name, account_type } = req.body;
    if (!code || !name || !account_type) {
      res.status(400).json({ error: "\u06A9\u062F \u062D\u0633\u0627\u0628\u060C \u0646\u0627\u0645 \u0648 \u0645\u0627\u0647\u06CC\u062A \u062D\u0633\u0627\u0628 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const resIns = db.prepare("INSERT INTO accounts (code, parent_code, level, name, account_type, is_system) VALUES (?, ?, ?, ?, ?, 0)").run(code.trim(), parent_code || "", level || 3, name.trim(), account_type);
    logActivity(req.user, "CREATE", "ACCOUNT", Number(resIns.lastInsertRowid), `\u062A\u0639\u0631\u06CC\u0641 \u062D\u0633\u0627\u0628 ${code} - ${name}`);
    res.status(201).json({ id: Number(resIns.lastInsertRowid), message: "\u062D\u0633\u0627\u0628 \u062C\u062F\u06CC\u062F \u062F\u0631 \u06A9\u062F\u06CC\u0646\u06AF \u062B\u0628\u062A \u0634\u062F." });
  } catch {
    res.status(400).json({ error: "\u06A9\u062F \u062D\u0633\u0627\u0628 \u062A\u06A9\u0631\u0627\u0631\u06CC \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
  }
});
accountingRouter.get("/accounting/journals", (req, res) => {
  const db = getDb();
  const type = req.query.type ? String(req.query.type) : "";
  let sql = `SELECT * FROM journal_entries WHERE 1=1`;
  const params = [];
  if (type) {
    sql += " AND entry_type = ?";
    params.push(type);
  }
  sql += " ORDER BY id DESC LIMIT 200";
  const entries = db.prepare(sql).all(...params);
  const lines = db.prepare(`
      SELECT jl.*, a.code as account_code, a.name as account_name, p.full_name as party_name
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      LEFT JOIN parties p ON p.id = jl.party_id
      ORDER BY jl.id ASC
    `).all();
  const lineMap = /* @__PURE__ */ new Map();
  for (const l of lines) {
    const eid = Number(l.entry_id);
    const arr = lineMap.get(eid) ?? [];
    arr.push(l);
    lineMap.set(eid, arr);
  }
  res.json(
    entries.map((e) => ({
      ...e,
      lines: lineMap.get(Number(e.id)) ?? []
    }))
  );
});
accountingRouter.post("/accounting/journals", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  try {
    const { jalaliDate, description, lines } = req.body;
    if (!description?.trim()) {
      res.status(400).json({ error: "\u0634\u0631\u062D \u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const entryId = withTransaction((db) => {
      const id = createJournalEntry(db, {
        jalaliDate: jalaliDate || getTodayJalali(),
        entryType: "MANUAL",
        refType: "MANUAL",
        description: description.trim(),
        lines,
        userId: req.user?.id ?? null
      });
      logActivity(req.user, "CREATE", "JOURNAL", id, `\u062B\u0628\u062A \u0633\u0646\u062F \u062F\u0633\u062A\u06CC: ${description}`);
      return id;
    });
    res.status(201).json({ id: entryId, message: "\u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0648 \u062A\u0631\u0627\u0632 \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC" });
  }
});
accountingRouter.post("/accounting/journals/:id/void", requireRole(["ADMIN", "ACCOUNTANT"]), (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const row = db.prepare("SELECT entry_no, entry_type, status FROM journal_entries WHERE id = ?").get(id);
    if (!row) {
      res.status(404).json({ error: "\u0633\u0646\u062F \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    if (row.entry_type !== "MANUAL" && row.entry_type !== "CLOSING") {
      res.status(400).json({ error: "\u0627\u0633\u0646\u0627\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0641\u0642\u0637 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0627\u0628\u0637\u0627\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u0633\u0646\u062F \u0645\u0631\u062C\u0639 \u0642\u0627\u0628\u0644 \u0627\u0628\u0637\u0627\u0644 \u0647\u0633\u062A\u0646\u062F." });
      return;
    }
    if (row.status === "VOIDED") {
      res.status(400).json({ error: "\u0627\u06CC\u0646 \u0633\u0646\u062F \u0642\u0628\u0644\u0627\u064B \u0627\u0628\u0637\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    db.prepare(`UPDATE journal_entries SET status = 'VOIDED' WHERE id = ?`).run(id);
    logActivity(req.user, "VOID", "JOURNAL", id, `\u0627\u0628\u0637\u0627\u0644 \u0633\u0646\u062F \u062F\u0633\u062A\u06CC \u0634\u0645\u0627\u0631\u0647 ${row.entry_no}`);
    res.json({ message: "\u0633\u0646\u062F \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0627\u0628\u0637\u0627\u0644 \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0628\u0637\u0627\u0644 \u0633\u0646\u062F" });
  }
});
accountingRouter.get("/accounting/ledger", (req, res) => {
  const db = getDb();
  const accountId = Number(req.query.accountId || 0);
  if (!accountId) {
    res.json({ account: null, lines: [] });
    return;
  }
  const account = db.prepare("SELECT * FROM accounts WHERE id = ?").get(accountId);
  const lines = db.prepare(`
      SELECT jl.*, je.entry_no, je.jalali_date, je.description as entry_description, p.full_name as party_name
      FROM journal_lines jl
      JOIN journal_entries je ON je.id = jl.entry_id
      LEFT JOIN parties p ON p.id = jl.party_id
      WHERE jl.account_id = ? AND je.status = 'POSTED'
      ORDER BY je.entry_no ASC, jl.id ASC
    `).all(accountId);
  res.json({ account, lines });
});
accountingRouter.get("/accounting/statements", (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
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
    `).all();
  const trialBalance = rows.map((r) => ({
    ...r,
    debit_balance: r.debit > r.credit ? r.debit - r.credit : 0,
    credit_balance: r.credit > r.debit ? r.credit - r.debit : 0
  }));
  const sumByType = (types) => rows.filter((r) => types.includes(r.account_type)).reduce((s, r) => s + (r.credit - r.debit), 0);
  const revenue = sumByType(["REVENUE"]);
  const cogsAndExpenses = -sumByType(["COGS", "EXPENSE"]);
  const netProfit = revenue - cogsAndExpenses;
  const assets = rows.filter((r) => r.account_type === "ASSET").map((r) => ({ ...r, balance: r.debit - r.credit }));
  const liabilities = rows.filter((r) => r.account_type === "LIABILITY").map((r) => ({ ...r, balance: r.credit - r.debit }));
  const equity = rows.filter((r) => r.account_type === "EQUITY").map((r) => ({ ...r, balance: r.credit - r.debit }));
  const totalAssets = assets.reduce((s, r) => s + r.balance, 0);
  const totalLiabilities = liabilities.reduce((s, r) => s + r.balance, 0);
  const totalEquity = equity.reduce((s, r) => s + r.balance, 0) + netProfit;
  res.json({
    trialBalance,
    pnl: {
      revenueAccounts: rows.filter((r) => r.account_type === "REVENUE").map((r) => ({ ...r, balance: r.credit - r.debit })),
      expenseAccounts: rows.filter((r) => r.account_type === "COGS" || r.account_type === "EXPENSE").map((r) => ({ ...r, balance: r.debit - r.credit })),
      totalRevenue: revenue,
      totalExpense: cogsAndExpenses,
      netProfit
    },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      netProfit,
      totalAssets,
      totalLiabilities,
      totalEquity
    }
  });
});
accountingRouter.post("/accounting/close-fiscal-year", requireRole(["ADMIN"]), (req, res) => {
  try {
    const { newFiscalTitle, startDateJalali, endDateJalali } = req.body;
    if (!newFiscalTitle?.trim() || !startDateJalali?.trim() || !endDateJalali?.trim()) {
      res.status(400).json({ error: "\u0639\u0646\u0648\u0627\u0646\u060C \u062A\u0627\u0631\u06CC\u062E \u0634\u0631\u0648\u0639 \u0648 \u067E\u0627\u06CC\u0627\u0646 \u0633\u0627\u0644 \u0645\u0627\u0644\u06CC \u062C\u062F\u06CC\u062F \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const result = withTransaction((db) => {
      const currentFyId = getActiveFiscalYearId(db);
      const jDate = getTodayJalali();
      const tempRows = db.prepare(`
          SELECT a.code, a.name, a.account_type,
            COALESCE(SUM(jl.debit), 0) as debit,
            COALESCE(SUM(jl.credit), 0) as credit
          FROM accounts a
          JOIN journal_lines jl ON jl.account_id = a.id
          JOIN journal_entries je ON je.id = jl.entry_id
          WHERE je.status = 'POSTED' AND je.fiscal_year_id = ? AND a.account_type IN ('REVENUE', 'COGS', 'EXPENSE')
          GROUP BY a.id
        `).all(currentFyId);
      const closingLines = [];
      let netProfit = 0;
      for (const r of tempRows) {
        const diff = r.credit - r.debit;
        if (Math.abs(diff) < 1) continue;
        netProfit += diff;
        if (diff > 0) {
          closingLines.push({ accountCode: r.code, debit: diff, credit: 0, description: `\u0628\u0633\u062A\u0646 \u062D\u0633\u0627\u0628 ${r.name}` });
        } else {
          closingLines.push({ accountCode: r.code, debit: 0, credit: -diff, description: `\u0628\u0633\u062A\u0646 \u062D\u0633\u0627\u0628 ${r.name}` });
        }
      }
      if (closingLines.length > 0 && Math.abs(netProfit) > 0) {
        closingLines.push({
          accountCode: "3102",
          debit: netProfit < 0 ? -netProfit : 0,
          credit: netProfit > 0 ? netProfit : 0,
          description: "\u0627\u0646\u062A\u0642\u0627\u0644 \u0633\u0648\u062F/\u0632\u06CC\u0627\u0646 \u062F\u0648\u0631\u0647 \u0628\u0647 \u0633\u0648\u062F \u0648 \u0632\u06CC\u0627\u0646 \u0627\u0646\u0628\u0627\u0634\u062A\u0647"
        });
        createJournalEntry(db, {
          jalaliDate: jDate,
          entryType: "CLOSING",
          refType: "FISCAL_CLOSE",
          refId: currentFyId,
          description: "\u0633\u0646\u062F \u0628\u0633\u062A\u0646 \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0645\u0648\u0642\u062A \u0648 \u0627\u0646\u062A\u0642\u0627\u0644 \u0628\u0647 \u0633\u0648\u062F \u0648 \u0632\u06CC\u0627\u0646 \u0627\u0646\u0628\u0627\u0634\u062A\u0647",
          lines: closingLines,
          userId: req.user?.id ?? null
        });
      }
      const permRows = db.prepare(`
          SELECT a.code, a.name,
            COALESCE(SUM(jl.debit - jl.credit), 0) as net
          FROM accounts a
          JOIN journal_lines jl ON jl.account_id = a.id
          JOIN journal_entries je ON je.id = jl.entry_id
          WHERE je.status = 'POSTED' AND a.account_type IN ('ASSET', 'LIABILITY', 'EQUITY')
          GROUP BY a.id
        `).all();
      db.prepare("UPDATE fiscal_years SET is_closed = 1, is_active = 0 WHERE id = ?").run(currentFyId);
      const newFyRes = db.prepare("INSERT INTO fiscal_years (title, start_date_jalali, end_date_jalali, is_closed, is_active) VALUES (?, ?, ?, 0, 1)").run(newFiscalTitle.trim(), startDateJalali.trim(), endDateJalali.trim());
      const newFyId = Number(newFyRes.lastInsertRowid);
      db.prepare("UPDATE store_settings SET active_fiscal_year_id = ? WHERE id = 1").run(newFyId);
      const openLines = permRows.filter((r) => Math.abs(r.net) >= 1).map((r) => ({
        accountCode: r.code,
        debit: r.net > 0 ? r.net : 0,
        credit: r.net < 0 ? -r.net : 0,
        description: `\u0645\u0627\u0646\u062F\u0647 \u0627\u0646\u062A\u0642\u0627\u0644\u06CC ${r.name}`
      }));
      if (openLines.length >= 2) {
        createJournalEntry(db, {
          jalaliDate: startDateJalali.trim(),
          entryType: "OPENING",
          refType: "FISCAL_OPEN",
          refId: newFyId,
          description: `\u0633\u0646\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u06CC\u0647 ${newFiscalTitle}`,
          lines: openLines,
          userId: req.user?.id ?? null
        });
      }
      logActivity(req.user, "FISCAL_CLOSE", "FISCAL_YEAR", newFyId, `\u0628\u0633\u062A\u0646 \u0633\u0627\u0644 \u0645\u0627\u0644\u06CC \u0642\u0628\u0644\u06CC \u0648 \u0627\u0641\u062A\u062A\u0627\u062D ${newFiscalTitle}`);
      return { newFiscalYearId: newFyId };
    });
    res.json({ ...result, message: "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0645\u0648\u0642\u062A \u0628\u0633\u062A\u0647 \u0634\u062F \u0648 \u0633\u0627\u0644 \u0645\u0627\u0644\u06CC \u062C\u062F\u06CC\u062F \u0628\u0627 \u0633\u0646\u062F \u0627\u0641\u062A\u062A\u0627\u062D\u06CC\u0647 \u0622\u063A\u0627\u0632 \u06AF\u0631\u062F\u06CC\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0633\u062A\u0646 \u0633\u0627\u0644 \u0645\u0627\u0644\u06CC" });
  }
});

// src/server/routes/dashboardAndAdmin.ts
import fs2 from "node:fs";
import path2 from "node:path";
import { Router as Router6 } from "express";
var dashboardAdminRouter = Router6();
dashboardAdminRouter.get("/dashboard", (_req, res) => {
  const db = getDb();
  const today = getTodayJalali();
  const monthPrefix = today.slice(0, 7);
  const todaySalesRow = db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date = ?`).get(today);
  const monthSalesRow = db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total, COUNT(*) as cnt FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date LIKE ?`).get(`${monthPrefix}%`);
  const grossProfitRow = db.prepare(`
      SELECT
        COALESCE(SUM(ii.total_price - ii.tax_amount), 0) as net_rev,
        COALESCE(SUM(ii.qty * ii.cost_price_at_sale), 0) as cogs
      FROM invoice_items ii
      JOIN invoices inv ON inv.id = ii.invoice_id
      WHERE inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED'
    `).get();
  const totalProductsRow = db.prepare(`
      SELECT
        COUNT(DISTINCT p.id) as product_count,
        COALESCE(SUM(ps.quantity), 0) as total_units
      FROM products p
      LEFT JOIN product_stocks ps ON ps.product_id = p.id
      WHERE p.is_active = 1
    `).get();
  const lowStockList = db.prepare(`
      SELECT p.id, p.code, p.name, p.min_stock, COALESCE(SUM(ps.quantity), 0) as current_stock
      FROM products p
      LEFT JOIN product_stocks ps ON ps.product_id = p.id
      WHERE p.is_active = 1
      GROUP BY p.id
      HAVING current_stock <= p.min_stock
      ORDER BY current_stock ASC
    `).all();
  const arRow = db.prepare(`
      SELECT COALESCE(SUM(jl.debit - jl.credit), 0) as total
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE a.code = '1103' AND je.status = 'POSTED'
    `).get();
  const apRow = db.prepare(`
      SELECT COALESCE(SUM(jl.credit - jl.debit), 0) as total
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE a.code = '2101' AND je.status = 'POSTED'
    `).get();
  const cashTotalRow = db.prepare(`SELECT COALESCE(SUM(current_balance), 0) as total FROM cashboxes WHERE is_active = 1`).get();
  const bankTotalRow = db.prepare(`SELECT COALESCE(SUM(current_balance), 0) as total FROM bank_accounts WHERE is_active = 1`).get();
  const dailyChart = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysJalali(today, -i);
    const r = db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date = ?`).get(d);
    dailyChart.push({ label: d.slice(5), fullDate: d, value: r.total });
  }
  const weeklyChart = [];
  for (let w = 3; w >= 0; w--) {
    const endD = addDaysJalali(today, -w * 7);
    const startD = addDaysJalali(today, -w * 7 - 6);
    const r = db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date >= ? AND jalali_date <= ?`).get(startD, endD);
    weeklyChart.push({ label: `\u0647\u0641\u062A\u0647 ${4 - w}`, range: `${startD.slice(5)} \u062A\u0627 ${endD.slice(5)}`, value: r.total });
  }
  const jy = Number(toEnglishDigits(today).split("/")[0]) || 1405;
  const jm = Number(toEnglishDigits(today).split("/")[1]) || 9;
  const monthNames = ["\u0641\u0631\u0648\u0631\u062F\u06CC\u0646", "\u0627\u0631\u062F\u06CC\u0628\u0647\u0634\u062A", "\u062E\u0631\u062F\u0627\u062F", "\u062A\u06CC\u0631", "\u0645\u0631\u062F\u0627\u062F", "\u0634\u0647\u0631\u06CC\u0648\u0631", "\u0645\u0647\u0631", "\u0622\u0628\u0627\u0646", "\u0622\u0630\u0631", "\u062F\u06CC", "\u0628\u0647\u0645\u0646", "\u0627\u0633\u0641\u0646\u062F"];
  const monthlyChart = [];
  for (let offset = 5; offset >= 0; offset--) {
    let m = jm - offset;
    let y = jy;
    if (m <= 0) {
      m += 12;
      y -= 1;
    }
    const prefix = `${y}/${String(m).padStart(2, "0")}`;
    const r = db.prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date LIKE ?`).get(`${prefix}%`);
    monthlyChart.push({ label: monthNames[m - 1], value: r.total });
  }
  const topProducts = db.prepare(`
      SELECT p.id, p.name, SUM(ii.qty) as total_qty, SUM(ii.total_price) as total_sales
      FROM invoice_items ii
      JOIN invoices inv ON inv.id = ii.invoice_id
      JOIN products p ON p.id = ii.product_id
      WHERE inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED'
      GROUP BY p.id
      ORDER BY total_sales DESC
      LIMIT 6
    `).all();
  const recentTransactions = db.prepare(`
      SELECT 'INVOICE' as source, i.id, i.invoice_no as ref_no, i.invoice_type as sub_type,
             i.jalali_date, i.total_amount as amount, p.full_name as party_name, i.status
      FROM invoices i
      LEFT JOIN parties p ON p.id = i.party_id
      ORDER BY i.id DESC
      LIMIT 10
    `).all();
  const upcomingCheques = db.prepare(`
      SELECT c.*, p.full_name as party_name
      FROM cheques c
      LEFT JOIN parties p ON p.id = c.party_id
      WHERE c.status = 'PENDING'
      ORDER BY c.due_date_jalali ASC
      LIMIT 5
    `).all();
  res.json({
    kpis: {
      todaySales: todaySalesRow.total,
      monthSales: monthSalesRow.total,
      grossProfit: grossProfitRow.net_rev - grossProfitRow.cogs,
      invoiceCount: monthSalesRow.cnt,
      productCount: totalProductsRow.product_count,
      totalStockUnits: totalProductsRow.total_units,
      lowStockCount: lowStockList.length,
      customerDebt: Math.max(0, arRow.total),
      supplierDebt: Math.max(0, apRow.total),
      cashBalance: cashTotalRow.total,
      bankBalance: bankTotalRow.total
    },
    charts: {
      daily: dailyChart,
      weekly: weeklyChart,
      monthly: monthlyChart
    },
    topProducts,
    lowStockList,
    recentTransactions,
    upcomingCheques
  });
});
dashboardAdminRouter.get("/reports/summary", (req, res) => {
  const db = getDb();
  const fromDate = String(req.query.from || "1300/01/01").trim();
  const toDate = String(req.query.to || "1499/12/29").trim();
  const salesByDay = db.prepare(`
      SELECT jalali_date, COUNT(*) as invoice_count, SUM(subtotal - discount_amount) as net_sales, SUM(tax_amount) as tax_total, SUM(total_amount) as gross_total
      FROM invoices
      WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date >= ? AND jalali_date <= ?
      GROUP BY jalali_date
      ORDER BY jalali_date DESC
    `).all(fromDate, toDate);
  const salesByMonth = db.prepare(`
      SELECT substr(jalali_date, 1, 7) as month_key, COUNT(*) as invoice_count, SUM(total_amount) as total_sales, SUM(tax_amount) as tax_total
      FROM invoices
      WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date >= ? AND jalali_date <= ?
      GROUP BY month_key
      ORDER BY month_key DESC
    `).all(fromDate, toDate);
  const purchasesSummary = db.prepare(`
      SELECT i.id, i.invoice_no, i.jalali_date, p.full_name as supplier_name, i.subtotal, i.tax_amount, i.shipping_cost, i.total_amount
      FROM invoices i
      LEFT JOIN parties p ON p.id = i.party_id
      WHERE i.invoice_type = 'PURCHASE' AND i.status = 'CONFIRMED' AND i.jalali_date >= ? AND i.jalali_date <= ?
      ORDER BY i.id DESC
    `).all(fromDate, toDate);
  const productSalesRank = db.prepare(`
      SELECT p.id, p.code, p.name,
        COALESCE(SUM(CASE WHEN inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED' AND inv.jalali_date >= ? AND inv.jalali_date <= ? THEN ii.qty ELSE 0 END), 0) as sold_qty,
        COALESCE(SUM(CASE WHEN inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED' AND inv.jalali_date >= ? AND inv.jalali_date <= ? THEN ii.total_price ELSE 0 END), 0) as revenue
      FROM products p
      LEFT JOIN invoice_items ii ON ii.product_id = p.id
      LEFT JOIN invoices inv ON inv.id = ii.invoice_id
      WHERE p.is_active = 1
      GROUP BY p.id
      ORDER BY sold_qty DESC
    `).all(fromDate, toDate, fromDate, toDate);
  const taxReport = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN invoice_type = 'SALE' AND status = 'CONFIRMED' THEN tax_amount ELSE 0 END), 0) as output_vat,
        COALESCE(SUM(CASE WHEN invoice_type = 'PURCHASE' AND status = 'CONFIRMED' THEN tax_amount ELSE 0 END), 0) as input_vat,
        COALESCE(SUM(CASE WHEN invoice_type = 'SALE' AND status = 'CONFIRMED' THEN subtotal - discount_amount ELSE 0 END), 0) as taxable_sales,
        COALESCE(SUM(CASE WHEN invoice_type = 'PURCHASE' AND status = 'CONFIRMED' THEN subtotal - discount_amount ELSE 0 END), 0) as taxable_purchases
      FROM invoices
      WHERE jalali_date >= ? AND jalali_date <= ?
    `).get(fromDate, toDate);
  const userPerformance = db.prepare(`
      SELECT COALESCE(u.full_name, '\u0633\u06CC\u0633\u062A\u0645') as user_name,
        COUNT(i.id) as invoice_count,
        COALESCE(SUM(i.total_amount), 0) as total_sales
      FROM invoices i
      LEFT JOIN users u ON u.id = i.user_id
      WHERE i.invoice_type = 'SALE' AND i.status = 'CONFIRMED' AND i.jalali_date >= ? AND i.jalali_date <= ?
      GROUP BY i.user_id
    `).all(fromDate, toDate);
  res.json({
    salesByDay,
    salesByMonth,
    purchasesSummary,
    productSalesRank,
    taxReport,
    userPerformance
  });
});
dashboardAdminRouter.get("/settings", (_req, res) => {
  const db = getDb();
  const settings = db.prepare("SELECT * FROM store_settings WHERE id = 1").get();
  const fiscalYears = db.prepare("SELECT * FROM fiscal_years ORDER BY id DESC").all();
  res.json({ settings, fiscalYears });
});
dashboardAdminRouter.put("/settings", requireRole(["ADMIN"]), (req, res) => {
  const b = req.body;
  const db = getDb();
  db.prepare(`
    UPDATE store_settings SET
      store_name = ?, economic_code = ?, national_id = ?, phone = ?, address = ?,
      currency_unit = ?, tax_rate = ?, negative_stock_allowed = ?, auto_lock_minutes = ?, invoice_footer = ?
    WHERE id = 1
  `).run(
    String(b.store_name || "\u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0646\u06AF\u06CC\u0646"),
    String(b.economic_code || ""),
    String(b.national_id || ""),
    String(b.phone || ""),
    String(b.address || ""),
    String(b.currency_unit || "\u062A\u0648\u0645\u0627\u0646"),
    Number(b.tax_rate ?? 10),
    b.negative_stock_allowed ? 1 : 0,
    Number(b.auto_lock_minutes ?? 15),
    String(b.invoice_footer || "")
  );
  logActivity(req.user, "UPDATE", "SETTINGS", 1, "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0631\u0648\u0634\u06AF\u0627\u0647");
  res.json({ message: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F." });
});
dashboardAdminRouter.get("/users", requireRole(["ADMIN"]), (_req, res) => {
  const db = getDb();
  const users = db.prepare("SELECT id, username, full_name, role, permissions_json, is_active, created_at FROM users ORDER BY id ASC").all();
  res.json(users);
});
dashboardAdminRouter.post("/users", requireRole(["ADMIN"]), (req, res) => {
  try {
    const { username, full_name, password, role } = req.body;
    if (!username?.trim() || !full_name?.trim() || !password || password.length < 4) {
      res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC\u060C \u0646\u0627\u0645 \u06A9\u0627\u0645\u0644 \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 (\u062D\u062F\u0627\u0642\u0644 \u06F4 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631) \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      return;
    }
    const db = getDb();
    const dup = db.prepare("SELECT id FROM users WHERE username = ?").get(username.trim());
    if (dup) {
      res.status(400).json({ error: "\u0627\u06CC\u0646 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0642\u0628\u0644\u0627\u064B \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    const ins = db.prepare("INSERT INTO users (username, full_name, password_hash, role, permissions_json, is_active) VALUES (?, ?, ?, ?, ?, 1)").run(username.trim(), full_name.trim(), hashPassword(password), role || "CASHIER", "[]");
    logActivity(req.user, "CREATE", "USER", Number(ins.lastInsertRowid), `\u062A\u0639\u0631\u06CC\u0641 \u06A9\u0627\u0631\u0628\u0631 \u062C\u062F\u06CC\u062F: ${username}`);
    res.status(201).json({ id: Number(ins.lastInsertRowid), message: "\u06A9\u0627\u0631\u0628\u0631 \u062C\u062F\u06CC\u062F \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062B\u0628\u062A \u0634\u062F." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062A\u0639\u0631\u06CC\u0641 \u06A9\u0627\u0631\u0628\u0631" });
  }
});
dashboardAdminRouter.put("/users/:id/toggle", requireRole(["ADMIN"]), (req, res) => {
  const id = Number(req.params.id);
  if (req.user?.id === id) {
    res.status(400).json({ error: "\u0627\u0645\u06A9\u0627\u0646 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u06A9\u0631\u062F\u0646 \u062D\u0633\u0627\u0628 \u062E\u0648\u062F\u062A\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F." });
    return;
  }
  const db = getDb();
  const u = db.prepare("SELECT is_active FROM users WHERE id = ?").get(id);
  if (!u) {
    res.status(404).json({ error: "\u06A9\u0627\u0631\u0628\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
    return;
  }
  db.prepare("UPDATE users SET is_active = ? WHERE id = ?").run(u.is_active ? 0 : 1, id);
  res.json({ is_active: u.is_active ? 0 : 1 });
});
dashboardAdminRouter.get("/activity-logs", requireRole(["ADMIN", "ACCOUNTANT"]), (_req, res) => {
  const db = getDb();
  res.json(db.prepare("SELECT * FROM activity_logs ORDER BY id DESC LIMIT 150").all());
});
dashboardAdminRouter.get("/admin/backups", requireRole(["ADMIN"]), (_req, res) => {
  if (!fs2.existsSync(BACKUPS_DIR)) fs2.mkdirSync(BACKUPS_DIR, { recursive: true });
  const files = fs2.readdirSync(BACKUPS_DIR).filter((f) => f.endsWith(".db")).map((f) => {
    const stat = fs2.statSync(path2.join(BACKUPS_DIR, f));
    return { filename: f, sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString() };
  }).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  res.json(files);
});
dashboardAdminRouter.post("/admin/backups", requireRole(["ADMIN"]), (req, res) => {
  try {
    const db = getDb();
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
    const filename = `neginhesab-backup-${stamp}.db`;
    const dest = resolveSafeBackupPath(filename);
    fs2.copyFileSync(DB_PATH, dest);
    logActivity(req.user, "BACKUP", "SYSTEM", null, `\u062A\u0647\u06CC\u0647 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646: ${filename}`);
    res.status(201).json({ filename, message: "\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u06CC\u062C\u0627\u062F \u0634\u062F." });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u062A\u0647\u06CC\u0647 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646" });
  }
});
dashboardAdminRouter.get("/admin/backups/:filename/download", requireRole(["ADMIN"]), (req, res) => {
  try {
    const filePath = resolveSafeBackupPath(req.params.filename);
    if (!fs2.existsSync(filePath)) {
      res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      return;
    }
    res.download(filePath);
  } catch {
    res.status(400).json({ error: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
  }
});
dashboardAdminRouter.post("/admin/restore", requireRole(["ADMIN"]), (req, res) => {
  try {
    const { filename, base64Data } = req.body;
    let sourceBuffer;
    if (filename) {
      const safePath = resolveSafeBackupPath(filename);
      if (!fs2.existsSync(safePath)) {
        res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        return;
      }
      sourceBuffer = fs2.readFileSync(safePath);
    } else if (base64Data) {
      sourceBuffer = Buffer.from(base64Data, "base64");
    } else {
      res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    const magic = sourceBuffer.subarray(0, 16).toString("utf8");
    if (!magic.startsWith("SQLite format 3")) {
      res.status(400).json({ error: "\u0641\u0627\u06CC\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06CC\u06A9 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 SQLite \u0646\u06CC\u0633\u062A." });
      return;
    }
    const preRestore = resolveSafeBackupPath(`pre-restore-${Date.now()}.db`);
    if (fs2.existsSync(DB_PATH)) {
      fs2.copyFileSync(DB_PATH, preRestore);
    }
    closeDb();
    for (const suffix of ["-wal", "-shm"]) {
      if (fs2.existsSync(DB_PATH + suffix)) fs2.unlinkSync(DB_PATH + suffix);
    }
    fs2.writeFileSync(DB_PATH, sourceBuffer);
    reopenDb();
    logActivity(req.user, "RESTORE", "SYSTEM", null, "\u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u06A9\u0627\u0645\u0644 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0627\u0632 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646");
    res.json({ message: "\u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F." });
  } catch (err) {
    reopenDb();
    res.status(500).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0627\u0637\u0644\u0627\u0639\u0627\u062A" });
  }
});
var RELEASE_DIR = path2.resolve(process.cwd(), "release");
function findWindowsExe() {
  if (!fs2.existsSync(RELEASE_DIR)) return null;
  const files = fs2.readdirSync(RELEASE_DIR).filter((f) => f.endsWith(".exe") && !f.includes("__uninstaller"));
  if (files.length === 0) return null;
  const sorted = files.map((f) => {
    const fullPath = path2.resolve(RELEASE_DIR, f);
    return { filename: f, fullPath, sizeBytes: fs2.statSync(fullPath).size };
  }).filter((x) => x.fullPath.startsWith(RELEASE_DIR + path2.sep) && x.sizeBytes > 1024 * 1024).sort((a, b) => b.sizeBytes - a.sizeBytes);
  return sorted[0] ?? null;
}
dashboardAdminRouter.get("/admin/windows-exe/status", requireRole(["ADMIN"]), (_req, res) => {
  const exe = findWindowsExe();
  if (!exe) {
    res.json({ available: false, filename: "", sizeMB: 0 });
    return;
  }
  res.json({
    available: true,
    filename: exe.filename,
    sizeMB: Math.round(exe.sizeBytes / (1024 * 1024) * 10) / 10
  });
});
dashboardAdminRouter.get("/admin/windows-exe/download", requireRole(["ADMIN"]), (_req, res) => {
  const exe = findWindowsExe();
  if (!exe) {
    res.status(404).json({ error: "\u0641\u0627\u06CC\u0644 \u0627\u062C\u0631\u0627\u06CC\u06CC \u0648\u06CC\u0646\u062F\u0648\u0632 \u0647\u0646\u0648\u0632 \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
    return;
  }
  res.download(exe.fullPath, exe.filename);
});
var FALLBACK_BAT_CONTENT = [
  "@echo off",
  "chcp 65001 >nul",
  "setlocal",
  'cd /d "%~dp0"',
  "echo ============================================",
  "echo   NeginHesab - Windows Installer Builder",
  "echo ============================================",
  "where node >nul 2>nul",
  "if errorlevel 1 (",
  "  echo [ERROR] Node.js not found. Please install Node.js 22+ from https://nodejs.org",
  "  pause",
  "  exit /b 1",
  ")",
  'if not exist "node_modules" (',
  "  call npm install",
  "  if errorlevel 1 exit /b 1",
  ")",
  "call npm run build",
  "if errorlevel 1 exit /b 1",
  "call npm run build:server",
  "if errorlevel 1 exit /b 1",
  "call npx electron-builder --win --x64 --config electron-builder-win.yml",
  "if errorlevel 1 exit /b 1",
  'if exist "release" start "" "release"',
  "pause"
].join("\r\n");
dashboardAdminRouter.get("/admin/windows-bat/download", requireRole(["ADMIN"]), (_req, res) => {
  const appDir = process.env.NEGINHESAB_APP_DIR || process.cwd();
  const batPath = path2.resolve(appDir, "build-windows.bat");
  const raw = fs2.existsSync(batPath) ? fs2.readFileSync(batPath, "utf8") : FALLBACK_BAT_CONTENT;
  const content = raw.replace(/\r?\n/g, "\r\n");
  res.setHeader("Content-Type", "application/x-bat; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="build-windows.bat"');
  res.send(content);
});
var FALLBACK_INSTALL_BAT_CONTENT = [
  "@echo off",
  "chcp 65001 >nul",
  "setlocal EnableExtensions",
  "echo ============================================",
  "echo   NeginHesab - Windows Direct Installer",
  "echo ============================================",
  "echo.",
  'set "SCRIPT_DIR=%~dp0"',
  'if "%SCRIPT_DIR:~-1%"=="\\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"',
  'set "DOWNLOADS_DIR=%USERPROFILE%\\Downloads"',
  'set "INSTALL_DIR=%LOCALAPPDATA%\\Programs\\NeginHesab"',
  'set "TARGET_EXE=%INSTALL_DIR%\\NeginHesab.exe"',
  'set "FOUND_SETUP="',
  'set "FOUND_EXE="',
  "call :find_binaries",
  "if defined FOUND_SETUP goto :run_setup",
  "if defined FOUND_EXE goto :install_portable",
  'if exist "%SCRIPT_DIR%\\package.json" goto :build_and_install',
  "echo [ERROR] NeginHesab executable was not found.",
  'echo Please download "NeginHesab-1.0.0.exe" from the NeginHesab app into this folder or Downloads, then run this installer again.',
  "pause",
  "exit /b 1",
  ":find_binaries",
  'for %%D in ("%SCRIPT_DIR%" "%SCRIPT_DIR%\\release" "%DOWNLOADS_DIR%") do (',
  '  if exist "%%~D" (',
  '    for %%F in ("%%~D\\NeginHesab Setup*.exe") do (if exist "%%~F" set "FOUND_SETUP=%%~F")',
  '    for %%F in ("%%~D\\NeginHesab-*.exe" "%%~D\\NeginHesab.exe") do (if exist "%%~F" (echo %%~nxF | findstr /I "Setup uninstaller" >nul || set "FOUND_EXE=%%~F"))',
  "  )",
  ")",
  "goto :eof",
  ":run_setup",
  'start "" "%FOUND_SETUP%"',
  "exit /b 0",
  ":build_and_install",
  "where node >nul 2>nul || (echo [ERROR] Node.js not found. & pause & exit /b 1)",
  'pushd "%SCRIPT_DIR%"',
  'if not exist "node_modules" (call npm install || goto :build_fail)',
  "call npm run build || goto :build_fail",
  "call npm run build:server || goto :build_fail",
  "call npx electron-builder --win --x64 --config electron-builder-win.yml || goto :build_fail",
  "popd",
  "call :find_binaries",
  "if defined FOUND_SETUP goto :run_setup",
  "if defined FOUND_EXE goto :install_portable",
  "pause",
  "exit /b 1",
  ":build_fail",
  "popd",
  "pause",
  "exit /b 1",
  ":install_portable",
  'taskkill /IM "NeginHesab.exe" /F >nul 2>nul',
  'if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"',
  'copy /Y "%FOUND_EXE%" "%TARGET_EXE%" >nul || (pause & exit /b 1)',
  `powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $s1 = $ws.CreateShortcut((Join-Path $desk 'NeginHesab.lnk')); $s1.TargetPath = $env:TARGET_EXE; $s1.WorkingDirectory = $env:INSTALL_DIR; $s1.Save(); $prog = Join-Path ([Environment]::GetFolderPath('Programs')) 'NeginHesab'; New-Item -ItemType Directory -Force -Path $prog | Out-Null; $s2 = $ws.CreateShortcut((Join-Path $prog 'NeginHesab.lnk')); $s2.TargetPath = $env:TARGET_EXE; $s2.WorkingDirectory = $env:INSTALL_DIR; $s2.Save()"`,
  'start "" "%TARGET_EXE%"',
  "exit /b 0"
].join("\r\n");
dashboardAdminRouter.get("/admin/windows-install-bat/download", requireRole(["ADMIN"]), (_req, res) => {
  const appDir = process.env.NEGINHESAB_APP_DIR || process.cwd();
  const batPath = path2.resolve(appDir, "install-windows.bat");
  const raw = fs2.existsSync(batPath) ? fs2.readFileSync(batPath, "utf8") : FALLBACK_INSTALL_BAT_CONTENT;
  const content = raw.replace(/\r?\n/g, "\r\n");
  res.setHeader("Content-Type", "application/x-bat; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="install-windows.bat"');
  res.send(content);
});

// server.ts
async function startServer(preferredPort) {
  const db = getDb();
  initializeSchema(db);
  seedInitialData(db);
  const app = express();
  app.use(express.json({ limit: "25mb" }));
  app.get("/api/auth/status", (_req, res) => {
    const countRow = getDb().prepare("SELECT COUNT(*) as cnt FROM users").get();
    const envPasscodeActive = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const settings = getDb().prepare("SELECT store_name, auto_lock_minutes FROM store_settings WHERE id = 1").get();
    res.json({
      needsSetup: countRow.cnt === 0 && !envPasscodeActive,
      envPasscodeActive,
      storeName: settings?.store_name || "\u0646\u06AF\u06CC\u0646\u200C\u062D\u0633\u0627\u0628",
      autoLockMinutes: settings?.auto_lock_minutes || 15
    });
  });
  app.post("/api/auth/bootstrap", (req, res) => {
    try {
      const { username, full_name, password, store_name } = req.body;
      if (!username?.trim() || !full_name?.trim() || !password || password.length < 4) {
        res.status(400).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC\u060C \u0646\u0627\u0645 \u06A9\u0627\u0645\u0644 \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 (\u062D\u062F\u0627\u0642\u0644 \u06F4 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631) \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
        return;
      }
      const created = withTransaction((txDb) => {
        const count = txDb.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt;
        if (count > 0) {
          throw new Error("\u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0642\u0628\u0644\u0627\u064B \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A.");
        }
        const ins = txDb.prepare(`INSERT INTO users (username, full_name, password_hash, role, permissions_json, is_active) VALUES (?, ?, ?, 'ADMIN', '[]', 1)`).run(username.trim(), full_name.trim(), hashPassword(password));
        if (store_name?.trim()) {
          txDb.prepare("UPDATE store_settings SET store_name = ? WHERE id = 1").run(store_name.trim());
        }
        return {
          id: Number(ins.lastInsertRowid),
          username: username.trim(),
          full_name: full_name.trim(),
          role: "ADMIN",
          permissions: []
        };
      });
      const token = signSessionToken(created);
      logActivity(created, "BOOTSTRAP", "USER", created.id, "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0627\u0648\u0644\u06CC\u0647 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645");
      res.status(201).json({ token, user: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "\u062E\u0637\u0627 \u062F\u0631 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631" });
    }
  });
  app.post("/api/auth/login", (req, res) => {
    const { username, password } = req.body;
    if (!password) {
      res.status(400).json({ error: "\u0644\u0637\u0641\u0627\u064B \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." });
      return;
    }
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      if (a.length === b.length && crypto2.timingSafeEqual(a, b)) {
        const adminUser = {
          id: 0,
          username: username?.trim() || "admin",
          full_name: "\u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F \u0633\u06CC\u0633\u062A\u0645",
          role: "ADMIN",
          permissions: []
        };
        const token2 = signSessionToken(adminUser);
        res.json({ token: token2, user: adminUser });
        return;
      }
    }
    const cleanUser = String(username || "").trim();
    const row = getDb().prepare("SELECT id, username, full_name, password_hash, role, permissions_json, is_active FROM users WHERE username = ?").get(cleanUser);
    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A." });
      return;
    }
    if (!row.is_active) {
      res.status(403).json({ error: "\u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A." });
      return;
    }
    const user = {
      id: row.id,
      username: row.username,
      full_name: row.full_name,
      role: row.role,
      permissions: JSON.parse(row.permissions_json || "[]")
    };
    const token = signSessionToken(user);
    logActivity(user, "LOGIN", "USER", user.id, "\u0648\u0631\u0648\u062F \u0645\u0648\u0641\u0642 \u0628\u0647 \u0646\u0631\u0645\u200C\u0627\u0641\u0632\u0627\u0631");
    res.json({ token, user });
  });
  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });
  app.use("/api", requireAuth, inventoryRouter);
  app.use("/api", requireAuth, invoicesRouter);
  app.use("/api", requireAuth, partiesRouter);
  app.use("/api", requireAuth, treasuryRouter);
  app.use("/api", requireAuth, accountingRouter);
  app.use("/api", requireAuth, dashboardAdminRouter);
  if (process.env.NODE_ENV === "production") {
    const appDir = process.env.NEGINHESAB_APP_DIR || path3.resolve(path3.dirname(fileURLToPath(import.meta.url)), "..");
    const distDir = path3.resolve(appDir, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path3.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  const targetPort = preferredPort ?? Number(process.env.PORT || 3e3);
  const host = process.env.NEGINHESAB_ELECTRON ? "127.0.0.1" : "0.0.0.0";
  return await new Promise((resolve) => {
    const server = app.listen(targetPort, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : targetPort;
      console.log(`NeginHesab Server running on http://${host}:${actualPort}`);
      resolve({
        port: actualPort,
        close: () => server.close()
      });
    });
  });
}
if (!process.env.NEGINHESAB_ELECTRON_EMBEDDED) {
  startServer();
}
export {
  startServer
};
