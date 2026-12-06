import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = process.env.NEGINHESAB_DATA_DIR
  ? path.resolve(process.env.NEGINHESAB_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
export const DB_PATH = path.resolve(DATA_DIR, 'neginhesab.db');
export const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');

let dbInstance: DatabaseSync | null = null;

export function ensureDataDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }
  ensureDataDirectories();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function reopenDb(): DatabaseSync {
  closeDb();
  return getDb();
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback failure if already rolled back
    }
    throw err;
  }
}

export function resolveSafeBackupPath(filename: string): string {
  const cleanName = path.basename(filename);
  const resolved = path.resolve(BACKUPS_DIR, cleanName);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    throw new Error('مسیر فایل پشتیبان نامعتبر است.');
  }
  return resolved;
}
