// LgmcDataPatient settings. Paste your own values between the quotes, then save.
// These values are safe to publish. NEVER paste a Supabase "secret" or "service_role" key here.
export default {

  // SUPABASE: open your project, then choose Connect (or Project Settings > API Keys)
  supabaseUrl: 'https://ltnkvvrvsdxoumsqubwd.supabase.co',   // Project URL, like https://abcdefgh.supabase.co
  supabaseKey: 'sb_publishable_AUMF1FgFCvwGFq5pmT87mA_Qh-w6-FG',   // Publishable key, starts with sb_publishable_

  // FIREBASE: open your project, then Project settings > General > Your apps > Web app > Config
  firebase: {
    apiKey: 'AIzaSyCB_wHkW4YvEZ5FvYJf-fFEnSUi-Wiea-A',      // starts with AIza
    authDomain: 'lgmcpatientfiles.firebaseapp.com',  // like my-project.firebaseapp.com
    projectId: 'lgmcpatientfiles',   // like my-project
    appId: '1:19906184883:web:12a4b81b72b19bf71d92c6',       // like 1:1234567890:web:abc123
  },

  // GOOGLE DRIVE (optional): leave both empty to keep the option off. See the README.
  googleClientId: '',  // ends with .apps.googleusercontent.com
  driveEmail: '',      // the one Google account that may receive patient records

  // Staff are logged out after this many minutes without activity
  idleMinutes: 30,
};
