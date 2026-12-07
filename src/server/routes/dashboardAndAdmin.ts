import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { BACKUPS_DIR, DB_PATH, closeDb, getDb, reopenDb, resolveSafeBackupPath } from '../db/connection.ts';
import { hashPassword, logActivity, requireRole, type AuthedRequest } from '../auth.ts';
import { addDaysJalali, getTodayJalali, toEnglishDigits } from '../../utils/jalali.ts';

export const dashboardAdminRouter = Router();

// Executive Dashboard Metrics & Charts
dashboardAdminRouter.get('/dashboard', (_req, res) => {
  const db = getDb();
  const today = getTodayJalali();
  const monthPrefix = today.slice(0, 7); // e.g. 1405/09

  const todaySalesRow = db
    .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date = ?`)
    .get(today) as { total: number };

  const monthSalesRow = db
    .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total, COUNT(*) as cnt FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date LIKE ?`)
    .get(`${monthPrefix}%`) as { total: number; cnt: number };

  const grossProfitRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(ii.total_price - ii.tax_amount), 0) as net_rev,
        COALESCE(SUM(ii.qty * ii.cost_price_at_sale), 0) as cogs
      FROM invoice_items ii
      JOIN invoices inv ON inv.id = ii.invoice_id
      WHERE inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED'
    `)
    .get() as { net_rev: number; cogs: number };

  const totalProductsRow = db
    .prepare(`
      SELECT
        COUNT(DISTINCT p.id) as product_count,
        COALESCE(SUM(ps.quantity), 0) as total_units
      FROM products p
      LEFT JOIN product_stocks ps ON ps.product_id = p.id
      WHERE p.is_active = 1
    `)
    .get() as { product_count: number; total_units: number };

  const lowStockList = db
    .prepare(`
      SELECT p.id, p.code, p.name, p.min_stock, COALESCE(SUM(ps.quantity), 0) as current_stock
      FROM products p
      LEFT JOIN product_stocks ps ON ps.product_id = p.id
      WHERE p.is_active = 1
      GROUP BY p.id
      HAVING current_stock <= p.min_stock
      ORDER BY current_stock ASC
    `)
    .all();

  const arRow = db
    .prepare(`
      SELECT COALESCE(SUM(jl.debit - jl.credit), 0) as total
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE a.code = '1103' AND je.status = 'POSTED'
    `)
    .get() as { total: number };

  const apRow = db
    .prepare(`
      SELECT COALESCE(SUM(jl.credit - jl.debit), 0) as total
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      JOIN journal_entries je ON je.id = jl.entry_id
      WHERE a.code = '2101' AND je.status = 'POSTED'
    `)
    .get() as { total: number };

  const cashTotalRow = db
    .prepare(`SELECT COALESCE(SUM(current_balance), 0) as total FROM cashboxes WHERE is_active = 1`)
    .get() as { total: number };

  const bankTotalRow = db
    .prepare(`SELECT COALESCE(SUM(current_balance), 0) as total FROM bank_accounts WHERE is_active = 1`)
    .get() as { total: number };

  // Daily chart (last 7 days)
  const dailyChart = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysJalali(today, -i);
    const r = db
      .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date = ?`)
      .get(d) as { total: number };
    dailyChart.push({ label: d.slice(5), fullDate: d, value: r.total });
  }

  // Weekly chart (last 4 weeks)
  const weeklyChart = [];
  for (let w = 3; w >= 0; w--) {
    const endD = addDaysJalali(today, -w * 7);
    const startD = addDaysJalali(today, -w * 7 - 6);
    const r = db
      .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date >= ? AND jalali_date <= ?`)
      .get(startD, endD) as { total: number };
    weeklyChart.push({ label: `هفته ${4 - w}`, range: `${startD.slice(5)} تا ${endD.slice(5)}`, value: r.total });
  }

  // Monthly chart (last 6 months of current Jalali year)
  const jy = Number(toEnglishDigits(today).split('/')[0]) || 1405;
  const jm = Number(toEnglishDigits(today).split('/')[1]) || 9;
  const monthNames = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const monthlyChart = [];
  for (let offset = 5; offset >= 0; offset--) {
    let m = jm - offset;
    let y = jy;
    if (m <= 0) {
      m += 12;
      y -= 1;
    }
    const prefix = `${y}/${String(m).padStart(2, '0')}`;
    const r = db
      .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date LIKE ?`)
      .get(`${prefix}%`) as { total: number };
    monthlyChart.push({ label: monthNames[m - 1], value: r.total });
  }

  const topProducts = db
    .prepare(`
      SELECT p.id, p.name, SUM(ii.qty) as total_qty, SUM(ii.total_price) as total_sales
      FROM invoice_items ii
      JOIN invoices inv ON inv.id = ii.invoice_id
      JOIN products p ON p.id = ii.product_id
      WHERE inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED'
      GROUP BY p.id
      ORDER BY total_sales DESC
      LIMIT 6
    `)
    .all();

  const recentTransactions = db
    .prepare(`
      SELECT 'INVOICE' as source, i.id, i.invoice_no as ref_no, i.invoice_type as sub_type,
             i.jalali_date, i.total_amount as amount, p.full_name as party_name, i.status
      FROM invoices i
      LEFT JOIN parties p ON p.id = i.party_id
      ORDER BY i.id DESC
      LIMIT 10
    `)
    .all();

  const upcomingCheques = db
    .prepare(`
      SELECT c.*, p.full_name as party_name
      FROM cheques c
      LEFT JOIN parties p ON p.id = c.party_id
      WHERE c.status = 'PENDING'
      ORDER BY c.due_date_jalali ASC
      LIMIT 5
    `)
    .all();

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
      bankBalance: bankTotalRow.total,
    },
    charts: {
      daily: dailyChart,
      weekly: weeklyChart,
      monthly: monthlyChart,
    },
    topProducts,
    lowStockList,
    recentTransactions,
    upcomingCheques,
  });
});

// Comprehensive Filterable Reports
dashboardAdminRouter.get('/reports/summary', (req, res) => {
  const db = getDb();
  const fromDate = String(req.query.from || '1300/01/01').trim();
  const toDate = String(req.query.to || '1499/12/29').trim();

  const salesByDay = db
    .prepare(`
      SELECT jalali_date, COUNT(*) as invoice_count, SUM(subtotal - discount_amount) as net_sales, SUM(tax_amount) as tax_total, SUM(total_amount) as gross_total
      FROM invoices
      WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date >= ? AND jalali_date <= ?
      GROUP BY jalali_date
      ORDER BY jalali_date DESC
    `)
    .all(fromDate, toDate);

  const salesByMonth = db
    .prepare(`
      SELECT substr(jalali_date, 1, 7) as month_key, COUNT(*) as invoice_count, SUM(total_amount) as total_sales, SUM(tax_amount) as tax_total
      FROM invoices
      WHERE invoice_type = 'SALE' AND status = 'CONFIRMED' AND jalali_date >= ? AND jalali_date <= ?
      GROUP BY month_key
      ORDER BY month_key DESC
    `)
    .all(fromDate, toDate);

  const purchasesSummary = db
    .prepare(`
      SELECT i.id, i.invoice_no, i.jalali_date, p.full_name as supplier_name, i.subtotal, i.tax_amount, i.shipping_cost, i.total_amount
      FROM invoices i
      LEFT JOIN parties p ON p.id = i.party_id
      WHERE i.invoice_type = 'PURCHASE' AND i.status = 'CONFIRMED' AND i.jalali_date >= ? AND i.jalali_date <= ?
      ORDER BY i.id DESC
    `)
    .all(fromDate, toDate);

  const productSalesRank = db
    .prepare(`
      SELECT p.id, p.code, p.name,
        COALESCE(SUM(CASE WHEN inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED' AND inv.jalali_date >= ? AND inv.jalali_date <= ? THEN ii.qty ELSE 0 END), 0) as sold_qty,
        COALESCE(SUM(CASE WHEN inv.invoice_type = 'SALE' AND inv.status = 'CONFIRMED' AND inv.jalali_date >= ? AND inv.jalali_date <= ? THEN ii.total_price ELSE 0 END), 0) as revenue
      FROM products p
      LEFT JOIN invoice_items ii ON ii.product_id = p.id
      LEFT JOIN invoices inv ON inv.id = ii.invoice_id
      WHERE p.is_active = 1
      GROUP BY p.id
      ORDER BY sold_qty DESC
    `)
    .all(fromDate, toDate, fromDate, toDate);

  const taxReport = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN invoice_type = 'SALE' AND status = 'CONFIRMED' THEN tax_amount ELSE 0 END), 0) as output_vat,
        COALESCE(SUM(CASE WHEN invoice_type = 'PURCHASE' AND status = 'CONFIRMED' THEN tax_amount ELSE 0 END), 0) as input_vat,
        COALESCE(SUM(CASE WHEN invoice_type = 'SALE' AND status = 'CONFIRMED' THEN subtotal - discount_amount ELSE 0 END), 0) as taxable_sales,
        COALESCE(SUM(CASE WHEN invoice_type = 'PURCHASE' AND status = 'CONFIRMED' THEN subtotal - discount_amount ELSE 0 END), 0) as taxable_purchases
      FROM invoices
      WHERE jalali_date >= ? AND jalali_date <= ?
    `)
    .get(fromDate, toDate);

  const userPerformance = db
    .prepare(`
      SELECT COALESCE(u.full_name, 'سیستم') as user_name,
        COUNT(i.id) as invoice_count,
        COALESCE(SUM(i.total_amount), 0) as total_sales
      FROM invoices i
      LEFT JOIN users u ON u.id = i.user_id
      WHERE i.invoice_type = 'SALE' AND i.status = 'CONFIRMED' AND i.jalali_date >= ? AND i.jalali_date <= ?
      GROUP BY i.user_id
    `)
    .all(fromDate, toDate);

  res.json({
    salesByDay,
    salesByMonth,
    purchasesSummary,
    productSalesRank,
    taxReport,
    userPerformance,
  });
});

// Store Settings
dashboardAdminRouter.get('/settings', (_req, res) => {
  const db = getDb();
  const settings = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();
  const fiscalYears = db.prepare('SELECT * FROM fiscal_years ORDER BY id DESC').all();
  res.json({ settings, fiscalYears });
});

dashboardAdminRouter.put('/settings', requireRole(['ADMIN']), (req: AuthedRequest, res) => {
  const b = req.body as Record<string, unknown>;
  const db = getDb();
  db.prepare(`
    UPDATE store_settings SET
      store_name = ?, economic_code = ?, national_id = ?, phone = ?, address = ?,
      currency_unit = ?, tax_rate = ?, negative_stock_allowed = ?, auto_lock_minutes = ?, invoice_footer = ?
    WHERE id = 1
  `).run(
    String(b.store_name || 'فروشگاه نگین'),
    String(b.economic_code || ''),
    String(b.national_id || ''),
    String(b.phone || ''),
    String(b.address || ''),
    String(b.currency_unit || 'تومان'),
    Number(b.tax_rate ?? 10),
    b.negative_stock_allowed ? 1 : 0,
    Number(b.auto_lock_minutes ?? 15),
    String(b.invoice_footer || '')
  );
  logActivity(req.user, 'UPDATE', 'SETTINGS', 1, 'به‌روزرسانی تنظیمات فروشگاه');
  res.json({ message: 'تنظیمات فروشگاه ذخیره شد.' });
});

// Users & RBAC Management
dashboardAdminRouter.get('/users', requireRole(['ADMIN']), (_req, res) => {
  const db = getDb();
  const users = db.prepare('SELECT id, username, full_name, role, permissions_json, is_active, created_at FROM users ORDER BY id ASC').all();
  res.json(users);
});

dashboardAdminRouter.post('/users', requireRole(['ADMIN']), (req: AuthedRequest, res) => {
  try {
    const { username, full_name, password, role } = req.body as {
      username: string;
      full_name: string;
      password: string;
      role: 'ADMIN' | 'ACCOUNTANT' | 'CASHIER' | 'WAREHOUSE';
    };
    if (!username?.trim() || !full_name?.trim() || !password || password.length < 4) {
      res.status(400).json({ error: 'نام کاربری، نام کامل و رمز عبور (حداقل ۴ کاراکتر) الزامی است.' });
      return;
    }
    const db = getDb();
    const dup = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
    if (dup) {
      res.status(400).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
      return;
    }
    const ins = db
      .prepare('INSERT INTO users (username, full_name, password_hash, role, permissions_json, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run(username.trim(), full_name.trim(), hashPassword(password), role || 'CASHIER', '[]');
    logActivity(req.user, 'CREATE', 'USER', Number(ins.lastInsertRowid), `تعریف کاربر جدید: ${username}`);
    res.status(201).json({ id: Number(ins.lastInsertRowid), message: 'کاربر جدید با موفقیت ثبت شد.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در تعریف کاربر' });
  }
});

dashboardAdminRouter.put('/users/:id/toggle', requireRole(['ADMIN']), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (req.user?.id === id) {
    res.status(400).json({ error: 'امکان غیرفعال کردن حساب خودتان وجود ندارد.' });
    return;
  }
  const db = getDb();
  const u = db.prepare('SELECT is_active FROM users WHERE id = ?').get(id) as { is_active: number } | undefined;
  if (!u) {
    res.status(404).json({ error: 'کاربر یافت نشد.' });
    return;
  }
  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(u.is_active ? 0 : 1, id);
  res.json({ is_active: u.is_active ? 0 : 1 });
});

// Activity Logs
dashboardAdminRouter.get('/activity-logs', requireRole(['ADMIN', 'ACCOUNTANT']), (_req, res) => {
  const db = getDb();
  res.json(db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 150').all());
});

// Backups & Restore (SQLite safe file snapshots)
dashboardAdminRouter.get('/admin/backups', requireRole(['ADMIN']), (_req, res) => {
  if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const stat = fs.statSync(path.join(BACKUPS_DIR, f));
      return { filename: f, sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  res.json(files);
});

dashboardAdminRouter.post('/admin/backups', requireRole(['ADMIN']), (req: AuthedRequest, res) => {
  try {
    const db = getDb();
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `neginhesab-backup-${stamp}.db`;
    const dest = resolveSafeBackupPath(filename);
    fs.copyFileSync(DB_PATH, dest);
    logActivity(req.user, 'BACKUP', 'SYSTEM', null, `تهیه نسخه پشتیبان: ${filename}`);
    res.status(201).json({ filename, message: 'نسخه پشتیبان پایگاه داده با موفقیت ایجاد شد.' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'خطا در تهیه نسخه پشتیبان' });
  }
});

dashboardAdminRouter.get('/admin/backups/:filename/download', requireRole(['ADMIN']), (req, res) => {
  try {
    const filePath = resolveSafeBackupPath(req.params.filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'فایل پشتیبان یافت نشد.' });
      return;
    }
    res.download(filePath);
  } catch {
    res.status(400).json({ error: 'نام فایل پشتیبان نامعتبر است.' });
  }
});

dashboardAdminRouter.post('/admin/restore', requireRole(['ADMIN']), (req: AuthedRequest, res) => {
  try {
    const { filename, base64Data } = req.body as { filename?: string; base64Data?: string };
    let sourceBuffer: Buffer;

    if (filename) {
      const safePath = resolveSafeBackupPath(filename);
      if (!fs.existsSync(safePath)) {
        res.status(404).json({ error: 'فایل پشتیبان انتخاب‌شده یافت نشد.' });
        return;
      }
      sourceBuffer = fs.readFileSync(safePath);
    } else if (base64Data) {
      sourceBuffer = Buffer.from(base64Data, 'base64');
    } else {
      res.status(400).json({ error: 'فایل پشتیبان مشخص نشده است.' });
      return;
    }

    // Verify SQLite magic header
    const magic = sourceBuffer.subarray(0, 16).toString('utf8');
    if (!magic.startsWith('SQLite format 3')) {
      res.status(400).json({ error: 'فایل انتخاب‌شده یک پایگاه داده معتبر SQLite نیست.' });
      return;
    }

    // Safety pre-restore snapshot
    const preRestore = resolveSafeBackupPath(`pre-restore-${Date.now()}.db`);
    if (fs.existsSync(DB_PATH)) {
      fs.copyFileSync(DB_PATH, preRestore);
    }

    closeDb();
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + suffix)) fs.unlinkSync(DB_PATH + suffix);
    }
    fs.writeFileSync(DB_PATH, sourceBuffer);
    reopenDb();

    logActivity(req.user, 'RESTORE', 'SYSTEM', null, 'بازیابی کامل پایگاه داده از نسخه پشتیبان');
    res.json({ message: 'بازیابی اطلاعات با موفقیت انجام شد.' });
  } catch (err) {
    reopenDb();
    res.status(500).json({ error: err instanceof Error ? err.message : 'خطا در بازیابی اطلاعات' });
  }
});

// Windows EXE Build Status & Download
const RELEASE_DIR = path.resolve(process.cwd(), 'release');

function findWindowsExe(): { filename: string; fullPath: string; sizeBytes: number } | null {
  if (!fs.existsSync(RELEASE_DIR)) return null;
  const files = fs.readdirSync(RELEASE_DIR).filter((f) => f.endsWith('.exe') && !f.includes('__uninstaller'));
  if (files.length === 0) return null;
  const sorted = files
    .map((f) => {
      const fullPath = path.resolve(RELEASE_DIR, f);
      return { filename: f, fullPath, sizeBytes: fs.statSync(fullPath).size };
    })
    .filter((x) => x.fullPath.startsWith(RELEASE_DIR + path.sep) && x.sizeBytes > 1024 * 1024)
    .sort((a, b) => b.sizeBytes - a.sizeBytes);
  return sorted[0] ?? null;
}

dashboardAdminRouter.get('/admin/windows-exe/status', requireRole(['ADMIN']), (_req, res) => {
  const exe = findWindowsExe();
  if (!exe) {
    res.json({ available: false, filename: '', sizeMB: 0 });
    return;
  }
  res.json({
    available: true,
    filename: exe.filename,
    sizeMB: Math.round((exe.sizeBytes / (1024 * 1024)) * 10) / 10,
  });
});

dashboardAdminRouter.get('/admin/windows-exe/download', requireRole(['ADMIN']), (_req, res) => {
  const exe = findWindowsExe();
  if (!exe) {
    res.status(404).json({ error: 'فایل اجرایی ویندوز هنوز ساخته نشده است.' });
    return;
  }
  res.download(exe.fullPath, exe.filename);
});

const FALLBACK_BAT_CONTENT = [
  '@echo off',
  'chcp 65001 >nul',
  'setlocal',
  'cd /d "%~dp0"',
  'echo ============================================',
  'echo   NeginHesab - Windows Installer Builder',
  'echo ============================================',
  'where node >nul 2>nul',
  'if errorlevel 1 (',
  '  echo [ERROR] Node.js not found. Please install Node.js 22+ from https://nodejs.org',
  '  pause',
  '  exit /b 1',
  ')',
  'if not exist "node_modules" (',
  '  call npm install',
  '  if errorlevel 1 exit /b 1',
  ')',
  'call npm run build',
  'if errorlevel 1 exit /b 1',
  'call npm run build:server',
  'if errorlevel 1 exit /b 1',
  'call npx electron-builder --win --x64 --config electron-builder-win.yml',
  'if errorlevel 1 exit /b 1',
  'if exist "release" start "" "release"',
  'pause',
].join('\r\n');

dashboardAdminRouter.get('/admin/windows-bat/download', requireRole(['ADMIN']), (_req, res) => {
  const appDir = process.env.NEGINHESAB_APP_DIR || process.cwd();
  const batPath = path.resolve(appDir, 'build-windows.bat');
  const raw = fs.existsSync(batPath) ? fs.readFileSync(batPath, 'utf8') : FALLBACK_BAT_CONTENT;
  const content = raw.replace(/\r?\n/g, '\r\n');
  res.setHeader('Content-Type', 'application/x-bat; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="build-windows.bat"');
  res.send(content);
});

const FALLBACK_INSTALL_BAT_CONTENT = [
  '@echo off',
  'chcp 65001 >nul',
  'setlocal EnableExtensions',
  'echo ============================================',
  'echo   NeginHesab - Windows Direct Installer',
  'echo ============================================',
  'echo.',
  'set "SCRIPT_DIR=%~dp0"',
  'if "%SCRIPT_DIR:~-1%"=="\\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"',
  'set "DOWNLOADS_DIR=%USERPROFILE%\\Downloads"',
  'set "INSTALL_DIR=%LOCALAPPDATA%\\Programs\\NeginHesab"',
  'set "TARGET_EXE=%INSTALL_DIR%\\NeginHesab.exe"',
  'set "FOUND_SETUP="',
  'set "FOUND_EXE="',
  'call :find_binaries',
  'if defined FOUND_SETUP goto :run_setup',
  'if defined FOUND_EXE goto :install_portable',
  'if exist "%SCRIPT_DIR%\\package.json" goto :build_and_install',
  'echo [ERROR] NeginHesab executable was not found.',
  'echo Please download "NeginHesab-1.0.0.exe" from the NeginHesab app into this folder or Downloads, then run this installer again.',
  'pause',
  'exit /b 1',
  ':find_binaries',
  'for %%D in ("%SCRIPT_DIR%" "%SCRIPT_DIR%\\release" "%DOWNLOADS_DIR%") do (',
  '  if exist "%%~D" (',
  '    for %%F in ("%%~D\\NeginHesab Setup*.exe") do (if exist "%%~F" set "FOUND_SETUP=%%~F")',
  '    for %%F in ("%%~D\\NeginHesab-*.exe" "%%~D\\NeginHesab.exe") do (if exist "%%~F" (echo %%~nxF | findstr /I "Setup uninstaller" >nul || set "FOUND_EXE=%%~F"))',
  '  )',
  ')',
  'goto :eof',
  ':run_setup',
  'start "" "%FOUND_SETUP%"',
  'exit /b 0',
  ':build_and_install',
  'where node >nul 2>nul || (echo [ERROR] Node.js not found. & pause & exit /b 1)',
  'pushd "%SCRIPT_DIR%"',
  'if not exist "node_modules" (call npm install || goto :build_fail)',
  'call npm run build || goto :build_fail',
  'call npm run build:server || goto :build_fail',
  'call npx electron-builder --win --x64 --config electron-builder-win.yml || goto :build_fail',
  'popd',
  'call :find_binaries',
  'if defined FOUND_SETUP goto :run_setup',
  'if defined FOUND_EXE goto :install_portable',
  'pause',
  'exit /b 1',
  ':build_fail',
  'popd',
  'pause',
  'exit /b 1',
  ':install_portable',
  'taskkill /IM "NeginHesab.exe" /F >nul 2>nul',
  'if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"',
  'copy /Y "%FOUND_EXE%" "%TARGET_EXE%" >nul || (pause & exit /b 1)',
  'powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath(\'Desktop\'); $s1 = $ws.CreateShortcut((Join-Path $desk \'NeginHesab.lnk\')); $s1.TargetPath = $env:TARGET_EXE; $s1.WorkingDirectory = $env:INSTALL_DIR; $s1.Save(); $prog = Join-Path ([Environment]::GetFolderPath(\'Programs\')) \'NeginHesab\'; New-Item -ItemType Directory -Force -Path $prog | Out-Null; $s2 = $ws.CreateShortcut((Join-Path $prog \'NeginHesab.lnk\')); $s2.TargetPath = $env:TARGET_EXE; $s2.WorkingDirectory = $env:INSTALL_DIR; $s2.Save()"',
  'start "" "%TARGET_EXE%"',
  'exit /b 0',
].join('\r\n');

dashboardAdminRouter.get('/admin/windows-install-bat/download', requireRole(['ADMIN']), (_req, res) => {
  const appDir = process.env.NEGINHESAB_APP_DIR || process.cwd();
  const batPath = path.resolve(appDir, 'install-windows.bat');
  const raw = fs.existsSync(batPath) ? fs.readFileSync(batPath, 'utf8') : FALLBACK_INSTALL_BAT_CONTENT;
  const content = raw.replace(/\r?\n/g, '\r\n');
  res.setHeader('Content-Type', 'application/x-bat; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="install-windows.bat"');
  res.send(content);
});
