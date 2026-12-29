-- 025: منع تكرار العمليات المالية ذريًا (مطبّق على القاعدة الحية؛ صُححت الترويسة 2026-12-29)
-- ملاحظة ترتيب: 023 مطبقة حيًا وغير موجودة في هذا المستودع، و024 محجوزة
-- لإصلاح إجمالي الدين المجهز وغير المطبق؛ لذلك يبدأ هذا الإصلاح من 025.
-- التوافق الانتقالي: المعامل الجديد p_request_id له قيمة افتراضية null،
-- فالواجهة القديمة تستمر بالعمل بعد تطبيق الترحيل، والحماية تبدأ مع الواجهة الجديدة.
begin;

alter table public.invoices  add column if not exists client_request_id uuid;
alter table public.payments  add column if not exists client_request_id uuid;
alter table public.customers add column if not exists client_request_id uuid;

create unique index if not exists invoices_client_request_id_key
  on public.invoices (client_request_id) where client_request_id is not null;
create unique index if not exists payments_client_request_id_key
  on public.payments (client_request_id) where client_request_id is not null;
create unique index if not exists customers_client_request_id_key
  on public.customers (client_request_id) where client_request_id is not null;

-- إسقاط التوقيعين القديمين حتى لا يبقى مسار بلا مفتاح عبر overload آخر
drop function if exists public.create_debt_invoice(uuid, numeric, text, text);
drop function if exists public.add_payment(uuid, numeric, text);

create function public.create_debt_invoice(
  p_customer uuid,
  p_amount numeric,
  p_note text,
  p_kind text default 'invoice',
  p_request_id uuid default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_limit numeric; v_debt numeric; v_id bigint; v_amt numeric;
  v_old record;
begin
  if auth.uid() is null or not public.is_staff() then raise exception 'غير مصرّح'; end if;
  if p_kind not in ('invoice', 'disbursement') then raise exception 'نوع غير صحيح'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000 then
    raise exception 'القيمة غير صحيحة';
  end if;
  v_amt := round(p_amount, 2);
  if v_amt <= 0 then raise exception 'القيمة غير صحيحة'; end if;

  select credit_limit into v_limit
  from public.customers where id = p_customer for update;
  if not found then raise exception 'العميل غير موجود'; end if;

  -- إعادة المحاولة بالمفتاح نفسه: أعد العملية السابقة ولا تنشئ ثانية
  if p_request_id is not null then
    select id, customer_id, total, kind into v_old
    from public.invoices where client_request_id = p_request_id;
    if found then
      if v_old.customer_id is distinct from p_customer
         or v_old.total is distinct from v_amt
         or v_old.kind is distinct from p_kind then
        raise exception 'مفتاح الطلب مستعمل لعملية مختلفة';
      end if;
      return v_old.id;
    end if;
  end if;

  if p_kind = 'invoice' then
    select debt into v_debt from public.customer_balances where id = p_customer;
    if v_limit > 0 and v_debt + v_amt > v_limit then
      raise exception 'يتجاوز حد الائتمان (الدين الحالي %، الحد %)', v_debt, v_limit;
    end if;
  end if;

  begin
    insert into public.invoices(customer_id, total, paid, note, kind, client_request_id)
    values (p_customer, v_amt, 0, nullif(trim(p_note), ''), p_kind, p_request_id)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.invoices where client_request_id = p_request_id;
    if v_id is null then raise; end if;
  end;
  return v_id;
end;
$$;

create function public.add_payment(
  p_customer uuid,
  p_amount numeric,
  p_note text,
  p_request_id uuid default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_id bigint; v_amt numeric; v_old record;
begin
  if auth.uid() is null or not public.is_staff() then raise exception 'غير مصرّح'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000 then
    raise exception 'مبلغ غير صحيح';
  end if;
  v_amt := round(p_amount, 2);
  if v_amt <= 0 then raise exception 'مبلغ غير صحيح'; end if;

  perform 1 from public.customers where id = p_customer for update;
  if not found then raise exception 'العميل غير موجود'; end if;

  if p_request_id is not null then
    select id, customer_id, amount into v_old
    from public.payments where client_request_id = p_request_id;
    if found then
      if v_old.customer_id is distinct from p_customer
         or v_old.amount is distinct from v_amt then
        raise exception 'مفتاح الطلب مستعمل لعملية مختلفة';
      end if;
      return v_old.id;
    end if;
  end if;

  begin
    insert into public.payments(customer_id, amount, note, client_request_id)
    values (p_customer, v_amt, nullif(trim(p_note), ''), p_request_id)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.payments where client_request_id = p_request_id;
    if v_id is null then raise; end if;
  end;
  return v_id;
end;
$$;

-- إضافة عميل عبر دالة ذرية بمفتاح طلب (بدل إدراج مباشر بلا قفل)
create or replace function public.add_customer(
  p_name text,
  p_credit_limit numeric default 0,
  p_request_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_name text; v_limit numeric;
begin
  if auth.uid() is null or not public.is_staff() then raise exception 'غير مصرّح'; end if;
  v_name := trim(coalesce(p_name, ''));
  if v_name = '' then raise exception 'أدخل اسم العميل'; end if;
  v_limit := round(coalesce(p_credit_limit, 0), 2);
  if v_limit < 0 or v_limit >= 10000000 then raise exception 'قيمة غير صحيحة'; end if;
  if v_limit > 0 and not public.is_admin() then
    raise exception 'تحديد حد الائتمان للمدير فقط';
  end if;

  if p_request_id is not null then
    select id into v_id from public.customers where client_request_id = p_request_id;
    if found then return v_id; end if;
  end if;

  begin
    insert into public.customers(name, credit_limit, client_request_id)
    values (v_name, v_limit, p_request_id)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.customers where client_request_id = p_request_id;
    if v_id is null then raise; end if;
  end;
  return v_id;
end;
$$;

revoke execute on function public.create_debt_invoice(uuid, numeric, text, text, uuid) from public, anon;
revoke execute on function public.add_payment(uuid, numeric, text, uuid) from public, anon;
revoke execute on function public.add_customer(text, numeric, uuid) from public, anon;
grant execute on function public.create_debt_invoice(uuid, numeric, text, text, uuid) to authenticated;
grant execute on function public.add_payment(uuid, numeric, text, uuid) to authenticated;
grant execute on function public.add_customer(text, numeric, uuid) to authenticated;

commit;
