import React, { useEffect, useState } from 'react';
import { Database, Download, RotateCcw, Save, Shield, UserPlus } from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api';
import { formatJalaliDisplay, formatNumber, toPersianDigits } from '../utils/jalali';
import type { StoreSettings, UserRole } from '../types/app';

interface UserItem {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: number;
}

interface BackupFile {
  filename: string;
  sizeBytes: number;
  modifiedAt: string;
}

interface ActivityRow {
  id: number;
  username: string;
  action: string;
  entity_type: string;
  details: string;
  jalali_date: string;
  created_at: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'مدیر کل',
  ACCOUNTANT: 'حسابدار',
  CASHIER: 'صندوقدار / فروشنده',
  WAREHOUSE: 'انباردار',
};

export function SettingsView({ onStoreUpdated }: { onStoreUpdated: (s: StoreSettings) => void }) {
  const [tab, setTab] = useState<'store' | 'users' | 'backup' | 'logs'>('store');
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [logs, setLogs] = useState<ActivityRow[]>([]);
  const [exeInfo, setExeInfo] = useState<{ available: boolean; filename: string; sizeMB: number }>({
    available: false,
    filename: '',
    sizeMB: 0,
  });
  const [notice, setNotice] = useState('');

  const [newUser, setNewUser] = useState({ username: '', full_name: '', password: '', role: 'CASHIER' as UserRole });

  const loadAll = async () => {
    const st = await apiFetch<{ settings: StoreSettings }>('/api/settings');
    setSettings(st.settings);
    apiFetch<UserItem[]>('/api/users').then(setUsers).catch(() => {});
    apiFetch<BackupFile[]>('/api/admin/backups').then(setBackups).catch(() => {});
    apiFetch<ActivityRow[]>('/api/activity-logs').then(setLogs).catch(() => {});
    apiFetch<{ available: boolean; filename: string; sizeMB: number }>('/api/admin/windows-exe/status').then(setExeInfo).catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await apiFetch<{ message: string }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    setNotice(res.message);
    onStoreUpdated(settings);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      setNotice(res.message);
      setNewUser({ username: '', full_name: '', password: '', role: 'CASHIER' });
      loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در ثبت کاربر');
    }
  };

  const handleCreateBackup = async () => {
    const res = await apiFetch<{ message: string }>('/api/admin/backups', { method: 'POST' });
    setNotice(res.message);
    loadAll();
  };

  const handleDownloadBackup = async (filename: string) => {
    const token = getAuthToken();
    const res = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadExe = async () => {
    const token = getAuthToken();
    const res = await fetch('/api/admin/windows-exe/download', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setNotice('فایل اجرایی ویندوز یافت نشد.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exeInfo.filename || 'NeginHesab-1.0.0.exe';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadBat = async () => {
    const token = getAuthToken();
    const res = await fetch('/api/admin/windows-bat/download', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setNotice('خطا در دریافت فایل build-windows.bat');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'build-windows.bat';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadInstallBat = async () => {
    const token = getAuthToken();
    const res = await fetch('/api/admin/windows-install-bat/download', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setNotice('خطا در دریافت فایل install-windows.bat');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'install-windows.bat';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleRestoreFromFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64Data = btoa(binary);
    const res = await apiFetch<{ message: string }>('/api/admin/restore', {
      method: 'POST',
      body: JSON.stringify({ base64Data }),
    });
    setNotice(res.message);
    loadAll();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-fit">
        {(
          [
            ['store', 'تنظیمات فروشگاه و امنیت'],
            ['users', 'کاربران و سطوح دسترسی'],
            ['backup', 'پشتیبان‌گیری و بازیابی'],
            ['logs', 'تاریخچه فعالیت‌ها'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === k ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 text-xs flex justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline">بستن</button>
        </div>
      )}

      {tab === 'store' && settings && (
        <form onSubmit={handleSaveSettings} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs max-w-3xl">
          <h3 className="text-sm font-bold border-b border-slate-100 dark:border-slate-800 pb-2">مشخصات فروشگاه و قوانین سیستم</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1">نام فروشگاه *</label>
              <input required value={settings.store_name} onChange={(e) => setSettings({ ...settings, store_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block mb-1">تلفن</label>
              <input value={settings.phone} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
            <div>
              <label className="block mb-1">کد اقتصادی</label>
              <input value={settings.economic_code} onChange={(e) => setSettings({ ...settings, economic_code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
            <div>
              <label className="block mb-1">شناسه / کد ملی</label>
              <input value={settings.national_id} onChange={(e) => setSettings({ ...settings, national_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
            <div>
              <label className="block mb-1">نرخ مالیات ارزش افزوده (%)</label>
              <input type="number" value={settings.tax_rate} onChange={(e) => setSettings({ ...settings, tax_rate: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
            <div>
              <label className="block mb-1">قفل خودکار پس از عدم فعالیت (دقیقه)</label>
              <input type="number" min="1" value={settings.auto_lock_minutes} onChange={(e) => setSettings({ ...settings, auto_lock_minutes: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
          </div>
          <div>
            <label className="block mb-1">نشانی فروشگاه</label>
            <input value={settings.address} onChange={(e) => setSettings({ ...settings, address: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block mb-1">متن پاورقی فاکتورها</label>
            <input value={settings.invoice_footer} onChange={(e) => setSettings({ ...settings, invoice_footer: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input type="checkbox" checked={Boolean(settings.negative_stock_allowed)} onChange={(e) => setSettings({ ...settings, negative_stock_allowed: e.target.checked ? 1 : 0 })} className="accent-teal-700" />
            <span>اجازه فروش با موجودی منفی در انبار</span>
          </label>
          <div className="pt-2">
            <button type="submit" className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-medium inline-flex items-center gap-1.5">
              <Save className="w-4 h-4" /> ذخیره تنظیمات
            </button>
          </div>
        </form>
      )}

      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleCreateUser} className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-teal-700" /> تعریف کاربر جدید
            </h3>
            <input required placeholder="نام و نام خانوادگی" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input required placeholder="نام کاربری (انگلیسی)" dir="ltr" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            <input required type="password" placeholder="رمز عبور" dir="ltr" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="CASHIER">صندوقدار / فروشنده</option>
              <option value="ACCOUNTANT">حسابدار</option>
              <option value="WAREHOUSE">انباردار</option>
              <option value="ADMIN">مدیر کل</option>
            </select>
            <button type="submit" className="w-full py-2 rounded-lg bg-teal-700 text-white font-medium">ثبت کاربر</button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-xs">
            <h3 className="text-sm font-bold mb-3 flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-teal-700" /> لیست کاربران سیستم
            </h3>
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 text-right">نام کامل</th>
                  <th className="py-2 text-right">نام کاربری</th>
                  <th className="py-2 text-right">سطح دسترسی</th>
                  <th className="py-2 text-left">وضعیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 font-medium">{u.full_name}</td>
                    <td className="py-2.5 font-mono-num">{u.username}</td>
                    <td className="py-2.5">{ROLE_LABELS[u.role]}</td>
                    <td className="py-2.5 text-left">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/users/${u.id}/toggle`, { method: 'PUT' });
                          loadAll();
                        }}
                        className={u.is_active ? 'text-emerald-600 hover:underline' : 'text-red-600 hover:underline'}
                      >
                        {u.is_active ? 'فعال (غیرفعال‌سازی)' : 'غیرفعال (فعال‌سازی)'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'backup' && (
        <div className="space-y-5">
          {/* Windows EXE Download Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">خروجی ویندوز (فایل اجرایی مستقل EXE)</h3>
              <p className="text-slate-500 mt-1">
                {exeInfo.available
                  ? `فایل اجرایی آماده نصب و اجرا روی Windows 10 و Windows 11 است (${exeInfo.filename} · حجم: ${formatNumber(exeInfo.sizeMB)} مگابایت).`
                  : 'برای ساخت نسخه ویندوز روی سیستم میزبان، دستور npm run build:exe را اجرا کنید.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadInstallBat}
                className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>دانلود فایل نصب مستقیم ویندوز (.bat)</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadBat}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>دانلود فایل ساخت ویندوز (.bat)</span>
              </button>
              {exeInfo.available && (
                <button
                  type="button"
                  onClick={handleDownloadExe}
                  className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-medium inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>دانلود فایل ویندوز ({exeInfo.filename})</span>
                </button>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Database className="w-4 h-4 text-teal-700" /> پشتیبان‌گیری و بازیابی پایگاه داده SQLite
              </h3>
              <p className="text-slate-500 mt-1">نسخه‌های پشتیبان به‌صورت فایل استاندارد SQLite ذخیره می‌شوند و در هر زمان قابل بازیابی هستند.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                بازیابی از فایل (.db)
                <input type="file" accept=".db" onChange={handleRestoreFromFile} className="hidden" />
              </label>
              <button type="button" onClick={handleCreateBackup} className="px-4 py-2 rounded-lg bg-teal-700 text-white font-medium">
                ایجاد نسخه پشتیبان جدید
              </button>
            </div>
          </div>

          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-right">نام فایل پشتیبان</th>
                <th className="py-2 text-right">حجم</th>
                <th className="py-2 text-left">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {backups.map((b) => (
                <tr key={b.filename}>
                  <td className="py-2.5 font-mono-num">{b.filename}</td>
                  <td className="py-2.5 font-mono-num">{formatNumber(Math.round(b.sizeBytes / 1024))} کیلوبایت</td>
                  <td className="py-2.5 text-left">
                    <div className="inline-flex gap-2">
                      <button type="button" onClick={() => handleDownloadBackup(b.filename)} className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1">
                        <Download className="w-3.5 h-3.5" /> دانلود
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiFetch<{ message: string }>('/api/admin/restore', {
                            method: 'POST',
                            body: JSON.stringify({ filename: b.filename }),
                          });
                          setNotice(res.message);
                        }}
                        className="px-2.5 py-1 rounded bg-amber-700 text-white inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> بازیابی
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-xs">
          <h3 className="text-sm font-bold mb-3">تاریخچه فعالیت و ممیزی کاربران</h3>
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-right">تاریخ</th>
                <th className="py-2 text-right">کاربر</th>
                <th className="py-2 text-right">عملیات</th>
                <th className="py-2 text-right">جزئیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 font-mono-num text-slate-500">{formatJalaliDisplay(l.jalali_date)}</td>
                  <td className="py-2 font-mono-num">{toPersianDigits(l.username)}</td>
                  <td className="py-2">{l.action} · {l.entity_type}</td>
                  <td className="py-2 text-slate-600 dark:text-slate-300">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
