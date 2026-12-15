import { S } from './state.js';
import { load, subscribe } from './data.js';
import { sb } from './db.js';
import { closeImageModal } from './images.js';
import { pushUnlink } from './push.js';
import { TX } from './state.js';
import { closeDialog, goTo, toast } from './ui.js';
import { $ } from './util.js';

/* ============ الدخول ============ */
$('#btn-login').onclick = async () => {
  const username = $('#username').value.trim(), password = $('#pass').value;
  if (!username || !password) return toast('أدخل اسم المستخدم وكلمة المرور', false);
  const { data: email, error: lookupError } = await sb.rpc('login_email', { p_username: username });
  if (lookupError || !email) return toast('اسم المستخدم أو كلمة المرور غير صحيحة', false);
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) toast('اسم المستخدم أو كلمة المرور غير صحيحة', false);
};
['#username','#pass'].forEach(s => $(s).onkeydown = e => { if (e.key === 'Enter') $('#btn-login').click(); });
$('#btn-out').onclick = async () => {
  await pushUnlink();
  if (S.channel) { await sb.removeChannel(S.channel); S.channel = null; }
  await sb.auth.signOut();
};
sb.auth.onAuthStateChange((_e, session) => {
  $('#login').classList.toggle('hidden', !!session);
  $('#app').classList.toggle('hidden', !session);
  if (session) { if (!S.signedIn) goTo('stats'); S.signedIn = true; load(); subscribe(); }
  else {
    closeImageModal();
    closeDialog(null);
    S.signedIn = false; S.pushInit = false; $('#push-settings').classList.add('hidden'); S.C = []; S.I = []; S.Y = []; S.U = []; S.state = {}; S.admin = false; S.detailCustomerId = null;
    for (const k in TX) delete TX[k];
    ['#kpi','#recent-tx','#top-debtors','#customers','#users','#customer-tx','#profile-head','#cust-link'].forEach(s => { const e = $(s); if (e) e.innerHTML = ''; });
    if (S.channel) { sb.removeChannel(S.channel); S.channel = null; }
  }
});
