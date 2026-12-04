'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import type {
  Customer,
  CustomerPayment,
  DeliveryState,
  Order,
  PaymentMethod,
  Product,
  Role,
  SupplierPayment,
  Supply,
  Totals,
} from '@/lib/business-types';

type Done = (message: string) => void | Promise<void>;
type OrderForm = {
  customer: string;
  product: string;
  quantity: string;
  rate: string;
  discount: string;
  date: string;
  notes: string;
};
type LedgerForm = {
  amount: string;
  method: PaymentMethod;
  date: string;
  notes: string;
};

const today = () => new Date().toISOString().slice(0, 10);
const emptyOrder: OrderForm = {
  customer: '',
  product: '',
  quantity: '',
  rate: '',
  discount: '0',
  date: today(),
  notes: '',
};
const emptyLedger: LedgerForm = { amount: '', method: 'cash', date: today(), notes: '' };
const money = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
const numberId = (prefix: string, value: number) =>
  `${prefix}-${String(value).padStart(6, '0')}`;

function ErrorMessage({ children }: { children: string }) {
  return <p role="alert" className="mt-3 text-sm text-red-600">{children}</p>;
}

function OrderTable({
  orders,
  editable = false,
  onEdit,
  onStatus,
}: {
  orders: Order[];
  editable?: boolean;
  onEdit?: (order: Order) => void;
  onStatus?: (id: string, status: DeliveryState) => Promise<void>;
}) {
  const [updating, setUpdating] = useState('');
  const [error, setError] = useState('');

  const changeStatus = async (id: string, status: DeliveryState) => {
    if (!onStatus) return;
    setError('');
    setUpdating(id);
    try {
      await onStatus(id, status);
    } finally {
      setUpdating('');
    }
  };

  return (
    <div className="mt-4 overflow-x-auto">
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <table className="w-full min-w-[790px] text-left text-sm">
        <thead className="border-b text-xs uppercase text-slate-500">
          <tr>
            <th className="pb-2">Order</th>
            <th className="pb-2">Date</th>
            <th className="pb-2">Customer</th>
            <th className="pb-2">Product / quantity</th>
            <th className="pb-2">Net sales</th>
            <th className="pb-2">Due</th>
            <th className="pb-2">Delivery</th>
            {editable && <th className="pb-2">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr className="border-b border-slate-100" key={order.id}>
              <td className="py-3 font-semibold">{numberId('ORD', order.order_number)}</td>
              <td>{order.order_date}</td>
              <td>{order.customers?.name ?? 'Unknown customer'}</td>
              <td>{order.products?.name ?? 'Unknown product'} · {order.quantity_kg} kg</td>
              <td>{money(order.net_sales)}</td>
              <td>{money(order.balance_due)}</td>
              <td>
                {editable ? (
                  <select
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    aria-label={`Delivery status for ${numberId('ORD', order.order_number)}`}
                    value={order.delivery_status}
                    disabled={updating === order.id}
                    onChange={(event) => {
                      changeStatus(order.id, event.target.value as DeliveryState).catch((cause: Error) =>
                        setError(cause.message),
                      );
                    }}
                  >
                    <option value="pending">Pending</option>
                    <option value="delivered">Delivered</option>
                    {order.delivery_status !== 'delivered' && <option value="cancelled">Cancelled</option>}
                  </select>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-xs capitalize">
                    {order.delivery_status}
                  </span>
                )}
              </td>
              {editable && (
                <td>
                  <button className="btn-secondary px-3 py-1" onClick={() => onEdit?.(order)}>
                    Edit
                  </button>
                </td>
              )}
            </tr>
          ))}
          {orders.length === 0 && (
            <tr><td className="py-5 text-slate-500" colSpan={editable ? 8 : 7}>No orders yet.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Dashboard({ totals, orders }: { totals: Totals; orders: Order[] }) {
  const cards: [string, string | number][] = [
    ['Total sales', money(totals.sales)],
    ['Customer receipts', money(totals.received)],
    ['Customer balance due', money(totals.due)],
    ['Gross profit on delivered orders', money(totals.profit)],
    ['Pending orders', totals.pending],
    ['Delivered orders', totals.delivered],
  ];

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(([name, value]) => (
          <div className="card" key={name}>
            <p className="label">{name}</p>
            <p className="mt-2 text-2xl font-bold">{value}</p>
          </div>
        ))}
      </div>
      <div className="card mt-6">
        <h3 className="font-bold">Recent orders</h3>
        <OrderTable orders={orders.slice(0, 6)} />
        <p className="mt-4 text-xs text-slate-500">
          Profit is shown for delivered orders. Customer balance due is not cash received.
        </p>
      </div>
    </>
  );
}

export function Orders({
  role,
  products,
  customers,
  orders,
  done,
}: {
  role: Role;
  products: Product[];
  customers: Customer[];
  orders: Order[];
  done: Done;
}) {
  const [form, setForm] = useState<OrderForm>(emptyOrder);
  const [editing, setEditing] = useState<Order | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const startEdit = (order: Order) => {
    setEditing(order);
    setForm({
      customer: order.customer_id,
      product: order.product_id,
      quantity: String(order.quantity_kg),
      rate: String(order.selling_rate),
      discount: String(order.discount),
      date: order.order_date,
      notes: order.notes ?? '',
    });
    setError('');
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const args = {
      p_customer: form.customer,
      p_product: form.product,
      p_quantity: Number(form.quantity),
      p_rate: Number(form.rate),
      p_discount: Number(form.discount || 0),
      p_date: form.date,
      p_notes: form.notes || null,
    };
    const result = editing
      ? await supabase!.rpc('update_order', { p_order: editing.id, ...args })
      : await supabase!.rpc('create_order', args);
    setSaving(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setEditing(null);
    setForm(emptyOrder);
    await done(editing ? 'Order updated.' : 'Order created and stock reserved.');
  };

  const changeStatus = async (id: string, status: DeliveryState) => {
    const { error: updateError } = await supabase!.rpc('change_delivery_status', {
      p_order: id,
      p_status: status,
    });
    if (updateError) throw new Error(updateError.message);
    await done('Delivery status updated.');
  };

  if (role === 'supplier') {
    return (
      <div className="card">
        <h3 className="font-bold">Orders and delivery status</h3>
        <p className="mt-1 text-sm text-slate-500">Order changes are managed by the Dealer.</p>
        <OrderTable orders={orders} />
      </div>
    );
  }

  const editableProduct = products.find((product) => product.id === form.product);
  const selectableProducts = products.filter((product) => product.active || product.id === form.product);

  return (
    <div className="grid gap-6 xl:grid-cols-[390px_1fr]">
      <form className="card" onSubmit={submit}>
        <h3 className="font-bold">{editing ? `Edit ${numberId('ORD', editing.order_number)}` : 'New customer order'}</h3>
        <p className="mt-1 text-sm text-slate-500">
          Pending orders reserve stock. Delivered orders reduce available stock.
        </p>
        <label className="label mt-4 block">
          Customer
          <select className="field" required value={form.customer} onChange={(event) => setForm({ ...form, customer: event.target.value })}>
            <option value="">Select customer</option>
            {customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
          </select>
        </label>
        <label className="label mt-3 block">
          Product
          <select
            className="field"
            required
            disabled={Boolean(editing && editing.delivery_status === 'delivered')}
            value={form.product}
            onChange={(event) => {
              const product = products.find((item) => item.id === event.target.value);
              setForm({ ...form, product: event.target.value, rate: String(product?.selling_rate ?? '') });
            }}
          >
            <option value="">Select product</option>
            {selectableProducts.map((product) => (
              <option value={product.id} key={product.id}>
                {product.name} · {Number(product.available_kg).toFixed(3)} kg available
              </option>
            ))}
          </select>
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="label">
            Quantity (kg)
            <input className="field" type="number" min="0.001" step="0.001" required
              disabled={Boolean(editing && editing.delivery_status === 'delivered')}
              value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} />
          </label>
          <label className="label">
            Selling rate per kg
            <input className="field" type="number" min="0" step="0.01" required value={form.rate}
              onChange={(event) => setForm({ ...form, rate: event.target.value })} />
          </label>
        </div>
        {editableProduct && (
          <p className="mt-2 text-xs text-slate-500">
            Default rate: {money(editableProduct.selling_rate)} per kg
          </p>
        )}
        {editing?.delivery_status === 'delivered' && (
          <p className="mt-2 text-xs text-amber-800">Delivered order product and quantity are locked to protect stock history.</p>
        )}
        <label className="label mt-3 block">
          Discount
          <input className="field" type="number" min="0" step="0.01" required value={form.discount}
            onChange={(event) => setForm({ ...form, discount: event.target.value })} />
        </label>
        <label className="label mt-3 block">
          Order date
          <input className="field" type="date" required value={form.date}
            onChange={(event) => setForm({ ...form, date: event.target.value })} />
        </label>
        <label className="label mt-3 block">
          Notes
          <textarea className="field" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
        </label>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="mt-4 flex gap-2">
          <button className="btn" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Reserve stock and create'}</button>
          {editing && <button className="btn-secondary" type="button" onClick={() => { setEditing(null); setForm(emptyOrder); setError(''); }}>Cancel</button>}
        </div>
      </form>
      <div className="card">
        <h3 className="font-bold">All orders</h3>
        <OrderTable orders={orders} editable onEdit={startEdit} onStatus={changeStatus} />
      </div>
    </div>
  );
}

export function Inventory({
  role,
  products,
  supplies,
  done,
}: {
  role: Role;
  products: Product[];
  supplies: Supply[];
  done: Done;
}) {
  const [productForm, setProductForm] = useState({ id: '', name: '', purchase: '', selling: '' });
  const [supplyForm, setSupplyForm] = useState({ id: '', product: '', quantity: '', rate: '', date: today(), notes: '' });
  const [productError, setProductError] = useState('');
  const [supplyError, setSupplyError] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingSupply, setSavingSupply] = useState(false);

  const saveProduct = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingProduct(true);
    setProductError('');
    const values = {
      name: productForm.name.trim(),
      purchase_rate: Number(productForm.purchase),
      selling_rate: Number(productForm.selling),
    };
    const result = productForm.id
      ? await supabase!.from('products').update(values).eq('id', productForm.id).select('id').single()
      : await supabase!.from('products').insert({ ...values, unit: 'kg' }).select('id').single();
    setSavingProduct(false);
    if (result.error) {
      setProductError(result.error.message);
      return;
    }
    setProductForm({ id: '', name: '', purchase: '', selling: '' });
    await done(productForm.id ? 'Product updated.' : 'Product added.');
  };

  const saveSupply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingSupply(true);
    setSupplyError('');
    const args = {
      p_product: supplyForm.product,
      p_quantity: Number(supplyForm.quantity),
      p_rate: Number(supplyForm.rate),
      p_date: supplyForm.date,
      p_notes: supplyForm.notes || null,
    };
    const result = supplyForm.id
      ? await supabase!.rpc('update_supply', { p_supply: supplyForm.id, ...args })
      : await supabase!.rpc('record_supply', args);
    setSavingSupply(false);
    if (result.error) {
      setSupplyError(result.error.message);
      return;
    }
    setSupplyForm({ id: '', product: '', quantity: '', rate: '', date: today(), notes: '' });
    await done(supplyForm.id ? 'Supply record updated.' : 'Supply recorded and stock updated.');
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-2">
        {role === 'dealer' && (
          <form className="card" onSubmit={saveProduct}>
            <h3 className="font-bold">{productForm.id ? 'Edit product' : 'Add product'}</h3>
            <label className="label mt-4 block">Product name
              <input className="field" required value={productForm.name} onChange={(event) => setProductForm({ ...productForm, name: event.target.value })} />
            </label>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="label">Purchase rate per kg
                <input className="field" type="number" min="0" step="0.01" required value={productForm.purchase} onChange={(event) => setProductForm({ ...productForm, purchase: event.target.value })} />
              </label>
              <label className="label">Default selling rate per kg
                <input className="field" type="number" min="0" step="0.01" required value={productForm.selling} onChange={(event) => setProductForm({ ...productForm, selling: event.target.value })} />
              </label>
            </div>
            {productError && <ErrorMessage>{productError}</ErrorMessage>}
            <div className="mt-4 flex gap-2">
              <button className="btn" disabled={savingProduct}>{savingProduct ? 'Saving…' : productForm.id ? 'Save product' : 'Add product'}</button>
              {productForm.id && <button className="btn-secondary" type="button" onClick={() => setProductForm({ id: '', name: '', purchase: '', selling: '' })}>Cancel</button>}
            </div>
          </form>
        )}
        <form className="card" onSubmit={saveSupply}>
          <h3 className="font-bold">{supplyForm.id ? `Edit ${numberId('SUP', Number(supplies.find((item) => item.id === supplyForm.id)?.supply_number ?? 0))}` : 'Record supply received'}</h3>
          <p className="mt-1 text-sm text-slate-500">Edits are rejected if they would make stock lower than existing reservations or deliveries.</p>
          <label className="label mt-4 block">Product
            <select className="field" required value={supplyForm.product} onChange={(event) => setSupplyForm({ ...supplyForm, product: event.target.value })}>
              <option value="">Select product</option>
              {products.filter((product) => product.active || product.id === supplyForm.product).map((product) => (
                <option key={product.id} value={product.id}>{product.name}</option>
              ))}
            </select>
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="label">Quantity received (kg)
              <input className="field" type="number" min="0.001" step="0.001" required value={supplyForm.quantity} onChange={(event) => setSupplyForm({ ...supplyForm, quantity: event.target.value })} />
            </label>
            <label className="label">Purchase rate per kg
              <input className="field" type="number" min="0" step="0.01" required value={supplyForm.rate} onChange={(event) => setSupplyForm({ ...supplyForm, rate: event.target.value })} />
            </label>
          </div>
          <label className="label mt-3 block">Received on
            <input className="field" type="date" required value={supplyForm.date} onChange={(event) => setSupplyForm({ ...supplyForm, date: event.target.value })} />
          </label>
          <label className="label mt-3 block">Notes
            <textarea className="field" value={supplyForm.notes} onChange={(event) => setSupplyForm({ ...supplyForm, notes: event.target.value })} />
          </label>
          {supplyError && <ErrorMessage>{supplyError}</ErrorMessage>}
          <div className="mt-4 flex gap-2">
            <button className="btn" disabled={savingSupply}>{savingSupply ? 'Saving…' : supplyForm.id ? 'Save supply' : 'Record supply'}</button>
            {supplyForm.id && <button className="btn-secondary" type="button" onClick={() => setSupplyForm({ id: '', product: '', quantity: '', rate: '', date: today(), notes: '' })}>Cancel</button>}
          </div>
        </form>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="card">
          <h3 className="font-bold">Product catalogue</h3>
          <div className="mt-4 space-y-3">
            {products.map((product) => (
              <div className="flex items-center justify-between gap-4 rounded-xl border p-4" key={product.id}>
                <div>
                  <p className="font-semibold">{product.name}{!product.active && ' (inactive)'}</p>
                  <p className="text-sm text-slate-500">Purchase {money(product.purchase_rate)} · Default selling {money(product.selling_rate)} per kg</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Available {Number(product.available_kg).toFixed(3)} kg
                    {' · '}Received {Number(product.received_kg).toFixed(3)} kg
                    {' · '}Reserved {Number(product.reserved_kg).toFixed(3)} kg
                    {' · '}Delivered {Number(product.delivered_kg).toFixed(3)} kg
                  </p>
                </div>
                {role === 'dealer' && (
                  <button className="btn-secondary shrink-0" onClick={() => setProductForm({
                    id: product.id,
                    name: product.name,
                    purchase: String(product.purchase_rate),
                    selling: String(product.selling_rate),
                  })}>Edit</button>
                )}
              </div>
            ))}
            {products.length === 0 && <p className="mt-3 text-sm text-slate-500">No products have been added.</p>}
          </div>
        </div>
        <div className="card">
          <h3 className="font-bold">Supply history</h3>
          <div className="mt-4 space-y-3">
            {supplies.map((supply) => (
              <div className="flex items-center justify-between gap-4 rounded-xl border p-4" key={supply.id}>
                <div>
                  <p className="font-semibold">{numberId('SUP', supply.supply_number)} · {supply.products?.name ?? 'Unknown product'}</p>
                  <p className="text-sm text-slate-500">{supply.received_on} · {supply.quantity_kg} kg at {money(supply.purchase_rate)}/kg</p>
                  {supply.notes && <p className="mt-1 text-xs text-slate-500">{supply.notes}</p>}
                </div>
                <button className="btn-secondary shrink-0" onClick={() => setSupplyForm({
                  id: supply.id,
                  product: supply.product_id,
                  quantity: String(supply.quantity_kg),
                  rate: String(supply.purchase_rate),
                  date: supply.received_on,
                  notes: supply.notes ?? '',
                })}>Edit</button>
              </div>
            ))}
            {supplies.length === 0 && <p className="mt-3 text-sm text-slate-500">No supply records yet.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Customers({
  customers,
  done,
}: {
  customers: Customer[];
  done: Done;
}) {
  const [form, setForm] = useState({ id: '', name: '', phone: '', email: '', notes: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const values = {
      name: form.name.trim(),
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      notes: form.notes.trim() || null,
    };
    const duplicate = customers.find((customer) =>
      customer.id !== form.id && customer.name.trim().toLowerCase() === values.name.toLowerCase(),
    );
    if (duplicate) {
      setError(`Customer "${duplicate.name}" already exists. Edit that customer instead of adding a duplicate.`);
      return;
    }

    setSaving(true);
    const result = form.id
      ? await supabase!.from('customers').update(values).eq('id', form.id).select('id').single()
      : await supabase!.from('customers').insert(values).select('id').single();
    setSaving(false);
    if (result.error) {
      setError(result.error.code === '23505'
        ? 'A customer with this name already exists. Edit the existing customer instead.'
        : result.error.message);
      return;
    }
    setForm({ id: '', name: '', phone: '', email: '', notes: '' });
    await done(form.id ? 'Customer updated.' : 'Customer added.');
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[350px_1fr]">
      <form className="card" onSubmit={submit}>
        <h3 className="font-bold">{form.id ? 'Edit customer' : 'Add customer'}</h3>
        <label className="label mt-4 block">Customer name
          <input className="field" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        </label>
        <label className="label mt-3 block">Phone
          <input className="field" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
        </label>
        <label className="label mt-3 block">Email
          <input className="field" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        </label>
        <label className="label mt-3 block">Notes
          <textarea className="field" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
        </label>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <div className="mt-4 flex gap-2">
          <button className="btn" disabled={saving}>{saving ? 'Saving…' : form.id ? 'Save changes' : 'Add customer'}</button>
          {form.id && <button className="btn-secondary" type="button" onClick={() => setForm({ id: '', name: '', phone: '', email: '', notes: '' })}>Cancel</button>}
        </div>
      </form>
      <div className="card">
        <h3 className="font-bold">Customers</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {customers.map((customer) => (
            <div className="rounded-lg border p-4" key={customer.id}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{customer.name}</p>
                <button className="btn-secondary px-3 py-1" onClick={() => setForm({
                  id: customer.id,
                  name: customer.name,
                  phone: customer.phone ?? '',
                  email: customer.email ?? '',
                  notes: customer.notes ?? '',
                })}>Edit</button>
              </div>
              {customer.phone && <p className="mt-2 text-sm text-slate-600">{customer.phone}</p>}
              {customer.email && <p className="text-sm text-slate-600">{customer.email}</p>}
              {customer.notes && <p className="mt-2 text-xs text-slate-500">{customer.notes}</p>}
            </div>
          ))}
          {customers.length === 0 && <p className="text-sm text-slate-500">No customers have been added.</p>}
        </div>
      </div>
    </div>
  );
}

export function Payments({
  orders,
  payments,
  done,
}: {
  orders: Order[];
  payments: CustomerPayment[];
  done: Done;
}) {
  const [form, setForm] = useState<LedgerForm & { order: string }>({ ...emptyLedger, order: '' });
  const [editing, setEditing] = useState<CustomerPayment | null>(null);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');

  const deleteReceipt = async (payment: CustomerPayment) => {
    const receiptNumber = numberId('REC', payment.receipt_number);
    const confirmed = window.confirm(
      `Delete ${receiptNumber} for ${money(payment.amount)}? This removes it from the order balance. The deletion is retained in the audit log.`,
    );
    if (!confirmed) return;

    setDeleteError('');
    setDeletingId(payment.id);
    const { error: deleteResultError } = await supabase!.rpc('delete_customer_payment', {
      p_payment: payment.id,
    });
    setDeletingId('');
    if (deleteResultError) {
      setDeleteError(deleteResultError.message);
      return;
    }

    if (editing?.id === payment.id) {
      setEditing(null);
      setForm({ ...emptyLedger, order: '' });
    }
    await done(`${receiptNumber} deleted. The order balance has been recalculated.`);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const result = editing
      ? await supabase!.rpc('update_customer_payment', {
          p_payment: editing.id,
          p_amount: Number(form.amount),
          p_method: form.method,
          p_date: form.date,
          p_notes: form.notes || null,
        })
      : await supabase!.rpc('record_customer_payment', {
          p_order: form.order,
          p_amount: Number(form.amount),
          p_method: form.method,
          p_date: form.date,
          p_notes: form.notes || null,
          p_key: crypto.randomUUID(),
        });
    setSaving(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setEditing(null);
    setForm({ ...emptyLedger, order: '' });
    await done(editing ? 'Receipt updated.' : 'Customer receipt recorded.');
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[370px_1fr]">
        <form className="card" onSubmit={submit}>
          <h3 className="font-bold">{editing ? `Edit ${numberId('REC', editing.receipt_number)}` : 'Record customer receipt'}</h3>
          <p className="mt-1 text-sm text-slate-500">Receipts cannot exceed the remaining order balance.</p>
          {!editing && (
            <label className="label mt-4 block">Order
              <select className="field" required value={form.order} onChange={(event) => setForm({ ...form, order: event.target.value })}>
                <option value="">Select unpaid order</option>
                {orders.filter((order) => order.balance_due > 0).map((order) => (
                  <option key={order.id} value={order.id}>
                    {numberId('ORD', order.order_number)} · {order.customers?.name ?? 'Customer'} · due {money(order.balance_due)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="label mt-3 block">Amount
            <input className="field" type="number" min="0.01" step="0.01" required value={form.amount}
              onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </label>
          <label className="label mt-3 block">Payment method
            <select className="field" value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value as PaymentMethod })}>
              <option value="cash">Cash</option><option value="upi">UPI</option>
              <option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
            </select>
          </label>
          <label className="label mt-3 block">Payment date
            <input className="field" type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
          </label>
          <label className="label mt-3 block">Notes
            <textarea className="field" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="mt-4 flex gap-2">
            <button className="btn" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save receipt' : 'Record receipt'}</button>
            {editing && <button className="btn-secondary" type="button" onClick={() => { setEditing(null); setForm({ ...emptyLedger, order: '' }); }}>Cancel</button>}
          </div>
        </form>
        <div className="card">
          <h3 className="font-bold">Outstanding customer balances</h3>
          <OrderTable orders={orders.filter((order) => order.balance_due > 0)} />
        </div>
      </div>
      <div className="card">
        <h3 className="font-bold">Receipt history</h3>
        {deleteError && <ErrorMessage>{deleteError}</ErrorMessage>}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead className="border-b text-xs uppercase text-slate-500"><tr>
              <th className="pb-2">Receipt</th><th className="pb-2">Date</th><th className="pb-2">Order</th>
              <th className="pb-2">Customer</th><th className="pb-2">Method</th><th className="pb-2">Amount</th><th className="pb-2">Action</th>
            </tr></thead>
            <tbody>
              {payments.map((payment) => (
                <tr className="border-b border-slate-100" key={payment.id}>
                  <td className="py-3 font-semibold">{numberId('REC', payment.receipt_number)}</td>
                  <td>{payment.payment_date}</td>
                  <td>{numberId('ORD', payment.orders?.order_number ?? 0)}</td>
                  <td>{payment.customers?.name ?? 'Customer'}</td>
                  <td className="capitalize">{payment.method.replace('_', ' ')}</td>
                  <td>{money(payment.amount)}</td>
                  <td>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn-secondary px-3 py-1"
                        disabled={Boolean(deletingId)}
                        onClick={() => {
                          setEditing(payment);
                          setForm({ order: payment.order_id, amount: String(payment.amount), method: payment.method, date: payment.payment_date, notes: payment.notes ?? '' });
                          setError('');
                          setDeleteError('');
                        }}
                      >Edit</button>
                      <button
                        type="button"
                        className="rounded-lg border border-red-300 px-3 py-1 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                        disabled={Boolean(deletingId) || saving}
                        onClick={() => void deleteReceipt(payment)}
                      >{deletingId === payment.id ? 'Deleting…' : 'Delete'}</button>
                    </div>
                  </td>
                </tr>
              ))}
              {payments.length === 0 && <tr><td className="py-5 text-slate-500" colSpan={7}>No customer receipts yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SupplierAccount({
  role,
  supplies,
  payments,
  done,
}: {
  role: Role;
  supplies: Supply[];
  payments: SupplierPayment[];
  done: Done;
}) {
  const [form, setForm] = useState<LedgerForm>(emptyLedger);
  const [editing, setEditing] = useState<SupplierPayment | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const supplyCosts = supplies.reduce((total, supply) => total + supply.quantity_kg * supply.purchase_rate, 0);
  const paidTotal = payments.reduce((total, payment) => total + Number(payment.amount), 0);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    let result;
    if (editing) {
      result = await supabase!.rpc('update_supplier_payment', {
        p_payment: editing.id,
        p_amount: Number(form.amount),
        p_method: form.method,
        p_date: form.date,
        p_notes: form.notes || null,
      });
    } else {
      const { data: { user } } = await supabase!.auth.getUser();
      if (!user) {
        setSaving(false);
        setError('Your session expired. Sign in again to record a payment.');
        return;
      }
      result = await supabase!.from('supplier_payments').insert({
        amount: Number(form.amount),
        method: form.method,
        payment_date: form.date,
        notes: form.notes || null,
        created_by: user.id,
      });
    }
    setSaving(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setEditing(null);
    setForm(emptyLedger);
    await done(editing ? 'Supplier payment updated.' : 'Supplier payment recorded.');
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="card">
        <h3 className="font-bold">Supplier account</h3>
        <p className="mt-2 text-slate-600">Supply costs and supplier payments are tracked separately from customer receipts.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-4"><p className="label">Supply cost</p><p className="mt-1 text-lg font-bold">{money(supplyCosts)}</p></div>
          <div className="rounded-lg bg-slate-50 p-4"><p className="label">Supplier payments</p><p className="mt-1 text-lg font-bold">{money(paidTotal)}</p></div>
          <div className="rounded-lg bg-slate-50 p-4"><p className="label">Supplier balance</p><p className="mt-1 text-lg font-bold">{money(supplyCosts - paidTotal)}</p></div>
        </div>
        <p className="mt-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
          Outstanding supplier balance = total supply cost − supplier payments. Supply cost is quantity received × purchase rate.
        </p>
      </div>
      {role === 'dealer' && (
        <form className="card" onSubmit={submit}>
          <h3 className="font-bold">{editing ? `Edit ${numberId('SPAY', editing.payment_number)}` : 'Record supplier payment'}</h3>
          <label className="label mt-4 block">Amount
            <input className="field" type="number" min="0.01" step="0.01" required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </label>
          <label className="label mt-3 block">Method
            <select className="field" value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value as PaymentMethod })}>
              <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
            </select>
          </label>
          <label className="label mt-3 block">Payment date
            <input className="field" type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
          </label>
          <label className="label mt-3 block">Notes
            <textarea className="field" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <div className="mt-4 flex gap-2">
            <button className="btn" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save payment' : 'Record payment'}</button>
            {editing && <button className="btn-secondary" type="button" onClick={() => { setEditing(null); setForm(emptyLedger); }}>Cancel</button>}
          </div>
        </form>
      )}
      <div className="card lg:col-span-2">
        <h3 className="font-bold">Supplier payment history</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className="border-b text-xs uppercase text-slate-500"><tr>
              <th className="pb-2">Payment</th><th className="pb-2">Date</th><th className="pb-2">Method</th><th className="pb-2">Amount</th>
              {role === 'dealer' && <th className="pb-2">Action</th>}
            </tr></thead>
            <tbody>
              {payments.map((payment) => (
                <tr className="border-b border-slate-100" key={payment.id}>
                  <td className="py-3 font-semibold">{numberId('SPAY', payment.payment_number)}</td>
                  <td>{payment.payment_date}</td>
                  <td className="capitalize">{payment.method.replace('_', ' ')}</td>
                  <td>{money(payment.amount)}</td>
                  {role === 'dealer' && <td><button className="btn-secondary px-3 py-1" onClick={() => {
                    setEditing(payment);
                    setForm({ amount: String(payment.amount), method: payment.method, date: payment.payment_date, notes: payment.notes ?? '' });
                    setError('');
                  }}>Edit</button></td>}
                </tr>
              ))}
              {payments.length === 0 && <tr><td className="py-5 text-slate-500" colSpan={role === 'dealer' ? 5 : 4}>No supplier payments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function Reports({ totals }: { totals: Totals }) {
  const rows: [string, number][] = [
    ['Sales revenue', totals.sales],
    ['Customer payments received', totals.received],
    ['Outstanding customer balances', totals.due],
    ['Gross profit on delivered orders', totals.profit],
  ];
  return (
    <div className="card max-w-3xl">
      <h3 className="font-bold">Business report</h3>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {rows.map(([label, amount]) => (
          <div className="rounded-xl bg-slate-50 p-4" key={label}>
            <p className="label">{label}</p><p className="mt-1 text-xl font-bold">{money(amount)}</p>
          </div>
        ))}
      </div>
      <p className="mt-5 text-sm text-slate-600">
        Order profit uses the purchase rate saved when that order was created or when its product was changed. Later supplier rate changes do not rewrite completed order margins.
      </p>
    </div>
  );
}

export function Calculations({ orders }: { orders: Order[] }) {
  const [selectedId, setSelectedId] = useState(orders[0]?.id ?? '');
  const selected = orders.find((order) => order.id === selectedId);

  return (
    <div className="space-y-6">
      <div className="card">
        <h3 className="font-bold">How the business calculations work</h3>
        <p className="mt-2 text-sm text-slate-600">These figures are computed from the saved order, supply, and payment records.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <Formula title="Gross amount" formula="Quantity (kg) × selling rate per kg" />
          <Formula title="Net sales" formula="Gross amount − discount" />
          <Formula title="Amount collected" formula="Sum of customer receipts recorded against the order" />
          <Formula title="Customer balance due" formula="Maximum of 0 and (net sales − amount collected)" />
          <Formula title="Order cost" formula="Quantity (kg) × purchase-rate snapshot" />
          <Formula title="Gross profit" formula="Net sales − order cost; included in report only after delivery" />
          <Formula title="Available stock" formula="Total supply received − pending reservations − delivered quantity" />
          <Formula title="Supplier balance" formula="Total received supply cost − supplier payments" />
        </div>
        <p className="mt-5 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
          Customer receipts and supplier payments are separate ledgers. A balance due is not the same as cash received. Cancelling an order releases its stock but preserves its sales and receipt history; refunds are not recorded by this app.
        </p>
      </div>

      <div className="card">
        <h3 className="font-bold">Calculation example from a saved order</h3>
        <label className="label mt-4 block">Choose order
          <select className="field max-w-xl" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            {orders.map((order) => <option key={order.id} value={order.id}>{numberId('ORD', order.order_number)} · {order.customers?.name ?? 'Customer'}</option>)}
          </select>
        </label>
        {selected ? (
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <CalculationRow label="Gross amount" equation={`${selected.quantity_kg} kg × ${money(selected.selling_rate)}/kg`} result={money(selected.quantity_kg * selected.selling_rate)} />
            <CalculationRow label="Net sales" equation={`${money(selected.quantity_kg * selected.selling_rate)} − ${money(selected.discount)} discount`} result={money(selected.net_sales)} />
            <CalculationRow label="Customer balance" equation={`${money(selected.net_sales)} − ${money(selected.amount_collected)} received`} result={money(selected.balance_due)} />
            <CalculationRow label="Order cost" equation={`${selected.quantity_kg} kg × ${money(selected.purchase_rate_snapshot)}/kg`} result={money(selected.quantity_kg * selected.purchase_rate_snapshot)} />
            <CalculationRow label="Gross profit" equation={`${money(selected.net_sales)} − ${money(selected.quantity_kg * selected.purchase_rate_snapshot)} cost`} result={money(selected.gross_profit)} />
          </dl>
        ) : <p className="mt-4 text-sm text-slate-500">No orders are available to show as an example.</p>}
      </div>
    </div>
  );
}

function Formula({ title, formula }: { title: string; formula: string }) {
  return <div className="rounded-xl border p-4"><p className="font-semibold">{title}</p><p className="mt-2 text-sm text-slate-600">{formula}</p></div>;
}

function CalculationRow({ label, equation, result }: { label: string; equation: string; result: string }) {
  return <div className="rounded-lg bg-slate-50 p-4"><dt className="label">{label}</dt><dd className="mt-1 text-sm text-slate-600">{equation}</dd><dd className="mt-1 text-lg font-bold">{result}</dd></div>;
}

export { money, numberId };
