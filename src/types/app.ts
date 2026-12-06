export type UserRole = 'ADMIN' | 'ACCOUNTANT' | 'CASHIER' | 'WAREHOUSE';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  permissions: string[];
}

export interface Product {
  id: number;
  code: string;
  barcode: string;
  name: string;
  category_id: number;
  category_name?: string;
  unit_id: number;
  unit_name?: string;
  buy_price: number;
  sell_price: number;
  wholesale_price: number;
  vip_price: number;
  min_stock: number;
  has_serial: number;
  has_expiry: number;
  image_url: string;
  total_stock: number;
  warehouse_stocks?: Array<{ warehouse_id: number; warehouse_name: string; quantity: number }>;
}

export interface Party {
  id: number;
  party_type: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  code: string;
  full_name: string;
  phone: string;
  address: string;
  national_id: string;
  economic_code: string;
  credit_limit: number;
  notes: string;
  receivable_balance: number;
  payable_balance: number;
  net_balance: number;
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  address: string;
  is_default: number;
}

export interface Category {
  id: number;
  name: string;
}

export interface UnitItem {
  id: number;
  name: string;
  symbol: string;
}

export interface Cashbox {
  id: number;
  name: string;
  initial_balance: number;
  current_balance: number;
}

export interface BankAccount {
  id: number;
  bank_name: string;
  account_number: string;
  card_number: string;
  iban: string;
  initial_balance: number;
  current_balance: number;
}

export interface InvoiceRecord {
  id: number;
  invoice_no: string;
  invoice_type: 'SALE' | 'PROFORMA' | 'SALE_RETURN' | 'PURCHASE' | 'PURCHASE_RETURN' | 'PURCHASE_ORDER';
  is_official: number;
  party_id: number;
  party_name?: string;
  warehouse_id: number;
  warehouse_name?: string;
  jalali_date: string;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  tax_amount: number;
  shipping_cost: number;
  extra_costs: number;
  total_amount: number;
  paid_cash: number;
  paid_pos: number;
  paid_bank: number;
  credit_amount: number;
  status: 'CONFIRMED' | 'DRAFT' | 'VOIDED';
  note: string;
}

export interface StoreSettings {
  id: number;
  store_name: string;
  economic_code: string;
  national_id: string;
  phone: string;
  address: string;
  currency_unit: string;
  tax_rate: number;
  negative_stock_allowed: number;
  auto_lock_minutes: number;
  active_fiscal_year_id: number;
  invoice_footer: string;
}

export type NavSection =
  | 'dashboard'
  | 'pos'
  | 'invoices'
  | 'purchases'
  | 'inventory'
  | 'parties'
  | 'treasury'
  | 'accounting'
  | 'reports'
  | 'settings';
