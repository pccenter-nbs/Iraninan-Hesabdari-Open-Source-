import React, { useEffect, useState } from 'react';
import { Edit2, FileText, Plus, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatJalaliDisplay, toPersianDigits } from '../utils/jalali';
import type { Party } from '../types/app';

interface PartyLedgerData {
  party: Party;
  invoices: Array<{ id: number; invoice_no: string; invoice_type: string; jalali_date: string; total_amount: number; credit_amount: number; status: string }>;
  payments: Array<{ id: number; tx_type: string; amount: number; payment_method: string; jalali_date: string; description: string }>;
  ledgerLines: Array<{ entry_no: number; jalali_date: string; debit: number; credit: number; description: string; account_name: string }>;
}

export function PartiesView() {
  const [parties, setParties] = useState<Party[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'CUSTOMER' | 'SUPPLIER' | 'DEBTORS' | 'CREDITORS'>('ALL');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Party | null>(null);
  const [ledgerData, setLedgerData] = useState<PartyLedgerData | null>(null);
  const [notice, setNotice] = useState('');

  const [form, setForm] = useState({
    party_type: 'CUSTOMER' as 'CUSTOMER' | 'SUPPLIER' | 'BOTH',
    code: '',
    full_name: '',
    phone: '',
    address: '',
    national_id: '',
    economic_code: '',
    credit_limit: 0,
    notes: '',
  });

  const loadParties = async () => {
    const res = await apiFetch<Party[]>(`/api/parties?q=${encodeURIComponent(search)}`);
    setParties(res);
  };

  useEffect(() => {
    loadParties();
  }, [search]);

  const filtered = parties.filter((p) => {
    if (filter === 'CUSTOMER') return p.party_type === 'CUSTOMER' || p.party_type === 'BOTH';
    if (filter === 'SUPPLIER') return p.party_type === 'SUPPLIER' || p.party_type === 'BOTH';
    if (filter === 'DEBTORS') return p.net_balance > 0;
    if (filter === 'CREDITORS') return p.net_balance < 0;
    return true;
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      party_type: 'CUSTOMER',
      code: '',
      full_name: '',
      phone: '',
      address: '',
      national_id: '',
      economic_code: '',
      credit_limit: 0,
      notes: '',
    });
    setShowModal(true);
  };

  const openEdit = (p: Party) => {
    setEditing(p);
    setForm({
      party_type: p.party_type,
      code: p.code,
      full_name: p.full_name,
      phone: p.phone,
      address: p.address,
      national_id: p.national_id,
      economic_code: p.economic_code,
      credit_limit: p.credit_limit,
      notes: p.notes,
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/parties/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
        setNotice('اطلاعات طرف حساب ویرایش شد.');
      } else {
        await apiFetch('/api/parties', { method: 'POST', body: JSON.stringify(form) });
        setNotice('طرف حساب جدید با موفقیت ثبت شد.');
      }
      setShowModal(false);
      loadParties();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در ذخیره طرف حساب');
    }
  };

  const openLedger = async (id: number) => {
    const data = await apiFetch<PartyLedgerData>(`/api/parties/${id}/ledger`);
    setLedgerData(data);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          {(
            [
              ['ALL', 'همه اشخاص'],
              ['CUSTOMER', 'مشتریان'],
              ['SUPPLIER', 'تأمین‌کنندگان'],
              ['DEBTORS', 'بدهکاران'],
              ['CREDITORS', 'بستانکاران'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === k ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>تعریف مشتری / تأمین‌کننده</span>
        </button>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 text-xs flex justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline">بستن</button>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجو نام، کد یا شماره تماس..."
            className="w-full pr-9 pl-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 text-right font-medium">کد</th>
                <th className="py-2.5 text-right font-medium">نام و نام خانوادگی</th>
                <th className="py-2.5 text-right font-medium">نوع</th>
                <th className="py-2.5 text-right font-medium">تلفن</th>
                <th className="py-2.5 text-right font-medium">سقف اعتبار</th>
                <th className="py-2.5 text-right font-medium">مانده حساب</th>
                <th className="py-2.5 text-left font-medium">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 font-mono-num">{p.code}</td>
                  <td className="py-2.5 font-medium">{p.full_name}</td>
                  <td className="py-2.5 text-slate-500">
                    {p.party_type === 'CUSTOMER' ? 'مشتری' : p.party_type === 'SUPPLIER' ? 'تأمین‌کننده' : 'هر دو'}
                  </td>
                  <td className="py-2.5 font-mono-num">{toPersianDigits(p.phone || '—')}</td>
                  <td className="py-2.5 font-mono-num tabular-nums">{p.credit_limit > 0 ? formatCurrency(p.credit_limit) : 'نامحدود'}</td>
                  <td className="py-2.5 font-mono-num tabular-nums font-bold">
                    {p.net_balance > 0 ? (
                      <span className="text-sky-700 dark:text-sky-400">{formatCurrency(p.net_balance)} (بدهکار)</span>
                    ) : p.net_balance < 0 ? (
                      <span className="text-rose-600 dark:text-rose-400">{formatCurrency(-p.net_balance)} (بستانکار)</span>
                    ) : (
                      <span className="text-emerald-600">تسویه</span>
                    )}
                  </td>
                  <td className="py-2.5 text-left">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openLedger(p.id)}
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5" /> سوابق و کاردکس
                      </button>
                      <button type="button" onClick={() => openEdit(p)} className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create/Edit Party Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-base font-bold mb-4">{editing ? 'ویرایش طرف حساب' : 'ثبت مشتری / تأمین‌کننده جدید'}</h3>
            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">نوع طرف حساب</label>
                  <select value={form.party_type} onChange={(e) => setForm({ ...form, party_type: e.target.value as 'CUSTOMER' | 'SUPPLIER' | 'BOTH' })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="CUSTOMER">مشتری</option>
                    <option value="SUPPLIER">تأمین‌کننده / فروشنده</option>
                    <option value="BOTH">مشتری و تأمین‌کننده</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1">نام و نام خانوادگی / شرکت *</label>
                  <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">شماره تماس</label>
                  <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1">سقف اعتبار مجاز (تومان)</label>
                  <input type="number" min="0" value={form.credit_limit} onChange={(e) => setForm({ ...form, credit_limit: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">کد ملی</label>
                  <input value={form.national_id} onChange={(e) => setForm({ ...form, national_id: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1">شناسه اقتصادی</label>
                  <input value={form.economic_code} onChange={(e) => setForm({ ...form, economic_code: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>
              <div>
                <label className="block mb-1">نشانی</label>
                <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block mb-1">یادداشت برای مشتری / تأمین‌کننده</label>
                <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">انصراف</button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-teal-700 text-white font-medium">ذخیره</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Party Full Ledger Modal */}
      {ledgerData && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-h-[88vh] overflow-y-auto space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold">پرونده و کاردکس حساب: {ledgerData.party.full_name}</h3>
                <p className="text-slate-500 mt-0.5">{ledgerData.party.notes || 'بدون یادداشت'}</p>
              </div>
              <button type="button" onClick={() => setLedgerData(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">
                بستن
              </button>
            </div>

            <div>
              <h4 className="font-semibold mb-2">سوابق فاکتورها ({ledgerData.invoices.length})</h4>
              <table className="w-full border border-slate-200 dark:border-slate-800">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500">
                    <th className="p-2 text-right">شماره</th>
                    <th className="p-2 text-right">تاریخ</th>
                    <th className="p-2 text-right">مبلغ کل</th>
                    <th className="p-2 text-right">مانده نسیه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ledgerData.invoices.map((i) => (
                    <tr key={i.id}>
                      <td className="p-2 font-mono-num">{i.invoice_no}</td>
                      <td className="p-2 font-mono-num">{formatJalaliDisplay(i.jalali_date)}</td>
                      <td className="p-2 font-mono-num">{formatCurrency(i.total_amount)}</td>
                      <td className="p-2 font-mono-num">{formatCurrency(i.credit_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="font-semibold mb-2">گردش حسابداری تفصیلی شخص</h4>
              <table className="w-full border border-slate-200 dark:border-slate-800">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500">
                    <th className="p-2 text-right">سند</th>
                    <th className="p-2 text-right">تاریخ</th>
                    <th className="p-2 text-right">شرح</th>
                    <th className="p-2 text-right">بدهکار</th>
                    <th className="p-2 text-right">بستانکار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ledgerData.ledgerLines.map((l, idx) => (
                    <tr key={idx}>
                      <td className="p-2 font-mono-num">{l.entry_no}</td>
                      <td className="p-2 font-mono-num">{formatJalaliDisplay(l.jalali_date)}</td>
                      <td className="p-2">{l.description}</td>
                      <td className="p-2 font-mono-num">{formatCurrency(l.debit)}</td>
                      <td className="p-2 font-mono-num">{formatCurrency(l.credit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
