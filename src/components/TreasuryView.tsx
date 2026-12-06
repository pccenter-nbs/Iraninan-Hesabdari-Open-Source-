import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Landmark, Plus, ReceiptText, Wallet } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatJalaliDisplay, getTodayJalali, toPersianDigits } from '../utils/jalali';
import type { BankAccount, Cashbox, Party } from '../types/app';

interface TreasuryTx {
  id: number;
  tx_type: 'RECEIPT' | 'PAYMENT' | 'TRANSFER';
  amount: number;
  payment_method: string;
  jalali_date: string;
  description: string;
  party_name?: string;
  is_reconciled: number;
}

interface ChequeRow {
  id: number;
  cheque_type: 'RECEIVABLE' | 'PAYABLE';
  cheque_no: string;
  sayadi_id: string;
  bank_name: string;
  amount: number;
  issue_date_jalali: string;
  due_date_jalali: string;
  party_name?: string;
  status: 'PENDING' | 'CLEARED' | 'BOUNCED' | 'ENDORSED' | 'VOIDED';
}

export function TreasuryView() {
  const [tab, setTab] = useState<'overview' | 'cheques' | 'reconcile'>('overview');
  const [cashboxes, setCashboxes] = useState<Cashbox[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<TreasuryTx[]>([]);
  const [cheques, setCheques] = useState<ChequeRow[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [notice, setNotice] = useState('');

  // Modals
  const [txModal, setTxModal] = useState<'RECEIPT' | 'PAYMENT' | 'TRANSFER' | null>(null);
  const [showChequeModal, setShowChequeModal] = useState(false);
  const [showNewCashbox, setShowNewCashbox] = useState(false);
  const [showNewBank, setShowNewBank] = useState(false);

  const [txForm, setTxForm] = useState({
    accountKind: 'CASHBOX' as 'CASHBOX' | 'BANK',
    accountId: 1,
    targetKind: 'BANK' as 'CASHBOX' | 'BANK',
    targetId: 1,
    partyId: '' as string,
    partyRole: 'CUSTOMER' as 'CUSTOMER' | 'SUPPLIER' | 'EXPENSE',
    amount: 0,
    paymentMethod: 'CASH',
    jalaliDate: getTodayJalali(),
    description: '',
  });

  const [chForm, setChForm] = useState({
    cheque_type: 'RECEIVABLE' as 'RECEIVABLE' | 'PAYABLE',
    cheque_no: '',
    sayadi_id: '',
    bank_name: 'بانک ملت',
    amount: 0,
    due_date_jalali: getTodayJalali(),
    party_id: '',
    bank_account_id: 1,
    note: '',
  });

  const [cbName, setCbName] = useState('');
  const [cbInit, setCbInit] = useState(0);
  const [bkForm, setBkForm] = useState({ bank_name: '', account_number: '', card_number: '', iban: '', initial_balance: 0 });

  const loadData = async () => {
    const [tr, prts] = await Promise.all([
      apiFetch<{ cashboxes: Cashbox[]; banks: BankAccount[]; transactions: TreasuryTx[]; cheques: ChequeRow[] }>('/api/treasury/overview'),
      apiFetch<Party[]>('/api/parties'),
    ]);
    setCashboxes(tr.cashboxes);
    setBanks(tr.banks);
    setTransactions(tr.transactions);
    setCheques(tr.cheques);
    setParties(prts);
  };

  useEffect(() => {
    loadData();
  }, []);

  const submitTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txModal) return;
    try {
      const res = await apiFetch<{ message: string }>('/api/treasury/transaction', {
        method: 'POST',
        body: JSON.stringify({
          txType: txModal,
          ...txForm,
          partyId: txForm.partyId ? Number(txForm.partyId) : null,
        }),
      });
      setNotice(res.message);
      setTxModal(null);
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در ثبت تراکنش');
    }
  };

  const submitCheque = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/cheques', {
        method: 'POST',
        body: JSON.stringify({ ...chForm, party_id: chForm.party_id ? Number(chForm.party_id) : null }),
      });
      setNotice(res.message);
      setShowChequeModal(false);
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در ثبت چک');
    }
  };

  const updateChequeStatus = async (id: number, status: 'CLEARED' | 'BOUNCED' | 'VOIDED') => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/cheques/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      setNotice(res.message);
      loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در تغییر وضعیت چک');
    }
  };

  const today = getTodayJalali();

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          {(
            [
              ['overview', 'صندوق‌ها، بانک‌ها و گردش'],
              ['cheques', 'مدیریت چک‌ها'],
              ['reconcile', 'مغایرت‌گیری بانکی'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === k ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setTxModal('RECEIPT')} className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium">
            + دریافت وجه
          </button>
          <button type="button" onClick={() => setTxModal('PAYMENT')} className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-medium">
            - پرداخت وجه
          </button>
          <button type="button" onClick={() => setTxModal('TRANSFER')} className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium flex items-center gap-1.5">
            <ArrowLeftRight className="w-3.5 h-3.5" /> انتقال وجه
          </button>
          <button type="button" onClick={() => setShowChequeModal(true)} className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium flex items-center gap-1.5">
            <ReceiptText className="w-3.5 h-3.5" /> ثبت چک
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 text-xs flex justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline">بستن</button>
        </div>
      )}

      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Cashboxes */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-teal-700" /> صندوق‌های نقدی
                </h3>
                <button type="button" onClick={() => setShowNewCashbox(true)} className="text-xs text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> صندوق جدید
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {cashboxes.map((c) => (
                  <div key={c.id} className="py-2.5 flex justify-between items-center text-xs">
                    <span className="font-medium">{c.name}</span>
                    <span className="font-mono-num tabular-nums font-bold text-emerald-600">{formatCurrency(c.current_balance)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Banks */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-teal-700" /> حساب‌های بانکی
                </h3>
                <button type="button" onClick={() => setShowNewBank(true)} className="text-xs text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> حساب بانکی جدید
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {banks.map((b) => (
                  <div key={b.id} className="py-2.5 flex justify-between items-center text-xs">
                    <div>
                      <div className="font-medium">{b.bank_name}</div>
                      <div className="text-[11px] text-slate-400 font-mono-num">شماره حساب: {toPersianDigits(b.account_number)}</div>
                    </div>
                    <span className="font-mono-num tabular-nums font-bold text-teal-700 dark:text-teal-400">
                      {formatCurrency(b.current_balance)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Treasury Journal */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-sm font-semibold mb-3">گزارش گردش صندوق و بانک</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 text-right font-medium">تاریخ</th>
                    <th className="py-2.5 text-right font-medium">نوع</th>
                    <th className="py-2.5 text-right font-medium">روش</th>
                    <th className="py-2.5 text-right font-medium">طرف حساب</th>
                    <th className="py-2.5 text-right font-medium">شرح</th>
                    <th className="py-2.5 text-left font-medium">مبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transactions.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2.5 font-mono-num text-slate-500">{formatJalaliDisplay(t.jalali_date)}</td>
                      <td className="py-2.5 font-medium">
                        {t.tx_type === 'RECEIPT' ? (
                          <span className="text-emerald-600">دریافت</span>
                        ) : t.tx_type === 'PAYMENT' ? (
                          <span className="text-rose-600">پرداخت</span>
                        ) : (
                          <span className="text-sky-600">انتقال</span>
                        )}
                      </td>
                      <td className="py-2.5 text-slate-500">{t.payment_method}</td>
                      <td className="py-2.5">{t.party_name || '—'}</td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-300">{t.description}</td>
                      <td className="py-2.5 text-left font-mono-num tabular-nums font-bold">{formatCurrency(t.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'cheques' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-4">دفتر چک‌های دریافتی و پرداختی</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 text-right font-medium">نوع</th>
                  <th className="py-2.5 text-right font-medium">شماره چک / صیادی</th>
                  <th className="py-2.5 text-right font-medium">بانک</th>
                  <th className="py-2.5 text-right font-medium">طرف حساب</th>
                  <th className="py-2.5 text-right font-medium">سررسید</th>
                  <th className="py-2.5 text-right font-medium">مبلغ</th>
                  <th className="py-2.5 text-right font-medium">وضعیت</th>
                  <th className="py-2.5 text-left font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cheques.map((c) => {
                  const isDue = c.status === 'PENDING' && c.due_date_jalali <= today;
                  return (
                    <tr key={c.id} className={isDue ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''}>
                      <td className="py-2.5 font-medium">{c.cheque_type === 'RECEIVABLE' ? 'دریافتی' : 'پرداختی'}</td>
                      <td className="py-2.5 font-mono-num">
                        <div>{toPersianDigits(c.cheque_no)}</div>
                        {c.sayadi_id && <div className="text-[11px] text-slate-400">{toPersianDigits(c.sayadi_id)}</div>}
                      </td>
                      <td className="py-2.5">{c.bank_name}</td>
                      <td className="py-2.5">{c.party_name || '—'}</td>
                      <td className={`py-2.5 font-mono-num ${isDue ? 'text-amber-700 font-bold' : ''}`}>
                        {formatJalaliDisplay(c.due_date_jalali)} {isDue ? '(سررسید شده)' : ''}
                      </td>
                      <td className="py-2.5 font-mono-num tabular-nums font-semibold">{formatCurrency(c.amount)}</td>
                      <td className="py-2.5">
                        {c.status === 'PENDING' && 'در جریان'}
                        {c.status === 'CLEARED' && <span className="text-emerald-600">وصول / پاس‌شده</span>}
                        {c.status === 'BOUNCED' && <span className="text-red-600">برگشت‌خورده</span>}
                        {c.status === 'VOIDED' && <span className="text-slate-400">ابطال‌شده</span>}
                      </td>
                      <td className="py-2.5 text-left">
                        {c.status === 'PENDING' && (
                          <div className="inline-flex gap-1.5">
                            <button type="button" onClick={() => updateChequeStatus(c.id, 'CLEARED')} className="px-2 py-1 rounded bg-emerald-700 text-white">
                              وصول / پاس
                            </button>
                            <button type="button" onClick={() => updateChequeStatus(c.id, 'BOUNCED')} className="px-2 py-1 rounded bg-rose-700 text-white">
                              برگشت
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reconcile' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-2">مغایرت‌گیری بانکی</h3>
          <p className="text-xs text-slate-500 mb-4">تراکنش‌های تطبیق‌داده‌شده با صورت‌حساب بانکی را علامت بزنید.</p>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-right">تاریخ</th>
                <th className="py-2 text-right">شرح</th>
                <th className="py-2 text-right">مبلغ</th>
                <th className="py-2 text-left">وضعیت مغایرت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions
                .filter((t) => t.payment_method !== 'CASH')
                .map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 font-mono-num">{formatJalaliDisplay(t.jalali_date)}</td>
                    <td className="py-2.5">{t.description}</td>
                    <td className="py-2.5 font-mono-num">{formatCurrency(t.amount)}</td>
                    <td className="py-2.5 text-left">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/treasury/transactions/${t.id}/reconcile`, { method: 'POST' });
                          loadData();
                        }}
                        className={`px-3 py-1 rounded text-xs inline-flex items-center gap-1 ${
                          t.is_reconciled
                            ? 'bg-emerald-700 text-white'
                            : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t.is_reconciled ? 'تطبیق‌شده' : 'تأیید مغایرت'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Transaction Modal */}
      {txModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs">
            <h3 className="text-base font-bold mb-4">
              {txModal === 'RECEIPT' ? 'ثبت دریافت وجه' : txModal === 'PAYMENT' ? 'ثبت پرداخت وجه' : 'انتقال وجه بین صندوق و بانک'}
            </h3>
            <form onSubmit={submitTx} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">{txModal === 'TRANSFER' ? 'نوع حساب مبدأ' : 'حساب صندوق/بانک'}</label>
                  <select value={txForm.accountKind} onChange={(e) => setTxForm({ ...txForm, accountKind: e.target.value as 'CASHBOX' | 'BANK', accountId: 1 })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="CASHBOX">صندوق</option>
                    <option value="BANK">حساب بانکی</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1">انتخاب حساب</label>
                  <select value={txForm.accountId} onChange={(e) => setTxForm({ ...txForm, accountId: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {(txForm.accountKind === 'CASHBOX' ? cashboxes : banks).map((a) => (
                      <option key={a.id} value={a.id}>{'name' in a ? a.name : a.bank_name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {txModal === 'TRANSFER' ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block mb-1">نوع حساب مقصد</label>
                    <select value={txForm.targetKind} onChange={(e) => setTxForm({ ...txForm, targetKind: e.target.value as 'CASHBOX' | 'BANK', targetId: 1 })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option value="CASHBOX">صندوق</option>
                      <option value="BANK">حساب بانکی</option>
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1">حساب مقصد</label>
                    <select value={txForm.targetId} onChange={(e) => setTxForm({ ...txForm, targetId: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      {(txForm.targetKind === 'CASHBOX' ? cashboxes : banks).map((a) => (
                        <option key={a.id} value={a.id}>{'name' in a ? a.name : a.bank_name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block mb-1">طرف حساب (اختیاری)</label>
                    <select value={txForm.partyId} onChange={(e) => setTxForm({ ...txForm, partyId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <option value="">هزینه / درآمد عمومی بدون شخص</option>
                      {parties.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block mb-1">تاریخ</label>
                    <input value={txForm.jalaliDate} onChange={(e) => setTxForm({ ...txForm, jalaliDate: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                  </div>
                </div>
              )}

              <div>
                <label className="block mb-1">مبلغ (تومان) *</label>
                <input type="number" min="1" required value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
              </div>
              <div>
                <label className="block mb-1">شرح تراکنش</label>
                <input value={txForm.description} onChange={(e) => setTxForm({ ...txForm, description: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setTxModal(null)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">انصراف</button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-teal-700 text-white font-medium">ثبت تراکنش</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cheque Modal */}
      {showChequeModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs">
            <h3 className="text-base font-bold mb-4">ثبت چک جدید</h3>
            <form onSubmit={submitCheque} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">نوع چک</label>
                  <select value={chForm.cheque_type} onChange={(e) => setChForm({ ...chForm, cheque_type: e.target.value as 'RECEIVABLE' | 'PAYABLE' })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="RECEIVABLE">چک دریافتی</option>
                    <option value="PAYABLE">چک پرداختی</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1">طرف حساب</label>
                  <select value={chForm.party_id} onChange={(e) => setChForm({ ...chForm, party_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="">انتخاب کنید...</option>
                    {parties.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">شماره چک *</label>
                  <input required value={chForm.cheque_no} onChange={(e) => setChForm({ ...chForm, cheque_no: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1">شناسه صیادی (۱۶ رقم)</label>
                  <input value={chForm.sayadi_id} onChange={(e) => setChForm({ ...chForm, sayadi_id: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">نام بانک *</label>
                  <input required value={chForm.bank_name} onChange={(e) => setChForm({ ...chForm, bank_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block mb-1">تاریخ سررسید (شمسی) *</label>
                  <input required value={chForm.due_date_jalali} onChange={(e) => setChForm({ ...chForm, due_date_jalali: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>
              <div>
                <label className="block mb-1">مبلغ چک (تومان) *</label>
                <input type="number" min="1" required value={chForm.amount} onChange={(e) => setChForm({ ...chForm, amount: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setShowChequeModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">انصراف</button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-teal-700 text-white font-medium">ثبت چک</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Cashbox Modal */}
      {showNewCashbox && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs space-y-3">
            <h3 className="text-sm font-bold">ایجاد صندوق جدید</h3>
            <input placeholder="نام صندوق" value={cbName} onChange={(e) => setCbName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input type="number" placeholder="موجودی اولیه" value={cbInit} onChange={(e) => setCbInit(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewCashbox(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700">انصراف</button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/api/treasury/cashboxes', { method: 'POST', body: JSON.stringify({ name: cbName, initial_balance: cbInit }) });
                  setShowNewCashbox(false);
                  setCbName('');
                  loadData();
                }}
                className="px-4 py-1.5 rounded bg-teal-700 text-white"
              >
                ثبت
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Bank Modal */}
      {showNewBank && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs space-y-3">
            <h3 className="text-sm font-bold">تعریف حساب بانکی جدید</h3>
            <input placeholder="نام بانک و شعبه" value={bkForm.bank_name} onChange={(e) => setBkForm({ ...bkForm, bank_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="شماره حساب" value={bkForm.account_number} onChange={(e) => setBkForm({ ...bkForm, account_number: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            <input placeholder="شماره کارت" value={bkForm.card_number} onChange={(e) => setBkForm({ ...bkForm, card_number: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            <input type="number" placeholder="موجودی اولیه" value={bkForm.initial_balance} onChange={(e) => setBkForm({ ...bkForm, initial_balance: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewBank(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700">انصراف</button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/api/treasury/banks', { method: 'POST', body: JSON.stringify(bkForm) });
                  setShowNewBank(false);
                  loadData();
                }}
                className="px-4 py-1.5 rounded bg-teal-700 text-white"
              >
                ثبت
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
