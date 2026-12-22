-- STEP 2. Approve your staff.
-- Run in Supabase > SQL Editor after 1-create-tables.sql. Replace the values in capitals.
insert into private.app_config (firebase_project_id) values ('YOUR-FIREBASE-PROJECT-ID')
on conflict (only_row) do update set firebase_project_id = excluded.firebase_project_id;

-- One line per staff member. The user ID is in Firebase > Authentication > Users > User UID.
insert into public.staff (uid, email, full_name) values
  ('FIREBASE-USER-UID', 'STAFF-EMAIL', 'STAFF FULL NAME')
on conflict (uid) do update set email = excluded.email, full_name = excluded.full_name, active = true;

-- To remove someone's access:
-- update public.staff set active = false where email = 'STAFF-EMAIL';
