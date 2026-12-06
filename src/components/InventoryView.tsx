import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Edit2, PackagePlus, Plus, Search, Trash2, TrendingUp } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatJalaliDisplay, formatNumber, toPersianDigits } from '../utils/jalali';
import type { Category, Product, UnitItem, Warehouse } from '../types/app';

interface MovementRow {
  id: number;
  product_name: string;
  product_code: string;
  warehouse_name: string;
  movement_type: string;
  qty: number;
  unit_cost: number;
  note: string;
  jalali_date: string;
}

interface ProfitRow {
  id: number;
  code: string;
  name: string;
  buy_price: number;
  sell_price: number;
  sold_qty: number;
  sales_revenue: number;
  total_cost: number;
}

const MOVE_LABELS: Record<string, string> = {
  INITIAL: 'موجودی اولیه',
  IN: 'ورود به انبار',
  OUT: 'خروج از انبار',
  SALE: 'فروش',
  PURCHASE: 'خرید',
  SALE_RETURN: 'مرجوعی فروش',
  PURCHASE_RETURN: 'برگشت خرید',
  TRANSFER_IN: 'انتقال وارده',
  TRANSFER_OUT: 'انتقال صادره',
  VOID: 'ابطال سند',
};

export function InventoryView() {
  const [tab, setTab] = useState<'products' | 'movements' | 'profit' | 'meta'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<UnitItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [profitRows, setProfitRows] = useState<ProfitRow[]>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modals
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);

  // Product Form
  const [pForm, setPForm] = useState({
    code: '',
    barcode: '',
    name: '',
    category_id: 1,
    unit_id: 1,
    buy_price: 0,
    sell_price: 0,
    wholesale_price: 0,
    vip_price: 0,
    min_stock: 5,
    initial_stock: 0,
    warehouse_id: 1,
    has_serial: false,
    has_expiry: false,
    image_url: '',
  });

  // Adjust & Transfer forms
  const [adjForm, setAdjForm] = useState({
    productId: 0,
    warehouseId: 1,
    movementType: 'IN' as 'IN' | 'OUT' | 'INITIAL',
    qty: 1,
    note: '',
    serialNo: '',
    expiryDate: '',
  });
  const [trForm, setTrForm] = useState({
    productId: 0,
    fromWarehouseId: 1,
    toWarehouseId: 2,
    qty: 1,
    note: '',
  });

  // Meta forms
  const [newCat, setNewCat] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [newWh, setNewWh] = useState({ code: '', name: '', address: '' });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [prods, meta] = await Promise.all([
        apiFetch<Product[]>(`/api/products?q=${encodeURIComponent(search)}&categoryId=${catFilter}&lowStockOnly=${lowOnly ? '1' : '0'}`),
        apiFetch<{ categories: Category[]; units: UnitItem[]; warehouses: Warehouse[] }>('/api/meta/inventory'),
      ]);
      setProducts(prods);
      setCategories(meta.categories);
      setUnits(meta.units);
      setWarehouses(meta.warehouses);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در دریافت لیست کالاها' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [search, catFilter, lowOnly]);

  useEffect(() => {
    if (tab === 'movements') {
      apiFetch<MovementRow[]>('/api/inventory/movements').then(setMovements).catch(() => {});
    } else if (tab === 'profit') {
      apiFetch<ProfitRow[]>('/api/inventory/profitability').then(setProfitRows).catch(() => {});
    }
  }, [tab]);

  const openNewProduct = () => {
    setEditingProduct(null);
    const nextCode = String(1001 + products.length);
    setPForm({
      code: nextCode,
      barcode: `626001001${nextCode}`,
      name: '',
      category_id: categories[0]?.id || 1,
      unit_id: units[0]?.id || 1,
      buy_price: 0,
      sell_price: 0,
      wholesale_price: 0,
      vip_price: 0,
      min_stock: 5,
      initial_stock: 0,
      warehouse_id: warehouses[0]?.id || 1,
      has_serial: false,
      has_expiry: false,
      image_url: '',
    });
    setShowProductModal(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setPForm({
      code: p.code,
      barcode: p.barcode || '',
      name: p.name,
      category_id: p.category_id || 1,
      unit_id: p.unit_id || 1,
      buy_price: p.buy_price,
      sell_price: p.sell_price,
      wholesale_price: p.wholesale_price,
      vip_price: p.vip_price,
      min_stock: p.min_stock,
      initial_stock: 0,
      warehouse_id: 1,
      has_serial: Boolean(p.has_serial),
      has_expiry: Boolean(p.has_expiry),
      image_url: p.image_url || '',
    });
    setShowProductModal(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingProduct) {
        await apiFetch(`/api/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify(pForm),
        });
        setNotice({ type: 'ok', text: 'اطلاعات کالا با موفقیت ویرایش شد.' });
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify(pForm),
        });
        setNotice({ type: 'ok', text: 'کالای جدید با موفقیت ثبت شد.' });
      }
      setShowProductModal(false);
      loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ذخیره کالا' });
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/products/${p.id}`, { method: 'DELETE' });
      setNotice({ type: 'ok', text: res.message });
      loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در حذف کالا' });
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify(adjForm),
      });
      setNotice({ type: 'ok', text: res.message });
      setShowAdjustModal(false);
      loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در ثبت گردش انبار' });
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/transfer', {
        method: 'POST',
        body: JSON.stringify(trForm),
      });
      setNotice({ type: 'ok', text: res.message });
      setShowTransferModal(false);
      loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'خطا در انتقال کالا' });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          {(
            [
              ['products', 'فهرست کالاها و موجودی'],
              ['movements', 'کاردکس گردش کالا'],
              ['profit', 'سودآوری هر کالا'],
              ['meta', 'دسته‌بندی، واحد و انبارها'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === k
                  ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setAdjForm((f) => ({ ...f, productId: products[0]?.id || 0, warehouseId: warehouses[0]?.id || 1 }));
              setShowAdjustModal(true);
            }}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <PackagePlus className="w-4 h-4" />
            <span>ورود / خروج کالا</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTrForm((f) => ({
                ...f,
                productId: products[0]?.id || 0,
                fromWarehouseId: warehouses[0]?.id || 1,
                toWarehouseId: warehouses[1]?.id || warehouses[0]?.id || 1,
              }));
              setShowTransferModal(true);
            }}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>انتقال بین انبارها</span>
          </button>
          <button
            type="button"
            onClick={openNewProduct}
            className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>ثبت کالای جدید</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline">
            بستن
          </button>
        </div>
      )}

      {tab === 'products' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجو با نام کالا، کد یا اسکن بارکد..."
                className="w-full pr-9 pl-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">همه دسته‌بندی‌ها</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} className="accent-teal-700" />
              <span>فقط کالاهای رو به اتمام</span>
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-3 text-right font-medium">کد / بارکد</th>
                  <th className="py-3 text-right font-medium">نام کالا</th>
                  <th className="py-3 text-right font-medium">دسته · واحد</th>
                  <th className="py-3 text-right font-medium">قیمت خرید</th>
                  <th className="py-3 text-right font-medium">قیمت فروش (عادی / عمده)</th>
                  <th className="py-3 text-right font-medium">موجودی کل</th>
                  <th className="py-3 text-left font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      در حال بارگذاری کالاها...
                    </td>
                  </tr>
                ) : products.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      هیچ کالایی یافت نشد.
                    </td>
                  </tr>
                ) : (
                  products.map((p) => {
                    const isLow = p.total_stock <= p.min_stock;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 font-mono-num">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{toPersianDigits(p.code)}</div>
                          <div className="text-[11px] text-slate-400">{p.barcode || '—'}</div>
                        </td>
                        <td className="py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{p.name}</div>
                          {(p.has_serial === 1 || p.has_expiry === 1) && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {p.has_serial === 1 ? 'سریال‌دار' : ''}
                              {p.has_serial === 1 && p.has_expiry === 1 ? ' · ' : ''}
                              {p.has_expiry === 1 ? 'تاریخ‌انقضادار' : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-slate-600 dark:text-slate-400">
                          {p.category_name || '—'} · {p.unit_name || 'عدد'}
                        </td>
                        <td className="py-3 font-mono-num tabular-nums text-slate-700 dark:text-slate-300">
                          {formatCurrency(p.buy_price)}
                        </td>
                        <td className="py-3 font-mono-num tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{formatCurrency(p.sell_price)}</div>
                          <div className="text-[11px] text-slate-400">عمده: {formatNumber(p.wholesale_price)}</div>
                        </td>
                        <td className="py-3 font-mono-num tabular-nums">
                          <span className={isLow ? 'text-amber-700 dark:text-amber-400 font-bold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                            {formatNumber(p.total_stock)} {p.unit_name || 'عدد'}
                          </span>
                          {isLow && <span className="text-[11px] text-amber-600 mr-1.5">(کمبود)</span>}
                        </td>
                        <td className="py-3 text-left">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              className="p-1.5 rounded-md text-slate-600 hover:text-teal-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              title="ویرایش کالا"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p)}
                              className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                              title="حذف یا غیرفعال‌سازی"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'movements' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-semibold mb-4">گزارش گردش کالا (کاردکس انبار)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 text-right font-medium">تاریخ</th>
                  <th className="py-2.5 text-right font-medium">کالا</th>
                  <th className="py-2.5 text-right font-medium">انبار</th>
                  <th className="py-2.5 text-right font-medium">نوع عملیات</th>
                  <th className="py-2.5 text-right font-medium">تعداد تغییر</th>
                  <th className="py-2.5 text-right font-medium">شرح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 font-mono-num text-slate-500">{formatJalaliDisplay(m.jalali_date)}</td>
                    <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {m.product_name} ({toPersianDigits(m.product_code)})
                    </td>
                    <td className="py-2.5 text-slate-600 dark:text-slate-400">{m.warehouse_name}</td>
                    <td className="py-2.5">{MOVE_LABELS[m.movement_type] || m.movement_type}</td>
                    <td className={`py-2.5 font-mono-num tabular-nums font-bold ${m.qty >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {m.qty >= 0 ? `+${formatNumber(m.qty)}` : formatNumber(m.qty)}
                    </td>
                    <td className="py-2.5 text-slate-500">{m.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'profit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold">گزارش سود ناخالص به تفکیک هر کالا</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 text-right font-medium">کد · نام کالا</th>
                  <th className="py-2.5 text-right font-medium">تعداد فروش‌رفته</th>
                  <th className="py-2.5 text-right font-medium">درآمد خالص فروش</th>
                  <th className="py-2.5 text-right font-medium">بهای تمام‌شده</th>
                  <th className="py-2.5 text-left font-medium">سود ناخالص</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {profitRows.map((r) => {
                  const profit = r.sales_revenue - r.total_cost;
                  return (
                    <tr key={r.id}>
                      <td className="py-2.5 font-medium">
                        {toPersianDigits(r.code)} · {r.name}
                      </td>
                      <td className="py-2.5 font-mono-num tabular-nums">{formatNumber(r.sold_qty)}</td>
                      <td className="py-2.5 font-mono-num tabular-nums">{formatCurrency(r.sales_revenue)}</td>
                      <td className="py-2.5 font-mono-num tabular-nums text-slate-500">{formatCurrency(r.total_cost)}</td>
                      <td className={`py-2.5 text-left font-mono-num tabular-nums font-bold ${profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                        {formatCurrency(profit)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'meta' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Categories */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">دسته‌بندی کالاها</h3>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="نام دسته‌بندی جدید..."
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!newCat.trim()) return;
                  await apiFetch('/api/categories', { method: 'POST', body: JSON.stringify({ name: newCat }) });
                  setNewCat('');
                  loadAll();
                }}
                className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs"
              >
                افزودن
              </button>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {categories.map((c) => (
                <li key={c.id} className="py-2">
                  {c.name}
                </li>
              ))}
            </ul>
          </div>

          {/* Units */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">واحدهای اندازه‌گیری</h3>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="مثلاً: جفت، لیتر..."
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!newUnit.trim()) return;
                  await apiFetch('/api/units', { method: 'POST', body: JSON.stringify({ name: newUnit, symbol: newUnit }) });
                  setNewUnit('');
                  loadAll();
                }}
                className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs"
              >
                افزودن
              </button>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {units.map((u) => (
                <li key={u.id} className="py-2">
                  {u.name}
                </li>
              ))}
            </ul>
          </div>

          {/* Warehouses */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">انبارها</h3>
            <div className="space-y-2">
              <input
                type="text"
                placeholder="کد انبار (مثلاً WH-03)"
                value={newWh.code}
                onChange={(e) => setNewWh({ ...newWh, code: e.target.value })}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                placeholder="نام انبار"
                value={newWh.name}
                onChange={(e) => setNewWh({ ...newWh, name: e.target.value })}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!newWh.code.trim() || !newWh.name.trim()) return;
                  await apiFetch('/api/warehouses', { method: 'POST', body: JSON.stringify(newWh) });
                  setNewWh({ code: '', name: '', address: '' });
                  loadAll();
                }}
                className="w-full py-1.5 rounded-lg bg-teal-700 text-white text-xs"
              >
                ثبت انبار جدید
              </button>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {warehouses.map((w) => (
                <li key={w.id} className="py-2">
                  <span className="font-mono-num text-slate-500 ml-1.5">{w.code}</span>
                  <span>{w.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Product Create/Edit Modal */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold mb-4">{editingProduct ? 'ویرایش مشخصات کالا' : 'ثبت کالای جدید'}</h3>
            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">کد کالا *</label>
                  <input required value={pForm.code} onChange={(e) => setPForm({ ...pForm, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">بارکد (اختصاصی یا کارخانه)</label>
                  <input value={pForm.barcode} onChange={(e) => setPForm({ ...pForm, barcode: e.target.value })} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">حداقل موجودی (نقطه هشدار)</label>
                  <input type="number" value={pForm.min_stock} onChange={(e) => setPForm({ ...pForm, min_stock: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">نام کامل کالا *</label>
                  <input required value={pForm.name} onChange={(e) => setPForm({ ...pForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">دسته‌بندی</label>
                  <select value={pForm.category_id} onChange={(e) => setPForm({ ...pForm, category_id: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">قیمت خرید</label>
                  <input type="number" value={pForm.buy_price} onChange={(e) => setPForm({ ...pForm, buy_price: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">قیمت فروش عادی</label>
                  <input type="number" value={pForm.sell_price} onChange={(e) => setPForm({ ...pForm, sell_price: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">قیمت عمده</label>
                  <input type="number" value={pForm.wholesale_price} onChange={(e) => setPForm({ ...pForm, wholesale_price: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">قیمت همکار / VIP</label>
                  <input type="number" value={pForm.vip_price} onChange={(e) => setPForm({ ...pForm, vip_price: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block mb-1 text-slate-600 dark:text-slate-400">واحد اندازه‌گیری</label>
                  <select value={pForm.unit_id} onChange={(e) => setPForm({ ...pForm, unit_id: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>
                {!editingProduct && (
                  <>
                    <div>
                      <label className="block mb-1 text-slate-600 dark:text-slate-400">موجودی اولیه</label>
                      <input type="number" value={pForm.initial_stock} onChange={(e) => setPForm({ ...pForm, initial_stock: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
                    </div>
                    <div>
                      <label className="block mb-1 text-slate-600 dark:text-slate-400">انبار اولیه</label>
                      <select value={pForm.warehouse_id} onChange={(e) => setPForm({ ...pForm, warehouse_id: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                        {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                      </select>
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={pForm.has_serial} onChange={(e) => setPForm({ ...pForm, has_serial: e.target.checked })} className="accent-teal-700" />
                  <span>کالای دارای شماره سریال</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={pForm.has_expiry} onChange={(e) => setPForm({ ...pForm, has_expiry: e.target.checked })} className="accent-teal-700" />
                  <span>کالای دارای تاریخ انقضا</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setShowProductModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">
                  انصراف
                </button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-medium">
                  ذخیره کالا
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-base font-bold mb-4">ثبت ورود / خروج / موجودی اولیه انبار</h3>
            <form onSubmit={handleAdjustStock} className="space-y-3 text-xs">
              <div>
                <label className="block mb-1">کالا</label>
                <select value={adjForm.productId} onChange={(e) => setAdjForm({ ...adjForm, productId: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">انبار</label>
                  <select value={adjForm.warehouseId} onChange={(e) => setAdjForm({ ...adjForm, warehouseId: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block mb-1">نوع عملیات</label>
                  <select value={adjForm.movementType} onChange={(e) => setAdjForm({ ...adjForm, movementType: e.target.value as 'IN' | 'OUT' | 'INITIAL' })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    <option value="IN">ورود کالا (+)</option>
                    <option value="OUT">خروج کالا (-)</option>
                    <option value="INITIAL">تثبیت موجودی اولیه</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block mb-1">تعداد</label>
                <input type="number" min="1" required value={adjForm.qty} onChange={(e) => setAdjForm({ ...adjForm, qty: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
              </div>
              <div>
                <label className="block mb-1">توضیحات</label>
                <input value={adjForm.note} onChange={(e) => setAdjForm({ ...adjForm, note: e.target.value })} placeholder="علت ورود یا خروج کالا..." className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setShowAdjustModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">انصراف</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white font-medium">ثبت گردش</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Warehouse Transfer Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-base font-bold mb-4">انتقال کالا بین انبارها</h3>
            <form onSubmit={handleTransfer} className="space-y-3 text-xs">
              <div>
                <label className="block mb-1">کالا</label>
                <select value={trForm.productId} onChange={(e) => setTrForm({ ...trForm, productId: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block mb-1">از انبار (مبدأ)</label>
                  <select value={trForm.fromWarehouseId} onChange={(e) => setTrForm({ ...trForm, fromWarehouseId: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block mb-1">به انبار (مقصد)</label>
                  <select value={trForm.toWarehouseId} onChange={(e) => setTrForm({ ...trForm, toWarehouseId: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block mb-1">تعداد انتقالی</label>
                <input type="number" min="1" required value={trForm.qty} onChange={(e) => setTrForm({ ...trForm, qty: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setShowTransferModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700">انصراف</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white font-medium">تأیید انتقال</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
