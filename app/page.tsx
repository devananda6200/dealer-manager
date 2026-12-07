'use client';

import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BarChart3,
  Boxes,
  Calculator,
  ClipboardList,
  CreditCard,
  FileUp,
  LayoutDashboard,
  LogOut,
  Truck,
  Users,
} from 'lucide-react';
import {
  Calculations,
  Customers,
  Dashboard,
  Inventory,
  Orders,
  Payments,
  Reports,
  SupplierAccount,
} from './manager';
import { hasSupabase, supabase } from '../lib/supabase';
import type {
  Customer,
  CustomerPayment,
  Order,
  Product,
  Role,
  Supplier,
  SupplierPayment,
  Supply,
} from '../lib/business-types';

const nav = [
  { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { key: 'orders', label: 'Orders', Icon: ClipboardList },
  { key: 'inventory', label: 'Inventory', Icon: Boxes },
  { key: 'customers', label: 'Customers', Icon: Users },
  { key: 'payments', label: 'Payments', Icon: CreditCard },
  { key: 'supplier', label: 'Supplier account', Icon: Truck },
  { key: 'calculations', label: 'Calculations', Icon: Calculator },
  { key: 'reports', label: 'Reports', Icon: BarChart3 },
  { key: 'settings', label: 'Settings', Icon: FileUp },
] as const;

type Tab = (typeof nav)[number]['key'];
type ImportReport = {
  customers: number;
  orders: number;
  payments: number;
  duplicates: number;
  issues: number;
  greyColumnsExcluded: string;
};

export default function Home() {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [role, setRole] = useState<Role>('dealer');
  const [user, setUser] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [supplies, setSupplies] = useState<Supply[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customerPayments, setCustomerPayments] = useState<CustomerPayment[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [login, setLogin] = useState({ email: '', password: '' });

  const load = async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError('');
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError && authError.name !== 'AuthSessionMissingError') {
      setLoadError(`Could not verify your session: ${authError.message}`);
      setLoading(false);
      return;
    }
    if (!authData.user) {
      setUser('');
      setLoadError('');
      setLoading(false);
      return;
    }
    setUser(authData.user.id);

    const profileResult = await supabase
      .from('profiles')
      .select('role')
      .eq('id', authData.user.id)
      .single();
    if (profileResult.error) {
      setLoadError(`Could not load your profile: ${profileResult.error.message}`);
      setLoading(false);
      return;
    }
    const nextRole: Role = profileResult.data.role === 'dealer' ? 'dealer' : 'supplier';
    setRole(nextRole);

    const customerQuery = nextRole === 'dealer'
      ? supabase.from('customers').select('*').order('name')
      : Promise.resolve({ data: [] as Customer[], error: null });
    const supplierQuery = nextRole === 'dealer'
      ? supabase.from('suppliers').select('*').order('name')
      : Promise.resolve({ data: [] as Supplier[], error: null });
    const [
      productResult,
      customersResult,
      supplierResult,
      orderResult,
      supplyResult,
      customerPaymentResult,
      supplierPaymentResult,
    ] = await Promise.all([
      supabase.from('product_inventory').select('*').order('name'),
      customerQuery,
      supplierQuery,
      supabase.from('order_financials')
        .select('*,customers(name),products(name)')
        .order('created_at', { ascending: false }),
      supabase.from('supplies')
        .select('*,products(name),suppliers(name)')
        .order('received_on', { ascending: false })
        .order('supply_number', { ascending: false }),
      supabase.from('customer_payments')
        .select('*,orders(order_number),customers(name)')
        .order('payment_date', { ascending: false })
        .order('receipt_number', { ascending: false }),
      supabase.from('supplier_payments')
        .select('*,suppliers(name)')
        .order('payment_date', { ascending: false })
        .order('payment_number', { ascending: false }),
    ]);

    const failed = [
      productResult.error,
      customersResult.error,
      supplierResult.error,
      orderResult.error,
      supplyResult.error,
      customerPaymentResult.error,
      supplierPaymentResult.error,
    ].find((error) => error !== null);
    if (failed) {
      const missingSchemaCodes = ['42P01', '42703', 'PGRST200', 'PGRST204', 'PGRST205'];
      const schemaIsMissing = missingSchemaCodes.includes(failed.code);
      const needsCoreMigration = schemaIsMissing
        && (failed.message.includes('product_inventory') || failed.message.includes('supply_number'));
      const needsSupplierMigration = schemaIsMissing && (
        failed.message.includes('suppliers')
        || failed.message.includes('supplier_id')
        || failed.message.includes('supply_id')
      );
      const missingPaymentSupplierRelation = failed.code === 'PGRST200'
        && failed.message.includes('supplier_payments')
        && failed.message.includes('suppliers');
      const helpText = missingPaymentSupplierRelation
        ? 'The supplier payment-to-supplier relationship is missing. Run 005_supplier_payment_supplier_fk.sql in the Supabase SQL Editor.'
        : needsCoreMigration
        ? 'The Supabase database needs the earlier inventory/numbering migration (002). Apply it before the supplier ledger migration.'
        : needsSupplierMigration
          ? 'The Supabase database needs migration 004_dealer_scoped_supplier_ledger.sql. Run it once in the Supabase SQL Editor.'
          : 'Could not load business records.';
      const schemaHelp = needsCoreMigration || needsSupplierMigration || missingPaymentSupplierRelation
        ? " If the migration has already run, execute NOTIFY pgrst, 'reload schema'; then retry."
        : '';
      setLoadError(`${helpText}${schemaHelp} Database error (${failed.code}): ${failed.message}`);
      setLoading(false);
      return;
    }

    setProducts((productResult.data ?? []) as Product[]);
    setCustomers((customersResult.data ?? []) as Customer[]);
    setSuppliers((supplierResult.data ?? []) as Supplier[]);
    setOrders((orderResult.data ?? []) as Order[]);
    setSupplies((supplyResult.data ?? []) as Supply[]);
    setCustomerPayments((customerPaymentResult.data ?? []) as CustomerPayment[]);
    setSupplierPayments((supplierPaymentResult.data ?? []) as SupplierPayment[]);
    setLoadError('');
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const totals = useMemo(() => ({
    sales: orders.reduce((sum, order) => sum + Number(order.net_sales), 0),
    received: orders.reduce((sum, order) => sum + Number(order.amount_collected), 0),
    due: orders.reduce((sum, order) => sum + Number(order.balance_due), 0),
    profit: orders
      .filter((order) => order.delivery_status === 'delivered')
      .reduce((sum, order) => sum + Number(order.gross_profit), 0),
    pending: orders.filter((order) => order.delivery_status === 'pending').length,
    delivered: orders.filter((order) => order.delivery_status === 'delivered').length,
  }), [orders]);

  if (!hasSupabase) return <Setup />;
  if (loading) return <main className="grid min-h-screen place-items-center text-slate-500">Loading your business records…</main>;
  if (loadError) {
    return (
      <main className="grid min-h-screen place-items-center p-5">
        <div className="card w-full max-w-2xl">
          <h1 className="text-xl font-bold">Database setup needs attention</h1>
          <p role="alert" className="mt-3 text-sm text-red-700">{loadError}</p>
          <button className="btn mt-5" onClick={() => void load()}>Retry</button>
        </div>
      </main>
    );
  }
  if (!user) return <Login login={login} setLogin={setLogin} setMessage={setMessage} message={message} />;

  const supplierOnly = role === 'supplier';
  const currentLabel = nav.find((item) => item.key === tab)?.label ?? tab;
  const done = async (successMessage: string) => {
    setMessage(successMessage);
    await load();
  };

  return (
    <main className="min-h-screen lg:flex">
      <aside className="bg-ink p-4 text-white lg:w-64">
        <div className="mb-8 px-3">
          <p className="text-xs font-bold uppercase tracking-[.2em] text-teal-300">Dealer Desk</p>
          <h1 className="mt-1 text-xl font-bold">Business manager</h1>
          <p className="mt-2 text-sm text-slate-300">Signed in as {role}</p>
        </div>
        <nav className="flex gap-2 overflow-x-auto lg:flex-col" aria-label="Main navigation">
          {nav
            .filter((item) => !supplierOnly || !['customers', 'payments', 'reports', 'settings'].includes(item.key))
            .map(({ key, Icon, label }) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                aria-current={tab === key ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
                  tab === key ? 'bg-brand text-white' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon size={18} />{label}
              </button>
            ))}
        </nav>
        <button
          onClick={async () => {
            const { error } = await supabase!.auth.signOut();
            if (error) {
              setMessage(`Could not sign out: ${error.message}`);
              return;
            }
            setMessage('');
            setUser('');
          }}
          className="mt-8 flex items-center gap-3 px-3 text-sm text-slate-300"
        >
          <LogOut size={18} />Sign out
        </button>
      </aside>

      <section className="min-w-0 flex-1 p-4 md:p-8">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-brand">{role === 'dealer' ? 'Dealer workspace' : 'Supplier workspace'}</p>
            <h2 className="text-2xl font-bold">{currentLabel}</h2>
          </div>
          {message && <p role="status" className="rounded-lg bg-teal-50 px-3 py-2 text-sm text-brand">{message}</p>}
        </header>

        {tab === 'dashboard' && <Dashboard totals={totals} orders={orders} />}
        {tab === 'orders' && <Orders role={role} products={products} customers={customers} orders={orders} done={done} />}
        {tab === 'inventory' && <Inventory role={role} products={products} suppliers={suppliers} supplies={supplies} done={done} />}
        {tab === 'customers' && <Customers customers={customers} done={done} />}
        {tab === 'payments' && <Payments orders={orders} payments={customerPayments} done={done} />}
        {tab === 'supplier' && <SupplierAccount role={role} suppliers={suppliers} supplies={supplies} payments={supplierPayments} done={done} />}
        {tab === 'calculations' && <Calculations orders={orders} />}
        {tab === 'reports' && <Reports totals={totals} />}
        {tab === 'settings' && <ImportRecords done={done} />}
      </section>
    </main>
  );
}

function Setup() {
  return (
    <main className="mx-auto grid min-h-screen max-w-xl place-items-center p-6">
      <div className="card">
        <h1 className="text-2xl font-bold">Connect Supabase</h1>
        <p className="mt-3 text-slate-600">Add the Supabase URL and anonymous key to .env.local, run all SQL migrations, then restart the app.</p>
        <pre className="mt-4 rounded bg-slate-900 p-4 text-xs text-teal-200">NEXT_PUBLIC_SUPABASE_URL=…{'\n'}NEXT_PUBLIC_SUPABASE_ANON_KEY=…</pre>
      </div>
    </main>
  );
}

function Login({
  login,
  setLogin,
  setMessage,
  message,
}: {
  login: { email: string; password: string };
  setLogin: (value: { email: string; password: string }) => void;
  setMessage: (value: string) => void;
  message: string;
}) {
  return (
    <main className="grid min-h-screen place-items-center p-5">
      <form className="card w-full max-w-md" onSubmit={async (event) => {
        event.preventDefault();
        const { error } = await supabase!.auth.signInWithPassword(login);
        if (error) setMessage(error.message);
        else window.location.reload();
      }}>
        <p className="text-sm font-bold uppercase tracking-widest text-brand">Dealer Desk</p>
        <h1 className="mt-2 text-3xl font-bold">Welcome back</h1>
        <p className="mt-2 text-slate-600">Sign in with your Dealer or Supplier account.</p>
        <label className="label mt-6 block">Email
          <input className="field" type="email" required value={login.email} onChange={(event) => setLogin({ ...login, email: event.target.value })} />
        </label>
        <label className="label mt-4 block">Password
          <input className="field" type="password" required value={login.password} onChange={(event) => setLogin({ ...login, password: event.target.value })} />
        </label>
        {message && <p role="alert" className="mt-3 text-sm text-red-600">{message}</p>}
        <button className="btn mt-6 w-full">Sign in</button>
      </form>
    </main>
  );
}

function ImportRecords({ done }: { done: (message: string) => Promise<void> }) {
  const [report, setReport] = useState<ImportReport | null>(null);
  const [payload, setPayload] = useState<{ orders: unknown[]; payments: unknown[] } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const selectFile = async (file: File) => {
    setError('');
    setReport(null);
    setPayload(null);
    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array', cellDates: true });
      const sheet = (name: string) =>
        XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[name] ?? {}, { defval: null });
      const rawOrders = sheet('Orders');
      const rawPayments = sheet('Payments');
      const importedOrders = rawOrders
        .filter((row) => row['Order ID'] && row['Customer Name'] && row['Item / Product'] && Number(row['Quantity (kg)']) > 0)
        .map((row) => ({
          legacyId: String(row['Order ID']),
          date: row['Order Date'] instanceof Date ? row['Order Date'].toISOString().slice(0, 10) : null,
          customer: String(row['Customer Name']).trim(),
          product: String(row['Item / Product']).trim(),
          quantity: Number(row['Quantity (kg)']),
          rate: Number(row['Rate (₹ per kg)']),
          discount: Number(row['Discount (₹)'] || 0),
          notes: row.Notes || null,
        }));
      const importedPayments = rawPayments
        .filter((row) => row['Order ID'] && Number(row.Amount) > 0)
        .map((row) => ({
          legacyId: String(row['Order ID']),
          date: row['Payment Date'] instanceof Date ? row['Payment Date'].toISOString().slice(0, 10) : null,
          amount: Number(row.Amount),
          method: String(row['Payment Method'] || '').toLowerCase().includes('upi')
            ? 'upi'
            : String(row['Payment Method'] || '').toLowerCase().includes('cash') ? 'cash' : 'other',
          notes: row.Notes || null,
        }));
      const ids = new Set<string>();
      const duplicates = importedOrders.filter((order) => {
        if (ids.has(order.legacyId)) return true;
        ids.add(order.legacyId);
        return false;
      });
      const paymentTotals = importedPayments.reduce((accumulator, payment) => {
        accumulator[payment.legacyId] = (accumulator[payment.legacyId] ?? 0) + payment.amount;
        return accumulator;
      }, {} as Record<string, number>);
      const issues = importedOrders.filter(
        (order) => (paymentTotals[order.legacyId] ?? 0) > order.quantity * order.rate - order.discount,
      );
      setPayload({ orders: importedOrders, payments: importedPayments });
      setReport({
        customers: new Set(importedOrders.map((order) => order.customer)).size,
        orders: importedOrders.length,
        payments: importedPayments.length,
        duplicates: duplicates.length,
        issues: issues.length,
        greyColumnsExcluded: 'Quantity (grams), Due Date',
      });
    } catch (cause) {
      setError(`Could not read workbook: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  };

  const importFile = async () => {
    if (!payload || !report) return;
    setSaving(true);
    setError('');
    try {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
      const key = Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const { error: importError } = await supabase!.rpc('import_historical', {
        p_hash: key,
        p_source: 'Excel workbook',
        p_rows: payload,
        p_report: report,
      });
      setSaving(false);
      if (importError) {
        setError(importError.message);
        return;
      }
      await done('Workbook imported. Historical rows are marked delivered.');
    } catch (cause) {
      setSaving(false);
      setError(`Import failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  };

  return (
    <div className="card max-w-2xl">
      <h3 className="font-bold">Workbook import</h3>
      <p className="mt-2 text-sm text-slate-600">Preview detects duplicate order IDs and payments above order net sales. The grey Orders columns are excluded.</p>
      <input className="field mt-5" type="file" accept=".xlsx" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void selectFile(file);
      }} />
      {report && (
        <div className="mt-5 rounded-xl bg-slate-50 p-4 text-sm">
          <p>Customers: <b>{report.customers}</b></p>
          <p>Orders: <b>{report.orders}</b></p>
          <p>Payments: <b>{report.payments}</b></p>
          <p>Duplicate orders: <b>{report.duplicates}</b></p>
          <p>Overpayment warnings: <b>{report.issues}</b></p>
          <p>Excluded: <b>{report.greyColumnsExcluded}</b></p>
          {report.duplicates > 0 || report.issues > 0
            ? <p className="mt-3 text-red-600">Resolve these warnings before importing.</p>
            : <button className="btn mt-4" disabled={saving} onClick={() => void importFile()}>{saving ? 'Importing…' : 'Import verified historical records'}</button>}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </div>
  );
}
