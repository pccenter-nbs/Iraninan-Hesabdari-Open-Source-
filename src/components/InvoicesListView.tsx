import React, { useEffect, useState } from 'react';
import { Ban, CheckCircle, FileDown, Printer, Search } from 'lucide-react';
import { apiFetch, exportToExcelCsv } from '../lib/api';
import { formatCurrency, formatJalaliDisplay, formatNumber, toPersianDigits } from '../utils/jalali';
import type { InvoiceRecord, StoreSettings } from '../types/app';

const TYPE_MAP: Record<string, string> = {
  SALE: 'فاکتور فروش',
  PROFORMA: 'پیش‌فاکتور',
  SALE_RETURN: 'برگشت از فروش',
  PURCHASE: 'فاکتور خرید',
  PURCHASE_RETURN: 'برگشت از خرید',
  PURCHASE_ORDER: 'سفارش خرید',
};

interface InvoiceDetailResponse {
  invoice: InvoiceRecord & { party_phone?: string; party_address?: string; party_national_id?: string; party_economic_code?: string };
  items: Array<{
    id: number;
    product_code: string;
    product_name: string;
    unit_name: string;
    qty: number;
    unit_price: number;
    discount_amount: number;
    tax_amount: number;
    total_price: number;
  }>;
  store: StoreSettings;
}

export function InvoicesListView({ initialPrintId, onClearPrintId }: { initialPrintId?: number | null; onClearPrintId?: () => void }) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedDetail, setSelectedDetail] = useState<InvoiceDetailResponse | null>(null);
  const [notice, setNotice] = useState('');

  const loadInvoices = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<InvoiceRecord[]>(`/api/invoices?type=${encodeURIComponent(typeFilter)}&q=${encodeURIComponent(search)}`);
      setInvoices(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInvoices();
  }, [typeFilter, search]);

  useEffect(() => {
    if (initialPrintId) {
      openDetail(initialPrintId);
      onClearPrintId?.();
    }
  }, [initialPrintId]);

  const openDetail = async (id: number) => {
    const res = await apiFetch<InvoiceDetailResponse>(`/api/invoices/${id}`);
    setSelectedDetail(res);
  };

  const handleConvert = async (inv: InvoiceRecord) => {
    try {
      const res = await apiFetch<{ invoiceNo: string }>(`/api/invoices/${inv.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({ paidCash: 0, paidPos: inv.total_amount, paidBank: 0 }),
      });
      setNotice(`سند با شماره قطعی ${res.invoiceNo} ثبت شد.`);
      loadInvoices();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در تبدیل سند');
    }
  };

  const handleVoid = async (inv: InvoiceRecord) => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/invoices/${inv.id}/void`, { method: 'POST' });
      setNotice(res.message);
      loadInvoices();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در ابطال فاکتور');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجو شماره فاکتور یا طرف حساب..."
                className="w-full pr-9 pl-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">همه اسناد و فاکتورها</option>
              <option value="SALE">فاکتور فروش</option>
              <option value="PROFORMA">پیش‌فاکتور</option>
              <option value="SALE_RETURN">برگشت از فروش</option>
              <option value="PURCHASE">فاکتور خرید</option>
              <option value="PURCHASE_ORDER">سفارش خرید</option>
              <option value="PURCHASE_RETURN">برگشت از خرید</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() =>
              exportToExcelCsv(
                'invoices-report',
                ['شماره', 'نوع', 'تاریخ', 'طرف حساب', 'جمع کل', 'نقدی', 'کارتخوان/بانک', 'نسیه', 'وضعیت'],
                invoices.map((i) => [
                  i.invoice_no,
                  TYPE_MAP[i.invoice_type] || i.invoice_type,
                  i.jalali_date,
                  i.party_name || '',
                  i.total_amount,
                  i.paid_cash,
                  i.paid_pos + i.paid_bank,
                  i.credit_amount,
                  i.status,
                ])
              )
            }
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <FileDown className="w-4 h-4" />
            <span>خروجی Excel</span>
          </button>
        </div>

        {notice && (
          <div className="px-3.5 py-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 text-xs text-teal-800 dark:text-teal-300 flex justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="underline">
              بستن
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 text-right font-medium">شماره</th>
                <th className="py-2.5 text-right font-medium">نوع سند</th>
                <th className="py-2.5 text-right font-medium">تاریخ</th>
                <th className="py-2.5 text-right font-medium">طرف حساب</th>
                <th className="py-2.5 text-right font-medium">جمع کل</th>
                <th className="py-2.5 text-right font-medium">مانده نسیه</th>
                <th className="py-2.5 text-right font-medium">وضعیت</th>
                <th className="py-2.5 text-left font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">در حال بارگذاری...</td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 font-mono-num font-bold">{inv.invoice_no}</td>
                    <td className="py-2.5">{TYPE_MAP[inv.invoice_type] || inv.invoice_type}</td>
                    <td className="py-2.5 font-mono-num text-slate-500">{formatJalaliDisplay(inv.jalali_date)}</td>
                    <td className="py-2.5">{inv.party_name || '—'}</td>
                    <td className="py-2.5 font-mono-num tabular-nums font-semibold">{formatCurrency(inv.total_amount)}</td>
                    <td className="py-2.5 font-mono-num tabular-nums text-amber-700 dark:text-amber-400">
                      {inv.credit_amount > 0 ? formatCurrency(inv.credit_amount) : 'تسویه'}
                    </td>
                    <td className="py-2.5">
                      {inv.status === 'CONFIRMED' && <span className="text-emerald-600">قطعی</span>}
                      {inv.status === 'DRAFT' && <span className="text-sky-600">موقت / پیش‌فاکتور</span>}
                      {inv.status === 'VOIDED' && <span className="text-red-600">ابطال‌شده</span>}
                    </td>
                    <td className="py-2.5 text-left">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetail(inv.id)}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" /> چاپ / PDF
                        </button>
                        {inv.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => handleConvert(inv)}
                            className="px-2 py-1 rounded bg-teal-700 text-white inline-flex items-center gap-1"
                          >
                            <CheckCircle className="w-3.5 h-3.5" /> قطعی‌سازی
                          </button>
                        )}
                        {inv.status !== 'VOIDED' && (
                          <button
                            type="button"
                            onClick={() => handleVoid(inv)}
                            className="p-1.5 rounded text-slate-500 hover:text-red-600"
                            title="ابطال سند"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Printable Invoice Modal (Supports A4 / PDF Export via window.print()) */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white text-slate-900 rounded-xl p-8 print-sheet border border-slate-200">
            <div className="flex items-start justify-between border-b border-slate-300 pb-4 mb-5">
              <div>
                <h2 className="text-xl font-bold">{selectedDetail.store.store_name}</h2>
                <p className="text-xs text-slate-600 mt-1">
                  تلفن: {toPersianDigits(selectedDetail.store.phone)} · کد اقتصادی: {toPersianDigits(selectedDetail.store.economic_code || '—')}
                </p>
                <p className="text-xs text-slate-600">نشانی: {selectedDetail.store.address}</p>
              </div>
              <div className="text-left text-xs space-y-1">
                <div className="text-base font-bold text-teal-800">
                  {TYPE_MAP[selectedDetail.invoice.invoice_type]} {selectedDetail.invoice.is_official ? '(رسمی)' : ''}
                </div>
                <div className="font-mono-num">شماره: {selectedDetail.invoice.invoice_no}</div>
                <div className="font-mono-num">تاریخ: {formatJalaliDisplay(selectedDetail.invoice.jalali_date)}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs mb-5">
              <div>
                <span className="text-slate-500">طرف حساب: </span>
                <span className="font-semibold">{selectedDetail.invoice.party_name}</span>
              </div>
              <div>
                <span className="text-slate-500">تلفن: </span>
                <span className="font-mono-num">{toPersianDigits(selectedDetail.invoice.party_phone || '—')}</span>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">نشانی: </span>
                <span>{selectedDetail.invoice.party_address || '—'}</span>
              </div>
            </div>

            <table className="w-full text-xs border-collapse border border-slate-300 mb-5">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 p-2 text-center w-10">ردیف</th>
                  <th className="border border-slate-300 p-2 text-right">شرح کالا</th>
                  <th className="border border-slate-300 p-2 text-center">تعداد</th>
                  <th className="border border-slate-300 p-2 text-right">فی</th>
                  <th className="border border-slate-300 p-2 text-right">تخفیف</th>
                  <th className="border border-slate-300 p-2 text-right">مالیات</th>
                  <th className="border border-slate-300 p-2 text-left">مبلغ کل</th>
                </tr>
              </thead>
              <tbody>
                {selectedDetail.items.map((it, idx) => (
                  <tr key={it.id}>
                    <td className="border border-slate-300 p-2 text-center font-mono-num">{formatNumber(idx + 1)}</td>
                    <td className="border border-slate-300 p-2">{it.product_name}</td>
                    <td className="border border-slate-300 p-2 text-center font-mono-num">
                      {formatNumber(it.qty)} {it.unit_name}
                    </td>
                    <td className="border border-slate-300 p-2 font-mono-num tabular-nums">{formatNumber(it.unit_price)}</td>
                    <td className="border border-slate-300 p-2 font-mono-num tabular-nums">{formatNumber(it.discount_amount)}</td>
                    <td className="border border-slate-300 p-2 font-mono-num tabular-nums">{formatNumber(it.tax_amount)}</td>
                    <td className="border border-slate-300 p-2 text-left font-mono-num tabular-nums font-semibold">
                      {formatNumber(it.total_price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex flex-wrap justify-between items-start gap-6 text-xs">
              <div className="max-w-sm text-slate-600 space-y-1">
                <p>{selectedDetail.store.invoice_footer}</p>
                {selectedDetail.invoice.note && <p>یادداشت: {selectedDetail.invoice.note}</p>}
              </div>
              <div className="w-64 space-y-1.5 border border-slate-300 rounded-lg p-3">
                <div className="flex justify-between">
                  <span>جمع کل:</span>
                  <span className="font-mono-num">{formatCurrency(selectedDetail.invoice.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>تخفیف:</span>
                  <span className="font-mono-num">{formatCurrency(selectedDetail.invoice.discount_amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>مالیات ارزش افزوده:</span>
                  <span className="font-mono-num">{formatCurrency(selectedDetail.invoice.tax_amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>حمل و سایر هزینه‌ها:</span>
                  <span className="font-mono-num">
                    {formatCurrency(selectedDetail.invoice.shipping_cost + selectedDetail.invoice.extra_costs)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm border-t border-slate-300 pt-1.5">
                  <span>مبلغ نهایی:</span>
                  <span className="font-mono-num">{formatCurrency(selectedDetail.invoice.total_amount)}</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-slate-200 no-print">
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs"
              >
                بستن
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-5 py-2 rounded-lg bg-teal-700 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>چاپ / ذخیره PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
