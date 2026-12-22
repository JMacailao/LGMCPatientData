# LgmcDataPatient

Patient records and files for approved staff. Plain HTML, Tailwind CSS and JavaScript.
Firebase handles login; Supabase holds the patient data and files.

## Connect your accounts (once)

1. **Firebase:** at console.firebase.google.com create a project. In **Authentication**, turn on **Email/Password**,
   then add each staff member under **Users**. In **Project settings**, add a **Web app** and copy its config.
   Under **Authentication > Settings > User actions**, turn off user sign-up.
2. **Supabase:** create a new project, separate from any other system. In **SQL Editor**, run
   `supabase/migrations/20261222000000_init.sql`.
3. **Link them:** in Supabase, **Authentication > Sign In / Providers > Third-Party Auth**, add **Firebase** with your Firebase project ID.
4. **Approve staff:** put your project ID and each person's Firebase *User UID* in `supabase/add-staff.sql`, then run it in SQL Editor.
   Do not commit your edited copy.
5. **Website settings:** fill in `public/js/config.js` with the Supabase URL, the Supabase *publishable* key and the Firebase config.
   Never put a secret or `service_role` key there.
6. **Publish:** `npx firebase-tools login`, then `npx firebase-tools deploy --only hosting --project YOUR-FIREBASE-PROJECT-ID`.

Try it with made-up patients first. Before real patients, check that backups are on: Supabase database backups
do not include the stored files.

To remove someone's access, use the last lines of `supabase/add-staff.sql`.

## Change the code

`npm install`, then `npm run build` after changing styles or libraries. The built files are committed, so `public/` can be published as it is.

`npm test` needs PostgreSQL 16, Playwright and the [PostgREST](https://github.com/PostgREST/postgrest/releases) program
at `~/.cache/lgmc-test/postgrest` (or set `POSTGREST`). It uses a temporary database and a local imitation of
Firebase login and Supabase file storage; it never touches your accounts.
