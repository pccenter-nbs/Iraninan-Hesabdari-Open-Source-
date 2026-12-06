import React, { useEffect, useRef, useState } from 'react';
import { Barcode, CheckCircle2, CreditCard, Minus, Plus, Printer, Search, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatNumber, getTodayJalali, toPersianDigits } from '../utils/jalali';
import type { BankAccount, Cashbox, Party, Product, Warehouse } from '../types/app';

interface CartItem {
  productId: number;
  code: string;
  name: string;
  qty: number;
  unitPrice: number;
  discountAmount: number;
  stock: number;
}

interface PosProps {
  mode: 'SALE' | 'PURCHASE';
  onInvoiceCreated: (invoiceId: number) => void;
}

export function PosAndPurchaseView({ mode, onInvoiceCreated }: PosProps) {
  const isSale = mode === 'SALE';
  const [invoiceType, setInvoiceType] = useState<'SALE' | 'PROFORMA' | 'SALE_RETURN' | 'PURCHASE' | 'PURCHASE_RETURN' | 'PURCHASE_ORDER'>(
    isSale ? 'SALE' : 'PURCHASE'
  );
  const [isOfficial, setIsOfficial] = useState(true);
  const [priceTier, setPriceTier] = useState<'sell' | 'wholesale' | 'vip'>('sell');
  const [products, setProducts] = useState<Product[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [cashboxes, setCashboxes] = useState<Cashbox[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [taxRate, setTaxRate] = useState(10);

  const [partyId, setPartyId] = useState<number>(isSale ? 1 : 5);
  const [warehouseId, setWarehouseId] = useState<number>(1);
  const [jalaliDate, setJalaliDate] = useState<string>(getTodayJalali());
  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);

  const [discountPercent, setDiscountPercent] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [shippingCost, setShippingCost] = useState(0);
  const [extraCosts, setExtraCosts] = useState(0);
  const [paidCash, setPaidCash] = useState(0);
  const [paidPos, setPaidPos] = useState(0);
  const [paidBank, setPaidBank] = useState(0);
  const [cashboxId, setCashboxId] = useState(1);
  const [bankAccountId, setBankAccountId] = useState(2);
  const [note, setNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string; lastId?: number } | null>(null);
  const barcodeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInvoiceType(mode === 'SALE' ? 'SALE' : 'PURCHASE');
    setCart([]);
    setPaidCash(0);
    setPaidPos(0);
    setPaidBank(0);
  }, [mode]);

  useEffect(() => {
    Promise.all([
      apiFetch<Product[]>('/api/products'),
      apiFetch<Party[]>(`/api/parties?type=${isSale ? 'CUSTOMER' : 'SUPPLIER'}`),
      apiFetch<{ warehouses: Warehouse[] }>('/api/meta/inventory'),
      apiFetch<{ cashboxes: Cashbox[]; banks: BankAccount[] }>('/api/treasury/overview'),
      apiFetch<{ settings: { tax_rate: number } }>('/api/settings'),
    ]).then(([prods, prts, meta, tr, st]) => {
      setProducts(prods);
      setParties(prts);
      if (prts.length > 0) setPartyId(prts[0].id);
      setWarehouses(meta.warehouses);
      if (meta.warehouses.length > 0) setWarehouseId(meta.warehouses[0].id);
      setCashboxes(tr.cashboxes);
      if (tr.cashboxes.length > 0) setCashboxId(tr.cashboxes[0].id);
      setBanks(tr.banks);
      if (tr.banks.length > 0) setBankAccountId(isSale && tr.banks[1] ? tr.banks[1].id : tr.banks[0].id);
      setTaxRate(st.settings?.tax_rate ?? 10);
    });
  }, [isSale]);

  const getProductPrice = (p: Product): number => {
    if (!isSale) return p.buy_price;
    if (priceTier === 'wholesale' && p.wholesale_price > 0) return p.wholesale_price;
    if (priceTier === 'vip' && p.vip_price > 0) return p.vip_price;
    return p.sell_price;
  };

  const addProductToCart = (p: Product) => {
    const whStock = p.warehouse_stocks?.find((w) => w.warehouse_id === warehouseId)?.quantity ?? p.total_stock;
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === p.id);
      if (existing) {
        return prev.map((item) => (item.productId === p.id ? { ...item, qty: item.qty + 1 } : item));
      }
      return [
        ...prev,
        {
          productId: p.id,
          code: p.code,
          name: p.name,
          qty: 1,
          unitPrice: getProductPrice(p),
          discountAmount: 0,
          stock: whStock,
        },
      ];
    });
  };

  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = barcodeInput.trim();
    if (!q) return;
    try {
      const matches = await apiFetch<Product[]>(`/api/products/lookup?q=${encodeURIComponent(q)}&warehouseId=${warehouseId}`);
      if (matches.length > 0) {
        addProductToCart(matches[0]);
        setBarcodeInput('');
        setMessage(null);
      } else {
        setMessage({ type: 'err', text: `کالایی با بارکد یا کد "${q}" یافت نشد.` });
      }
    } catch {
      setMessage({ type: 'err', text: 'خطا در جستجوی بارکد' });
    }
  };

  const subtotal = cart.reduce((s, it) => s + Math.round(it.qty * it.unitPrice), 0);
  const itemDiscounts = cart.reduce((s, it) => s + Number(it.discountAmount || 0), 0);
  const headerDisc = Math.round(discountAmount + ((subtotal - itemDiscounts) * discountPercent) / 100);
  const taxableBase = Math.max(0, subtotal - itemDiscounts - headerDisc);
  const taxAmount = isOfficial ? Math.round((taxableBase * taxRate) / 100) : 0;
  const totalAmount = taxableBase + taxAmount + Number(shippingCost || 0) + Number(extraCosts || 0);
  const totalPaid = Number(paidCash || 0) + Number(paidPos || 0) + Number(paidBank || 0);
  const creditAmount = Math.max(0, totalAmount - totalPaid);

  const isDraftOnly = invoiceType === 'PROFORMA' || invoiceType === 'PURCHASE_ORDER';

  const handleSubmitInvoice = async () => {
    if (cart.length === 0) {
      setMessage({ type: 'err', text: 'سبد فاکتور خالی است. ابتدا کالا اضافه کنید.' });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ id: number; invoiceNo: string; totalAmount: number }>('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          invoiceType,
          isOfficial,
          partyId,
          warehouseId,
          jalaliDate,
          discountPercent,
          discountAmount,
          applyTax: isOfficial,
          shippingCost,
          extraCosts,
          paidCash: isDraftOnly ? 0 : paidCash,
          paidPos: isDraftOnly ? 0 : paidPos,
          paidBank: isDraftOnly ? 0 : paidBank,
          cashboxId,
          bankAccountId,
          note,
          items: cart.map((c) => ({
            productId: c.productId,
            qty: c.qty,
            unitPrice: c.unitPrice,
            discountAmount: c.discountAmount,
          })),
        }),
      });
      setMessage({ type: 'ok', text: `سند شماره ${res.invoiceNo} با مبلغ ${formatCurrency(res.totalAmount)} ثبت شد.`, lastId: res.id });
      setCart([]);
      setPaidCash(0);
      setPaidPos(0);
      setPaidBank(0);
      setDiscountAmount(0);
      setDiscountPercent(0);
      setShippingCost(0);
      setExtraCosts(0);
      setNote('');
      // Refresh stock list
      apiFetch<Product[]>('/api/products').then(setProducts);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ثبت فاکتور' });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredProducts = products
    .filter(
      (p) =>
        !searchQuery.trim() ||
        p.name.includes(searchQuery) ||
        p.code.includes(searchQuery) ||
        (p.barcode && p.barcode.includes(searchQuery))
    )
    .slice(0, 12);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Right Column (7 cols): Barcode + Quick Product Picker + Cart Table */}
      <div className="lg:col-span-8 space-y-4">
        {/* Top Controls Bar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(isSale
              ? [
                  ['SALE', 'فاکتور فروش'],
                  ['PROFORMA', 'پیش‌فاکتور'],
                  ['SALE_RETURN', 'برگشت از فروش'],
                ]
              : [
                  ['PURCHASE', 'فاکتور خرید'],
                  ['PURCHASE_ORDER', 'سفارش خرید'],
                  ['PURCHASE_RETURN', 'برگشت از خرید'],
                ]
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setInvoiceType(k as typeof invoiceType)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  invoiceType === k
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1.5 text-xs cursor-pointer">
            <input type="checkbox" checked={isOfficial} onChange={(e) => setIsOfficial(e.target.checked)} className="accent-teal-700" />
            <span>فاکتور رسمی (مالیات {toPersianDigits(taxRate)}٪)</span>
          </label>

          {isSale && (
            <select
              value={priceTier}
              onChange={(e) => setPriceTier(e.target.value as 'sell' | 'wholesale' | 'vip')}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="sell">سطح قیمت: عادی</option>
              <option value="wholesale">سطح قیمت: عمده</option>
              <option value="vip">سطح قیمت: همکار / VIP</option>
            </select>
          )}
        </div>

        {/* Barcode Scanner + Instant Search */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <form onSubmit={handleBarcodeSubmit} className="relative">
              <Barcode className="w-4 h-4 text-teal-700 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                ref={barcodeRef}
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="اسکن بارکد یا کد کالا + Enter..."
                dir="ltr"
                className="w-full pr-9 pl-3 py-2 text-xs text-right rounded-lg border border-teal-600/40 bg-teal-50/30 dark:bg-slate-950 font-mono-num focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </form>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجوی سریع نام کالا..."
                className="w-full pr-9 pl-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {/* Quick-Add Product Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            {filteredProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => addProductToCart(p)}
                className="text-right p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-600 hover:bg-teal-50/40 dark:hover:bg-teal-950/20 transition-colors"
              >
                <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">{p.name}</div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1 font-mono-num">
                  <span>{formatNumber(getProductPrice(p))}</span>
                  <span>موجود: {formatNumber(p.total_stock)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Cart Items Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold">اقلام فاکتور ({formatNumber(cart.length)} ردیف)</h3>
            {cart.length > 0 && (
              <button type="button" onClick={() => setCart([])} className="text-xs text-red-600 hover:underline">
                پاک کردن سبد
              </button>
            )}
          </div>
          {cart.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              کالایی در فاکتور انتخاب نشده است. از بارکدخوان یا لیست سریع بالا کالا را اضافه کنید.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 text-right font-medium">نام کالا</th>
                    <th className="py-2 text-center font-medium">تعداد</th>
                    <th className="py-2 text-right font-medium">قیمت واحد</th>
                    <th className="py-2 text-right font-medium">تخفیف ردیف</th>
                    <th className="py-2 text-left font-medium">جمع ردیف</th>
                    <th className="py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cart.map((item) => {
                    const rowTotal = Math.max(0, Math.round(item.qty * item.unitPrice) - item.discountAmount);
                    return (
                      <tr key={item.productId}>
                        <td className="py-2.5 font-medium">
                          <div>{item.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono-num">کد {toPersianDigits(item.code)}</div>
                        </td>
                        <td className="py-2.5">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((x) => (x.productId === item.productId ? { ...x, qty: Math.max(1, x.qty - 1) } : x))
                                )
                              }
                              className="p-1 rounded border border-slate-300 dark:border-slate-700"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              value={item.qty}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((x) =>
                                    x.productId === item.productId ? { ...x, qty: Math.max(1, Number(e.target.value)) } : x
                                  )
                                )
                              }
                              className="w-14 text-center py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) => prev.map((x) => (x.productId === item.productId ? { ...x, qty: x.qty + 1 } : x)))
                              }
                              className="p-1 rounded border border-slate-300 dark:border-slate-700"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5">
                          <input
                            type="number"
                            value={item.unitPrice}
                            onChange={(e) =>
                              setCart((prev) =>
                                prev.map((x) =>
                                  x.productId === item.productId ? { ...x, unitPrice: Math.max(0, Number(e.target.value)) } : x
                                )
                              )
                            }
                            className="w-28 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                          />
                        </td>
                        <td className="py-2.5">
                          <input
                            type="number"
                            min="0"
                            value={item.discountAmount}
                            onChange={(e) =>
                              setCart((prev) =>
                                prev.map((x) =>
                                  x.productId === item.productId ? { ...x, discountAmount: Math.max(0, Number(e.target.value)) } : x
                                )
                              )
                            }
                            className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                          />
                        </td>
                        <td className="py-2.5 text-left font-mono-num tabular-nums font-semibold">{formatCurrency(rowTotal)}</td>
                        <td className="py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((x) => x.productId !== item.productId))}
                            className="text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Left Column (4 cols): Party, Discounts, Mixed Payment & Finalize */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
          <h3 className="text-sm font-bold border-b border-slate-100 dark:border-slate-800 pb-2.5">
            {isSale ? 'مشخصات خریدار و تسویه' : 'مشخصات تأمین‌کننده و تسویه'}
          </h3>

          <div>
            <label className="block mb-1 text-slate-600 dark:text-slate-400">{isSale ? 'مشتری' : 'فروشنده / تأمین‌کننده'}</label>
            <select value={partyId} onChange={(e) => setPartyId(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.code})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 text-slate-600 dark:text-slate-400">انبار</label>
              <select value={warehouseId} onChange={(e) => setWarehouseId(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block mb-1 text-slate-600 dark:text-slate-400">تاریخ شمسی</label>
              <input value={jalaliDate} onChange={(e) => setJalaliDate(e.target.value)} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num text-center" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 text-slate-600 dark:text-slate-400">تخفیف درصدی (%)</label>
              <input type="number" min="0" max="100" value={discountPercent} onChange={(e) => setDiscountPercent(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
            <div>
              <label className="block mb-1 text-slate-600 dark:text-slate-400">تخفیف مبلغی</label>
              <input type="number" min="0" value={discountAmount} onChange={(e) => setDiscountAmount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block mb-1 text-slate-600 dark:text-slate-400">هزینه حمل</label>
              <input type="number" min="0" value={shippingCost} onChange={(e) => setShippingCost(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
            <div>
              <label className="block mb-1 text-slate-600 dark:text-slate-400">سایر هزینه‌ها</label>
              <input type="number" min="0" value={extraCosts} onChange={(e) => setExtraCosts(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
            </div>
          </div>

          {/* Totals Summary */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="flex justify-between text-slate-500">
              <span>جمع ناخالص کالاها:</span>
              <span className="font-mono-num tabular-nums">{formatCurrency(subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>تخفیفات:</span>
              <span className="font-mono-num tabular-nums">{formatCurrency(itemDiscounts + headerDisc)}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>مالیات ارزش افزوده:</span>
              <span className="font-mono-num tabular-nums">{formatCurrency(taxAmount)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100 pt-1.5 border-t border-slate-100 dark:border-slate-800">
              <span>مبلغ قابل پرداخت:</span>
              <span className="font-mono-num tabular-nums text-teal-700 dark:text-teal-400">{formatCurrency(totalAmount)}</span>
            </div>
          </div>

          {/* Payment Split */}
          {!isDraftOnly && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => { setPaidCash(totalAmount); setPaidPos(0); setPaidBank(0); }} className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/30 text-[11px]">
                  تمام نقد
                </button>
                <button type="button" onClick={() => { setPaidCash(0); setPaidPos(totalAmount); setPaidBank(0); }} className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/30 text-[11px] flex items-center gap-1">
                  <CreditCard className="w-3 h-3" /> تمام کارت‌خوان
                </button>
                <button type="button" onClick={() => { setPaidCash(0); setPaidPos(0); setPaidBank(0); }} className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px]">
                  تمام نسیه
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block mb-1 text-[11px] text-slate-500">نقدی صندوق</label>
                  <input type="number" min="0" value={paidCash} onChange={(e) => setPaidCash(Number(e.target.value))} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1 text-[11px] text-slate-500">کارت‌خوان</label>
                  <input type="number" min="0" value={paidPos} onChange={(e) => setPaidPos(Number(e.target.value))} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1 text-[11px] text-slate-500">واریز بانکی</label>
                  <input type="number" min="0" value={paidBank} onChange={(e) => setPaidBank(Number(e.target.value))} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select value={cashboxId} onChange={(e) => setCashboxId(Number(e.target.value))} className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]">
                  {cashboxes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={bankAccountId} onChange={(e) => setBankAccountId(Number(e.target.value))} className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px]">
                  {banks.map((b) => <option key={b.id} value={b.id}>{b.bank_name}</option>)}
                </select>
              </div>

              <div className="flex justify-between items-center text-xs font-medium">
                <span className="text-slate-500">مانده نسیه (حساب طرف مقابل):</span>
                <span className={`font-mono-num tabular-nums font-bold ${creditAmount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {formatCurrency(creditAmount)}
                </span>
              </div>
            </div>
          )}

          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="یادداشت فاکتور (اختیاری)..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />

          {message && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                message.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              }`}
            >
              <div>{message.text}</div>
              {message.lastId && (
                <button
                  type="button"
                  onClick={() => onInvoiceCreated(message.lastId!)}
                  className="mt-2 inline-flex items-center gap-1 font-semibold underline"
                >
                  <Printer className="w-3.5 h-3.5" /> مشاهده و چاپ فاکتور
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={submitting || cart.length === 0}
            onClick={handleSubmitInvoice}
            className="w-full py-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'در حال ثبت و صدور سند...' : 'ثبت نهایی فاکتور'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
