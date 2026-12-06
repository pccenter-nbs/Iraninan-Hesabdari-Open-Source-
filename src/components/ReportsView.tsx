import React, { useEffect, useState } from 'react';
import { FileDown, Filter, Printer } from 'lucide-react';
import { apiFetch, exportToExcelCsv } from '../lib/api';
import { addDaysJalali, formatCurrency, formatJalaliDisplay, formatNumber, getTodayJalali } from '../utils/jalali';

interface ReportsSummary {
  salesByDay: Array<{ jalali_date: string; invoice_count: number; net_sales: number; tax_total: number; gross_total: number }>;
  salesByMonth: Array<{ month_key: string; invoice_count: number; total_sales: number; tax_total: number }>;
  purchasesSummary: Array<{ id: number; invoice_no: string; jalali_date: string; supplier_name: string; subtotal: number; tax_amount: number; shipping_cost: number; total_amount: number }>;
  productSalesRank: Array<{ id: number; code: string; name: string; sold_qty: number; revenue: number }>;
  taxReport: { output_vat: number; input_vat: number; taxable_sales: number; taxable_purchases: number };
  userPerformance: Array<{ user_name: string; invoice_count: number; total_sales: number }>;
}

export function ReportsView() {
  const [fromDate, setFromDate] = useState(addDaysJalali(getTodayJalali(), -60));
  const [toDate, setToDate] = useState(getTodayJalali());
  const [tab, setTab] = useState<'sales' | 'products' | 'purchases' | 'tax' | 'users'>('sales');
  const [data, setData] = useState<ReportsSummary | null>(null);

  const loadReports = async () => {
    const res = await apiFetch<ReportsSummary>(`/api/reports/summary?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`);
    setData(res);
  };

  useEffect(() => {
    loadReports();
  }, []);

  if (!data) {
    return <div className="p-8 text-center text-xs text-slate-500">در حال آماده‌سازی گزارش‌ها...</div>;
  }

  return (
    <div className="space-y-5">
      {/* Filter & Export Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Filter className="w-4 h-4 text-slate-400" />
          <span>از تاریخ:</span>
          <input value={fromDate} onChange={(e) => setFromDate(e.target.value)} dir="ltr" className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num text-center" />
          <span>تا تاریخ:</span>
          <input value={toDate} onChange={(e) => setToDate(e.target.value)} dir="ltr" className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num text-center" />
          <button type="button" onClick={loadReports} className="px-3.5 py-1.5 rounded-lg bg-teal-700 text-white font-medium">
            اعمال فیلتر
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (tab === 'sales') {
                exportToExcelCsv(
                  'sales-report',
                  ['تاریخ', 'تعداد فاکتور', 'فروش خالص', 'مالیات', 'جمع کل'],
                  data.salesByDay.map((s) => [s.jalali_date, s.invoice_count, s.net_sales, s.tax_total, s.gross_total])
                );
              } else if (tab === 'products') {
                exportToExcelCsv(
                  'products-ranking',
                  ['کد', 'نام کالا', 'تعداد فروش', 'مبلغ فروش'],
                  data.productSalesRank.map((p) => [p.code, p.name, p.sold_qty, p.revenue])
                );
              } else {
                exportToExcelCsv(
                  'purchases-report',
                  ['شماره', 'تاریخ', 'تأمین‌کننده', 'مبلغ کل'],
                  data.purchasesSummary.map((p) => [p.invoice_no, p.jalali_date, p.supplier_name, p.total_amount])
                );
              }
            }}
            className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs flex items-center gap-1.5"
          >
            <FileDown className="w-4 h-4" /> خروجی Excel
          </button>
          <button type="button" onClick={() => window.print()} className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs flex items-center gap-1.5">
            <Printer className="w-4 h-4" /> چاپ / PDF
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-fit no-print">
        {(
          [
            ['sales', 'فروش روزانه و ماهانه'],
            ['products', 'کالاهای پرفروش و کم‌فروش'],
            ['purchases', 'گزارش خریدها'],
            ['tax', 'گزارش مالیات ارزش افزوده'],
            ['users', 'عملکرد کاربران'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === k ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 print-sheet">
        {tab === 'sales' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-sm font-semibold mb-3">گزارش فروش به تفکیک روز</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 text-right">تاریخ</th>
                    <th className="py-2 text-right">تعداد فاکتور</th>
                    <th className="py-2 text-right">فروش خالص</th>
                    <th className="py-2 text-right">مالیات</th>
                    <th className="py-2 text-left">جمع کل فروش</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.salesByDay.map((d) => (
                    <tr key={d.jalali_date}>
                      <td className="py-2 font-mono-num">{formatJalaliDisplay(d.jalali_date)}</td>
                      <td className="py-2 font-mono-num">{formatNumber(d.invoice_count)}</td>
                      <td className="py-2 font-mono-num tabular-nums">{formatCurrency(d.net_sales)}</td>
                      <td className="py-2 font-mono-num tabular-nums">{formatCurrency(d.tax_total)}</td>
                      <td className="py-2 text-left font-mono-num tabular-nums font-bold">{formatCurrency(d.gross_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3 className="text-sm font-semibold mb-3">تجمیع ماهانه فروش</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 text-right">ماه</th>
                    <th className="py-2 text-right">تعداد فاکتور</th>
                    <th className="py-2 text-right">مالیات</th>
                    <th className="py-2 text-left">مجموع فروش</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.salesByMonth.map((m) => (
                    <tr key={m.month_key}>
                      <td className="py-2 font-mono-num">{formatJalaliDisplay(m.month_key)}</td>
                      <td className="py-2 font-mono-num">{formatNumber(m.invoice_count)}</td>
                      <td className="py-2 font-mono-num tabular-nums">{formatCurrency(m.tax_total)}</td>
                      <td className="py-2 text-left font-mono-num tabular-nums font-bold">{formatCurrency(m.total_sales)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'products' && (
          <div>
            <h3 className="text-sm font-semibold mb-3">رتبه‌بندی کالاهای پرفروش تا کم‌فروش</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 text-right">رتبه</th>
                  <th className="py-2 text-right">کد · نام کالا</th>
                  <th className="py-2 text-right">تعداد فروش‌رفته</th>
                  <th className="py-2 text-left">مجموع درآمد فروش</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.productSalesRank.map((p, idx) => (
                  <tr key={p.id}>
                    <td className="py-2 font-mono-num text-slate-500">{formatNumber(idx + 1)}</td>
                    <td className="py-2 font-medium">{p.code} · {p.name}</td>
                    <td className="py-2 font-mono-num tabular-nums">{formatNumber(p.sold_qty)}</td>
                    <td className="py-2 text-left font-mono-num tabular-nums font-semibold">{formatCurrency(p.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'purchases' && (
          <div>
            <h3 className="text-sm font-semibold mb-3">گزارش فاکتورهای خرید</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 text-right">شماره فاکتور</th>
                  <th className="py-2 text-right">تاریخ</th>
                  <th className="py-2 text-right">تأمین‌کننده</th>
                  <th className="py-2 text-right">مالیات</th>
                  <th className="py-2 text-left">جمع کل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.purchasesSummary.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 font-mono-num">{p.invoice_no}</td>
                    <td className="py-2 font-mono-num">{formatJalaliDisplay(p.jalali_date)}</td>
                    <td className="py-2">{p.supplier_name}</td>
                    <td className="py-2 font-mono-num">{formatCurrency(p.tax_amount)}</td>
                    <td className="py-2 text-left font-mono-num font-bold">{formatCurrency(p.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'tax' && (
          <div className="space-y-4 text-xs">
            <h3 className="text-sm font-bold">خلاصه گزارش مالیات بر ارزش افزوده (فصلی / دوره‌ای)</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500 mb-1">مالیات فروش (بدهی مالیاتی)</div>
                <div className="text-base font-bold font-mono-num text-rose-600">{formatCurrency(data.taxReport.output_vat)}</div>
              </div>
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500 mb-1">مالیات خرید (اعتبار مالیاتی)</div>
                <div className="text-base font-bold font-mono-num text-emerald-600">{formatCurrency(data.taxReport.input_vat)}</div>
              </div>
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500 mb-1">خالص مالیات قابل پرداخت به دارایی</div>
                <div className="text-base font-bold font-mono-num text-teal-700 dark:text-teal-400">
                  {formatCurrency(data.taxReport.output_vat - data.taxReport.input_vat)}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div>
            <h3 className="text-sm font-semibold mb-3">گزارش عملکرد فروش کاربران</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 text-right">نام کاربر</th>
                  <th className="py-2 text-right">تعداد فاکتور صادرشده</th>
                  <th className="py-2 text-left">جمع مبلغ فروش</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.userPerformance.map((u, idx) => (
                  <tr key={idx}>
                    <td className="py-2 font-medium">{u.user_name}</td>
                    <td className="py-2 font-mono-num">{formatNumber(u.invoice_count)}</td>
                    <td className="py-2 text-left font-mono-num font-bold">{formatCurrency(u.total_sales)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
