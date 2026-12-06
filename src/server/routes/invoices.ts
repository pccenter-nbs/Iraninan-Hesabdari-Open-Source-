import { Router } from 'express';
import { getDb, withTransaction } from '../db/connection.ts';
import { logActivity, requireRole, type AuthedRequest } from '../auth.ts';
import { createJournalEntry } from '../services/accountingService.ts';
import { getTodayJalali } from '../../utils/jalali.ts';

export const invoicesRouter = Router();

interface InvoiceItemInput {
  productId: number;
  qty: number;
  unitPrice: number;
  discountAmount?: number;
  serialNo?: string;
  expiryDate?: string;
}

interface InvoicePayload {
  invoiceType: 'SALE' | 'PROFORMA' | 'SALE_RETURN' | 'PURCHASE' | 'PURCHASE_RETURN' | 'PURCHASE_ORDER';
  isOfficial?: boolean;
  partyId: number;
  warehouseId: number;
  jalaliDate?: string;
  discountPercent?: number;
  discountAmount?: number;
  applyTax?: boolean;
  shippingCost?: number;
  extraCosts?: number;
  paidCash?: number;
  paidPos?: number;
  paidBank?: number;
  cashboxId?: number;
  bankAccountId?: number;
  note?: string;
  items: InvoiceItemInput[];
}

function generateInvoiceNo(db: ReturnType<typeof getDb>, type: InvoicePayload['invoiceType']): string {
  const prefixMap: Record<InvoicePayload['invoiceType'], string> = {
    SALE: 'F',
    PROFORMA: 'PF',
    SALE_RETURN: 'SR',
    PURCHASE: 'P',
    PURCHASE_RETURN: 'PR',
    PURCHASE_ORDER: 'PO',
  };
  const prefix = prefixMap[type];
  const row = db
    .prepare(`SELECT COUNT(*) as cnt FROM invoices WHERE invoice_type = ?`)
    .get(type) as { cnt: number };
  let candidate = `${prefix}-${1001 + row.cnt}`;
  while (db.prepare('SELECT id FROM invoices WHERE invoice_no = ?').get(candidate)) {
    candidate = `${prefix}-${1001 + row.cnt + Math.floor(Math.random() * 900 + 1)}`;
  }
  return candidate;
}

// Helper to execute accounting, stock & treasury posting for a confirmed invoice
function postConfirmedInvoiceEffects(
  db: ReturnType<typeof getDb>,
  invoiceId: number,
  invoiceNo: string,
  payload: InvoicePayload,
  computed: {
    subtotal: number;
    totalDiscount: number;
    taxAmount: number;
    shippingCost: number;
    extraCosts: number;
    totalAmount: number;
    paidCash: number;
    paidPos: number;
    paidBank: number;
    creditAmount: number;
    totalCogs: number;
    jalaliDate: string;
  },
  items: Array<InvoiceItemInput & { buyPrice: number; productName: string }>,
  userId: number | null
): void {
  const settings = db.prepare('SELECT negative_stock_allowed FROM store_settings WHERE id = 1').get() as {
    negative_stock_allowed: number;
  };

  const cashboxId = payload.cashboxId || 1;
  const bankAccountId = payload.bankAccountId || 1;

  // 1. Stock & Cost Updates
  if (payload.invoiceType === 'SALE' || payload.invoiceType === 'PURCHASE_RETURN') {
    for (const item of items) {
      db.prepare('INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)').run(
        item.productId,
        payload.warehouseId
      );
      const stock = db
        .prepare('SELECT quantity FROM product_stocks WHERE product_id = ? AND warehouse_id = ?')
        .get(item.productId, payload.warehouseId) as { quantity: number };

      if (!settings.negative_stock_allowed && stock.quantity < item.qty) {
        throw new Error(`موجودی کالای "${item.productName}" کافی نیست (موجودی انبار: ${stock.quantity}).`);
      }

      db.prepare('UPDATE product_stocks SET quantity = quantity - ? WHERE product_id = ? AND warehouse_id = ?').run(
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
        `${payload.invoiceType === 'SALE' ? 'فروش' : 'برگشت از خرید'} فاکتور ${invoiceNo}`,
        computed.jalaliDate,
        userId
      );
    }
  } else if (payload.invoiceType === 'PURCHASE' || payload.invoiceType === 'SALE_RETURN') {
    const extraPerUnitDenominator = items.reduce((s, i) => s + i.qty, 0) || 1;
    const allocatedExtra = payload.invoiceType === 'PURCHASE' ? computed.shippingCost + computed.extraCosts : 0;

    for (const item of items) {
      db.prepare('INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)').run(
        item.productId,
        payload.warehouseId
      );
      db.prepare('UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?').run(
        item.qty,
        item.productId,
        payload.warehouseId
      );

      // Recalculate landed buy price on purchase (قیمت تمام‌شده واقعی)
      const effectiveUnitCost =
        payload.invoiceType === 'PURCHASE'
          ? Math.round(item.unitPrice + allocatedExtra / extraPerUnitDenominator)
          : item.buyPrice;

      if (payload.invoiceType === 'PURCHASE') {
        db.prepare('UPDATE products SET buy_price = ? WHERE id = ?').run(effectiveUnitCost, item.productId);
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
        `${payload.invoiceType === 'PURCHASE' ? 'خرید' : 'مرجوعی فروش'} فاکتور ${invoiceNo}`,
        computed.jalaliDate,
        userId
      );
    }
  }

  // 2. Credit Limit Check for Customer Sales
  if (payload.invoiceType === 'SALE' && computed.creditAmount > 0) {
    const party = db.prepare('SELECT full_name, credit_limit FROM parties WHERE id = ?').get(payload.partyId) as
      | { full_name: string; credit_limit: number }
      | undefined;
    if (party && party.credit_limit > 0) {
      const arBal = db
        .prepare(`
          SELECT COALESCE(SUM(jl.debit - jl.credit), 0) as balance
          FROM journal_lines jl
          JOIN accounts a ON a.id = jl.account_id
          JOIN journal_entries je ON je.id = jl.entry_id
          WHERE jl.party_id = ? AND a.code = '1103' AND je.status = 'POSTED'
        `)
        .get(payload.partyId) as { balance: number };
      if (arBal.balance + computed.creditAmount > party.credit_limit) {
        throw new Error(
          `فروش نسیه به "${party.full_name}" از سقف اعتبار مجاز (${party.credit_limit.toLocaleString('en-US')}) بیشتر است.`
        );
      }
    }
  }

  // 3. Treasury Balance & Transactions
  const isIncoming = payload.invoiceType === 'SALE' || payload.invoiceType === 'PURCHASE_RETURN';
  const sign = isIncoming ? 1 : -1;
  const txType = isIncoming ? 'RECEIPT' : 'PAYMENT';

  if (computed.paidCash > 0) {
    db.prepare('UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?').run(
      sign * computed.paidCash,
      cashboxId
    );
    db.prepare(`
      INSERT INTO treasury_transactions (tx_type, ${isIncoming ? 'target_type, target_id' : 'source_type, source_id'}, party_id, invoice_id, amount, payment_method, jalali_date, description, user_id)
      VALUES (?, 'CASHBOX', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txType,
      cashboxId,
      payload.partyId,
      invoiceId,
      computed.paidCash,
      'CASH',
      computed.jalaliDate,
      `${isIncoming ? 'دریافت نقدی' : 'پرداخت نقدی'} بابت فاکتور ${invoiceNo}`,
      userId
    );
  }

  if (computed.paidPos > 0) {
    db.prepare('UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?').run(
      sign * computed.paidPos,
      bankAccountId
    );
    db.prepare(`
      INSERT INTO treasury_transactions (tx_type, ${isIncoming ? 'target_type, target_id' : 'source_type, source_id'}, party_id, invoice_id, amount, payment_method, jalali_date, description, user_id)
      VALUES (?, 'BANK', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txType,
      bankAccountId,
      payload.partyId,
      invoiceId,
      computed.paidPos,
      'POS',
      computed.jalaliDate,
      `${isIncoming ? 'دریافت کارت‌خوان' : 'پرداخت کارت‌خوان'} بابت فاکتور ${invoiceNo}`,
      userId
    );
  }

  if (computed.paidBank > 0) {
    db.prepare('UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?').run(
      sign * computed.paidBank,
      bankAccountId
    );
    db.prepare(`
      INSERT INTO treasury_transactions (tx_type, ${isIncoming ? 'target_type, target_id' : 'source_type, source_id'}, party_id, invoice_id, amount, payment_method, jalali_date, description, user_id)
      VALUES (?, 'BANK', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      txType,
      bankAccountId,
      payload.partyId,
      invoiceId,
      computed.paidBank,
      'TRANSFER',
      computed.jalaliDate,
      `${isIncoming ? 'واریز بانکی' : 'پرداخت حواله بانکی'} بابت فاکتور ${invoiceNo}`,
      userId
    );
  }

  // 4. Double-Entry Accounting Journal Posting
  const bankTotal = computed.paidPos + computed.paidBank;
  if (payload.invoiceType === 'SALE') {
    const netSales = computed.subtotal - computed.totalDiscount;
    const lines = [];
    if (computed.paidCash > 0) lines.push({ accountCode: '1101', debit: computed.paidCash, credit: 0, description: `نقدی فاکتور ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: '1102', debit: bankTotal, credit: 0, description: `کارت‌خوان/بانک فاکتور ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: '1103', partyId: payload.partyId, debit: computed.creditAmount, credit: 0, description: `نسیه فاکتور ${invoiceNo}` });
    if (netSales > 0) lines.push({ accountCode: '4101', debit: 0, credit: netSales, description: `درآمد فروش ${invoiceNo}` });
    if (computed.taxAmount > 0) lines.push({ accountCode: '2103', debit: 0, credit: computed.taxAmount, description: `مالیات فروش ${invoiceNo}` });
    if (computed.shippingCost + computed.extraCosts > 0) {
      lines.push({ accountCode: '4103', debit: 0, credit: computed.shippingCost + computed.extraCosts, description: `حمل و خدمات ${invoiceNo}` });
    }
    if (computed.totalCogs > 0) {
      lines.push({ accountCode: '5101', debit: computed.totalCogs, credit: 0, description: `بهای تمام‌شده ${invoiceNo}` });
      lines.push({ accountCode: '1105', debit: 0, credit: computed.totalCogs, description: `کاهش موجودی انبار ${invoiceNo}` });
    }
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: 'AUTO_SALE',
      refType: 'INVOICE',
      refId: invoiceId,
      description: `سند خودکار فروش فاکتور ${invoiceNo}`,
      lines,
      userId,
    });
  } else if (payload.invoiceType === 'SALE_RETURN') {
    const netReturn = computed.subtotal - computed.totalDiscount;
    const lines = [];
    if (netReturn > 0) lines.push({ accountCode: '4102', debit: netReturn, credit: 0, description: `برگشت از فروش ${invoiceNo}` });
    if (computed.taxAmount > 0) lines.push({ accountCode: '2103', debit: computed.taxAmount, credit: 0, description: `برگشت مالیات ${invoiceNo}` });
    if (computed.paidCash > 0) lines.push({ accountCode: '1101', debit: 0, credit: computed.paidCash, description: `استرداد نقدی ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: '1102', debit: 0, credit: bankTotal, description: `استرداد بانکی ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: '1103', partyId: payload.partyId, debit: 0, credit: computed.creditAmount, description: `کاهش بدهی مشتری ${invoiceNo}` });
    if (computed.totalCogs > 0) {
      lines.push({ accountCode: '1105', debit: computed.totalCogs, credit: 0, description: `بازگشت کالا به انبار ${invoiceNo}` });
      lines.push({ accountCode: '5101', debit: 0, credit: computed.totalCogs, description: `کاهش بهای تمام‌شده ${invoiceNo}` });
    }
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: 'AUTO_SALE',
      refType: 'INVOICE',
      refId: invoiceId,
      description: `سند خودکار برگشت از فروش ${invoiceNo}`,
      lines,
      userId,
    });
  } else if (payload.invoiceType === 'PURCHASE') {
    const lines = [];
    lines.push({ accountCode: '1105', debit: computed.totalAmount, credit: 0, description: `ورود کالای خریداری‌شده ${invoiceNo}` });
    if (computed.paidCash > 0) lines.push({ accountCode: '1101', debit: 0, credit: computed.paidCash, description: `پرداخت نقدی خرید ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: '1102', debit: 0, credit: bankTotal, description: `پرداخت بانکی خرید ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: '2101', partyId: payload.partyId, debit: 0, credit: computed.creditAmount, description: `مانده بستانکاری تأمین‌کننده ${invoiceNo}` });
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: 'AUTO_PURCHASE',
      refType: 'INVOICE',
      refId: invoiceId,
      description: `سند خودکار خرید فاکتور ${invoiceNo}`,
      lines,
      userId,
    });
  } else if (payload.invoiceType === 'PURCHASE_RETURN') {
    const lines = [];
    if (computed.paidCash > 0) lines.push({ accountCode: '1101', debit: computed.paidCash, credit: 0, description: `دریافت نقدی برگشت خرید ${invoiceNo}` });
    if (bankTotal > 0) lines.push({ accountCode: '1102', debit: bankTotal, credit: 0, description: `دریافت بانکی برگشت خرید ${invoiceNo}` });
    if (computed.creditAmount > 0) lines.push({ accountCode: '2101', partyId: payload.partyId, debit: computed.creditAmount, credit: 0, description: `کاهش بدهی به تأمین‌کننده ${invoiceNo}` });
    lines.push({ accountCode: '1105', debit: 0, credit: computed.totalAmount, description: `خروج کالا بابت برگشت از خرید ${invoiceNo}` });
    createJournalEntry(db, {
      jalaliDate: computed.jalaliDate,
      entryType: 'AUTO_PURCHASE',
      refType: 'INVOICE',
      refId: invoiceId,
      description: `سند خودکار برگشت از خرید ${invoiceNo}`,
      lines,
      userId,
    });
  }
}

// List invoices
invoicesRouter.get('/invoices', (req, res) => {
  const db = getDb();
  const type = req.query.type ? String(req.query.type) : '';
  const q = String(req.query.q || '').trim();

  let sql = `
    SELECT i.*, p.full_name as party_name, p.phone as party_phone, w.name as warehouse_name
    FROM invoices i
    LEFT JOIN parties p ON p.id = i.party_id
    LEFT JOIN warehouses w ON w.id = i.warehouse_id
    WHERE 1=1
  `;
  const params: string[] = [];
  if (type) {
    sql += ' AND i.invoice_type = ?';
    params.push(type);
  }
  if (q) {
    sql += ' AND (i.invoice_no LIKE ? OR p.full_name LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY i.id DESC LIMIT 200';
  res.json(db.prepare(sql).all(...params));
});

// Get single invoice details
invoicesRouter.get('/invoices/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const invoice = db
    .prepare(`
      SELECT i.*, p.full_name as party_name, p.phone as party_phone, p.address as party_address,
             p.national_id as party_national_id, p.economic_code as party_economic_code,
             w.name as warehouse_name
      FROM invoices i
      LEFT JOIN parties p ON p.id = i.party_id
      LEFT JOIN warehouses w ON w.id = i.warehouse_id
      WHERE i.id = ?
    `)
    .get(id);

  if (!invoice) {
    res.status(404).json({ error: 'فاکتور مورد نظر یافت نشد.' });
    return;
  }

  const items = db
    .prepare(`
      SELECT ii.*, pr.code as product_code, pr.barcode, pr.name as product_name, u.name as unit_name
      FROM invoice_items ii
      JOIN products pr ON pr.id = ii.product_id
      LEFT JOIN units u ON u.id = pr.unit_id
      WHERE ii.invoice_id = ?
    `)
    .all(id);

  const settings = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();
  res.json({ invoice, items, store: settings });
});

// Create invoice
invoicesRouter.post('/invoices', requireRole(['ADMIN', 'CASHIER', 'ACCOUNTANT', 'WAREHOUSE']), (req: AuthedRequest, res) => {
  try {
    const payload = req.body as InvoicePayload;
    if (!payload.items || payload.items.length === 0) {
      res.status(400).json({ error: 'حداقل یک کالا باید به فاکتور اضافه شود.' });
      return;
    }

    const result = withTransaction((db) => {
      const settings = db.prepare('SELECT tax_rate FROM store_settings WHERE id = 1').get() as { tax_rate: number };
      const jalaliDate = payload.jalaliDate || getTodayJalali();
      const invoiceNo = generateInvoiceNo(db, payload.invoiceType);
      const isDraftOnly = payload.invoiceType === 'PROFORMA' || payload.invoiceType === 'PURCHASE_ORDER';

      const enrichedItems: Array<InvoiceItemInput & { buyPrice: number; productName: string; lineNet: number; lineTax: number; lineTotal: number }> = [];
      let subtotal = 0;
      let totalLineDiscount = 0;
      let totalCogs = 0;

      for (const item of payload.items) {
        const qty = Number(item.qty);
        const unitPrice = Number(item.unitPrice);
        const itemDisc = Number(item.discountAmount || 0);
        if (qty <= 0 || unitPrice < 0) {
          throw new Error('تعداد و قیمت کالا باید معتبر باشد.');
        }
        const prod = db.prepare('SELECT id, name, buy_price FROM products WHERE id = ?').get(item.productId) as
          | { id: number; name: string; buy_price: number }
          | undefined;
        if (!prod) throw new Error('یکی از کالاهای انتخاب‌شده یافت نشد.');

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
          lineTotal: lineNet,
        });
      }

      const discPercent = Number(payload.discountPercent || 0);
      const headerDisc = Math.round(Number(payload.discountAmount || 0) + ((subtotal - totalLineDiscount) * discPercent) / 100);
      const totalDiscount = totalLineDiscount + headerDisc;
      const taxableBase = Math.max(0, subtotal - totalDiscount);
      const taxAmount = payload.applyTax ? Math.round((taxableBase * (settings.tax_rate || 0)) / 100) : 0;
      const shippingCost = Math.round(Number(payload.shippingCost || 0));
      const extraCosts = Math.round(Number(payload.extraCosts || 0));
      const totalAmount = taxableBase + taxAmount + shippingCost + extraCosts;

      const paidCash = isDraftOnly ? 0 : Math.round(Number(payload.paidCash || 0));
      const paidPos = isDraftOnly ? 0 : Math.round(Number(payload.paidPos || 0));
      const paidBank = isDraftOnly ? 0 : Math.round(Number(payload.paidBank || 0));
      const totalPaid = paidCash + paidPos + paidBank;
      if (totalPaid > totalAmount + 1) {
        throw new Error('مبلغ پرداختی نمی‌تواند از جمع کل فاکتور بیشتر باشد.');
      }
      const creditAmount = Math.max(0, totalAmount - totalPaid);

      const invRes = db
        .prepare(`
          INSERT INTO invoices (
            invoice_no, invoice_type, is_official, party_id, warehouse_id, jalali_date,
            subtotal, discount_percent, discount_amount, tax_amount, shipping_cost, extra_costs, total_amount,
            paid_cash, paid_pos, paid_bank, credit_amount, cashbox_id, bank_account_id, status, note, user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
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
          isDraftOnly ? 'DRAFT' : 'CONFIRMED',
          payload.note || '',
          req.user?.id ?? null
        );

      const invoiceId = Number(invRes.lastInsertRowid);
      const insItem = db.prepare(`
        INSERT INTO invoice_items (invoice_id, product_id, qty, unit_price, discount_amount, tax_amount, total_price, cost_price_at_sale, serial_no, expiry_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const it of enrichedItems) {
        const proportionalTax = taxableBase > 0 ? Math.round((it.lineNet / taxableBase) * taxAmount) : 0;
        insItem.run(
          invoiceId,
          it.productId,
          it.qty,
          it.unitPrice,
          it.discountAmount || 0,
          proportionalTax,
          it.lineNet + proportionalTax,
          it.buyPrice,
          it.serialNo || '',
          it.expiryDate || ''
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
            jalaliDate,
          },
          enrichedItems,
          req.user?.id ?? null
        );
      }

      logActivity(req.user, 'CREATE', 'INVOICE', invoiceId, `صدور ${payload.invoiceType} شماره ${invoiceNo} به مبلغ ${totalAmount}`);
      return { id: invoiceId, invoiceNo, totalAmount };
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در صدور فاکتور' });
  }
});

// Convert PROFORMA -> SALE or PURCHASE_ORDER -> PURCHASE
invoicesRouter.post('/invoices/:id/convert', requireRole(['ADMIN', 'CASHIER', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { paidCash, paidPos, paidBank, cashboxId, bankAccountId } = req.body as {
      paidCash?: number;
      paidPos?: number;
      paidBank?: number;
      cashboxId?: number;
      bankAccountId?: number;
    };

    const result = withTransaction((db) => {
      const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!inv) throw new Error('فاکتور یافت نشد.');
      if (inv.status !== 'DRAFT') throw new Error('فقط پیش‌فاکتور یا سفارش خرید قابل تبدیل است.');

      const targetType = inv.invoice_type === 'PROFORMA' ? 'SALE' : inv.invoice_type === 'PURCHASE_ORDER' ? 'PURCHASE' : null;
      if (!targetType) throw new Error('این نوع سند قابل تبدیل نیست.');

      const newNo = generateInvoiceNo(db, targetType);
      const totalAmount = Number(inv.total_amount);
      const pCash = Math.round(Number(paidCash || 0));
      const pPos = Math.round(Number(paidPos || 0));
      const pBank = Math.round(Number(paidBank || 0));
      const totalPaid = pCash + pPos + pBank;
      if (totalPaid > totalAmount + 1) throw new Error('مبلغ پرداختی بیشتر از مبلغ کل است.');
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

      const items = db
        .prepare(`
          SELECT ii.*, p.name as product_name, p.buy_price
          FROM invoice_items ii JOIN products p ON p.id = ii.product_id
          WHERE ii.invoice_id = ?
        `)
        .all(id) as Array<{ product_id: number; qty: number; unit_price: number; buy_price: number; product_name: string }>;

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
          items: [],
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
          jalaliDate,
        },
        items.map((i) => ({
          productId: i.product_id,
          qty: i.qty,
          unitPrice: i.unit_price,
          buyPrice: i.buy_price,
          productName: i.product_name,
        })),
        req.user?.id ?? null
      );

      logActivity(req.user, 'CONVERT', 'INVOICE', id, `تبدیل سند به فاکتور قطعی ${newNo}`);
      return { id, invoiceNo: newNo };
    });

    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تبدیل سند' });
  }
});

// Void invoice (ابطال سند با ثبت سابقه و برگشت آثار مالی و انبار)
invoicesRouter.post('/invoices/:id/void', requireRole(['ADMIN', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    withTransaction((db) => {
      const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!inv) throw new Error('فاکتور یافت نشد.');
      if (inv.status === 'VOIDED') throw new Error('این فاکتور قبلاً ابطال شده است.');

      if (inv.status === 'CONFIRMED') {
        const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id) as Array<{
          product_id: number;
          qty: number;
          cost_price_at_sale: number;
        }>;
        const type = String(inv.invoice_type);
        const stockMult = type === 'SALE' || type === 'PURCHASE_RETURN' ? 1 : -1;
        const whId = Number(inv.warehouse_id);

        for (const it of items) {
          db.prepare('UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?').run(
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
            `ابطال فاکتور ${String(inv.invoice_no)}`,
            getTodayJalali(),
            req.user?.id ?? null
          );
        }

        const isIncoming = type === 'SALE' || type === 'PURCHASE_RETURN';
        const cashMult = isIncoming ? -1 : 1;
        const pCash = Number(inv.paid_cash || 0);
        const pBank = Number(inv.paid_pos || 0) + Number(inv.paid_bank || 0);

        if (pCash > 0) {
          db.prepare('UPDATE cashboxes SET current_balance = current_balance + ? WHERE id = ?').run(
            cashMult * pCash,
            Number(inv.cashbox_id || 1)
          );
        }
        if (pBank > 0) {
          db.prepare('UPDATE bank_accounts SET current_balance = current_balance + ? WHERE id = ?').run(
            cashMult * pBank,
            Number(inv.bank_account_id || 1)
          );
        }

        db.prepare(`UPDATE treasury_transactions SET status = 'VOIDED' WHERE invoice_id = ?`).run(id);
        db.prepare(`UPDATE journal_entries SET status = 'VOIDED' WHERE ref_type = 'INVOICE' AND ref_id = ?`).run(id);
      }

      db.prepare(`UPDATE invoices SET status = 'VOIDED' WHERE id = ?`).run(id);
      logActivity(req.user, 'VOID', 'INVOICE', id, `ابطال فاکتور ${String(inv.invoice_no)}`);
    });

    res.json({ message: 'فاکتور با موفقیت ابطال و تمامی آثار انبار و حسابداری آن معکوس شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ابطال فاکتور' });
  }
});
