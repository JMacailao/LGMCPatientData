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

const ICON = {
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.3M18 14.5c2.2.8 3.5 2.8 3.5 5.5',
  add: 'M12 5v14M5 12h14',
  shield: 'M12 3l7.5 3v5.5c0 4.5-3 8-7.5 9.5-4.5-1.5-7.5-5-7.5-9.500V6ZM8.8 12l2.2 2.2 4.2-4.4',
  cloud: 'M7 18.500a4.5 4.5 0 0 1-.500-9 6 6 0 0 1 11.5 1.5 3.8 3.8 0 0 1-.500 7.500M12 20v-7.500M9.5 15l2.5-2.5 2.5 2.5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20',
  grid: 'M4.5 4.500h6v6h-6ZM13.5 4.500h6v6h-6ZM4.5 13.500h6v6h-6ZM13.5 13.500h6v6h-6Z',
  list: 'M8.5 6.500h11M8.5 12h11M8.5 17.500h11M4.5 6.500h.01M4.5 12h.01M4.5 17.500h.01',
  menu: 'M4 7h16M4 12h16M4 17h16',
  file: 'M6 3.500h8l4.5 4.500v12.500H6ZM14 3.500V8h4.5',
  calendar: 'M4.5 6h15v14h-15ZM4.5 10.500h15M8.5 3.500V8M15.5 3.500V8',
  bell: 'M6 16.500V11a6 6 0 0 1 12 0v5.500l1.5 1.500h-15ZM10 20.500h4',
  out: 'M10 4.500H5v15h5M14.5 8l4 4-4 4M18.5 12H9.5',
};
export function icon(name, cls = 'size-4') {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  const set = (el, o) => Object.entries(o).forEach(([k, v]) => el.setAttribute(k, v));
  set(svg, { viewBox: '0 0 24 24', class: `${cls} shrink-0`, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  path.setAttribute('d', ICON[name]); svg.append(path);
  return svg;
}
export const avatar = (name, cls = 'size-9 text-xs') => h('span', { 'aria-hidden': 'true',
  class: `${cls} grid shrink-0 place-items-center rounded-full border border-line bg-desk font-medium text-soft` },
name.split(/[\s,]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''));

export function toast(text) {
  const t = h('div', { class: 'rounded-lg bg-ink px-4 py-2.5 font-medium text-white shadow-lg' }, text);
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
    h('h2', { class: 'text-base font-semibold' }, title), h('p', { class: 'mt-2' }, text), err,
    h('div', { class: 'mt-6 flex justify-end gap-3' },
      h('button', { class: 'btn', type: 'button', autofocus: true, onclick: () => d.close() }, 'Cancel'), go)));
  go.addEventListener('click', () => busy(go, 'Working…', async () => {
    err.hidden = true;
    try { await fn(); d.close(); } catch (e) { err.textContent = message(e); err.hidden = false; }
  }));
}
