// Optional copy of patient records to one Google Drive account.
// Uses the "drive.file" permission: this website can only see files it made itself.
import config from './config.js';

export const driveEmail = (config.driveEmail || '').trim().toLowerCase();
export const driveOn = Boolean(config.googleClientId && driveEmail);
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let loading;
export function loadGoogle() {
  loading ??= new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = done;
    s.onerror = () => { loading = null; s.remove(); fail(new Error('Could not reach Google. Check the internet, then try again.')); };
    document.head.append(s);
  });
  return loading;
}

// Must be called directly from a click, or the browser blocks Google's window.
export function askGoogle() {
  return new Promise((done, fail) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: config.googleClientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      login_hint: driveEmail,
      callback: (r) => (r.access_token ? done(r.access_token) : fail(new Error('Google Drive permission was not given.'))),
      error_callback: (e) => fail(new Error(e.type === 'popup_failed_to_open'
        ? 'The browser blocked the Google window. Allow pop-ups for this site, then try again.'
        : 'The Google window was closed before finishing.')),
    }).requestAccessToken();
  });
}

async function call(token, url, options = {}) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { ...options, headers: { ...options.headers, authorization: `Bearer ${token}` } });
    if (r.ok) return r;
    const reason = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason || '';
    if ((r.status === 429 || r.status >= 500 || /rateLimit/i.test(reason)) && attempt < 4) { await wait(1000 * 2 ** attempt); continue; }
    if (r.status === 401) throw new Error('Google permission has expired. Start again; files already saved are skipped.');
    if (reason === 'storageQuotaExceeded') throw new Error('Google Drive is full. Free up space, then start again.');
    throw new Error(`Google Drive refused the request (${r.status}${reason ? ', ' + reason : ''}).`);
  }
}
const send = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// Opens the backup: checks the account and lists what this website saved before.
export async function openDrive(token) {
  const { user } = await (await call(token, `${API}/about?fields=user(emailAddress)`)).json();
  if (user.emailAddress.toLowerCase() !== driveEmail) {
    throw new Error(`Nothing was saved. You chose ${user.emailAddress}, but records can only go to ${driveEmail}.`);
  }
  const saved = new Map(); // our own key -> Drive file
  let page = '';
  do {
    const q = new URLSearchParams({ q: 'trashed = false', pageSize: '1000', fields: 'nextPageToken,files(id,name,parents,appProperties)' });
    if (page) q.set('pageToken', page);
    const r = await (await call(token, `${API}/files?${q}`)).json();
    for (const f of r.files) if (f.appProperties?.lgmc) saved.set(f.appProperties.lgmc, f);
    page = r.nextPageToken;
  } while (page);

  // Keeps an already saved item's name and folder up to date (names change; merges move files).
  async function tidy(f, name, parent) {
    const move = parent && !f.parents?.includes(parent);
    if (f.name === name && !move) return;
    const q = move ? `?addParents=${parent}&removeParents=${(f.parents || []).join(',')}` : '';
    await call(token, `${API}/files/${f.id}${q}`, send('PATCH', { name }));
    f.name = name; if (move) f.parents = [parent];
  }
  async function folder(key, name, parent) {
    const old = saved.get(key);
    if (old) { await tidy(old, name, parent); return old.id; }
    const made = await (await call(token, `${API}/files?fields=id`, send('POST',
      { name, mimeType: FOLDER, appProperties: { lgmc: key }, ...(parent && { parents: [parent] }) }))).json();
    saved.set(key, { id: made.id, name, parents: parent ? [parent] : [] });
    return made.id;
  }
  async function put(key, name, parent, blob) {
    const old = saved.get(key);
    if (old) await tidy(old, name, parent);
    const start = await call(token, `${UPLOAD}${old ? '/' + old.id : ''}?uploadType=resumable&fields=id`,
      send(old ? 'PATCH' : 'POST', old ? { name } : { name, parents: [parent], appProperties: { lgmc: key } }));
    const done = await (await call(token, start.headers.get('location'), { method: 'PUT', body: blob })).json();
    saved.set(key, { id: done.id, name, parents: [parent] });
  }
  const root = await folder('root', 'LgmcDataPatient');
  return {
    has: (key) => saved.has(key),
    keep: (key, name, parent) => tidy(saved.get(key), name, parent),
    folder: (key, name) => folder(key, name, root),
    put,
    putRoot: (key, name, blob) => put(key, name, root, blob),
  };
}
