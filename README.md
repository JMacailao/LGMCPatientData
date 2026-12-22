# LgmcDataPatient

Patient records and files for approved staff. Plain HTML, Tailwind CSS and JavaScript.
Firebase handles login; Supabase holds the patient data and files.

## Connect your accounts (once)

1. **Firebase:** at console.firebase.google.com create a project. In **Authentication**, turn on **Email/Password**.
   In **Project settings**, add a **Web app** and copy its config.
   Leave user sign-up turned on (**Authentication > Settings > User actions**), or new staff cannot create accounts.
2. **Supabase:** create a new project, separate from any other system. In **SQL Editor**, run
   `supabase/1-create-tables.sql`.
3. **Link them:** in Supabase, **Authentication > Sign In / Providers > Third-Party Auth**, add **Firebase** with your Firebase project ID.
4. **Turn on admin approval:** run `supabase/2-admin-approval.sql` in SQL Editor. It must contain your Firebase project ID (already filled in).
5. **Website settings:** fill in `public/js/config.js` with the Supabase URL, the Supabase *publishable* key and the Firebase config.
   Never put a secret or `service_role` key there.
6. **Publish:** `npx firebase-tools login`, then `npx firebase-tools deploy --only hosting --project YOUR-FIREBASE-PROJECT-ID`.
   Or use **GitHub Pages**: Settings > Pages > Deploy from a branch > `main` and `/ (root)`. The `index.html` at the top
   of this repository opens the website in `public/`.
7. **Become the admin:** right after publishing, open the website, choose **Create an account** and use your own email.
   The first person in becomes the admin, so do this before you share the address. Check that **Staff** appears at the top.

New staff choose **Create an account** and wait. Admins approve, decline or remove people on the **Staff** page.

Try it with made-up patients first. Before real patients, check that backups are on: Supabase database backups
do not include the stored files.

## Google Drive option (off by default)

Adds **Save to Google Drive** on each patient and **Back up all to Google Drive** under the search box.
Records only go to the one Google account you name. Use a clinic account, not a personal one, turn on
2-step verification for it, and do not share the folder publicly.

1. In Supabase **SQL Editor**, run `supabase/3-google-drive.sql`.
2. At console.cloud.google.com choose your Firebase project, then turn on **Google Drive API** under **APIs & Services > Library**.
3. Open **Google Auth Platform**, fill in the app name and contact email, and publish the app (or add the clinic account as a test user).
4. Under **Clients**, create a **Web application** client. In **Authorized JavaScript origins** put your website address,
   like `https://my-project.web.app`.
5. Put the client ID in `googleClientId` and the clinic account's email in `driveEmail` in `public/js/config.js`, then publish the site again.

A backup runs only when someone presses the button and keeps the page open. Files deleted in LgmcDataPatient
stay in Google Drive until someone deletes them there. No restore from Google Drive is built in.

## Change the code

`npm install`, then `npm run build` after changing styles or libraries. The built files are committed, so `public/` can be published as it is.

`npm test` needs PostgreSQL 16, Playwright and the [PostgREST](https://github.com/PostgREST/postgrest/releases) program
at `~/.cache/lgmc-test/postgrest` (or set `POSTGREST`). It uses a temporary database and a local imitation of
Firebase login and Supabase file storage; it never touches your accounts.
