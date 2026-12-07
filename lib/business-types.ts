export type Role = 'dealer' | 'supplier';
export type DeliveryState = 'pending' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'other';

export type Product = {
  id: string;
  name: string;
  purchase_rate: number;
  selling_rate: number;
  active: boolean;
  received_kg: number;
  reserved_kg: number;
  delivered_kg: number;
  available_kg: number;
};

export type Supplier = {
  id: string;
  dealer_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  active: boolean;
};

export type Customer = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
};

export type Order = {
  id: string;
  order_number: number;
  order_date: string;
  customer_id: string;
  product_id: string;
  quantity_kg: number;
  selling_rate: number;
  purchase_rate_snapshot: number;
  discount: number;
  delivery_status: DeliveryState;
  payment_status: string;
  net_sales: number;
  amount_collected: number;
  balance_due: number;
  gross_profit: number;
  notes: string | null;
  customers: { name: string } | null;
  products: { name: string } | null;
};

export type Supply = {
  id: string;
  supply_number: number;
  supplier_id: string | null;
  product_id: string;
  quantity_kg: number;
  purchase_rate: number;
  amount_owed: number;
  received_on: string;
  notes: string | null;
  products: { name: string } | null;
  suppliers: { name: string } | null;
};

export type CustomerPayment = {
  id: string;
  receipt_number: number;
  order_id: string;
  payment_date: string;
  amount: number;
  method: PaymentMethod;
  notes: string | null;
  orders: { order_number: number } | null;
  customers: { name: string } | null;
};

export type SupplierPayment = {
  id: string;
  payment_number: number;
  supplier_id: string | null;
  supply_id: string | null;
  payment_date: string;
  amount: number;
  method: PaymentMethod;
  notes: string | null;
  suppliers: { name: string } | null;
};

export type Totals = {
  sales: number;
  received: number;
  due: number;
  profit: number;
  pending: number;
  delivered: number;
};
