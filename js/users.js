import { S } from './state.js';
import { sb } from './db.js';
import { toast } from './ui.js';
import { $, esc } from './util.js';

/* ============ إدارة المستخدمين ============ */
export async function adminCall(body){
  const result = await sb.functions.invoke('user-admin', { body });
  if (!result.error) return result;
  let message = result.error.message || 'خطأ غير معروف';
  try {
    const ctx = result.error.context;
    if (ctx) {
      const res = typeof ctx.clone === 'function' ? ctx.clone() : ctx;
      if (typeof res.text === 'function') {
        const text = await res.text();
        if (text) {
          try {
            const detail = JSON.parse(text);
            if (detail?.error) message = detail.error;
            else if (detail?.message) message = detail.message;
          } catch (_) {
            if (/non-2xx/i.test(message)) message = text.slice(0, 200);
          }
        }
      }
    }
  } catch (_) {}
  const dict = {
    'Password should be at least 6 characters': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل',
    'Password is known to be weak and easy to guess': 'كلمة المرور ضعيفة أو مسرّبة، اختر كلمة أخرى',
    'User already registered': 'اسم المستخدم مستخدم بالفعل',
    'A user with this email address has already been registered': 'اسم المستخدم مستخدم بالفعل',
    'Unable to validate email address': 'اسم المستخدم يحتوي أحرفاً غير صحيحة'
  };
  for (const [en, ar] of Object.entries(dict)) if (message.includes(en)) { message = ar; break; }
  return { data: { error: message }, error: null };
}


export async function loadUsers(){
  if (!S.admin) return;
  const { data } = await adminCall({ action: 'list' });
  if (data?.error) return toast(data.error, false);
  S.U = data.users || [];
  $('#users').innerHTML = S.U.length ? S.U.map(u => `
    <div class="cust-card" style="cursor:default">
      <div class="top-row">
        <div style="flex:1;min-width:0">
          <div class="cname">${esc(u.name || u.username)}</div>
          <div class="meta">@${esc(u.username)} · ${u.role === 'admin' ? 'مدير' : 'بائع'}</div>
        </div>
        <button class="btn alt sm" data-edit-user="${u.id}">تعديل</button>
      </div>
    </div>`).join('')
    : '<div class="empty">لا يوجد مستخدمون.</div>';
}
export function setRole(role){
  $('#u-role').value = role;
  document.querySelectorAll('#u-role-tabs button').forEach(b => b.classList.toggle('on', b.dataset.role === role));
}
document.querySelectorAll('#u-role-tabs button').forEach(b => b.onclick = () => setRole(b.dataset.role));
export function resetUserForm(){
  S.editingUserId = null;
  $('#user-form-title').textContent = 'إضافة مستخدم';
  $('#btn-save-user').textContent = 'إضافة المستخدم';
  $('#btn-cancel-user').classList.add('hidden');
  $('#u-username').value = ''; $('#u-name').value = ''; setRole('seller'); $('#u-password').value = '';
}
$('#btn-save-user').onclick = async () => {
  const password = $('#u-password').value;
  const username = $('#u-username').value.trim();
  const name = $('#u-name').value.trim();
  const isNew = !S.editingUserId;

  if (!/^[\p{L}\p{N}_-]{2,40}$/u.test(username))
    return toast('اسم المستخدم: حرفان على الأقل، وبدون مسافات', false);
  if (!name)
    return toast('أدخل الاسم الظاهر', false);
  if (password && password.length < 6)
    return toast('كلمة المرور يجب أن تكون 6 أحرف على الأقل', false);
  if (isNew && !password)
    return toast('أدخل كلمة المرور', false);

  const body = { action: isNew ? 'create' : 'update', username,
    name, role: $('#u-role').value, password };
  if (!isNew) body.id = S.editingUserId;
  const b = $('#btn-save-user'); b.disabled = true;
  const { data } = await adminCall(body);
  b.disabled = false;
  if (data?.error) return toast(data.error, false);
  toast(isNew ? 'تمت إضافة المستخدم' : 'تم تعديل المستخدم');
  resetUserForm(); loadUsers();
};
$('#btn-cancel-user').onclick = resetUserForm;
