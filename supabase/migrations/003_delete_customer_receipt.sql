create or replace function public.delete_customer_payment(p_payment uuid)
returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.is_dealer() then
    raise exception 'Only the Dealer can delete customer receipts';
  end if;

  delete from public.customer_payments where id=p_payment;
  if not found then raise exception 'Receipt not found'; end if;
end
$$;

grant execute on function public.delete_customer_payment(uuid) to authenticated;
