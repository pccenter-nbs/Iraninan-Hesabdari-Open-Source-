import type { DatabaseSync } from 'node:sqlite';
import { addDaysJalali, getTodayJalali, toEnglishDigits } from '../../utils/jalali.ts';

export function seedInitialData(db: DatabaseSync): void {
  const existingAccounts = db.prepare('SELECT COUNT(*) as cnt FROM accounts').get() as { cnt: number };
  if (existingAccounts.cnt > 0) {
    return;
  }

  const today = getTodayJalali();
  const jy = Number(toEnglishDigits(today).split('/')[0]) || 1405;

  // 1. Fiscal Year & Store Settings
  db.prepare(`
    INSERT INTO fiscal_years (id, title, start_date_jalali, end_date_jalali, is_closed, is_active)
    VALUES (1, ?, ?, ?, 0, 1)
  `).run(`سال مالی ${jy}`, `${jy}/01/01`, `${jy}/12/29`);

  db.prepare(`
    INSERT INTO store_settings (id, store_name, economic_code, national_id, phone, address, currency_unit, tax_rate, negative_stock_allowed, auto_lock_minutes, active_fiscal_year_id)
    VALUES (1, 'فروشگاه و بازرگانی نگین پارس', '۴۱۱۱۲۲۳۳۴۴۵۵', '۱۰۱۰۹۹۸۸۷۷۶', '۰۲۱-۸۸۷۷۶۶۵۵', 'تهران، خیابان ولیعصر، پلاک ۴۱۲', 'تومان', 10, 0, 15, 1)
  `).run();

  // 2. Standard Iranian Accounting Chart (کدینگ کل و معین)
  const accountsData: Array<[string, string, number, string, string, number]> = [
    ['1', '', 1, 'دارایی‌ها', 'ASSET', 1],
    ['11', '1', 2, 'دارایی‌های جاری', 'ASSET', 1],
    ['1101', '11', 3, 'صندوق و تنخواه', 'ASSET', 1],
    ['1102', '11', 3, 'موجودی بانک‌ها', 'ASSET', 1],
    ['1103', '11', 3, 'حساب‌های دریافتنی (بدهکاران تجاری)', 'ASSET', 1],
    ['1104', '11', 3, 'اسناد دریافتنی (چک‌های نزد صندوق)', 'ASSET', 1],
    ['1105', '11', 3, 'موجودی کالا در انبار', 'ASSET', 1],

    ['2', '', 1, 'بدهی‌ها', 'LIABILITY', 1],
    ['21', '2', 2, 'بدهی‌های جاری', 'LIABILITY', 1],
    ['2101', '21', 3, 'حساب‌های پرداختنی (تأمین‌کنندگان)', 'LIABILITY', 1],
    ['2102', '21', 3, 'اسناد پرداختنی (چک‌های صادره)', 'LIABILITY', 1],
    ['2103', '21', 3, 'مالیات بر ارزش افزوده پرداختنی', 'LIABILITY', 1],

    ['3', '', 1, 'حقوق صاحبان سرمایه', 'EQUITY', 1],
    ['31', '3', 2, 'سرمایه و اندوخته', 'EQUITY', 1],
    ['3101', '31', 3, 'سرمایه اولیه فروشگاه', 'EQUITY', 1],
    ['3102', '31', 3, 'سود و زیان انباشته', 'EQUITY', 1],

    ['4', '', 1, 'درآمدها', 'REVENUE', 1],
    ['41', '4', 2, 'درآمد عملیات اصلی', 'REVENUE', 1],
    ['4101', '41', 3, 'فروش کالا', 'REVENUE', 1],
    ['4102', '41', 3, 'برگشت از فروش و تخفیفات', 'REVENUE', 1],
    ['4103', '41', 3, 'درآمد حمل و خدمات جانبی', 'REVENUE', 1],

    ['5', '', 1, 'بهای تمام‌شده و هزینه‌ها', 'COGS', 1],
    ['51', '5', 2, 'بهای تمام‌شده کالای فروش‌رفته', 'COGS', 1],
    ['5101', '51', 3, 'بهای تمام‌شده کالای فروش‌رفته', 'COGS', 1],
    ['52', '5', 2, 'هزینه‌های عملیاتی و عمومی', 'EXPENSE', 1],
    ['5201', '52', 3, 'هزینه‌های حمل و بسته‌بندی خرید', 'EXPENSE', 1],
    ['5202', '52', 3, 'هزینه‌های جاری فروشگاه (اجاره، حقوق، قبوض)', 'EXPENSE', 1],
  ];

  const insertAccount = db.prepare(`
    INSERT INTO accounts (code, parent_code, level, name, account_type, is_system)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const acc of accountsData) {
    insertAccount.run(...acc);
  }

  // 3. Warehouses, Categories, Units
  db.prepare(`INSERT INTO warehouses (id, code, name, address, is_default) VALUES (1, 'WH-01', 'انبار مرکزی فروشگاه', 'طبقه همکف - قفسه اصلی', 1)`).run();
  db.prepare(`INSERT INTO warehouses (id, code, name, address, is_default) VALUES (2, 'WH-02', 'انبار پشتیبان (توزیع)', 'سوله شماره ۲', 0)`).run();

  const categories = ['تجهیزات دیجیتال', 'لوازم جانبی', 'تجهیزات اداری و فروشگاهی', 'کالای مصرفی'];
  for (const c of categories) {
    db.prepare(`INSERT INTO categories (name) VALUES (?)`).run(c);
  }

  const units = [
    ['عدد', 'عدد'],
    ['بسته', 'بسته'],
    ['کارتن', 'کارتن'],
    ['کیلوگرم', 'کیلو'],
    ['متر', 'متر'],
  ];
  for (const [name, symbol] of units) {
    db.prepare(`INSERT INTO units (name, symbol) VALUES (?, ?)`).run(name, symbol);
  }

  // 4. Cashboxes & Bank Accounts
  db.prepare(`INSERT INTO cashboxes (id, name, initial_balance, current_balance) VALUES (1, 'صندوق اصلی فروش', 25000000, 25000000)`).run();
  db.prepare(`INSERT INTO bank_accounts (id, bank_name, account_number, card_number, iban, initial_balance, current_balance) VALUES (1, 'بانک ملت - حساب جاری', '4455889912', '6104-3378-1122-4455', 'IR120120000000004455889912', 145000000, 145000000)`).run();
  db.prepare(`INSERT INTO bank_accounts (id, bank_name, account_number, card_number, iban, initial_balance, current_balance) VALUES (2, 'بانک سامان - متصل به کارت‌خوان', '8812003341', '6219-8610-5544-9900', 'IR450560000000008812003341', 62000000, 62000000)`).run();

  // 5. Parties (Customers & Suppliers)
  const parties: Array<[string, string, string, string, string, string, string, number, string]> = [
    ['CUSTOMER', 'C-100', 'مشتری نقدی / عبوری', '', 'تهران', '', '', 0, 'حساب پیش‌فرض فروش نقدی'],
    ['CUSTOMER', 'C-101', 'شرکت فناوری آریاگستر', '09123456789', 'تهران، سعادت‌آباد، بلوار دریا', '0078899112', '411334455667', 200000000, 'مشتری ویژه همکار'],
    ['CUSTOMER', 'C-102', 'فروشگاه زنجیره‌ای سپهر', '09127778899', 'کرج، بلوار مطهری', '0321122334', '', 120000000, 'تسویه ماهانه'],
    ['CUSTOMER', 'C-103', 'مهندس رضا محمدی', '09195554433', 'تهران، پونک', '0065544332', '', 40000000, ''],
    ['SUPPLIER', 'S-201', 'بازرگانی قطعات رایان', '02166778899', 'تهران، پاساژ رضا، طبقه ۳', '', '411998877665', 500000000, 'تأمین‌کننده اصلی بارکدخوان و تجهیزات'],
    ['SUPPLIER', 'S-202', 'تولیدی و پخش کاغذ پارس', '02155443322', 'جاده مخصوص، کیلومتر ۱۲', '', '14008877665', 300000000, 'رول حرارتی و ملزومات'],
  ];
  const insertParty = db.prepare(`
    INSERT INTO parties (party_type, code, full_name, phone, address, national_id, economic_code, credit_limit, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const p of parties) {
    insertParty.run(...p);
  }

  // 6. Products & Initial Stock
  const products: Array<[string, string, string, number, number, number, number, number, number, number, number, number, number]> = [
    ['1001', '6260010010011', 'بارکدخوان لیزری هانی‌ول مدل ۱۲۵۰', 3, 1, 2400000, 3150000, 2950000, 2850000, 4, 1, 0, 18],
    ['1002', '6260010010028', 'فیش‌پرینتر حرارتی اپسون ۸۰ میلی‌متری', 3, 1, 6800000, 8400000, 7950000, 7700000, 3, 1, 0, 11],
    ['1003', '6260010010035', 'رول کاغذ حرارتی ۸۰×۸۰ (بسته ۱۰ عددی)', 4, 2, 390000, 520000, 480000, 460000, 15, 0, 0, 46],
    ['1004', '6260010010042', 'کشوی پول فلزی ۵ خانه برقی', 3, 1, 3100000, 3950000, 3700000, 3600000, 3, 0, 0, 9],
    ['1005', '6260010010059', 'ترازوی دیجیتال فروشگاهی ۳۰ کیلویی پند', 3, 1, 9500000, 11800000, 11200000, 10900000, 2, 1, 0, 5],
    ['1006', '6260010010066', 'کیبورد مکانیکی اداری لاجیتک K120', 2, 1, 680000, 920000, 860000, 830000, 8, 0, 0, 24],
    ['1007', '6260010010073', 'ماوس بی‌سیم ارگونومیک ریپو', 2, 1, 490000, 690000, 640000, 610000, 10, 0, 0, 3],
    ['1008', '6260010010080', 'کابل شبکه Cat6 لگراند (متری)', 2, 5, 28000, 42000, 38000, 35000, 50, 0, 0, 220],
    ['1009', '6260010010097', 'مودم روتر بی‌سیم تی‌پی‌لینک Archer', 1, 1, 2150000, 2750000, 2600000, 2500000, 5, 1, 0, 2],
    ['1010', '6260010010103', 'باتری قلمی آلکالاین کملیون (کارتن ۲۴ عددی)', 4, 3, 620000, 820000, 770000, 740000, 6, 0, 1, 14],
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
    VALUES (?, 1, 'INITIAL', ?, ?, 'OPENING', 'موجودی اولیه افتتاحیه', ?)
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

  // Opening Accounting Entry (ثبت افتتاحیه حسابداری)
  const accCash = (db.prepare("SELECT id FROM accounts WHERE code='1101'").get() as { id: number }).id;
  const accBank = (db.prepare("SELECT id FROM accounts WHERE code='1102'").get() as { id: number }).id;
  const accInv = (db.prepare("SELECT id FROM accounts WHERE code='1105'").get() as { id: number }).id;
  const accCapital = (db.prepare("SELECT id FROM accounts WHERE code='3101'").get() as { id: number }).id;

  const openingTotal = 25000000 + 145000000 + 62000000 + totalInventoryValue;
  const entryRes = db.prepare(`
    INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, description, status)
    VALUES (1, ?, 1, 'OPENING', 'OPENING', 'سند افتتاحیه سال مالی — موجودی نقد، بانک و انبار', 'POSTED')
  `).run(addDaysJalali(today, -14));
  const openEntryId = Number(entryRes.lastInsertRowid);
  const insertJLine = db.prepare(`INSERT INTO journal_lines (entry_id, account_id, party_id, debit, credit, description) VALUES (?, ?, NULL, ?, ?, ?)`);
  insertJLine.run(openEntryId, accCash, 25000000, 0, 'موجودی اولیه صندوق');
  insertJLine.run(openEntryId, accBank, 207000000, 0, 'موجودی اولیه حساب‌های بانکی');
  insertJLine.run(openEntryId, accInv, totalInventoryValue, 0, 'ارزش موجودی اولیه انبار');
  insertJLine.run(openEntryId, accCapital, 0, openingTotal, 'سرمایه اولیه فروشگاه');

  // 7. Seed a few realistic historical sales & purchase invoices over the last 7 days so charts/reports are alive
  const accAr = (db.prepare("SELECT id FROM accounts WHERE code='1103'").get() as { id: number }).id;
  const accAp = (db.prepare("SELECT id FROM accounts WHERE code='2101'").get() as { id: number }).id;
  const accVat = (db.prepare("SELECT id FROM accounts WHERE code='2103'").get() as { id: number }).id;
  const accSales = (db.prepare("SELECT id FROM accounts WHERE code='4101'").get() as { id: number }).id;
  const accCogs = (db.prepare("SELECT id FROM accounts WHERE code='5101'").get() as { id: number }).id;

  const sampleSales = [
    { daysAgo: 6, invNo: 'F-1001', partyId: 2, prodId: 2, qty: 2, price: 8400000, buy: 6800000, cash: 5000000, pos: 10000000, credit: 3480000 },
    { daysAgo: 4, invNo: 'F-1002', partyId: 1, prodId: 1, qty: 3, price: 3150000, buy: 2400000, cash: 3395000, pos: 7000000, credit: 0 },
    { daysAgo: 2, invNo: 'F-1003', partyId: 3, prodId: 5, qty: 1, price: 11800000, buy: 9500000, cash: 0, pos: 6000000, credit: 6980000 },
    { daysAgo: 1, invNo: 'F-1004', partyId: 1, prodId: 3, qty: 12, price: 520000, buy: 390000, cash: 6864000, pos: 0, credit: 0 },
    { daysAgo: 0, invNo: 'F-1005', partyId: 4, prodId: 4, qty: 2, price: 3950000, buy: 3100000, cash: 2690000, pos: 6000000, credit: 0 },
  ];

  let entryNo = 2;
  for (const s of sampleSales) {
    const sDate = addDaysJalali(today, -s.daysAgo);
    const subtotal = s.qty * s.price;
    const tax = Math.round(subtotal * 0.1);
    const total = subtotal + tax;
    const invRes = db.prepare(`
      INSERT INTO invoices (invoice_no, invoice_type, is_official, party_id, warehouse_id, jalali_date, subtotal, discount_percent, discount_amount, tax_amount, shipping_cost, extra_costs, total_amount, paid_cash, paid_pos, paid_bank, credit_amount, cashbox_id, bank_account_id, status, note)
      VALUES (?, 'SALE', 1, ?, 1, ?, ?, 0, 0, ?, 0, 0, ?, ?, ?, 0, ?, 1, 2, 'CONFIRMED', 'فاکتور فروش نمونه')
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
    `).run(s.prodId, -s.qty, s.buy, invId, `فروش طبق فاکتور ${s.invNo}`, sDate);

    if (s.cash > 0) {
      db.prepare(`UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = 1`).run(s.cash);
      db.prepare(`
        INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, invoice_id, amount, payment_method, jalali_date, description)
        VALUES ('RECEIPT', 'CASHBOX', 1, ?, ?, ?, 'CASH', ?, ?)
      `).run(s.partyId, invId, s.cash, sDate, `دریافت نقدی بابت فاکتور ${s.invNo}`);
    }
    if (s.pos > 0) {
      db.prepare(`UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = 2`).run(s.pos);
      db.prepare(`
        INSERT INTO treasury_transactions (tx_type, target_type, target_id, party_id, invoice_id, amount, payment_method, jalali_date, description)
        VALUES ('RECEIPT', 'BANK', 2, ?, ?, ?, 'POS', ?, ?)
      `).run(s.partyId, invId, s.pos, sDate, `دریافت کارت‌خوان بابت فاکتور ${s.invNo}`);
    }

    const jRes = db.prepare(`
      INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, ref_id, description, status)
      VALUES (?, ?, 1, 'AUTO_SALE', 'INVOICE', ?, ?, 'POSTED')
    `).run(entryNo++, sDate, invId, `سند خودکار فروش فاکتور ${s.invNo}`);
    const jId = Number(jRes.lastInsertRowid);
    const jLine = db.prepare(`INSERT INTO journal_lines (entry_id, account_id, party_id, debit, credit, description) VALUES (?, ?, ?, ?, ?, ?)`);
    if (s.cash > 0) jLine.run(jId, accCash, null, s.cash, 0, `دریافت نقدی ${s.invNo}`);
    if (s.pos > 0) jLine.run(jId, accBank, null, s.pos, 0, `واریز کارت‌خوان ${s.invNo}`);
    if (s.credit > 0) jLine.run(jId, accAr, s.partyId, s.credit, 0, `مانده نسیه ${s.invNo}`);
    jLine.run(jId, accSales, null, 0, subtotal, `درآمد فروش ${s.invNo}`);
    if (tax > 0) jLine.run(jId, accVat, null, 0, tax, `مالیات فروش ${s.invNo}`);
    const cogs = s.qty * s.buy;
    jLine.run(jId, accCogs, null, cogs, 0, `بهای تمام‌شده ${s.invNo}`);
    jLine.run(jId, accInv, null, 0, cogs, `خروج کالا از انبار ${s.invNo}`);
  }

  // Seed 1 Purchase Invoice + 1 Cheque so supplier debt and cheques are immediately visible
  const pDate = addDaysJalali(today, -3);
  const pSub = 15600000;
  const pTax = 1560000;
  const pTotal = pSub + pTax;
  const pInvRes = db.prepare(`
    INSERT INTO invoices (invoice_no, invoice_type, is_official, party_id, warehouse_id, jalali_date, subtotal, tax_amount, total_amount, paid_bank, credit_amount, bank_account_id, status, note)
    VALUES ('P-2001', 'PURCHASE', 1, 5, 1, ?, ?, ?, ?, 7160000, 10000000, 1, 'CONFIRMED', 'خرید تجهیزات بارکدخوان')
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
    VALUES ('PAYMENT', 'BANK', 1, 5, ?, 7160000, 'TRANSFER', ?, 'پرداخت پیش‌پرداخت خرید P-2001')
  `).run(pInvId, pDate);

  const pJRes = db.prepare(`
    INSERT INTO journal_entries (entry_no, jalali_date, fiscal_year_id, entry_type, ref_type, ref_id, description, status)
    VALUES (?, ?, 1, 'AUTO_PURCHASE', 'INVOICE', ?, 'سند خودکار خرید فاکتور P-2001', 'POSTED')
  `).run(entryNo++, pDate, pInvId);
  const pJId = Number(pJRes.lastInsertRowid);
  const pLine = db.prepare(`INSERT INTO journal_lines (entry_id, account_id, party_id, debit, credit, description) VALUES (?, ?, ?, ?, ?, ?)`);
  pLine.run(pJId, accInv, null, pTotal, 0, 'ورود کالا به انبار P-2001');
  pLine.run(pJId, accBank, null, 0, 7160000, 'پرداخت بانکی خرید P-2001');
  pLine.run(pJId, accAp, 5, 0, 10000000, 'بدهی نسیه به تأمین‌کننده P-2001');

  // Seed Sample Cheques (1 receivable due soon, 1 payable)
  db.prepare(`
    INSERT INTO cheques (cheque_type, cheque_no, sayadi_id, bank_name, branch, amount, issue_date_jalali, due_date_jalali, party_id, status, bank_account_id, note)
    VALUES ('RECEIVABLE', '458912', '1234567890123456', 'بانک ملت', 'شعبه ونک', 3480000, ?, ?, 2, 'PENDING', 1, 'چک بابت مانده فاکتور F-1001')
  `).run(addDaysJalali(today, -6), addDaysJalali(today, 2));

  db.prepare(`
    INSERT INTO cheques (cheque_type, cheque_no, sayadi_id, bank_name, branch, amount, issue_date_jalali, due_date_jalali, party_id, status, bank_account_id, note)
    VALUES ('PAYABLE', '991024', '6543210987654321', 'بانک ملت', 'شعبه مرکزی', 10000000, ?, ?, 5, 'PENDING', 1, 'چک تضمین خرید P-2001')
  `).run(pDate, addDaysJalali(today, 15));
}
