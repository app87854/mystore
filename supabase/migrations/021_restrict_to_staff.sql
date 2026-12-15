-- 021: لا يكفي التسجيل للوصول؛ يلزم دور معتمد (admin أو seller).
-- مطبَّق على الإنتاج بتاريخ 2026-12-13، وأُضيف إلى المستودع لاحقًا للتوثيق.
-- يُنفَّذ كاملًا داخل معاملة واحدة.
begin;

-- 1) دور جديد للمسجَّلين غير المعتمدين
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role = any (array['admin','seller','pending']));

-- 2) دالة الموظف المعتمد
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role in ('admin','seller'))
$$;

-- 3) المسجَّل الجديد يصبح pending (الأول فقط admin كما كان)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.profiles (id, username, name, role)
  values (new.id, split_part(new.email, '@', 1), split_part(new.email, '@', 1),
    case when exists (select 1 from public.profiles) then 'pending' else 'admin' end);
  return new;
end $$;

-- 4) سياسات القراءة
drop policy "read" on public.customers;
drop policy "read" on public.invoice_items;
drop policy "read" on public.invoices;
drop policy "read" on public.payments;
drop policy "read" on public.products;
drop policy "read" on public.profiles;
drop policy "read" on public.stock_movements;
create policy "read" on public.customers       for select to authenticated using (is_staff());
create policy "read" on public.invoice_items   for select to authenticated using (is_staff());
create policy "read" on public.invoices        for select to authenticated using (is_staff());
create policy "read" on public.payments        for select to authenticated using (is_staff());
create policy "read" on public.products        for select to authenticated using (is_staff());
create policy "read" on public.stock_movements for select to authenticated using (is_staff());
-- المستخدم يرى ملفه دائمًا (لتعرض الواجهة «بانتظار الاعتماد»)، والموظف يرى الجميع
create policy "read" on public.profiles       for select to authenticated
  using (id = auth.uid() or is_staff());

-- 5) إضافة عميل: موظف فقط
drop policy "add" on public.customers;
create policy "add" on public.customers for insert to authenticated
  with check (is_staff() and (credit_limit = 0 or is_admin()));

-- 6) حرس الدوال الأربع: يُحقَن سطر الفحص بعد أول "begin" في كل دالة
do $$
declare f text; def text;
begin
  foreach f in array array['add_payment','create_debt_invoice','void_invoice','void_payment'] loop
    select pg_get_functiondef(p.oid) into def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = f;
    def := regexp_replace(def, E'\\nbegin\\n',
      E'\nbegin\n  if not public.is_staff() then raise exception ''غير مصرّح''; end if;\n');
    if def not like '%is_staff()%' then raise exception 'تعذّر حقن الحرس في %', f; end if;
    execute def;
  end loop;
end $$;

commit;

-- بعد التطبيق: اختبر بحساب pending (يجب أن يرجع كل جدول 0 صف، وأي rpc يفشل).
-- ملاحظة: إن كانت دالة user-admin تنشئ البائعين، يجب أن تضبط role='seller' صراحةً
-- بعد الإنشاء، وإلا بقوا pending.
