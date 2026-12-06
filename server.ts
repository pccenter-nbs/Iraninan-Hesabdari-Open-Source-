import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { getDb, withTransaction } from './src/server/db/connection.ts';
import { initializeSchema } from './src/server/db/schema.ts';
import { seedInitialData } from './src/server/db/seed.ts';
import { hashPassword, logActivity, requireAuth, signSessionToken, verifyPassword, type AuthedRequest, type SessionUser } from './src/server/auth.ts';
import { inventoryRouter } from './src/server/routes/inventory.ts';
import { invoicesRouter } from './src/server/routes/invoices.ts';
import { partiesRouter } from './src/server/routes/parties.ts';
import { treasuryRouter } from './src/server/routes/treasury.ts';
import { accountingRouter } from './src/server/routes/accounting.ts';
import { dashboardAdminRouter } from './src/server/routes/dashboardAndAdmin.ts';

export async function startServer(preferredPort?: number): Promise<{ port: number; close: () => void }> {
  const db = getDb();
  initializeSchema(db);
  seedInitialData(db);

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/auth/status', (_req, res) => {
    const countRow = getDb().prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
    const envPasscodeActive = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const settings = getDb().prepare('SELECT store_name, auto_lock_minutes FROM store_settings WHERE id = 1').get() as
      | { store_name: string; auto_lock_minutes: number }
      | undefined;
    res.json({
      needsSetup: countRow.cnt === 0 && !envPasscodeActive,
      envPasscodeActive,
      storeName: settings?.store_name || 'نگین‌حساب',
      autoLockMinutes: settings?.auto_lock_minutes || 15,
    });
  });

  app.post('/api/auth/bootstrap', (req, res) => {
    try {
      const { username, full_name, password, store_name } = req.body as {
        username: string;
        full_name: string;
        password: string;
        store_name?: string;
      };
      if (!username?.trim() || !full_name?.trim() || !password || password.length < 4) {
        res.status(400).json({ error: 'نام کاربری، نام کامل و رمز عبور (حداقل ۴ کاراکتر) الزامی است.' });
        return;
      }

      const created = withTransaction((txDb) => {
        const count = (txDb.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
        if (count > 0) {
          throw new Error('حساب مدیر سیستم قبلاً راه‌اندازی شده است.');
        }
        const ins = txDb
          .prepare(`INSERT INTO users (username, full_name, password_hash, role, permissions_json, is_active) VALUES (?, ?, ?, 'ADMIN', '[]', 1)`)
          .run(username.trim(), full_name.trim(), hashPassword(password));
        if (store_name?.trim()) {
          txDb.prepare('UPDATE store_settings SET store_name = ? WHERE id = 1').run(store_name.trim());
        }
        return {
          id: Number(ins.lastInsertRowid),
          username: username.trim(),
          full_name: full_name.trim(),
          role: 'ADMIN' as const,
          permissions: [],
        };
      });

      const token = signSessionToken(created);
      logActivity(created, 'BOOTSTRAP', 'USER', created.id, 'راه‌اندازی اولیه حساب مدیر سیستم');
      res.status(201).json({ token, user: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در راه‌اندازی حساب مدیر' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body as { username: string; password: string };
    if (!password) {
      res.status(400).json({ error: 'لطفاً رمز عبور را وارد کنید.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const adminUser: Omit<SessionUser, 'exp'> = {
          id: 0,
          username: username?.trim() || 'admin',
          full_name: 'مدیر ارشد سیستم',
          role: 'ADMIN',
          permissions: [],
        };
        const token = signSessionToken(adminUser);
        res.json({ token, user: adminUser });
        return;
      }
    }

    const cleanUser = String(username || '').trim();
    const row = getDb()
      .prepare('SELECT id, username, full_name, password_hash, role, permissions_json, is_active FROM users WHERE username = ?')
      .get(cleanUser) as
      | { id: number; username: string; full_name: string; password_hash: string; role: SessionUser['role']; permissions_json: string; is_active: number }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
      return;
    }
    if (!row.is_active) {
      res.status(403).json({ error: 'این حساب کاربری غیرفعال شده است.' });
      return;
    }

    const user: Omit<SessionUser, 'exp'> = {
      id: row.id,
      username: row.username,
      full_name: row.full_name,
      role: row.role,
      permissions: JSON.parse(row.permissions_json || '[]') as string[],
    };
    const token = signSessionToken(user);
    logActivity(user, 'LOGIN', 'USER', user.id, 'ورود موفق به نرم‌افزار');
    res.json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.use('/api', requireAuth, inventoryRouter);
  app.use('/api', requireAuth, invoicesRouter);
  app.use('/api', requireAuth, partiesRouter);
  app.use('/api', requireAuth, treasuryRouter);
  app.use('/api', requireAuth, accountingRouter);
  app.use('/api', requireAuth, dashboardAdminRouter);

  if (process.env.NODE_ENV === 'production') {
    const appDir = process.env.NEGINHESAB_APP_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const distDir = path.resolve(appDir, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const targetPort = preferredPort ?? Number(process.env.PORT || 3000);
  const host = process.env.NEGINHESAB_ELECTRON ? '127.0.0.1' : '0.0.0.0';

  return await new Promise((resolve) => {
    const server = app.listen(targetPort, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : targetPort;
      console.log(`NeginHesab Server running on http://${host}:${actualPort}`);
      resolve({
        port: actualPort,
        close: () => server.close(),
      });
    });
  });
}

if (!process.env.NEGINHESAB_ELECTRON_EMBEDDED) {
  startServer();
}
