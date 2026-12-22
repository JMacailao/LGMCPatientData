import * as api from './backend.js';
import { driveOn, driveEmail, loadGoogle, askGoogle, openDrive } from './drive.js';
import { h, fullName, patientNo, birth, when, size, tabs, toast, message, busy, dialog, confirmBox } from './ui.js';

const root = document.getElementById('app');
const CATEGORIES = ['ID', 'Scan', 'Lab result', 'Other'];
const PAGE = 50;
let shell = null;      // { list, main, search } while logged in
let query = '';
let limit = PAGE;
let view = 0;          // increases on each navigation so late answers are ignored
let dirty = false;     // unsaved typing in a form
let currentHash = location.hash;
let lastActive = Date.now();

const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
const debounce = (fn, ms = 300) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };
const failBox = (e, retry) => h('div', { class: 'bad', role: 'alert' }, message(e),
  retry && h('button', { class: 'btn ml-3', type: 'button', onclick: retry }, 'Try again'));

/* ---------- Login ---------- */

function frame(...kids) {
  shell = null;
  root.replaceChildren(h('main', { class: 'grid min-h-dvh place-items-center p-4' },
    h('div', { class: 'w-full max-w-md' },
      h('div', { class: 'flex h-9 w-52 items-center rounded-t-lg bg-brand px-5 font-bold text-white' }, 'LgmcDataPatient'),
      h('div', { class: 'rounded-b-lg rounded-tr-lg bg-white p-7 sm:p-9' }, kids))));
}

function showLogin() {
  const err = h('p', { class: 'bad mt-4', role: 'alert', hidden: true });
  const note = h('p', { class: 'mt-4', role: 'status', hidden: true });
  const email = h('input', { class: 'field', id: 'email', type: 'email', autocomplete: 'username', required: true });
  const pass = h('input', { class: 'field', id: 'pass', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn btn-main mt-6 w-full' }, 'Log in');
  const fail = (t) => { err.textContent = t; err.hidden = false; note.hidden = true; };
  frame(h('h1', { class: 'text-3xl font-bold' }, 'Staff login'),
    h('form', { class: 'mt-6', onsubmit: (ev) => {
      ev.preventDefault(); err.hidden = true;
      busy(btn, 'Logging in…', () => api.login(email.value.trim(), pass.value)).catch((e) => fail(message(e)));
    } },
      h('label', { class: 'label', for: 'email' }, 'Email'), email,
      h('label', { class: 'label mt-4', for: 'pass' }, 'Password'), pass, err, note, btn),
    h('button', { class: 'mt-5 min-h-11 font-bold text-brand underline', type: 'button', onclick: async () => {
      if (!email.value.trim()) { fail('Enter your email first, then choose this again.'); email.focus(); return; }
      try { await api.resetPassword(email.value.trim()); } catch (e) {
        if (!/user-not-found/.test(e.code)) return fail(message(e));
      }
      err.hidden = true; note.hidden = false;
      note.textContent = 'If that email has a login, a reset link is on its way.';
    } }, 'Forgot password'),
    h('div', { class: 'mt-3 border-t border-line pt-5' }, h('button', { class: 'btn w-full', type: 'button', onclick: showSignUp }, 'Create an account')));
  email.focus();
}

let newName = ''; // typed on the sign-up page, used once the new login is ready
function showSignUp() {
  const err = h('p', { class: 'bad mt-4', role: 'alert', hidden: true });
  const name = h('input', { class: 'field', id: 'name', autocomplete: 'name', maxlength: 100, required: true });
  const email = h('input', { class: 'field', id: 'email', type: 'email', autocomplete: 'username', required: true });
  const pass = h('input', { class: 'field', id: 'pass', type: 'password', autocomplete: 'new-password', minlength: 8, required: true, 'aria-describedby': 'passhint' });
  const btn = h('button', { class: 'btn btn-main mt-6 w-full' }, 'Create account');
  frame(h('h1', { class: 'text-3xl font-bold' }, 'Create a staff account'),
    h('p', { class: 'mt-2' }, 'An administrator approves each new account before it can open patient records.'),
    h('form', { class: 'mt-6', onsubmit: (ev) => {
      ev.preventDefault(); err.hidden = true;
      if (!name.value.trim()) { name.focus(); return; }
      newName = name.value.trim();
      busy(btn, 'Creating account…', () => api.signUp(email.value.trim(), pass.value))
        .catch((e) => { newName = ''; err.textContent = message(e); err.hidden = false; });
    } },
      h('label', { class: 'label', for: 'name' }, 'Full name'), name,
      h('label', { class: 'label mt-4', for: 'email' }, 'Email'), email,
      h('label', { class: 'label mt-4', for: 'pass' }, 'Password'), pass,
      h('p', { class: 'mt-1 text-sm text-soft', id: 'passhint' }, 'At least 8 characters.'), err, btn),
    h('button', { class: 'mt-5 min-h-11 font-bold text-brand underline', type: 'button', onclick: showLogin }, 'Back to login'));
  name.focus();
}

const logoutButton = () => h('button', { class: 'btn', type: 'button', onclick: api.logout }, 'Log out');

function showAskName(user) {
  const name = h('input', { class: 'field', id: 'name', autocomplete: 'name', maxlength: 100, required: true });
  frame(h('h1', { class: 'text-2xl font-bold' }, 'What is your name?'),
    h('p', { class: 'mt-3' }, 'It appears beside the records you add or change.'),
    h('form', { class: 'mt-5', onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) enter(user, name.value.trim()); } },
      h('label', { class: 'label', for: 'name' }, 'Full name'), name,
      h('div', { class: 'mt-6 flex gap-3' }, h('button', { class: 'btn btn-main' }, 'Continue'), logoutButton())));
  name.focus();
}

function showWaiting(user, me) {
  const note = h('p', { class: 'mt-4', role: 'status' });
  const check = h('button', { class: 'btn btn-main', type: 'button', onclick: () => busy(check, 'Checking…', async () => {
    try { await api.refreshLogin(user); await enter(user); } catch (e) { note.textContent = message(e); }
  }) }, 'Check again');
  const again = h('button', { class: 'min-h-11 font-bold text-brand underline', type: 'button', onclick: () => busy(again, 'Sending…', async () => {
    try { await api.sendConfirmation(user); note.textContent = 'Confirmation link sent.'; } catch (e) { note.textContent = message(e); }
  }) }, 'Send the link again');
  frame(h('h1', { class: 'text-2xl font-bold' }, 'Waiting for approval'),
    h('p', { class: 'mt-3 break-words' }, `${me.name}, an administrator needs to approve ${me.email} before you can open patient records.`),
    !me.email_verified && h('div', { class: 'notice mt-4' },
      h('p', {}, 'Confirm your email with the link we sent you, so the administrator knows it is yours.'), again),
    note, h('div', { class: 'mt-6 flex gap-3' }, check, logoutButton()));
}

const showRemoved = (me) => frame(h('h1', { class: 'text-2xl font-bold' }, 'No access'),
  h('p', { class: 'mt-3 break-words' }, `${me.email} does not have access to patient records. Contact an administrator if this is a mistake.`),
  h('div', { class: 'mt-6' }, logoutButton()));

/* ---------- Main layout ---------- */

function showShell(me) {
  const list = h('div', { class: 'min-h-0 grow overflow-y-auto', 'aria-live': 'polite' });
  const main = h('main', { class: 'min-w-0 grow p-4 sm:p-8 lg:h-full lg:overflow-y-auto', tabindex: '-1' });
  const search = h('input', { class: 'field', type: 'search', id: 'search', value: query,
    placeholder: 'Name, number or phone', autocomplete: 'off' });
  const later = debounce(() => { query = search.value.trim(); limit = PAGE; loadList(); });
  search.addEventListener('input', later);
  const side = h('aside', { class: 'flex w-full shrink-0 flex-col bg-white lg:h-full lg:w-96', 'aria-label': 'Patients' },
    h('div', { class: 'p-4' },
      h('label', { class: 'label', for: 'search' }, 'Find a patient'), search,
      h('p', { class: 'mt-1 text-sm text-soft' }, 'For a birth date, type it like 1990-05-31.'),
      h('a', { class: 'btn btn-main mt-3 w-full', href: '#/new' }, 'New patient'),
      driveOn && h('button', { class: 'btn mt-2 w-full', type: 'button', onclick: () => driveBox(null) }, 'Back up all to Google Drive') || ''),
    list);
  const staffLink = me.role === 'admin' && h('a', { class: 'shrink-0 py-2 font-bold underline', href: '#/staff' }, 'Staff');
  shell = { list, main, side, staffLink };
  root.replaceChildren(h('div', { class: 'flex min-h-dvh flex-col lg:h-dvh' },
    h('header', { class: 'flex items-center justify-between gap-4 bg-brand px-4 py-2 text-white' },
      h('a', { class: 'py-2 text-lg font-bold', href: '#/' }, 'LgmcDataPatient'),
      h('div', { class: 'flex min-w-0 items-center gap-4' }, staffLink, h('span', { class: 'truncate' }, me.name),
        h('button', { class: 'min-h-11 shrink-0 font-bold underline', type: 'button', onclick: api.logout }, 'Log out'))),
    h('div', { class: 'flex min-h-0 grow flex-col lg:flex-row' }, side, main)));
  loadList();
  if (staffLink) api.listStaff().then(countWaiting, () => {});
  route();
}

const patientRow = (p, extra) => [
  tabs(p.patient_no),
  h('span', { class: 'min-w-0 grow' },
    h('span', { class: 'block break-words font-bold' }, fullName(p)),
    h('span', { class: 'block text-sm text-soft' }, `${patientNo(p.patient_no)}, ${birth(p.birth_date)}`), extra)];

let listRun = 0;
async function loadList() {
  if (!shell) return;
  const { list } = shell, mine = ++listRun;
  try {
    const rows = await api.search(query, limit + 1, 0);
    if (mine !== listRun) return;
    const more = rows.length > limit && limit < 199;
    if (!rows.length) {
      list.replaceChildren(h('p', { class: 'px-4 py-6' }, query
        ? `No patient matches “${query}”. Check the spelling or add a new patient.`
        : 'No patients yet. Choose New patient to add the first one.'));
      return;
    }
    list.replaceChildren(h('ul', {}, rows.slice(0, limit).map((p) => h('li', {},
      h('a', { class: 'row flex items-start gap-3 border-t border-line px-4 py-3 hover:bg-desk aria-[current=page]:bg-desk',
        href: `#/p/${p.id}` }, patientRow(p), h('span', { class: 'shrink-0 text-sm text-soft' },
        `${p.file_count} ${p.file_count === 1 ? 'file' : 'files'}`))))),
    more && h('button', { class: 'btn m-4', type: 'button', onclick: () => { limit = Math.min(limit + PAGE, 199); loadList(); } }, 'Show more') || '',
    rows.length > limit && !more ? h('p', { class: 'p-4 text-sm' }, 'Showing the first 199. Search to narrow the list.') : '');
    markCurrent();
  } catch (e) { if (mine === listRun) list.replaceChildren(h('div', { class: 'p-4' }, failBox(e, loadList))); }
}
function markCurrent() {
  shell?.list.querySelectorAll('a.row').forEach((a) => {
    if (a.getAttribute('href') === location.hash) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

window.addEventListener('hashchange', () => {
  if (location.hash === currentHash) return;
  if (dirty && !window.confirm('Leave without saving what you typed?')) {
    history.replaceState(null, '', currentHash || '#/');
    return;
  }
  route();
});
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

async function route() {
  if (!shell) return;
  dirty = false;
  currentHash = location.hash;
  const mine = ++view;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const [, page, a, b] = location.hash.split('/');
  // Phones show either the list or one page, with a link back.
  shell.side.classList.toggle('max-lg:hidden', Boolean(page));
  shell.main.classList.toggle('max-lg:hidden', !page);
  markCurrent();
  const show = (...kids) => {
    if (mine !== view || !shell) return;
    shell.main.replaceChildren(h('div', { class: 'mx-auto max-w-4xl' },
      page && h('a', { class: 'mb-3 inline-block py-2 font-bold text-brand underline lg:hidden', href: '#/' }, 'Back to patients'), ...kids));
  };
  try {
    if (page === 'new') show(patientForm(null));
    else if (page === 'staff') show(await staffPage());
    else if (page === 'p' && a) { show(h('p', {}, 'Loading…')); show(await patientPage(a, () => mine === view)); }
    else if (page === 'edit' && a) { const p = await active(a); if (p) show(patientForm(p)); }
    else if (page === 'merge' && a) { show(h('p', {}, 'Loading…')); show(await mergePage(a, b)); }
    else show(h('div', { class: 'grid min-h-[50vh] place-items-center text-center' }, h('p', { class: 'text-lg text-soft' }, 'Choose a patient to see their files.')));
  } catch (e) { show(failBox(e, route)); }
  if (mine === view && page) { shell?.main.scrollTo(0, 0); if (matchMedia('(max-width: 1023px)').matches) scrollTo(0, 0); }
}

// Loads a patient, following a merged record to the one that was kept.
async function active(id) {
  const p = await api.getPatient(id);
  if (!p) throw new Error('This patient record does not exist.');
  if (p.merged_into) { toast('This record was merged. Showing the one that was kept.'); location.replace(`#/p/${p.merged_into}`); return null; }
  return p;
}

/* ---------- New and edit patient ---------- */

function patientForm(p) {
  const input = {};
  const field = (key, label, props = {}, cls = '') => {
    input[key] = h('input', { class: 'field', id: key, value: p?.[key] ?? '', autocomplete: 'off', maxlength: 100, ...props });
    return h('div', { class: cls }, h('label', { class: 'label', for: key }, label + (props.required ? '' : ' (optional)')), input[key]);
  };
  const now = new Date();
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const matches = h('div', { 'aria-live': 'polite' });
  const err = h('div', { role: 'alert' });
  const saveLabel = p ? 'Save changes' : 'Add patient';
  const save = h('button', { class: 'btn btn-main' }, saveLabel);
  const read = () => Object.fromEntries(Object.entries(input).map(([k, el]) => [k, el.value.trim()]));

  let checkRun = 0;
  async function check() {
    const v = read(), mine = ++checkRun;
    if ((v.first_name + v.last_name).length < 3) { matches.replaceChildren(); return; }
    try {
      const found = await api.findSimilar(v.first_name, v.last_name, v.birth_date, p?.id);
      if (mine !== checkRun) return;
      if (!found.length) {
        matches.replaceChildren(v.first_name && v.last_name ? h('p', { class: 'mt-5 text-soft' }, 'No existing patient has this name.') : '');
        return;
      }
      const exact = found.some((f) => f.exact);
      matches.replaceChildren(h('section', { class: 'notice mt-5' },
        h('h2', { class: 'text-lg font-bold' }, exact ? 'This patient may already have a record' : 'Similar names already recorded'),
        h('ul', { class: 'mt-2 divide-y divide-[#dcc98c]' }, found.map((f) => h('li', { class: 'flex flex-wrap items-center gap-3 py-3' },
          patientRow(f, f.exact && h('span', { class: 'block text-sm font-bold' }, 'Same name' + (f.birth_date && v.birth_date ? ' and birth date' : ''))),
          h('a', { class: 'btn', href: `#/p/${f.id}` }, 'Open this record'))))));
    } catch (e) {
      if (mine === checkRun) matches.replaceChildren(h('p', { class: 'bad mt-5' }, 'Could not check for existing names. ' + message(e)));
    }
  }
  const later = debounce(check);

  async function submit(allow) {
    const v = read();
    err.replaceChildren();
    try {
      const id = p ? (await api.updatePatient(p.id, v), p.id) : await api.createPatient(v, allow);
      dirty = false;
      toast(p ? 'Changes saved' : 'Patient added');
      loadList();
      go(`#/p/${id}`);
    } catch (e) {
      if (!/DUPLICATE_PATIENT/.test(e.message)) { err.replaceChildren(h('div', { class: 'mt-5' }, failBox(e))); return; }
      await check();
      const anyway = h('button', { class: 'btn mt-3', type: 'button', onclick: () => busy(anyway, 'Adding…', () => submit(true)) }, 'Add as a different person');
      err.replaceChildren(h('div', { class: 'bad mt-5' },
        h('p', {}, 'Not added. A patient with this name', v.birth_date ? ' and birth date' : '', ' already exists. Open the record above, or continue only if this is a different person.'), anyway));
    }
  }

  input.sex = h('select', { class: 'field', id: 'sex' },
    [['', 'Not recorded'], ['Female', 'Female'], ['Male', 'Male']].map(([v, t]) => h('option', { value: v, selected: (p?.sex ?? '') === v }, t)));
  const form = h('form', { class: 'rounded-lg bg-white p-5 sm:p-8',
    oninput: () => { dirty = true; err.replaceChildren(); },
    onsubmit: (e) => { e.preventDefault(); busy(save, 'Saving…', () => submit(false)); } },
    h('h1', { class: 'text-2xl font-bold' }, p ? `Edit ${fullName(p)}` : 'New patient'),
    h('div', { class: 'mt-5 grid gap-4 sm:grid-cols-2' },
      field('last_name', 'Last name', { required: true }), field('first_name', 'First name', { required: true }),
      field('middle_name', 'Middle name'), field('suffix', 'Suffix, such as Jr.', { maxlength: 20 }),
      field('birth_date', 'Birth date', { type: 'date', min: '1880-01-01', max: today }),
      h('div', {}, h('label', { class: 'label', for: 'sex' }, 'Sex (optional)'), input.sex),
      field('phone', 'Phone', { type: 'tel', maxlength: 40 }, 'sm:col-span-2'),
      field('address', 'Address', { maxlength: 500 }, 'sm:col-span-2')),
    matches, err,
    h('div', { class: 'mt-6 flex gap-3' }, save, h('a', { class: 'btn', href: p ? `#/p/${p.id}` : '#/' }, 'Cancel')));
  for (const k of ['first_name', 'last_name', 'birth_date']) input[k].addEventListener('input', later);
  return form;
}

/* ---------- Patient page ---------- */

async function patientPage(id, current) {
  const p = await active(id);
  if (!p) return '';
  const [files, similar, past] = await Promise.all([
    api.getFiles(id), api.findSimilar(p.first_name, p.last_name, p.birth_date, id), api.getHistory(id)]);
  const filesBox = h('div', {}), historyBox = h('div', {});
  const refresh = async () => {
    const [f, hist] = await Promise.all([api.getFiles(id), api.getHistory(id)]);
    if (!current()) return;
    drawFiles(f); drawHistory(hist); loadList();
  };
  const drawFiles = (list) => filesBox.replaceChildren(list.length
    ? h('ul', { class: 'mt-4' }, list.map((f) => fileRow(f, refresh)))
    : h('p', { class: 'mt-4 text-soft' }, 'No files yet. Add an ID, scan or picture above.'));
  const drawHistory = (list) => historyBox.replaceChildren(h('ul', { class: 'mt-3 space-y-2' }, list.map((x) =>
    h('li', {}, historyText(x), h('span', { class: 'block text-sm text-soft' }, `${x.staff_name}, ${when(x.at)}`)))));
  drawFiles(files); drawHistory(past);
  const exact = similar.filter((s) => s.exact);
  const detail = (label, v) => h('div', {}, h('dt', { class: 'text-sm text-soft' }, label), h('dd', { class: 'break-words' }, v || 'Not recorded'));

  return h('article', {},
    h('div', { class: 'inline-flex items-center gap-3 rounded-t-lg bg-white px-5 pt-3' },
      tabs(p.patient_no, true), h('span', { class: 'text-lg font-bold' }, patientNo(p.patient_no))),
    h('div', { class: 'rounded-b-lg rounded-tr-lg bg-white p-5 sm:p-8' },
      h('div', { class: 'flex flex-wrap items-start justify-between gap-4' },
        h('h1', { class: 'min-w-0 break-words text-3xl font-bold' }, fullName(p)),
        h('div', { class: 'flex flex-wrap gap-3' }, h('a', { class: 'btn', href: `#/edit/${id}` }, 'Edit'),
          h('a', { class: 'btn', href: `#/merge/${id}` }, 'Merge'),
          driveOn && h('button', { class: 'btn', type: 'button', onclick: () => driveBox(p, refresh) }, 'Save to Google Drive') || '')),
      h('dl', { class: 'mt-5 grid gap-4 sm:grid-cols-3' }, detail('Birth date', p.birth_date && birth(p.birth_date)),
        detail('Sex', p.sex), detail('Phone', p.phone), h('div', { class: 'sm:col-span-3' }, detail('Address', p.address))),
      exact.length > 0 && h('section', { class: 'notice mt-6' },
        h('h2', { class: 'font-bold' }, 'Possible double record'),
        exact.map((s) => h('div', { class: 'mt-3 flex flex-wrap items-center gap-3' }, patientRow(s),
          h('a', { class: 'btn', href: `#/merge/${id}/${s.id}` }, 'Compare and merge')))),
      h('section', { class: 'mt-8' }, h('h2', { class: 'text-xl font-bold' }, 'Files'), uploader(id, refresh), filesBox),
      h('details', { class: 'mt-8 border-t border-line pt-4' },
        h('summary', { class: 'cursor-pointer py-2 text-xl font-bold' }, 'History'), historyBox)));
}

function historyText(x) {
  const d = x.detail || {}, old = patientNo(x.patient_no);
  switch (x.action) {
    case 'created': return `Record ${old} created` + (d.despite_match ? ' as a different person with a matching name' : '');
    case 'edited': return `Edited ${Object.keys(d).map((k) => k.replace('_', ' ')).join(', ')}`;
    case 'uploaded': return `Uploaded ${d.file} (${d.category})`;
    case 'deleted': return `Deleted ${d.file} (${d.category})`;
    case 'merged': return `Merged ${patientNo(d.from_no)} into ${old}`;
    case 'copied to drive': return `Copied to Google Drive (${d.account}), ${d.files} ${d.files === 1 ? 'file' : 'files'}`;
    default: return x.action;
  }
}

function uploader(id, refresh) {
  const cat = h('select', { class: 'field sm:w-44', id: 'cat' }, CATEGORIES.map((c) => h('option', { value: c }, c)));
  const status = h('div', { class: 'mt-3', role: 'status' });
  const pick = h('input', { type: 'file', multiple: true, accept: api.ACCEPT, class: 'sr-only', id: 'pick', tabindex: '-1', 'aria-label': 'Files to upload' });
  const btn = h('button', { class: 'btn btn-main', type: 'button', onclick: () => pick.click() }, 'Choose files');
  let working = false;
  async function send(files) {
    if (working || !files.length) return;
    working = true; btn.disabled = true;
    const bad = [], category = cat.value;
    let ok = 0;
    for (const [i, f] of files.entries()) {
      status.replaceChildren(`Uploading ${i + 1} of ${files.length}: ${f.name}`);
      const problem = api.checkFile(f);
      if (problem) { bad.push(`${f.name} ${problem}.`); continue; }
      try { await api.upload(id, f, category); ok++; } catch (e) { bad.push(`${f.name} was not uploaded. ${message(e)}`); }
    }
    status.replaceChildren(bad.length ? h('ul', { class: 'bad' }, bad.map((b) => h('li', {}, b))) : '');
    if (ok) { toast(ok === 1 ? 'File uploaded' : `${ok} files uploaded`); await refresh().catch((e) => status.append(failBox(e))); }
    pick.value = ''; working = false; btn.disabled = false;
  }
  pick.addEventListener('change', () => send([...pick.files]));
  const box = h('div', { class: 'mt-3 rounded-md border-2 border-dashed border-line p-4 sm:p-5' },
    h('div', { class: 'flex flex-wrap items-end gap-3' },
      h('div', { class: 'w-full sm:w-auto' }, h('label', { class: 'label', for: 'cat' }, 'Type of file'), cat), btn, pick,
      h('p', { class: 'text-sm text-soft' }, 'Or drop files here. PDF or pictures, up to 25 MB each.')), status);
  box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('border-brand', 'bg-desk'); });
  const off = () => box.classList.remove('border-brand', 'bg-desk');
  box.addEventListener('dragleave', off);
  box.addEventListener('drop', (e) => { e.preventDefault(); off(); send([...e.dataTransfer.files]); });
  return box;
}
// A file dropped outside the box must not replace the page.
for (const t of ['dragover', 'drop']) window.addEventListener(t, (e) => e.preventDefault());

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function fileRow(f, refresh) {
  const attempt = (btn, label, fn) => busy(btn, label, fn).catch((e) => toast(message(e)));
  const view = h('button', { class: 'btn', type: 'button', 'aria-label': `Preview ${f.file_name}`,
    onclick: () => attempt(view, 'Opening…', () => preview(f)) }, 'Preview');
  const down = h('button', { class: 'btn', type: 'button', 'aria-label': `Download ${f.file_name}`,
    onclick: () => attempt(down, 'Getting…', async () => save(await api.fetchFile(f), f.file_name)) }, 'Download');
  return h('li', { class: 'flex flex-wrap items-center gap-3 border-t border-line py-3' },
    h('div', { class: 'min-w-52 grow basis-0' }, h('p', { class: 'break-all font-bold' }, f.file_name),
      h('p', { class: 'text-sm text-soft' }, `${f.category}, ${size(f.size_bytes)}, added by ${f.uploaded_by} on ${when(f.uploaded_at)}`)),
    h('div', { class: 'flex flex-wrap gap-2' }, view, down,
      h('button', { class: 'btn text-danger', type: 'button', 'aria-label': `Delete ${f.file_name}`, onclick: () =>
        confirmBox('Delete this file?', `${f.file_name} will be removed permanently. This cannot be undone.`, 'Delete file', async () => {
          await api.deleteFile(f); toast('File deleted'); await refresh();
        }) }, 'Delete')));
}

async function preview(f) {
  const blob = await api.fetchFile(f);
  const url = URL.createObjectURL(blob);
  const pdf = f.mime_type === 'application/pdf';
  const none = () => h('p', { class: 'p-10 text-center' }, 'This browser cannot show this file. Download it to open it.');
  const body = h('div', { class: 'grid min-h-0 grow place-items-center overflow-auto bg-desk' });
  if (pdf) body.append(navigator.pdfViewerEnabled === false ? none() : h('iframe', { src: url, title: f.file_name, class: 'h-full w-full' }));
  else {
    const img = h('img', { src: url, alt: f.file_name, class: 'max-h-full max-w-full object-contain' });
    img.addEventListener('error', () => body.replaceChildren(none()));
    body.append(img);
  }
  const d = dialog(f.file_name, h('div', { class: 'flex h-[92dvh] flex-col' },
    h('div', { class: 'flex flex-wrap items-center justify-between gap-3 p-3' },
      h('h2', { class: 'min-w-0 break-all font-bold' }, f.file_name),
      h('div', { class: 'flex gap-2' },
        h('button', { class: 'btn', type: 'button', onclick: () => save(blob, f.file_name) }, 'Download'),
        h('button', { class: 'btn btn-main', type: 'button', autofocus: true, onclick: () => d.close() }, 'Close'))), body),
  'w-[min(70rem,96vw)] max-w-none max-h-none');
  d.addEventListener('close', () => URL.revokeObjectURL(url));
}

/* ---------- Staff (admins only) ---------- */

function countWaiting(people) {
  const n = people.filter((s) => s.status === 'pending').length;
  if (shell?.staffLink) shell.staffLink.textContent = n ? `Staff (${n} waiting)` : 'Staff';
}

async function staffPage() {
  const box = h('div', { class: 'rounded-lg bg-white p-5 sm:p-8' });
  const draw = (people) => {
    countWaiting(people);
    const act = (s, action, label, cls = '') => {
      const b = h('button', { class: `btn ${cls}`, type: 'button', 'aria-label': `${label}: ${s.full_name}`, onclick: () => busy(b, 'Saving…', async () => {
        await api.setStaff(s.uid, action); draw(await api.listStaff()); toast('Staff access updated');
      }).catch((e) => toast(message(e))) }, label);
      return b;
    };
    const ask = (s, action, label, title, text) => h('button', { class: 'btn', type: 'button', 'aria-label': `${label}: ${s.full_name}`,
      onclick: () => confirmBox(title, text, label, async () => { await api.setStaff(s.uid, action); draw(await api.listStaff()); toast('Staff access updated'); }) }, label);
    const mine = api.currentUid();
    const group = (title, status, empty, buttons) => {
      const rows = people.filter((s) => s.status === status);
      if (!rows.length && !empty) return '';
      return h('section', { class: 'mt-7' }, h('h2', { class: 'text-xl font-bold' }, title),
        rows.length ? h('ul', { class: 'mt-3' }, rows.map((s) => h('li', { class: 'flex flex-wrap items-center gap-3 border-t border-line py-3' },
          h('div', { class: 'min-w-52 grow basis-0' },
            h('p', { class: 'break-words font-bold' }, s.full_name + (s.uid === mine ? ' (you)' : '')),
            h('p', { class: 'break-all text-soft' }, s.email),
            s.role === 'admin' && s.status === 'active' && h('p', { class: 'text-sm font-bold' }, 'Admin'),
            s.status === 'pending' && !s.email_verified && h('p', { class: 'mt-1 inline-block rounded bg-warn px-2 text-sm font-bold' }, 'Email not confirmed yet'),
            h('p', { class: 'text-sm text-soft' }, s.status === 'pending' ? `Asked on ${when(s.created_at)}`
              : s.decided_at && (s.decided_by === 'First login' ? `First login, ${when(s.decided_at)}` : `Changed by ${s.decided_by} on ${when(s.decided_at)}`))),
          s.uid !== mine && h('div', { class: 'flex flex-wrap gap-2' }, buttons(s))))) : h('p', { class: 'mt-2 text-soft' }, empty));
    };
    const remove = (s, label) => ask(s, 'remove', label, `${label}?`, `${s.full_name} (${s.email}) will not be able to open patient records. You can approve them again later.`);
    box.replaceChildren(h('h1', { class: 'text-2xl font-bold' }, 'Staff'),
      h('p', { class: 'mt-2' }, 'Approve only people you know. Approved staff can see every patient record.'),
      group('Waiting for approval', 'pending', 'No one is waiting.', (s) => [
        s.email_verified ? act(s, 'approve', 'Approve', 'btn-main')
          : ask(s, 'approve', 'Approve', 'Approve without a confirmed email?', `${s.email} has not been confirmed, so this could be someone else using that address. Check with ${s.full_name} in person first.`),
        remove(s, 'Decline')]),
      group('Can open patient records', 'active', 'No one yet.', (s) => [
        s.role === 'admin' ? act(s, 'make_staff', 'Make regular staff')
          : ask(s, 'make_admin', 'Make admin', `Make ${s.full_name} an admin?`, 'Admins can approve and remove staff, including other admins.'),
        remove(s, 'Remove access')]),
      group('No access', 'removed', '', (s) => act(s, 'approve', 'Give access')));
  };
  draw(await api.listStaff());
  return box;
}

/* ---------- Google Drive ---------- */

const detailsText = (p) => new Blob([[
  `Patient number: ${patientNo(p.patient_no)}`, `Last name: ${p.last_name}`, `First name: ${p.first_name}`,
  `Middle name: ${p.middle_name}`, `Suffix: ${p.suffix}`, `Birth date: ${p.birth_date || ''}`, `Sex: ${p.sex}`,
  `Phone: ${p.phone}`, `Address: ${p.address}`, `Saved: ${when(new Date())}`].join('\r\n')], { type: 'text/plain' });

function patientsCsv(list) {
  // A leading quote mark stops a spreadsheet from running typed text as a formula.
  const cell = (v) => `"${String(v ?? '').replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""')}"`;
  const cols = ['last_name', 'first_name', 'middle_name', 'suffix', 'birth_date', 'sex', 'phone', 'address'];
  const lines = [['patient_no', ...cols].map(cell), ...list.map((p) => [patientNo(p.patient_no), ...cols.map((c) => p[c])].map(cell))];
  return new Blob(['\ufeff' + lines.map((l) => l.join(',')).join('\r\n')], { type: 'text/csv' });
}

async function copyPatient(drive, p, say, stopped) {
  const files = await api.getFiles(p.id);
  await api.logDriveCopy(p.id, files.length, driveEmail); // recorded first, so no copy goes unrecorded
  const folder = await drive.folder('patient:' + p.id, `${patientNo(p.patient_no)} ${fullName(p)}`);
  await drive.put('details:' + p.id, 'Patient details.txt', folder, detailsText(p));
  for (const [i, f] of files.entries()) {
    if (stopped()) return;
    say(`${fullName(p)}: file ${i + 1} of ${files.length}`);
    const key = 'file:' + f.id, name = `${f.category} - ${f.file_name}`;
    if (drive.has(key)) await drive.keep(key, name, folder);
    else await drive.put(key, name, folder, await api.fetchFile(f));
  }
}

function driveBox(patient, after) {
  let stop = false;
  const err = h('p', { class: 'bad mt-4', role: 'alert', hidden: true });
  const status = h('p', { class: 'mt-4', role: 'status' });
  const start = h('button', { class: 'btn btn-main', type: 'button', disabled: true }, 'Continue with Google');
  const close = h('button', { class: 'btn', type: 'button', autofocus: true, onclick: () => d.close() }, 'Cancel');
  const title = patient ? 'Save to Google Drive' : 'Back up all to Google Drive';
  const fail = (e) => { err.textContent = message(e); err.hidden = false; status.textContent = ''; };
  const d = dialog(title, h('div', { class: 'p-6' },
    h('h2', { class: 'text-xl font-bold' }, title),
    h('p', { class: 'mt-2 break-words' }, patient ? `The details and files of ${fullName(patient)} will be copied to ${driveEmail}.`
      : `The details and files of every patient will be copied to ${driveEmail}. Keep this page open until it finishes.`),
    h('p', { class: 'mt-2 text-soft' }, 'Files already saved there are skipped. Deleting a file here does not delete its copy in Google Drive.'),
    err, status, h('div', { class: 'mt-6 flex flex-wrap justify-end gap-3' }, close, start)));
  d.addEventListener('close', () => { stop = true; });
  loadGoogle().then(() => { start.disabled = false; }, fail);

  start.addEventListener('click', async () => {
    err.hidden = true;
    const permission = askGoogle(); // before anything else, so the browser allows the window
    start.disabled = true;
    const say = (t) => { status.textContent = t; lastActive = Date.now(); };
    try {
      const token = await permission;
      if (stop) return;
      close.textContent = 'Stop';
      say('Checking Google Drive…');
      const drive = await openDrive(token);
      const list = patient ? [await api.getPatient(patient.id)] : await api.allPatients();
      const problems = [];
      if (!patient && !stop) await drive.putRoot('list', 'Patient list.csv', patientsCsv(list));
      for (const [i, p] of list.entries()) {
        if (stop) return;
        const lead = patient ? '' : `Patient ${i + 1} of ${list.length}. `;
        say(lead + fullName(p));
        try { await copyPatient(drive, p, (t) => say(lead + t), () => stop); } catch (e) {
          if (patient || /Google|connection/i.test(message(e))) throw e;
          problems.push(`${patientNo(p.patient_no)}: ${message(e)}`); // one bad record must not end the backup
        }
      }
      if (stop) return;
      if (problems.length) {
        fail(new Error(`${list.length - problems.length} of ${list.length} patients saved. Not finished: ${problems.slice(0, 5).join(' ')}`));
        start.disabled = false;
      } else {
        status.textContent = patient ? 'Saved to Google Drive.' : `Backup finished. ${list.length} ${list.length === 1 ? 'patient' : 'patients'} saved.`;
        start.remove();
      }
      close.textContent = 'Close';
    } catch (e) { if (!stop) { fail(e); start.disabled = false; close.textContent = 'Close'; } }
    finally { if (shell) after?.().catch(() => {}); }
  });
}

/* ---------- Merge ---------- */

async function mergePage(a, b) {
  const p = await active(a);
  if (!p) return '';
  if (!b) return mergePicker(p);
  const q = await active(b);
  if (!q) return '';
  if (a === b) throw new Error('Choose two different records to merge.');
  const [fa, fb] = await Promise.all([api.getFiles(a), api.getFiles(b)]);
  const recs = [{ p, n: fa.length }, { p: q, n: fb.length }];
  const rows = [['Birth date', (x) => x.birth_date && birth(x.birth_date)], ['Sex', (x) => x.sex], ['Phone', (x) => x.phone],
    ['Address', (x) => x.address]];
  const btn = h('button', { class: 'btn btn-main', disabled: true }, 'Merge records');
  const note = h('p', { class: 'mt-5' }, 'Choose the record to keep.');
  let keep = null;
  const card = ({ p: x, n }, other) => h('label', { class: 'block cursor-pointer rounded-lg border-2 border-line p-5 has-checked:border-brand has-checked:bg-desk' },
    h('span', { class: 'flex items-center gap-3' },
      h('input', { type: 'radio', name: 'keep', value: x.id, class: 'size-5 accent-brand', onchange: () => {
        keep = x; btn.disabled = false;
        note.textContent = `${patientNo(x.patient_no)} stays. Files from ${patientNo(other.p.patient_no)} (${other.n}) move to it, its empty details are filled in, and ${patientNo(other.p.patient_no)} is closed.`;
      } }), tabs(x.patient_no), h('span', { class: 'font-bold' }, `Keep ${patientNo(x.patient_no)}`)),
    h('span', { class: 'mt-3 block break-words text-xl font-bold' }, fullName(x)),
    rows.map(([label, get]) => h('span', { class: 'mt-2 block break-words' },
      h('span', { class: 'block text-sm text-soft' }, label),
      h('span', { class: get(p) !== get(q) && get(p) && get(q) ? 'bg-warn px-1 font-bold' : '' }, get(x) || 'Not recorded'))),
    h('span', { class: 'mt-3 block font-bold' }, `${n} ${n === 1 ? 'file' : 'files'}`));
  return h('form', { class: 'rounded-lg bg-white p-5 sm:p-8', onsubmit: (e) => {
    e.preventDefault();
    const gone = keep === p ? q : p;
    confirmBox('Merge these records?', `${patientNo(gone.patient_no)} (${fullName(gone)}) will be closed and its files moved to ${patientNo(keep.patient_no)} (${fullName(keep)}). There is no undo button for this.`,
      'Merge records', async () => { await api.merge(keep.id, gone.id); toast('Records merged'); loadList(); go(`#/p/${keep.id}`); });
  } },
    h('h1', { class: 'text-2xl font-bold' }, 'Compare and merge'),
    h('p', { class: 'mt-2' }, 'Merge only if both records are the same person. Details that differ are highlighted.'),
    h('fieldset', { class: 'mt-5 grid gap-4 sm:grid-cols-2' }, h('legend', { class: 'sr-only' }, 'Record to keep'), card(recs[0], recs[1]), card(recs[1], recs[0])),
    note, h('div', { class: 'mt-5 flex gap-3' }, btn, h('a', { class: 'btn', href: `#/p/${a}` }, 'Cancel')));
}

async function mergePicker(p) {
  const out = h('ul', { class: 'mt-3', 'aria-live': 'polite' });
  const draw = (rows, empty) => out.replaceChildren(...(rows.length ? rows.map((r) =>
    h('li', { class: 'flex flex-wrap items-center gap-3 border-t border-line py-3' }, patientRow(r),
      h('a', { class: 'btn', href: `#/merge/${p.id}/${r.id}` }, 'Compare'))) : [h('li', { class: 'py-3 text-soft' }, empty)]));
  const similar = await api.findSimilar(p.first_name, p.last_name, p.birth_date, p.id);
  const start = () => draw(similar, 'No similar names found. Search for the other record.');
  const box = h('input', { class: 'field', type: 'search', id: 'other', autocomplete: 'off' });
  let n = 0;
  box.addEventListener('input', debounce(async () => {
    const mine = ++n, q = box.value.trim();
    if (!q) return start();
    try { const r = await api.search(q, 20, 0); if (mine === n) draw(r.filter((x) => x.id !== p.id), 'No other patient matches.'); }
    catch (e) { if (mine === n) out.replaceChildren(h('li', {}, failBox(e))); }
  }));
  start();
  return h('section', { class: 'rounded-lg bg-white p-5 sm:p-8' },
    h('h1', { class: 'text-2xl font-bold' }, `Merge ${fullName(p)}`),
    h('p', { class: 'mt-2' }, `Find the other record that belongs to the same person as ${patientNo(p.patient_no)}.`),
    h('label', { class: 'label mt-5', for: 'other' }, 'Name, number or phone'), box, out,
    h('a', { class: 'btn mt-4', href: `#/p/${p.id}` }, 'Cancel'));
}

/* ---------- Start ---------- */

let session = 0;
async function enter(user, name) {
  const mine = ++session;
  try {
    const typed = name || newName;
    const me = await api.enterSystem(typed);
    if (mine !== session) return;
    newName = '';
    if (me.status === 'active') {
      showShell(me);
      if (typed && me.role === 'admin') toast('You are the administrator');
    } else if (me.status === 'need_name') showAskName(user);
    else if (me.status === 'pending') showWaiting(user, me);
    else showRemoved(me);
  } catch (e) { if (mine === session) frame(failBox(e, () => enter(user, name)), h('button', { class: 'btn mt-4', type: 'button', onclick: api.logout }, 'Log out')); }
}

if (window.top !== window.self) {
  root.textContent = 'Open LgmcDataPatient in its own browser tab.'; // not inside another website
} else if (!api.configured) {
  frame(h('h1', { class: 'text-2xl font-bold' }, 'Not connected yet'),
    h('p', { class: 'mt-3' }, 'Add your Supabase and Firebase details to js/config.js. The README lists each step.'));
} else {
  for (const t of ['pointerdown', 'keydown', 'scroll']) window.addEventListener(t, () => { lastActive = Date.now(); }, { capture: true, passive: true });
  setInterval(() => { if (shell && Date.now() - lastActive > api.idleMinutes * 60000) { dirty = false; api.logout(); } }, 15000);
  api.onUser((user) => {
    if (user) { enter(user); return; }
    // Clear everything so the next person on this computer sees no patient data.
    session++; view++; listRun++; dirty = false; query = ''; limit = PAGE;
    document.querySelectorAll('dialog').forEach((d) => d.close());
    history.replaceState(null, '', '#/');
    document.getElementById('toast').replaceChildren();
    showLogin();
  });
}
