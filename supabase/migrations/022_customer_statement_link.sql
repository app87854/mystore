-- 022: رابط سري لكل عميل لعرض كشف حسابه (قراءة فقط).
-- مطبَّق على الإنتاج بتاريخ 2026-12-14، وأُضيف إلى المستودع لاحقًا للتوثيق.
-- القرارات المعتمدة: إخفاء الملغاة، كل الحركات، بلا انتهاء تلقائي، إظهار الملاحظات (عُدّل مساء 2026-12-14).
-- ملاحظة: اسم المحل والهاتف يوضعان في الصفحة نفسها لا في القاعدة.
begin;

-- 1) الجدول: يخزّن بصمة الرمز فقط، لا الرمز نفسه
create table public.customer_access_tokens (
  id           bigint generated always as identity primary key,
  customer_id  uuid not null references public.customers(id) on delete cascade,
  token_hash   text not null unique,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  revoked_at   timestamptz,
  last_used_at timestamptz
);
-- رابط فعّال واحد لكل عميل، يُفرض في القاعدة
create unique index customer_access_tokens_one_active
  on public.customer_access_tokens (customer_id) where revoked_at is null;

alter table public.customer_access_tokens enable row level security;
revoke all on public.customer_access_tokens from anon, authenticated;
grant select on public.customer_access_tokens to authenticated;
create policy "read" on public.customer_access_tokens
  for select to authenticated using (public.is_staff());
-- لا سياسة كتابة: الكتابة عبر الدوال فقط

-- 2) توليد رابط (موظف فقط): يلغي الفعّال السابق ويعيد الرمز الخام مرة واحدة
create or replace function public.create_customer_token(p_customer_id uuid)
returns text
language plpgsql security definer set search_path to 'public' as $$
declare v_token text;
begin
  if auth.uid() is null or not public.is_staff() then raise exception 'غير مصرّح'; end if;
  perform 1 from public.customers where id = p_customer_id for update;
  if not found then raise exception 'العميل غير موجود'; end if;

  update public.customer_access_tokens
     set revoked_at = now()
   where customer_id = p_customer_id and revoked_at is null;

  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  insert into public.customer_access_tokens (customer_id, token_hash)
  values (p_customer_id, encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return v_token;
end $$;

-- 3) إلغاء الرابط (موظف فقط)
create or replace function public.revoke_customer_token(p_customer_id uuid)
returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not public.is_staff() then raise exception 'غير مصرّح'; end if;
  update public.customer_access_tokens
     set revoked_at = now()
   where customer_id = p_customer_id and revoked_at is null;
end $$;

-- 4) كشف الحساب (الزائر يناديها): خطأ عام واحد عند أي رمز غير صالح
create or replace function public.get_customer_statement(p_token text)
returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  v_hash text; v_cust uuid; v_name text; v_moves jsonb; v_bal numeric;
begin
  if p_token is null or length(p_token) not between 20 and 100
     or p_token !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'رابط غير صالح';
  end if;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');

  select t.customer_id into v_cust
  from public.customer_access_tokens t
  where t.token_hash = v_hash and t.revoked_at is null;
  if not found then raise exception 'رابط غير صالح'; end if;

  update public.customer_access_tokens set last_used_at = now() where token_hash = v_hash;

  select name into v_name from public.customers where id = v_cust;

  with m as (
    select i.created_at as at, i.kind as type, i.total as amount, i.note as note,
           case i.kind when 'invoice' then i.paid end as paid,
           case i.kind when 'invoice' then i.total - i.paid else -i.total end as effect,
           1 as ord, i.id as sid
    from public.invoices i
    where i.customer_id = v_cust and i.voided_at is null
    union all
    select p.created_at, 'payment', p.amount, p.note, null, -p.amount, 2, p.id
    from public.payments p
    where p.customer_id = v_cust and p.voided_at is null
  ), r as (
    select *, sum(effect) over (order by at, ord, sid
                                rows between unbounded preceding and current row) as run
    from m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'date', at, 'type', type, 'amount', amount, 'note', note, 'paid', paid, 'effect', effect, 'balance', run
         ) order by at, ord, sid), '[]'::jsonb),
         coalesce(sum(effect), 0)
    into v_moves, v_bal
  from r;

  return jsonb_build_object('name', v_name, 'balance', v_bal, 'movements', v_moves);
end $$;

-- 5) الصلاحيات: دالة الكشف وحدها للزائر
revoke execute on function public.create_customer_token(uuid)   from public, anon;
revoke execute on function public.revoke_customer_token(uuid)   from public, anon;
revoke execute on function public.get_customer_statement(text)  from public;
grant  execute on function public.create_customer_token(uuid)   to authenticated;
grant  execute on function public.revoke_customer_token(uuid)   to authenticated;
grant  execute on function public.get_customer_statement(text)  to anon, authenticated;

commit;
