// Small helpers. h() only ever sets text, never HTML, so patient data cannot inject code.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ''));
  return el;
}

export const fullName = (p) =>
  `${p.last_name}, ${[p.first_name, p.middle_name, p.suffix].filter(Boolean).join(' ')}`;
export const patientNo = (n) => 'LP-' + String(n).padStart(6, '0');
export function birth(d) {
  if (!d) return 'Birth date not recorded';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}
export const when = (t) => new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
export const size = (b) => (b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB');

// Paper chart rooms colour-code the last digits of the chart number so a misfiled folder stands out.
const DIGIT = ['#c23b30', '#7a7f85', '#2a63b8', '#d06a12', '#7a4bb0', '#16323c', '#c59a00', '#8a5a34', '#c2438a', '#2c8048'];
export function tabs(n, big) {
  const box = big ? 'h-9 w-8 text-xl' : 'h-6 w-6 text-sm';
  return h('span', { class: 'flex shrink-0 overflow-hidden rounded-sm', 'aria-hidden': 'true' },
    String(n).padStart(2, '0').slice(-2).split('').map((d) =>
      h('span', { class: `${box} grid place-items-center font-bold text-white`, style: `background:${DIGIT[d]}` }, d)));
}

export function toast(text) {
  const t = h('div', { class: 'rounded-md bg-ink px-5 py-3 font-bold text-white shadow-lg' }, text);
  document.getElementById('toast').replaceChildren(t);
  setTimeout(() => t.remove(), 4500);
}

export function message(e) {
  const code = e?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return 'Email or password is incorrect.';
  if (/email-already-in-use/.test(code)) return 'This email already has an account. Log in instead.';
  if (/weak-password|password-does-not-meet/.test(code)) return 'Choose a longer, harder to guess password.';
  if (/operation-not-allowed|admin-restricted/.test(code)) return 'New accounts are turned off in Firebase. Contact the administrator.';
  if (/too-many-requests/.test(code)) return 'Too many tries. Wait a few minutes, then try again.';
  if (/user-disabled/.test(code)) return 'This login has been turned off. Contact the administrator.';
  if (code === 'P0002') return 'This record was changed or merged by someone else. Reload the page.';
  if (code === '42501' || code === 'PGRST301') return 'You no longer have access. Log in again or contact the administrator.';
  if (/network/.test(code) || /fetch/i.test(e?.message)) return 'No connection to the server. Check the internet, then try again.';
  return e?.message || 'Something went wrong. Try again.';
}

// Runs an action with the button disabled so a double click cannot repeat it.
export async function busy(btn, label, fn) {
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = old; }
}

export function dialog(title, body, cls = 'w-[min(32rem,94vw)]') {
  const d = h('dialog', { class: cls, 'aria-label': title }, body);
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}
export function confirmBox(title, text, action, fn) {
  const err = h('p', { class: 'bad mt-4', role: 'alert', hidden: true });
  const go = h('button', { class: 'btn btn-danger', type: 'button' }, action);
  const d = dialog(title, h('div', { class: 'p-6' },
    h('h2', { class: 'text-xl font-bold' }, title), h('p', { class: 'mt-2' }, text), err,
    h('div', { class: 'mt-6 flex justify-end gap-3' },
      h('button', { class: 'btn', type: 'button', autofocus: true, onclick: () => d.close() }, 'Cancel'), go)));
  go.addEventListener('click', () => busy(go, 'Working…', async () => {
    err.hidden = true;
    try { await fn(); d.close(); } catch (e) { err.textContent = message(e); err.hidden = false; }
  }));
}
