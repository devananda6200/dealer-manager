create extension if not exists pgcrypto;

create type public.app_role as enum ('dealer','supplier');
create type public.delivery_state as enum ('pending','delivered','cancelled');
create type public.payment_state as enum ('unpaid','partially_paid','paid');
create type public.money_method as enum ('cash','upi','bank_transfer','other');

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null default '', role public.app_role not null default 'supplier', created_at timestamptz not null default now()
);
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$ begin insert into public.profiles(id,full_name,role) values(new.id,coalesce(new.raw_user_meta_data->>'full_name',''), 'supplier'); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
create table public.customers (
  id uuid primary key default gen_random_uuid(), name text not null, phone text, email text, notes text, created_at timestamptz not null default now()
);
create unique index customers_name_ci_unique on public.customers(lower(name));
create table public.products (
  id uuid primary key default gen_random_uuid(), name text not null unique, unit text not null default 'kg' check(unit='kg'), purchase_rate numeric(12,2) not null default 0 check(purchase_rate>=0), selling_rate numeric(12,2) not null default 0 check(selling_rate>=0), active boolean not null default true, created_at timestamptz not null default now()
);
create table public.supplies (
  id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products, quantity_kg numeric(12,3) not null check(quantity_kg>0), purchase_rate numeric(12,2) not null check(purchase_rate>=0), received_on date not null default current_date, notes text, entered_by uuid not null references public.profiles, created_at timestamptz not null default now()
);
create table public.orders (
  id uuid primary key default gen_random_uuid(), order_number bigint generated always as identity unique, legacy_order_id text unique, order_date date not null default current_date, customer_id uuid not null references public.customers, product_id uuid not null references public.products, quantity_kg numeric(12,3) not null check(quantity_kg>0), selling_rate numeric(12,2) not null check(selling_rate>=0), purchase_rate_snapshot numeric(12,2) not null check(purchase_rate_snapshot>=0), discount numeric(12,2) not null default 0 check(discount>=0), delivery_status public.delivery_state not null default 'pending', notes text, created_by uuid not null references public.profiles, created_at timestamptz not null default now(), check(discount <= quantity_kg*selling_rate)
);
create table public.customer_payments (
  id uuid primary key default gen_random_uuid(), receipt_number bigint generated always as identity unique, order_id uuid not null references public.orders, customer_id uuid not null references public.customers, payment_date date not null default current_date, amount numeric(12,2) not null check(amount>0), method public.money_method not null default 'cash', notes text, idempotency_key uuid unique, created_by uuid not null references public.profiles, created_at timestamptz not null default now()
);
create table public.supplier_payments (
  id uuid primary key default gen_random_uuid(), payment_number bigint generated always as identity unique, payment_date date not null default current_date, amount numeric(12,2) not null check(amount>0), method public.money_method not null default 'cash', notes text, created_by uuid not null references public.profiles, created_at timestamptz not null default now()
);
create table public.import_runs (
  id uuid primary key default gen_random_uuid(), file_hash text not null unique, source_name text not null, report jsonb not null default '{}'::jsonb, imported_by uuid not null references public.profiles, created_at timestamptz not null default now()
);
create table public.audit_log (
  id bigint generated always as identity primary key, occurred_at timestamptz not null default now(), actor_id uuid references public.profiles, action text not null, entity_type text not null, entity_id uuid, old_data jsonb, new_data jsonb
);

create or replace function public.current_role() returns public.app_role language sql stable security definer set search_path=public as $$ select role from public.profiles where id=auth.uid() $$;
create or replace function public.is_dealer() returns boolean language sql stable security definer set search_path=public as $$ select public.current_role()='dealer' $$;
create or replace function public.stock_for_product(p_id uuid) returns table(received numeric,reserved numeric,delivered numeric,available numeric) language sql stable security definer set search_path=public as $$
  select coalesce((select sum(quantity_kg) from supplies where product_id=p_id),0), coalesce((select sum(quantity_kg) from orders where product_id=p_id and delivery_status='pending'),0), coalesce((select sum(quantity_kg) from orders where product_id=p_id and delivery_status='delivered'),0), coalesce((select sum(quantity_kg) from supplies where product_id=p_id),0)-coalesce((select sum(quantity_kg) from orders where product_id=p_id and delivery_status in ('pending','delivered')),0)
$$;
create view public.order_financials with (security_invoker=true) as select o.*, o.quantity_kg*o.selling_rate as gross_amount, o.quantity_kg*o.selling_rate-o.discount as net_sales, coalesce((select sum(amount) from customer_payments cp where cp.order_id=o.id),0) as amount_collected, greatest(0,o.quantity_kg*o.selling_rate-o.discount-coalesce((select sum(amount) from customer_payments cp where cp.order_id=o.id),0)) as balance_due, case when coalesce((select sum(amount) from customer_payments cp where cp.order_id=o.id),0)=0 then 'unpaid'::public.payment_state when coalesce((select sum(amount) from customer_payments cp where cp.order_id=o.id),0)>=o.quantity_kg*o.selling_rate-o.discount then 'paid'::public.payment_state else 'partially_paid'::public.payment_state end as payment_status, (o.quantity_kg*o.selling_rate-o.discount)-(o.quantity_kg*o.purchase_rate_snapshot) as gross_profit from public.orders o;

create or replace function public.create_order(p_customer uuid,p_product uuid,p_quantity numeric,p_rate numeric,p_discount numeric,p_date date,p_notes text) returns uuid language plpgsql security definer set search_path=public as $$
declare oid uuid; cost numeric; free_stock numeric;
begin
  if not public.is_dealer() then raise exception 'Only the Dealer can create customer orders'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_product::text,0));
  select available into free_stock from public.stock_for_product(p_product); if free_stock < p_quantity then raise exception 'Insufficient available stock'; end if;
  select purchase_rate into cost from products where id=p_product for update;
  insert into orders(customer_id,product_id,quantity_kg,selling_rate,purchase_rate_snapshot,discount,order_date,notes,created_by) values(p_customer,p_product,p_quantity,p_rate,cost,coalesce(p_discount,0),coalesce(p_date,current_date),p_notes,auth.uid()) returning id into oid;
  return oid;
end $$;
create or replace function public.change_delivery_status(p_order uuid,p_status public.delivery_state) returns void language plpgsql security definer set search_path=public as $$
declare o orders%rowtype; available numeric;
begin
  if not public.is_dealer() then raise exception 'Only the Dealer can change delivery status'; end if;
  select * into o from orders where id=p_order for update; if not found then raise exception 'Order not found'; end if;
  if o.delivery_status=p_status then return; end if;
  if p_status='pending' then select available into available from public.stock_for_product(o.product_id); if o.delivery_status='cancelled' and available < o.quantity_kg then raise exception 'Insufficient stock to reopen order'; end if; end if;
  update orders set delivery_status=p_status where id=p_order;
end $$;
create or replace function public.record_customer_payment(p_order uuid,p_amount numeric,p_method public.money_method,p_date date,p_notes text,p_key uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare pay uuid; due numeric; cid uuid;
begin
  if not public.is_dealer() then raise exception 'Only the Dealer can record customer receipts'; end if;
  select balance_due,customer_id into due,cid from public.order_financials where id=p_order for update; if due is null then raise exception 'Order not found'; end if; if p_amount>due then raise exception 'Payment exceeds outstanding balance. Record advances separately.'; end if;
  insert into customer_payments(order_id,customer_id,amount,method,payment_date,notes,idempotency_key,created_by) values(p_order,cid,p_amount,p_method,coalesce(p_date,current_date),p_notes,p_key,auth.uid()) returning id into pay; return pay;
end $$;
create or replace function public.record_supply(p_product uuid,p_quantity numeric,p_rate numeric,p_date date,p_notes text) returns uuid language plpgsql security definer set search_path=public as $$ declare sid uuid; begin if public.current_role() is null then raise exception 'Unauthenticated'; end if; insert into supplies(product_id,quantity_kg,purchase_rate,received_on,notes,entered_by) values(p_product,p_quantity,p_rate,coalesce(p_date,current_date),p_notes,auth.uid()) returning id into sid; update products set purchase_rate=p_rate where id=p_product; return sid; end $$;
create or replace function public.import_historical(p_hash text,p_source text,p_rows jsonb,p_report jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare run_id uuid; row jsonb; customer_id uuid; product_id uuid; order_id uuid; order_map jsonb:='{}'::jsonb;
begin
 if not public.is_dealer() then raise exception 'Only the Dealer can import historical records'; end if;
 if exists(select 1 from import_runs where file_hash=p_hash) then raise exception 'This workbook was already imported'; end if;
 insert into import_runs(file_hash,source_name,report,imported_by) values(p_hash,p_source,p_report,auth.uid()) returning id into run_id;
 for row in select * from jsonb_array_elements(p_rows->'orders') loop
  insert into customers(name) values(trim(row->>'customer')) on conflict(lower(name)) do update set name=excluded.name returning id into customer_id;
  insert into products(name,purchase_rate,selling_rate) values(trim(row->>'product'),0,coalesce((row->>'rate')::numeric,0)) on conflict(name) do update set selling_rate=greatest(products.selling_rate,excluded.selling_rate) returning id into product_id;
  insert into orders(legacy_order_id,order_date,customer_id,product_id,quantity_kg,selling_rate,purchase_rate_snapshot,discount,delivery_status,notes,created_by) values(row->>'legacyId',coalesce((row->>'date')::date,current_date),customer_id,product_id,(row->>'quantity')::numeric,(row->>'rate')::numeric,0,coalesce((row->>'discount')::numeric,0),'delivered',row->>'notes',auth.uid()) returning id into order_id;
  order_map:=order_map || jsonb_build_object(row->>'legacyId',order_id::text);
 end loop;
 for row in select * from jsonb_array_elements(p_rows->'payments') loop
  if order_map ? (row->>'legacyId') then insert into customer_payments(order_id,customer_id,payment_date,amount,method,notes,created_by) select (order_map->>(row->>'legacyId'))::uuid,customer_id,coalesce((row->>'date')::date,current_date),(row->>'amount')::numeric,coalesce((row->>'method')::public.money_method,'other'),row->>'notes',auth.uid() from orders where id=(order_map->>(row->>'legacyId'))::uuid; end if;
 end loop;
 return run_id;
end $$;
create or replace function public.audit_change() returns trigger language plpgsql security definer set search_path=public as $$ begin insert into audit_log(actor_id,action,entity_type,entity_id,old_data,new_data) values(auth.uid(),tg_op,tg_table,case when tg_op='DELETE' then old.id else new.id end,case when tg_op='INSERT' then null else to_jsonb(old) end,case when tg_op='DELETE' then null else to_jsonb(new) end); if tg_op='DELETE' then return old; end if; return new; end $$;
create trigger audit_orders after insert or update or delete on public.orders for each row execute function public.audit_change(); create trigger audit_supplies after insert or update or delete on public.supplies for each row execute function public.audit_change(); create trigger audit_customer_payments after insert or update or delete on public.customer_payments for each row execute function public.audit_change(); create trigger audit_supplier_payments after insert or update or delete on public.supplier_payments for each row execute function public.audit_change();

alter table public.profiles enable row level security; alter table public.customers enable row level security; alter table public.products enable row level security; alter table public.supplies enable row level security; alter table public.orders enable row level security; alter table public.customer_payments enable row level security; alter table public.supplier_payments enable row level security; alter table public.import_runs enable row level security; alter table public.audit_log enable row level security;
create policy "profile view own" on profiles for select using(id=auth.uid() or public.is_dealer()); create policy "dealer customers" on customers for all using(public.is_dealer()) with check(public.is_dealer()); create policy "business can view products" on products for select using(public.current_role() is not null); create policy "dealer product changes" on products for all using(public.is_dealer()) with check(public.is_dealer()); create policy "business can view supplies" on supplies for select using(public.current_role() is not null); create policy "supply insert" on supplies for insert with check(public.current_role() is not null and entered_by=auth.uid()); create policy "business can view orders" on orders for select using(public.current_role() is not null); create policy "business can view customer payments" on customer_payments for select using(public.current_role() is not null); create policy "business can view supplier payments" on supplier_payments for select using(public.current_role() is not null); create policy "dealer supplier payments" on supplier_payments for all using(public.is_dealer()) with check(public.is_dealer()); create policy "dealer imports" on import_runs for all using(public.is_dealer()) with check(public.is_dealer()); create policy "dealer audit" on audit_log for select using(public.is_dealer());
grant usage on schema public to authenticated; grant select on public.order_financials to authenticated; grant execute on function public.stock_for_product(uuid),public.create_order(uuid,uuid,numeric,numeric,numeric,date,text),public.change_delivery_status(uuid,public.delivery_state),public.record_customer_payment(uuid,numeric,public.money_method,date,text,uuid),public.record_supply(uuid,numeric,numeric,date,text),public.import_historical(text,text,jsonb,jsonb) to authenticated;
