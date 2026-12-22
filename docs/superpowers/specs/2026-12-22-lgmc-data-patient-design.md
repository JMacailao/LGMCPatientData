# LgmcDataPatient design

**Why:** replace loose patient paperwork with one searchable record per patient, and stop double records.
**Users:** approved staff only. Patients never log in.

## Behaviour
- Email/password login (Firebase). The first login becomes the admin. Others create an account
  and wait until an admin approves them on the Staff page. Admins can add other admins but cannot change themselves.
- Search by name, birth date, patient number or phone. New-patient form looks up similar names while typing;
  same name and birth date needs an explicit "create anyway".
- Files: PDF and pictures, 25 MB each, labelled ID / Scan / Lab result / Other. Preview, download, delete.
- Merge: compare two records, choose the one to keep. Files move; blanks are filled from the other record;
  the other record stays in the database marked as merged. There is no automatic undo.
- History records creation, edits, uploads, deletions and merges.

## Approaches
1. **Static pages + Firebase login token sent to Supabase (chosen).** No server. Row security decides access.
2. Own API server: more control, but something to host and patch.
3. Supabase login: simpler, but Firebase login was requested.

## Builder's calls
- Firebase tokens have no `role` claim, so requests run as Postgres `anon`. Policies check the token's issuer
  and user ID against `staff`, which avoids needing paid Cloud Functions.
- Staff are matched by user ID, not email: an email could be registered by someone else.
- All writes go through database functions, so checks and history cannot be skipped.
- Files are fetched with the login token; no shareable links are made.
- Google Drive copy is optional, limited to one named clinic account, and recorded in patient history before sending.
- Session ends when the tab closes or after 30 idle minutes, for shared computers.
