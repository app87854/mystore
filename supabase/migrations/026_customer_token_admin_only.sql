-- 026: حصر إدارة روابط كشف العميل بالمدير في الخادم (مطبّق على القاعدة الحية؛ صُححت الترويسة 2026-12-29)
-- قبل هذا: is_staff() تشمل البائع، فيقدر عبر API إنشاء/إلغاء رابط أي عميل
-- وقراءة صفوف الروابط وبصماتها. بعد هذا: المدير فقط، كما تعرض الواجهة أصلًا.
begin;

drop policy if exists "read" on public.customer_access_tokens;
create policy "read" on public.customer_access_tokens
  for select to authenticated using (public.is_admin());

create or replace function public.create_customer_token(p_customer_id uuid)
returns text
language plpgsql security definer set search_path to 'public' as $$
declare v_token text;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'المدير فقط'; end if;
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

create or replace function public.revoke_customer_token(p_customer_id uuid)
returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'المدير فقط'; end if;
  update public.customer_access_tokens
     set revoked_at = now()
   where customer_id = p_customer_id and revoked_at is null;
end $$;

revoke execute on function public.create_customer_token(uuid) from public, anon;
revoke execute on function public.revoke_customer_token(uuid) from public, anon;
grant  execute on function public.create_customer_token(uuid) to authenticated;
grant  execute on function public.revoke_customer_token(uuid) to authenticated;

commit;
