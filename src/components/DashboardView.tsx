import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Landmark,
  Package,
  Receipt,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatJalaliDisplay, formatNumber, toPersianDigits } from '../utils/jalali';
import type { NavSection } from '../types/app';

interface DashboardData {
  kpis: {
    todaySales: number;
    monthSales: number;
    grossProfit: number;
    invoiceCount: number;
    productCount: number;
    totalStockUnits: number;
    lowStockCount: number;
    customerDebt: number;
    supplierDebt: number;
    cashBalance: number;
    bankBalance: number;
  };
  charts: {
    daily: Array<{ label: string; fullDate: string; value: number }>;
    weekly: Array<{ label: string; range: string; value: number }>;
    monthly: Array<{ label: string; value: number }>;
  };
  topProducts: Array<{ id: number; name: string; total_qty: number; total_sales: number }>;
  lowStockList: Array<{ id: number; code: string; name: string; min_stock: number; current_stock: number }>;
  recentTransactions: Array<{
    id: number;
    ref_no: string;
    sub_type: string;
    jalali_date: string;
    amount: number;
    party_name: string;
    status: string;
  }>;
  upcomingCheques: Array<{
    id: number;
    cheque_type: string;
    cheque_no: string;
    bank_name: string;
    amount: number;
    due_date_jalali: string;
    party_name: string;
  }>;
}

const INVOICE_TYPE_LABELS: Record<string, string> = {
  SALE: 'فروش',
  PROFORMA: 'پیش‌فاکتور',
  SALE_RETURN: 'مرجوعی فروش',
  PURCHASE: 'خرید',
  PURCHASE_RETURN: 'برگشت خرید',
  PURCHASE_ORDER: 'سفارش خرید',
};

export function DashboardView({ onNavigate }: { onNavigate: (section: NavSection) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [chartTab, setChartTab] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    apiFetch<DashboardData>('/api/dashboard')
      .then((res) => {
        if (mounted) setData(res);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'خطا در بارگذاری داشبورد');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
        {error || 'اطلاعات داشبورد در دسترس نیست.'}
      </div>
    );
  }

  const { kpis } = data;
  const activeSeries = data.charts[chartTab];
  const maxChartVal = Math.max(1, ...activeSeries.map((c) => c.value));
  const maxProdSales = Math.max(1, ...data.topProducts.map((p) => p.total_sales));

  const metricCards = [
    { label: 'فروش امروز', value: formatCurrency(kpis.todaySales), icon: TrendingUp, tone: 'text-teal-700 dark:text-teal-400', action: () => onNavigate('pos') },
    { label: 'فروش ماه جاری', value: formatCurrency(kpis.monthSales), icon: Receipt, tone: 'text-slate-900 dark:text-slate-100', action: () => onNavigate('invoices') },
    { label: 'سود ناخالص کل', value: formatCurrency(kpis.grossProfit), icon: ArrowUpRight, tone: kpis.grossProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600', action: () => onNavigate('reports') },
    { label: 'فاکتورهای صادرشده ماه', value: `${formatNumber(kpis.invoiceCount)} فاکتور`, icon: Receipt, tone: 'text-slate-900 dark:text-slate-100', action: () => onNavigate('invoices') },
    { label: 'کالاهای موجود در انبار', value: `${formatNumber(kpis.productCount)} قلم (${formatNumber(kpis.totalStockUnits)} واحد)`, icon: Package, tone: 'text-slate-900 dark:text-slate-100', action: () => onNavigate('inventory') },
    { label: 'کالاهای رو به اتمام', value: `${formatNumber(kpis.lowStockCount)} قلم`, icon: AlertTriangle, tone: kpis.lowStockCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600', action: () => onNavigate('inventory') },
    { label: 'بدهی مشتریان (دریافتنی)', value: formatCurrency(kpis.customerDebt), icon: Users, tone: 'text-sky-700 dark:text-sky-400', action: () => onNavigate('parties') },
    { label: 'بدهی به تأمین‌کنندگان', value: formatCurrency(kpis.supplierDebt), icon: ArrowDownLeft, tone: 'text-rose-600 dark:text-rose-400', action: () => onNavigate('parties') },
    { label: 'موجودی نقدی صندوق', value: formatCurrency(kpis.cashBalance), icon: Wallet, tone: 'text-emerald-600 dark:text-emerald-400', action: () => onNavigate('treasury') },
    { label: 'موجودی حساب‌های بانکی', value: formatCurrency(kpis.bankBalance), icon: Landmark, tone: 'text-teal-700 dark:text-teal-400', action: () => onNavigate('treasury') },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Grid (10 essential metrics requested) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {metricCards.map((m, idx) => {
          const Icon = m.icon;
          return (
            <button
              key={idx}
              type="button"
              onClick={m.action}
              className="text-right bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-teal-600/50 rounded-xl p-4 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
                <span>{m.label}</span>
                <Icon className="w-4 h-4 opacity-75" />
              </div>
              <div className={`text-base font-bold font-mono-num tabular-nums truncate ${m.tone}`}>{m.value}</div>
            </button>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sales Chart */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">روند فروش</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">نمای مقایسه‌ای فروش ثبت‌شده بر حسب تاریخ شمسی</p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  ['daily', 'روزانه'],
                  ['weekly', 'هفتگی'],
                  ['monthly', 'ماهانه'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setChartTab(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    chartTab === key
                      ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-56 flex items-end justify-between gap-3 pt-4 border-b border-slate-100 dark:border-slate-800 pb-3">
            {activeSeries.map((item, idx) => {
              const heightPct = Math.max(4, Math.round((item.value / maxChartVal) * 100));
              return (
                <div key={idx} className="flex-1 flex flex-col items-center justify-end h-full group">
                  <div className="text-[11px] font-mono-num tabular-nums text-slate-500 dark:text-slate-400 mb-1.5 opacity-0 group-hover:opacity-100 transition-opacity truncate max-w-full">
                    {formatNumber(item.value)}
                  </div>
                  <div className="w-full max-w-[44px] flex-1 flex items-end justify-center">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full rounded-t-md bg-teal-600/85 dark:bg-teal-500/80 group-hover:bg-teal-700 dark:group-hover:bg-teal-400 transition-all"
                      title={`${item.label}: ${formatCurrency(item.value)}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3 pt-2.5">
            {activeSeries.map((item, idx) => (
              <div key={idx} className="flex-1 text-center text-xs text-slate-600 dark:text-slate-400 font-mono-num truncate">
                {toPersianDigits(item.label)}
              </div>
            ))}
          </div>
        </div>

        {/* Top Selling Products */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">پرفروش‌ترین کالاها</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">بر اساس مجموع مبلغ فروش</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
            >
              گزارش کامل
            </button>
          </div>

          {data.topProducts.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">هنوز فروشی ثبت نشده است.</div>
          ) : (
            <div className="space-y-4">
              {data.topProducts.map((p) => {
                const widthPct = Math.max(6, Math.round((p.total_sales / maxProdSales) * 100));
                return (
                  <div key={p.id}>
                    <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{p.name}</span>
                      <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                        {formatNumber(p.total_qty)} عدد · {formatCurrency(p.total_sales)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div style={{ width: `${widthPct}%` }} className="h-full bg-teal-600 dark:bg-teal-500 rounded-full" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Tables: Recent Transactions + Low Stock & Cheques */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">آخرین تراکنش‌ها و فاکتورها</h2>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              مشاهده همه
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 text-right font-medium">شماره سند</th>
                  <th className="py-2.5 text-right font-medium">نوع</th>
                  <th className="py-2.5 text-right font-medium">طرف حساب</th>
                  <th className="py-2.5 text-right font-medium">تاریخ</th>
                  <th className="py-2.5 text-left font-medium">مبلغ کل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {data.recentTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 font-mono-num font-medium text-slate-900 dark:text-slate-100">{tx.ref_no}</td>
                    <td className="py-2.5 text-slate-600 dark:text-slate-300">
                      {INVOICE_TYPE_LABELS[tx.sub_type] || tx.sub_type}
                      {tx.status === 'VOIDED' && <span className="text-red-600 mr-1.5">(ابطال‌شده)</span>}
                    </td>
                    <td className="py-2.5 text-slate-700 dark:text-slate-300">{tx.party_name || '—'}</td>
                    <td className="py-2.5 font-mono-num text-slate-500">{formatJalaliDisplay(tx.jalali_date)}</td>
                    <td className="py-2.5 text-left font-mono-num tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatCurrency(tx.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          {/* Low stock alert */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">هشدار حداقل موجودی انبار</h2>
              <button type="button" onClick={() => onNavigate('inventory')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">
                مدیریت انبار
              </button>
            </div>
            {data.lowStockList.length === 0 ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 py-3">موجودی تمام کالاها بالاتر از نقطه سفارش است.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.lowStockList.slice(0, 5).map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                    <div className="truncate">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{item.name}</span>
                      <span className="text-slate-400 mr-2 font-mono-num">{toPersianDigits(item.code)}</span>
                    </div>
                    <div className="font-mono-num tabular-nums text-amber-700 dark:text-amber-400 shrink-0">
                      موجود: {formatNumber(item.current_stock)} / حداقل: {formatNumber(item.min_stock)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Upcoming Cheques */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">چک‌های در جریان نزدیک به سررسید</h2>
              <button type="button" onClick={() => onNavigate('treasury')} className="text-xs text-teal-700 dark:text-teal-400 hover:underline">
                دفتر چک‌ها
              </button>
            </div>
            {data.upcomingCheques.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">چک در جریانی ثبت نشده است.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.upcomingCheques.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                    <div className="truncate">
                      <span className={c.cheque_type === 'RECEIVABLE' ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'}>
                        {c.cheque_type === 'RECEIVABLE' ? 'دریافتی' : 'پرداختی'}
                      </span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-slate-800 dark:text-slate-200">{c.party_name || c.bank_name}</span>
                    </div>
                    <div className="font-mono-num tabular-nums shrink-0 text-slate-700 dark:text-slate-300">
                      {formatJalaliDisplay(c.due_date_jalali)} · {formatCurrency(c.amount)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
