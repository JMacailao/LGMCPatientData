// Everything that talks to Firebase (login) or Supabase (data and files).
import * as sdk from '../vendor/sdk.js';
import config from './config.js';

export const configured = Boolean(config.supabaseUrl && config.supabaseKey && config.firebase.apiKey);
export const idleMinutes = config.idleMinutes;
const BUCKET = 'patient-files';
export const MAX_BYTES = 25 * 1024 * 1024;
const TYPES = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
};
export const ACCEPT = Object.keys(TYPES).map((e) => '.' + e).join(',') + ',image/*';

let auth, db;
if (configured) {
  auth = sdk.getAuth(sdk.initializeApp(config.firebase));
  db = sdk.createClient(config.supabaseUrl, config.supabaseKey, {
    accessToken: async () => (await auth.currentUser?.getIdToken()) ?? null,
  });
}

async function run(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
const rpc = (name, args) => run(db.rpc(name, args));

export const onUser = (fn) => sdk.onAuthStateChanged(auth, fn);
export async function login(email, password) {
  await sdk.setPersistence(auth, sdk.browserSessionPersistence);
  await sdk.signInWithEmailAndPassword(auth, email, password);
}
export const currentUid = () => auth.currentUser?.uid;
export const logout = () => sdk.signOut(auth);
export const resetPassword = (email) => sdk.sendPasswordResetEmail(auth, email);

export async function signUp(email, password) {
  await sdk.setPersistence(auth, sdk.browserSessionPersistence);
  const { user } = await sdk.createUserWithEmailAndPassword(auth, email, password);
  await sdk.sendEmailVerification(user).catch(() => {}); // can be sent again from the waiting page
}
export const sendConfirmation = (user) => sdk.sendEmailVerification(user);
export const refreshLogin = (user) => user.getIdToken(true); // picks up a newly confirmed email
export const enterSystem = (name) => rpc('enter_system', { p_name: name || '' });
export const listStaff = () => rpc('list_staff');
export const setStaff = (uid, action) => rpc('set_staff', { p_uid: uid, p_action: action });

export const search = (q, lim, off) => rpc('search_patients', { q, lim, off });
export const findSimilar = (first, last, birth, exclude) =>
  rpc('find_similar', { p_first: first, p_last: last, p_birth: birth || null, p_exclude: exclude || null });
export const getPatient = (id) => run(db.from('patients').select('*').eq('id', id).maybeSingle());
export const getFiles = (id) =>
  run(db.from('patient_files').select('*').eq('patient_id', id).order('uploaded_at', { ascending: false }));
export const getHistory = (id) => rpc('patient_history', { p_id: id });
export const createPatient = (p, allow) => rpc('create_patient', { p, allow_duplicate: allow });
export const updatePatient = (id, p) => rpc('update_patient', { p_id: id, p });
export const merge = (keep, remove) => rpc('merge_patients', { p_keep: keep, p_remove: remove });

const count = async (query) => {
  const { count: n, error } = await query;
  if (error) throw error;
  return n;
};
export async function overview() {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const head = { count: 'exact', head: true };
  const [patients, files, newPatients, newFiles, recent] = await Promise.all([
    count(db.from('patients').select('id', head).is('merged_into', null)),
    count(db.from('patient_files').select('id', head)),
    count(db.from('patients').select('id', head).is('merged_into', null).gte('created_at', since)),
    count(db.from('patient_files').select('id', head).gte('uploaded_at', since)),
    run(db.from('history').select('at,staff_name,action,detail,patient_id,patients(patient_no,first_name,middle_name,last_name,suffix)')
      .order('id', { ascending: false }).limit(6)),
  ]);
  return { patients, files, newPatients, newFiles, recent };
}

export const logDriveCopy = (id, files, account) =>
  rpc('log_drive_copy', { p_id: id, p_files: files, p_account: account });
export async function allPatients() {
  const all = [];
  for (;;) {
    const rows = await run(db.from('patients').select('*').is('merged_into', null).order('patient_no').range(all.length, all.length + 499));
    all.push(...rows);
    if (rows.length < 500) return all;
  }
}

export function checkFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!TYPES[ext]) return 'is not a PDF or picture';
  if (!file.size) return 'is empty';
  if (file.size > MAX_BYTES) return 'is larger than 25 MB';
  return '';
}
export async function upload(patientId, file, category) {
  const ext = file.name.split('.').pop().toLowerCase();
  const path = `${crypto.randomUUID()}.${ext}`;
  const type = TYPES[ext];
  await run(db.storage.from(BUCKET).upload(path, file.slice(0, file.size, type), { contentType: type }));
  try {
    await rpc('add_file', { p_patient: patientId, p_path: path, p_name: file.name.slice(-255),
      p_mime: type, p_size: file.size, p_category: category });
  } catch (e) {
    await db.storage.from(BUCKET).remove([path]); // do not leave an unlisted file behind
    throw e;
  }
}
export async function fetchFile(f) {
  const blob = await run(db.storage.from(BUCKET).download(f.storage_path));
  return new Blob([blob], { type: f.mime_type });
}
export async function deleteFile(f) {
  await run(db.storage.from(BUCKET).remove([f.storage_path]));
  await rpc('delete_file', { p_id: f.id });
}
