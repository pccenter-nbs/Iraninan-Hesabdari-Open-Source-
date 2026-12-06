import { Router } from 'express';
import { getDb, withTransaction } from '../db/connection.ts';
import { logActivity, requireRole, type AuthedRequest } from '../auth.ts';
import { getTodayJalali } from '../../utils/jalali.ts';

export const inventoryRouter = Router();

// List all products with stock across warehouses
inventoryRouter.get('/products', (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim();
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
  const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;
  const lowStockOnly = req.query.lowStockOnly === '1';

  let sql = `
    SELECT
      p.*,
      c.name as category_name,
      u.name as unit_name,
      COALESCE((
        SELECT SUM(ps.quantity) FROM product_stocks ps
        WHERE ps.product_id = p.id ${warehouseId ? 'AND ps.warehouse_id = ?' : ''}
      ), 0) as total_stock
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN units u ON u.id = p.unit_id
    WHERE p.is_active = 1
  `;
  const params: Array<string | number> = [];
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

  let rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  if (lowStockOnly) {
    rows = rows.filter((r) => Number(r.total_stock) <= Number(r.min_stock));
  }

  // Attach per-warehouse breakdown
  const stockRows = db
    .prepare(`
      SELECT ps.product_id, ps.warehouse_id, w.name as warehouse_name, ps.quantity
      FROM product_stocks ps
      JOIN warehouses w ON w.id = ps.warehouse_id
    `)
    .all() as Array<{ product_id: number; warehouse_id: number; warehouse_name: string; quantity: number }>;

  const stockMap = new Map<number, typeof stockRows>();
  for (const sr of stockRows) {
    const arr = stockMap.get(sr.product_id) ?? [];
    arr.push(sr);
    stockMap.set(sr.product_id, arr);
  }

  const enriched = rows.map((r) => ({
    ...r,
    warehouse_stocks: stockMap.get(Number(r.id)) ?? [],
  }));

  res.json(enriched);
});

// Fast barcode / code / name lookup for POS
inventoryRouter.get('/products/lookup', (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim();
  const warehouseId = Number(req.query.warehouseId || 1);
  if (!q) {
    res.json([]);
    return;
  }

  const exact = db
    .prepare(`
      SELECT p.*, c.name as category_name, u.name as unit_name,
        COALESCE((SELECT quantity FROM product_stocks WHERE product_id = p.id AND warehouse_id = ?), 0) as stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.is_active = 1 AND (p.barcode = ? OR p.code = ?)
      LIMIT 1
    `)
    .get(warehouseId, q, q);

  if (exact) {
    res.json([exact]);
    return;
  }

  const matches = db
    .prepare(`
      SELECT p.*, c.name as category_name, u.name as unit_name,
        COALESCE((SELECT quantity FROM product_stocks WHERE product_id = p.id AND warehouse_id = ?), 0) as stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN units u ON u.id = p.unit_id
      WHERE p.is_active = 1 AND (p.name LIKE ? OR p.code LIKE ? OR p.barcode LIKE ?)
      ORDER BY p.name ASC
      LIMIT 20
    `)
    .all(warehouseId, `%${q}%`, `%${q}%`, `%${q}%`);

  res.json(matches);
});

// Create product
inventoryRouter.post('/products', requireRole(['ADMIN', 'WAREHOUSE', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const name = String(body.name || '').trim();
    const code = String(body.code || '').trim();
    if (!name || !code) {
      res.status(400).json({ error: 'نام کالا و کد کالا الزامی است.' });
      return;
    }

    const createdId = withTransaction((db) => {
      const dupCode = db.prepare('SELECT id FROM products WHERE code = ?').get(code);
      if (dupCode) {
        throw new Error('کد کالا تکراری است.');
      }
      const barcode = String(body.barcode || '').trim() || `626${code.padStart(10, '0')}`;
      const resInsert = db
        .prepare(`
          INSERT INTO products (code, barcode, name, category_id, unit_id, buy_price, sell_price, wholesale_price, vip_price, min_stock, has_serial, has_expiry, image_url)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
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
          String(body.image_url || '')
        );
      const productId = Number(resInsert.lastInsertRowid);
      const warehouseId = Number(body.warehouse_id || 1);
      const initialStock = Number(body.initial_stock || 0);

      const warehouses = db.prepare('SELECT id FROM warehouses WHERE is_active = 1').all() as Array<{ id: number }>;
      const insStock = db.prepare('INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, ?)');
      for (const w of warehouses) {
        insStock.run(productId, w.id, w.id === warehouseId ? initialStock : 0);
      }

      if (initialStock > 0) {
        db.prepare(`
          INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date, user_id)
          VALUES (?, ?, 'INITIAL', ?, ?, 'PRODUCT_CREATE', 'ثبت موجودی اولیه کالا', ?, ?)
        `).run(productId, warehouseId, initialStock, Number(body.buy_price || 0), getTodayJalali(), req.user?.id ?? null);
      }

      logActivity(req.user, 'CREATE', 'PRODUCT', productId, `ثبت کالای جدید: ${name} (${code})`);
      return productId;
    });

    res.status(201).json({ id: createdId, message: 'کالا با موفقیت ثبت شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت کالا' });
  }
});

// Update product
inventoryRouter.put('/products/:id', requireRole(['ADMIN', 'WAREHOUSE', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body as Record<string, unknown>;
    const name = String(body.name || '').trim();
    const code = String(body.code || '').trim();
    if (!name || !code) {
      res.status(400).json({ error: 'نام کالا و کد کالا الزامی است.' });
      return;
    }

    const db = getDb();
    const dup = db.prepare('SELECT id FROM products WHERE code = ? AND id != ?').get(code, id);
    if (dup) {
      res.status(400).json({ error: 'کد کالا تکراری است.' });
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
      String(body.barcode || ''),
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
      String(body.image_url || ''),
      id
    );

    logActivity(req.user, 'UPDATE', 'PRODUCT', id, `ویرایش کالا: ${name}`);
    res.json({ message: 'اطلاعات کالا به‌روزرسانی شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ویرایش کالا' });
  }
});

// Delete / Deactivate product
inventoryRouter.delete('/products/:id', requireRole(['ADMIN', 'WAREHOUSE']), (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const used = db.prepare('SELECT COUNT(*) as cnt FROM invoice_items WHERE product_id = ?').get(id) as { cnt: number };
    if (used.cnt > 0) {
      db.prepare('UPDATE products SET is_active = 0 WHERE id = ?').run(id);
      logActivity(req.user, 'ARCHIVE', 'PRODUCT', id, 'غیرفعال‌سازی کالا به دلیل سابقه در فاکتورها');
      res.json({ message: 'این کالا دارای سابقه فاکتور است؛ جهت حفظ یکپارچگی مالی غیرفعال شد.' });
      return;
    }
    db.prepare('DELETE FROM inventory_movements WHERE product_id = ?').run(id);
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    logActivity(req.user, 'DELETE', 'PRODUCT', id, 'حذف کامل کالا');
    res.json({ message: 'کالا با موفقیت حذف شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در حذف کالا' });
  }
});

// Stock Adjustment (IN / OUT / INITIAL)
inventoryRouter.post('/inventory/adjust', requireRole(['ADMIN', 'WAREHOUSE', 'ACCOUNTANT']), (req: AuthedRequest, res) => {
  try {
    const { productId, warehouseId, movementType, qty, note, jalaliDate, serialNo, expiryDate } = req.body as {
      productId: number;
      warehouseId: number;
      movementType: 'IN' | 'OUT' | 'INITIAL';
      qty: number;
      note?: string;
      jalaliDate?: string;
      serialNo?: string;
      expiryDate?: string;
    };

    const numericQty = Number(qty);
    if (!productId || !warehouseId || numericQty <= 0) {
      res.status(400).json({ error: 'اطلاعات کالا، انبار و تعداد معتبر نیست.' });
      return;
    }

    withTransaction((db) => {
      const product = db.prepare('SELECT id, name, buy_price FROM products WHERE id = ?').get(productId) as
        | { id: number; name: string; buy_price: number }
        | undefined;
      if (!product) throw new Error('کالا یافت نشد.');

      const settings = db.prepare('SELECT negative_stock_allowed FROM store_settings WHERE id = 1').get() as {
        negative_stock_allowed: number;
      };
      db.prepare('INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)').run(
        productId,
        warehouseId
      );
      const stockRow = db
        .prepare('SELECT quantity FROM product_stocks WHERE product_id = ? AND warehouse_id = ?')
        .get(productId, warehouseId) as { quantity: number };

      const delta = movementType === 'OUT' ? -numericQty : numericQty;
      if (movementType === 'OUT' && !settings.negative_stock_allowed && stockRow.quantity + delta < 0) {
        throw new Error(`موجودی کالای "${product.name}" در انبار انتخاب‌شده کافی نیست (موجودی فعلی: ${stockRow.quantity}).`);
      }

      if (movementType === 'INITIAL') {
        db.prepare('UPDATE product_stocks SET quantity = ? WHERE product_id = ? AND warehouse_id = ?').run(
          numericQty,
          productId,
          warehouseId
        );
      } else {
        db.prepare('UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?').run(
          delta,
          productId,
          warehouseId
        );
      }

      if (serialNo || expiryDate) {
        db.prepare(`
          INSERT INTO product_batches (product_id, warehouse_id, serial_no, expiry_date, qty, status)
          VALUES (?, ?, ?, ?, ?, 'AVAILABLE')
        `).run(productId, warehouseId, serialNo || '', expiryDate || '', delta);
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
        note || (movementType === 'IN' ? 'ورود دستی کالا به انبار' : movementType === 'OUT' ? 'خروج دستی کالا از انبار' : 'اصلاح موجودی اولیه'),
        jalaliDate || getTodayJalali(),
        req.user?.id ?? null
      );

      logActivity(req.user, 'STOCK_ADJUST', 'PRODUCT', productId, `${movementType} به تعداد ${numericQty} در انبار ${warehouseId}`);
    });

    res.json({ message: 'گردش انبار با موفقیت ثبت شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در ثبت گردش انبار' });
  }
});

// Warehouse Transfer
inventoryRouter.post('/inventory/transfer', requireRole(['ADMIN', 'WAREHOUSE']), (req: AuthedRequest, res) => {
  try {
    const { productId, fromWarehouseId, toWarehouseId, qty, note, jalaliDate } = req.body as {
      productId: number;
      fromWarehouseId: number;
      toWarehouseId: number;
      qty: number;
      note?: string;
      jalaliDate?: string;
    };

    const numericQty = Number(qty);
    if (!productId || !fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId || numericQty <= 0) {
      res.status(400).json({ error: 'انبار مبدأ، انبار مقصد و تعداد باید معتبر و متفاوت باشند.' });
      return;
    }

    withTransaction((db) => {
      const product = db.prepare('SELECT id, name, buy_price FROM products WHERE id = ?').get(productId) as
        | { id: number; name: string; buy_price: number }
        | undefined;
      if (!product) throw new Error('کالا یافت نشد.');

      const settings = db.prepare('SELECT negative_stock_allowed FROM store_settings WHERE id = 1').get() as {
        negative_stock_allowed: number;
      };
      db.prepare('INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)').run(
        productId,
        fromWarehouseId
      );
      db.prepare('INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) VALUES (?, ?, 0)').run(
        productId,
        toWarehouseId
      );

      const src = db
        .prepare('SELECT quantity FROM product_stocks WHERE product_id = ? AND warehouse_id = ?')
        .get(productId, fromWarehouseId) as { quantity: number };

      if (!settings.negative_stock_allowed && src.quantity < numericQty) {
        throw new Error(`موجودی انبار مبدأ برای "${product.name}" کافی نیست (موجودی: ${src.quantity}).`);
      }

      db.prepare('UPDATE product_stocks SET quantity = quantity - ? WHERE product_id = ? AND warehouse_id = ?').run(
        numericQty,
        productId,
        fromWarehouseId
      );
      db.prepare('UPDATE product_stocks SET quantity = quantity + ? WHERE product_id = ? AND warehouse_id = ?').run(
        numericQty,
        productId,
        toWarehouseId
      );

      const jDate = jalaliDate || getTodayJalali();
      const desc = note || `انتقال بین انبار (${fromWarehouseId} به ${toWarehouseId})`;

      db.prepare(`
        INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date, user_id)
        VALUES (?, ?, 'TRANSFER_OUT', ?, ?, 'TRANSFER', ?, ?, ?)
      `).run(productId, fromWarehouseId, -numericQty, product.buy_price, desc, jDate, req.user?.id ?? null);

      db.prepare(`
        INSERT INTO inventory_movements (product_id, warehouse_id, movement_type, qty, unit_cost, ref_type, note, jalali_date, user_id)
        VALUES (?, ?, 'TRANSFER_IN', ?, ?, 'TRANSFER', ?, ?, ?)
      `).run(productId, toWarehouseId, numericQty, product.buy_price, desc, jDate, req.user?.id ?? null);

      logActivity(req.user, 'TRANSFER', 'PRODUCT', productId, `انتقال ${numericQty} عدد از انبار ${fromWarehouseId} به ${toWarehouseId}`);
    });

    res.json({ message: 'انتقال کالا بین انبارها با موفقیت انجام شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در انتقال کالا' });
  }
});

// Inventory Movements (گزارش گردش کالا / کاردکس)
inventoryRouter.get('/inventory/movements', (req, res) => {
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
  const params: number[] = [];
  if (productId) {
    sql += ' AND m.product_id = ?';
    params.push(productId);
  }
  if (warehouseId) {
    sql += ' AND m.warehouse_id = ?';
    params.push(warehouseId);
  }
  sql += ' ORDER BY m.id DESC LIMIT 200';
  res.json(db.prepare(sql).all(...params));
});

// Product Profitability Report (گزارش سود هر کالا)
inventoryRouter.get('/inventory/profitability', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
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
    `)
    .all();
  res.json(rows);
});

// Categories, Units, Warehouses metadata
inventoryRouter.get('/meta/inventory', (_req, res) => {
  const db = getDb();
  res.json({
    categories: db.prepare('SELECT * FROM categories ORDER BY id ASC').all(),
    units: db.prepare('SELECT * FROM units ORDER BY id ASC').all(),
    warehouses: db.prepare('SELECT * FROM warehouses WHERE is_active = 1 ORDER BY id ASC').all(),
  });
});

inventoryRouter.post('/categories', requireRole(['ADMIN', 'WAREHOUSE']), (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'نام دسته‌بندی الزامی است.' });
      return;
    }
    const db = getDb();
    const result = db.prepare('INSERT INTO categories (name) VALUES (?)').run(name);
    res.status(201).json({ id: Number(result.lastInsertRowid), name });
  } catch {
    res.status(400).json({ error: 'دسته‌بندی تکراری یا نامعتبر است.' });
  }
});

inventoryRouter.post('/units', requireRole(['ADMIN', 'WAREHOUSE']), (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const symbol = String(req.body.symbol || name).trim();
    if (!name) {
      res.status(400).json({ error: 'نام واحد اندازه‌گیری الزامی است.' });
      return;
    }
    const db = getDb();
    const result = db.prepare('INSERT INTO units (name, symbol) VALUES (?, ?)').run(name, symbol);
    res.status(201).json({ id: Number(result.lastInsertRowid), name, symbol });
  } catch {
    res.status(400).json({ error: 'واحد تکراری یا نامعتبر است.' });
  }
});

inventoryRouter.post('/warehouses', requireRole(['ADMIN']), (req, res) => {
  try {
    const code = String(req.body.code || '').trim();
    const name = String(req.body.name || '').trim();
    const address = String(req.body.address || '').trim();
    if (!code || !name) {
      res.status(400).json({ error: 'کد و نام انبار الزامی است.' });
      return;
    }
    const db = getDb();
    const result = db.prepare('INSERT INTO warehouses (code, name, address) VALUES (?, ?, ?)').run(code, name, address);
    const whId = Number(result.lastInsertRowid);
    db.prepare('INSERT OR IGNORE INTO product_stocks (product_id, warehouse_id, quantity) SELECT id, ?, 0 FROM products').run(whId);
    res.status(201).json({ id: whId, code, name, address });
  } catch {
    res.status(400).json({ error: 'کد انبار تکراری یا نامعتبر است.' });
  }
});
