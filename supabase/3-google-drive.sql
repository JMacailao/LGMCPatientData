-- STEP 3, only if you want the Google Drive option. Run in Supabase > SQL Editor after 1-create-tables.sql.
-- Lets the patient's history show who copied the record to Google Drive.
create or replace function public.log_drive_copy(p_id uuid, p_files int, p_account text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  if not exists (select 1 from public.patients where id = p_id and merged_into is null)
    then raise exception 'Patient record is no longer active' using errcode = 'P0002'; end if;
  perform private.log(p_id, 'copied to drive', jsonb_build_object('files', p_files, 'account', left(p_account, 200)));
end $$;
revoke execute on function public.log_drive_copy(uuid, int, text) from public;
grant execute on function public.log_drive_copy(uuid, int, text) to anon, authenticated;
notify pgrst, 'reload schema';
