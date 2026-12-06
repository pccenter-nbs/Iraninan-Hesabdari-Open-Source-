import React, { useEffect, useState } from 'react';
import { Ban, BookOpen, Lock, Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatJalaliDisplay, formatNumber, getTodayJalali, toPersianDigits } from '../utils/jalali';

interface AccountRow {
  id: number;
  code: string;
  parent_code: string;
  level: number;
  name: string;
  account_type: string;
  total_debit: number;
  total_credit: number;
}

interface JournalEntryRow {
  id: number;
  entry_no: number;
  jalali_date: string;
  entry_type: string;
  description: string;
  status: string;
  lines: Array<{ id: number; account_code: string; account_name: string; debit: number; credit: number; description: string }>;
}

interface StatementsData {
  trialBalance: Array<{ id: number; code: string; name: string; debit: number; credit: number; debit_balance: number; credit_balance: number }>;
  pnl: {
    revenueAccounts: Array<{ code: string; name: string; balance: number }>;
    expenseAccounts: Array<{ code: string; name: string; balance: number }>;
    totalRevenue: number;
    totalExpense: number;
    netProfit: number;
  };
  balanceSheet: {
    assets: Array<{ code: string; name: string; balance: number }>;
    liabilities: Array<{ code: string; name: string; balance: number }>;
    equity: Array<{ code: string; name: string; balance: number }>;
    netProfit: number;
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
  };
}

export function AccountingView() {
  const [tab, setTab] = useState<'journals' | 'accounts' | 'ledger' | 'trial' | 'statements'>('journals');
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [journals, setJournals] = useState<JournalEntryRow[]>([]);
  const [statements, setStatements] = useState<StatementsData | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<number>(0);
  const [ledgerLines, setLedgerLines] = useState<Array<{ entry_no: number; jalali_date: string; description: string; debit: number; credit: number }>>([]);
  const [notice, setNotice] = useState('');

  // Manual Journal Modal
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [jDesc, setJDesc] = useState('');
  const [jDate, setJDate] = useState(getTodayJalali());
  const [jLines, setJLines] = useState([
    { accountCode: '5202', debit: 0, credit: 0, description: '' },
    { accountCode: '1101', debit: 0, credit: 0, description: '' },
  ]);

  // New Account Modal
  const [showAccModal, setShowAccModal] = useState(false);
  const [accForm, setAccForm] = useState({ code: '', parent_code: '52', level: 3, name: '', account_type: 'EXPENSE' });

  // Fiscal Close Modal
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeForm, setCloseForm] = useState({ newFiscalTitle: 'سال مالی ۱۴۰۶', startDateJalali: '1406/01/01', endDateJalali: '1406/12/29' });

  const loadAll = async () => {
    const [accs, jnls, stmts] = await Promise.all([
      apiFetch<AccountRow[]>('/api/accounting/accounts'),
      apiFetch<JournalEntryRow[]>('/api/accounting/journals'),
      apiFetch<StatementsData>('/api/accounting/statements'),
    ]);
    setAccounts(accs);
    setJournals(jnls);
    setStatements(stmts);
    if (!selectedAccountId && accs.length > 0) {
      const firstLeaf = accs.find((a) => a.level === 3) || accs[0];
      setSelectedAccountId(firstLeaf.id);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (tab === 'ledger' && selectedAccountId) {
      apiFetch<{ lines: typeof ledgerLines }>(`/api/accounting/ledger?accountId=${selectedAccountId}`)
        .then((r) => setLedgerLines(r.lines))
        .catch(() => {});
    }
  }, [tab, selectedAccountId]);

  const sumDebit = jLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const sumCredit = jLines.reduce((s, l) => s + Number(l.credit || 0), 0);

  const handleCreateJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/accounting/journals', {
        method: 'POST',
        body: JSON.stringify({ jalaliDate: jDate, description: jDesc, lines: jLines }),
      });
      setNotice(res.message);
      setShowJournalModal(false);
      setJDesc('');
      loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا در ثبت سند');
    }
  };

  const leafAccounts = accounts.filter((a) => a.level === 3);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          {(
            [
              ['journals', 'دفتر روزنامه و اسناد'],
              ['accounts', 'کدینگ حساب‌ها'],
              ['ledger', 'دفتر کل و معین'],
              ['trial', 'تراز آزمایشی'],
              ['statements', 'سود و زیان و ترازنامه'],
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

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowAccModal(true)} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium">
            + حساب جدید
          </button>
          <button type="button" onClick={() => setShowCloseModal(true)} className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 text-xs font-medium flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" /> بستن حساب‌های موقت / سال مالی
          </button>
          <button type="button" onClick={() => setShowJournalModal(true)} className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> ثبت سند حسابداری دستی
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 text-xs flex justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline">بستن</button>
        </div>
      )}

      {tab === 'journals' && (
        <div className="space-y-4">
          {journals.map((j) => (
            <div key={j.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <span className="font-mono-num font-bold text-teal-700 dark:text-teal-400">سند #{formatNumber(j.entry_no)}</span>
                  <span className="text-slate-400 font-mono-num">{formatJalaliDisplay(j.jalali_date)}</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{j.description}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">{j.entry_type}</span>
                  {j.status === 'VOIDED' && <span className="text-red-600 font-medium">(ابطال‌شده)</span>}
                  {j.entry_type === 'MANUAL' && j.status === 'POSTED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch<{ message: string }>(`/api/accounting/journals/${j.id}/void`, { method: 'POST' });
                        setNotice(r.message);
                        loadAll();
                      }}
                      className="text-red-600 hover:underline inline-flex items-center gap-1"
                    >
                      <Ban className="w-3 h-3" /> ابطال
                    </button>
                  )}
                </div>
              </div>
              <table className="w-full">
                <thead>
                  <tr className="text-slate-400 text-[11px]">
                    <th className="py-1 text-right font-normal">کد و نام حساب</th>
                    <th className="py-1 text-right font-normal">شرح آرتیکل</th>
                    <th className="py-1 text-left font-normal">بدهکار</th>
                    <th className="py-1 text-left font-normal">بستانکار</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {j.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-1.5 font-medium">
                        <span className="font-mono-num text-slate-500 ml-1.5">{toPersianDigits(l.account_code)}</span>
                        {l.account_name}
                      </td>
                      <td className="py-1.5 text-slate-500">{l.description}</td>
                      <td className="py-1.5 text-left font-mono-num tabular-nums">{l.debit > 0 ? formatCurrency(l.debit) : '—'}</td>
                      <td className="py-1.5 text-left font-mono-num tabular-nums">{l.credit > 0 ? formatCurrency(l.credit) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {tab === 'accounts' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-4">ساختار کدینگ حسابداری (کل، معین و تفصیلی)</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-right font-medium">کد حساب</th>
                <th className="py-2 text-right font-medium">عنوان حساب</th>
                <th className="py-2 text-right font-medium">سطح</th>
                <th className="py-2 text-right font-medium">گردش بدهکار</th>
                <th className="py-2 text-left font-medium">گردش بستانکار</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {accounts.map((a) => (
                <tr key={a.id} className={a.level === 1 ? 'bg-slate-50 dark:bg-slate-800/40 font-bold' : a.level === 2 ? 'font-semibold' : ''}>
                  <td className="py-2 font-mono-num">{toPersianDigits(a.code)}</td>
                  <td className="py-2" style={{ paddingRight: `${(a.level - 1) * 18}px` }}>{a.name}</td>
                  <td className="py-2 text-slate-500">{a.level === 1 ? 'کل' : a.level === 2 ? 'معین' : 'تفصیلی'}</td>
                  <td className="py-2 font-mono-num tabular-nums">{formatCurrency(a.total_debit)}</td>
                  <td className="py-2 text-left font-mono-num tabular-nums">{formatCurrency(a.total_credit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <BookOpen className="w-4 h-4 text-teal-700" />
            <span className="text-sm font-semibold">دفتر کل / معین و گردش حساب:</span>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(Number(e.target.value))}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {leafAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 text-right">سند</th>
                <th className="py-2 text-right">تاریخ</th>
                <th className="py-2 text-right">شرح</th>
                <th className="py-2 text-right">بدهکار</th>
                <th className="py-2 text-right">بستانکار</th>
                <th className="py-2 text-left">مانده پس از سند</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {ledgerLines.reduce<{ running: number; rows: React.ReactNode[] }>(
                (acc, l, idx) => {
                  const running = acc.running + (l.debit - l.credit);
                  acc.rows.push(
                    <tr key={idx}>
                      <td className="py-2 font-mono-num">{formatNumber(l.entry_no)}</td>
                      <td className="py-2 font-mono-num text-slate-500">{formatJalaliDisplay(l.jalali_date)}</td>
                      <td className="py-2">{l.description}</td>
                      <td className="py-2 font-mono-num tabular-nums">{l.debit ? formatCurrency(l.debit) : '—'}</td>
                      <td className="py-2 font-mono-num tabular-nums">{l.credit ? formatCurrency(l.credit) : '—'}</td>
                      <td className="py-2 text-left font-mono-num tabular-nums font-semibold">
                        {formatCurrency(Math.abs(running))} {running >= 0 ? 'بد' : 'بس'}
                      </td>
                    </tr>
                  );
                  return { running, rows: acc.rows };
                },
                { running: 0, rows: [] }
              ).rows}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'trial' && statements && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-4">تراز آزمایشی چهارستونی</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 text-right">کد · نام حساب</th>
                <th className="py-2.5 text-right">گردش بدهکار</th>
                <th className="py-2.5 text-right">گردش بستانکار</th>
                <th className="py-2.5 text-right">مانده بدهکار</th>
                <th className="py-2.5 text-left">مانده بستانکار</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {statements.trialBalance.map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 font-medium">{toPersianDigits(t.code)} · {t.name}</td>
                  <td className="py-2.5 font-mono-num tabular-nums">{formatCurrency(t.debit)}</td>
                  <td className="py-2.5 font-mono-num tabular-nums">{formatCurrency(t.credit)}</td>
                  <td className="py-2.5 font-mono-num tabular-nums text-sky-700 dark:text-sky-400">{t.debit_balance ? formatCurrency(t.debit_balance) : '—'}</td>
                  <td className="py-2.5 text-left font-mono-num tabular-nums text-rose-600">{t.credit_balance ? formatCurrency(t.credit_balance) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'statements' && statements && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* P&L */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold border-b border-slate-100 dark:border-slate-800 pb-2">صورت سود و زیان دوره</h3>
            <div className="space-y-1.5">
              <div className="font-semibold text-emerald-700 dark:text-emerald-400">درآمدها</div>
              {statements.pnl.revenueAccounts.map((r) => (
                <div key={r.code} className="flex justify-between">
                  <span>{r.name}</span>
                  <span className="font-mono-num">{formatCurrency(r.balance)}</span>
                </div>
              ))}
              <div className="font-semibold text-rose-600 pt-2">بهای تمام‌شده و هزینه‌ها</div>
              {statements.pnl.expenseAccounts.map((e) => (
                <div key={e.code} className="flex justify-between">
                  <span>{e.name}</span>
                  <span className="font-mono-num">{formatCurrency(e.balance)}</span>
                </div>
              ))}
            </div>
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-bold">
              <span>سود (زیان) خالص دوره:</span>
              <span className={`font-mono-num ${statements.pnl.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                {formatCurrency(statements.pnl.netProfit)}
              </span>
            </div>
          </div>

          {/* Balance Sheet */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold border-b border-slate-100 dark:border-slate-800 pb-2">ترازنامه مالی</h3>
            <div className="space-y-1.5">
              <div className="font-semibold text-teal-700 dark:text-teal-400">دارایی‌ها</div>
              {statements.balanceSheet.assets.map((a) => (
                <div key={a.code} className="flex justify-between">
                  <span>{a.name}</span>
                  <span className="font-mono-num">{formatCurrency(a.balance)}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold border-t border-slate-100 dark:border-slate-800 pt-1">
                <span>جمع دارایی‌ها:</span>
                <span className="font-mono-num">{formatCurrency(statements.balanceSheet.totalAssets)}</span>
              </div>

              <div className="font-semibold text-rose-600 pt-3">بدهی‌ها و حقوق صاحبان سرمایه</div>
              {statements.balanceSheet.liabilities.map((l) => (
                <div key={l.code} className="flex justify-between">
                  <span>{l.name}</span>
                  <span className="font-mono-num">{formatCurrency(l.balance)}</span>
                </div>
              ))}
              {statements.balanceSheet.equity.map((eq) => (
                <div key={eq.code} className="flex justify-between">
                  <span>{eq.name}</span>
                  <span className="font-mono-num">{formatCurrency(eq.balance)}</span>
                </div>
              ))}
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>سود (زیان) جاری دوره</span>
                <span className="font-mono-num">{formatCurrency(statements.balanceSheet.netProfit)}</span>
              </div>
              <div className="flex justify-between font-bold border-t border-slate-100 dark:border-slate-800 pt-1">
                <span>جمع بدهی‌ها و سرمایه:</span>
                <span className="font-mono-num">
                  {formatCurrency(statements.balanceSheet.totalLiabilities + statements.balanceSheet.totalEquity)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Journal Entry Modal */}
      {showJournalModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs space-y-4">
            <h3 className="text-base font-bold">ثبت سند حسابداری دستی</h3>
            <form onSubmit={handleCreateJournal} className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block mb-1">شرح کلی سند *</label>
                  <input required value={jDesc} onChange={(e) => setJDesc(e.target.value)} placeholder="مثلاً: ثبت هزینه اجاره فروشگاه" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block mb-1">تاریخ شمسی</label>
                  <input value={jDate} onChange={(e) => setJDate(e.target.value)} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>

              <div className="space-y-2">
                {jLines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={line.accountCode}
                      onChange={(e) => setJLines((prev) => prev.map((x, i) => (i === idx ? { ...x, accountCode: e.target.value } : x)))}
                      className="col-span-5 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {leafAccounts.map((a) => (
                        <option key={a.id} value={a.code}>{a.code} — {a.name}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      placeholder="بدهکار"
                      value={line.debit}
                      onChange={(e) => setJLines((prev) => prev.map((x, i) => (i === idx ? { ...x, debit: Number(e.target.value) } : x)))}
                      className="col-span-3 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder="بستانکار"
                      value={line.credit}
                      onChange={(e) => setJLines((prev) => prev.map((x, i) => (i === idx ? { ...x, credit: Number(e.target.value) } : x)))}
                      className="col-span-3 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                    />
                    <button type="button" onClick={() => setJLines((prev) => prev.filter((_, i) => i !== idx))} className="col-span-1 text-red-600">
                      حذف
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setJLines((prev) => [...prev, { accountCode: '1101', debit: 0, credit: 0, description: '' }])}
                  className="text-teal-700 dark:text-teal-400 underline"
                >
                  + افزودن ردیف
                </button>
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="font-mono-num">
                  جمع بدهکار: {formatCurrency(sumDebit)} · جمع بستانکار: {formatCurrency(sumCredit)}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowJournalModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">انصراف</button>
                  <button type="submit" disabled={sumDebit === 0 || sumDebit !== sumCredit} className="px-5 py-2 rounded-lg bg-teal-700 text-white font-medium disabled:opacity-50">
                    ثبت سند تراز
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Account Modal */}
      {showAccModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs space-y-3">
            <h3 className="text-sm font-bold">تعریف حساب جدید در کدینگ</h3>
            <input placeholder="کد حساب (مثلاً 5203)" value={accForm.code} onChange={(e) => setAccForm({ ...accForm, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            <input placeholder="نام حساب" value={accForm.name} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <select value={accForm.account_type} onChange={(e) => setAccForm({ ...accForm, account_type: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="ASSET">دارایی</option>
              <option value="LIABILITY">بدهی</option>
              <option value="EQUITY">سرمایه</option>
              <option value="REVENUE">درآمد</option>
              <option value="EXPENSE">هزینه</option>
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAccModal(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700">انصراف</button>
              <button
                type="button"
                onClick={async () => {
                  const res = await apiFetch<{ message: string }>('/api/accounting/accounts', { method: 'POST', body: JSON.stringify(accForm) });
                  setNotice(res.message);
                  setShowAccModal(false);
                  loadAll();
                }}
                className="px-4 py-1.5 rounded bg-teal-700 text-white"
              >
                ثبت حساب
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fiscal Year Closing Modal */}
      {showCloseModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs space-y-3">
            <h3 className="text-sm font-bold text-amber-700 dark:text-amber-400">بستن حساب‌های موقت و افتتاح سال مالی جدید</h3>
            <p className="text-slate-500">با تأیید این عملیات، حساب‌های درآمد و هزینه بسته شده، سود و زیان به انباشته منتقل می‌شود و سند افتتاحیه سال مالی جدید صادر می‌گردد.</p>
            <input placeholder="عنوان سال مالی جدید" value={closeForm.newFiscalTitle} onChange={(e) => setCloseForm({ ...closeForm, newFiscalTitle: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="شروع (شمسی)" value={closeForm.startDateJalali} onChange={(e) => setCloseForm({ ...closeForm, startDateJalali: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
              <input placeholder="پایان (شمسی)" value={closeForm.endDateJalali} onChange={(e) => setCloseForm({ ...closeForm, endDateJalali: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCloseModal(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700">انصراف</button>
              <button
                type="button"
                onClick={async () => {
                  const res = await apiFetch<{ message: string }>('/api/accounting/close-fiscal-year', { method: 'POST', body: JSON.stringify(closeForm) });
                  setNotice(res.message);
                  setShowCloseModal(false);
                  loadAll();
                }}
                className="px-4 py-1.5 rounded bg-amber-700 text-white font-medium"
              >
                بستن و افتتاح سال جدید
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
