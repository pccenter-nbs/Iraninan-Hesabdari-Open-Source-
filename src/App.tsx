import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Boxes,
  FileText,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from './lib/api';
import { formatJalaliVerbose, getTodayJalali } from './utils/jalali';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { PosAndPurchaseView } from './components/PosAndPurchaseView';
import { InvoicesListView } from './components/InvoicesListView';
import { PartiesView } from './components/PartiesView';
import { TreasuryView } from './components/TreasuryView';
import { AccountingView } from './components/AccountingView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import type { AuthUser, NavSection, StoreSettings } from './types/app';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'داشبورد مدیریتی', icon: LayoutDashboard },
  { id: 'pos', label: 'فروش و صدور فاکتور', icon: ShoppingCart },
  { id: 'purchases', label: 'خرید و سفارش تأمین', icon: ShoppingBag },
  { id: 'invoices', label: 'آرشیو فاکتورها', icon: FileText },
  { id: 'inventory', label: 'کالا و انبارداری', icon: Boxes },
  { id: 'parties', label: 'مشتریان و تأمین‌کنندگان', icon: Users },
  { id: 'treasury', label: 'صندوق، بانک و چک', icon: Wallet },
  { id: 'accounting', label: 'حسابداری و اسناد', icon: BookOpen },
  { id: 'reports', label: 'گزارش‌های تحلیلی', icon: BarChart3 },
  { id: 'settings', label: 'تنظیمات و پشتیبان', icon: Settings },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    needsSetup: boolean;
    envPasscodeActive: boolean;
    storeName: string;
    autoLockMinutes: number;
  }>({
    loaded: false,
    needsSetup: false,
    envPasscodeActive: false,
    storeName: 'نگین‌حساب',
    autoLockMinutes: 15,
  });

  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [unlockPass, setUnlockPass] = useState('');
  const [unlockError, setUnlockError] = useState('');

  const [section, setSection] = useState<NavSection>('dashboard');
  const [printInvoiceId, setPrintInvoiceId] = useState<number | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data) => {
        setAuthStatus({
          loaded: true,
          needsSetup: Boolean(data.needsSetup),
          envPasscodeActive: Boolean(data.envPasscodeActive),
          storeName: data.storeName || 'نگین‌حساب',
          autoLockMinutes: Number(data.autoLockMinutes || 15),
        });
      })
      .catch(() => {
        setAuthStatus((s) => ({ ...s, loaded: true }));
      });
  }, []);

  // Auto-Lock inactivity detector
  useEffect(() => {
    if (!user || isLocked) return;
    const ms = Math.max(1, authStatus.autoLockMinutes) * 60 * 1000;
    const resetTimer = () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => setIsLocked(true), ms);
    };
    resetTimer();
    window.addEventListener('mousemove', resetTimer);
    window.addEventListener('keydown', resetTimer);
    window.addEventListener('click', resetTimer);
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('click', resetTimer);
    };
  }, [user, isLocked, authStatus.autoLockMinutes]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setUnlockError('');
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: user.username, password: unlockPass }),
      });
      setAuthToken(res.token);
      setUnlockPass('');
      setIsLocked(false);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'رمز عبور نادرست است.');
    }
  };

  if (!authStatus.loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-xs text-slate-500">
        در حال راه‌اندازی نرم‌افزار نگین‌حساب...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        needsSetup={authStatus.needsSetup}
        envPasscodeActive={authStatus.envPasscodeActive}
        storeName={authStatus.storeName}
        onAuthenticated={(u) => {
          setUser(u);
          setAuthStatus((s) => ({ ...s, needsSetup: false }));
        }}
      />
    );
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === section) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col w-64 shrink-0 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 no-print">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div className="font-bold text-base tracking-tight text-teal-800 dark:text-teal-400 truncate">
            {authStatus.storeName}
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs space-y-2">
          <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{user.full_name}</div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span className="font-mono-num">{user.username}</span>
            <button
              type="button"
              onClick={() => {
                setAuthToken(null);
                setUser(null);
              }}
              className="text-rose-600 hover:underline inline-flex items-center gap-1"
            >
              <LogOut className="w-3 h-3" /> خروج
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden bg-black/50 flex no-print">
          <aside className="w-64 bg-white dark:bg-slate-900 h-full p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
              <span className="font-bold text-sm text-teal-700 dark:text-teal-400">{authStatus.storeName}</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="space-y-1 flex-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium ${
                      section === item.id ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-700' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 px-4 md:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button type="button" onClick={() => setMobileMenuOpen(true)} className="md:hidden p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm md:text-base font-bold truncate">{activeNav.label}</h1>
            <span className="hidden sm:inline text-xs text-slate-400">·</span>
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {formatJalaliVerbose(getTodayJalali())}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              title={darkMode ? 'تم روشن' : 'تم تاریک'}
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
            </button>
            <button
              type="button"
              onClick={() => setIsLocked(true)}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
              title="قفل نرم‌افزار"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">قفل صفحه</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('pos')}
              className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium whitespace-nowrap"
            >
              صدور فاکتور سریع
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 md:p-6 overflow-y-auto">
          {section === 'dashboard' && <DashboardView onNavigate={setSection} />}
          {section === 'pos' && (
            <PosAndPurchaseView
              mode="SALE"
              onInvoiceCreated={(id) => {
                setPrintInvoiceId(id);
                setSection('invoices');
              }}
            />
          )}
          {section === 'purchases' && (
            <PosAndPurchaseView
              mode="PURCHASE"
              onInvoiceCreated={(id) => {
                setPrintInvoiceId(id);
                setSection('invoices');
              }}
            />
          )}
          {section === 'invoices' && (
            <InvoicesListView initialPrintId={printInvoiceId} onClearPrintId={() => setPrintInvoiceId(null)} />
          )}
          {section === 'inventory' && <InventoryView />}
          {section === 'parties' && <PartiesView />}
          {section === 'treasury' && <TreasuryView />}
          {section === 'accounting' && <AccountingView />}
          {section === 'reports' && <ReportsView />}
          {section === 'settings' && (
            <SettingsView
              onStoreUpdated={(s: StoreSettings) =>
                setAuthStatus((prev) => ({ ...prev, storeName: s.store_name, autoLockMinutes: s.auto_lock_minutes }))
              }
            />
          )}
        </main>
      </div>

      {/* Auto-Lock Screen Overlay */}
      {isLocked && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-teal-700 text-white flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold">نرم‌افزار قفل شده است</h2>
                <p className="text-slate-500">کاربر: {user.full_name}</p>
              </div>
            </div>
            {unlockError && <div className="text-red-600">{unlockError}</div>}
            <form onSubmit={handleUnlock} className="space-y-3">
              <input
                type="password"
                required
                dir="ltr"
                placeholder="رمز عبور را وارد کنید..."
                value={unlockPass}
                onChange={(e) => setUnlockPass(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button type="submit" className="w-full py-2.5 rounded-lg bg-teal-700 text-white font-medium">
                بازگشایی نرم‌افزار
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
