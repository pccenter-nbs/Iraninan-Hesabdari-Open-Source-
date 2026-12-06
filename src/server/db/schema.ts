import type { DatabaseSync } from 'node:sqlite';

export function initializeSchema(db: DatabaseSync): void {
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
      store_name TEXT NOT NULL DEFAULT 'فروشگاه نمونه نگین',
      economic_code TEXT DEFAULT '',
      national_id TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      currency_unit TEXT NOT NULL DEFAULT 'تومان',
      tax_rate REAL NOT NULL DEFAULT 10,
      negative_stock_allowed INTEGER NOT NULL DEFAULT 0,
      auto_lock_minutes INTEGER NOT NULL DEFAULT 15,
      active_fiscal_year_id INTEGER DEFAULT 1,
      invoice_footer TEXT DEFAULT 'با تشکر از خرید شما — مرجوعی کالا تنها با ارائه فاکتور تا ۴۸ ساعت امکان‌پذیر است.'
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
