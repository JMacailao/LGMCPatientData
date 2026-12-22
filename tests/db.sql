-- Rule checks, run as the same "anon" role that Firebase logins get.
\set ON_ERROR_STOP on
begin;
insert into private.app_config values (true, 'demo') on conflict (only_row) do update set firebase_project_id='demo';
insert into public.staff (uid,email,full_name,active) values ('t1','t@x','Tester',true),('off','o@x','Former',false);
create function pg_temp.login(u text, proj text default 'demo') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub',u,'iss','https://securetoken.google.com/'||proj,'aud',proj)::text, true) $$;
create function pg_temp.ok(c boolean, t text) returns void language plpgsql as $$
  begin if c is not true then raise exception 'FAILED: %', t; end if; raise notice 'ok: %', t; end $$;
create function pg_temp.fails(q text, want text, t text) returns void language plpgsql as $$
  begin
    begin execute q; exception when others then
      if sqlstate = want then raise notice 'ok: %', t; return; end if;
      raise exception 'FAILED: % (got % %)', t, sqlstate, sqlerrm; end;
    raise exception 'FAILED: % (was allowed)', t; end $$;
set local role anon;
-- First login, approval and removal
select pg_temp.login('off');
select pg_temp.ok(public.enter_system('X')->>'status'='removed', 'removed person cannot become the first admin');
select pg_temp.login('late');
select pg_temp.ok(public.enter_system()->>'status'='need_name', 'name is asked for');
select pg_temp.ok(public.enter_system('Late')->>'status'='pending', 'stranger cannot take admin when staff already exist');
select pg_temp.fails($$select public.set_staff('late','approve')$$,'42501','pending person cannot approve themselves');
select pg_temp.fails($$select * from public.list_staff()$$,'42501','pending person cannot list staff');
select pg_temp.login('t1');
select pg_temp.ok(public.enter_system()->>'role'='admin', 'existing staff member becomes admin');
select public.set_staff('late','approve');
select pg_temp.fails($$select public.set_staff('t1','remove')$$,'22023','admin cannot remove themselves');
select pg_temp.fails($$select public.set_staff('off','make_admin')$$,'P0002','removed person cannot be made admin');
select pg_temp.login('late');
select pg_temp.ok(public.enter_system() @> '{"status":"active","role":"staff"}', 'approved person gets in as staff');
select pg_temp.fails($$select public.set_staff('t1','remove')$$,'42501','regular staff cannot manage staff');
select pg_temp.login('late','other-project');
select pg_temp.fails($$select public.enter_system('X')$$,'42501','login from another Firebase project refused');
select pg_temp.login('t1');
select public.set_staff('late','remove');
create temp table ids (k text primary key, id uuid);
insert into ids values ('a', public.create_patient('{"first_name":"Zenaida","last_name":"Peñalosa","birth_date":"1980-02-03","phone":"0917 555 1234"}'));
select pg_temp.ok((select count(*)=1 from public.search_patients('penalosa zen')), 'search ignores accents and word order');
select pg_temp.ok((select count(*)=1 from public.search_patients('Zenaida Penalossa')), 'search tolerates a misspelling');
select pg_temp.ok((select count(*)=1 from public.search_patients('09175551234')), 'search by phone');
select pg_temp.ok((select count(*)>=1 from public.search_patients('1980-02-03')), 'search by birth date');
select pg_temp.ok((select bool_or(exact) from public.find_similar('ZENAIDA','penalosa','1980-02-03')), 'exact match flagged');
select pg_temp.ok((select count(*)>0 and not bool_or(exact) from public.find_similar('Zenayda','Penalosa',null)), 'similar match shown, not exact');
select pg_temp.fails($$select public.create_patient('{"first_name":"zenaida","last_name":"Penalosa","birth_date":"1980-02-03"}')$$,'P0001','duplicate refused');
select pg_temp.fails($$select public.create_patient('{"first_name":"zenaida","last_name":"Penalosa"}')$$,'P0001','duplicate refused when birth date unknown');
insert into ids values ('b', public.create_patient('{"first_name":"Zenaida","last_name":"Penalosa","birth_date":"1980-02-03","address":"Purok 1"}', true));
select pg_temp.fails($$select public.create_patient('{"first_name":" ","last_name":"X"}')$$,'23514','blank name refused');
select pg_temp.fails($$select public.create_patient('{"first_name":"A","last_name":"X","birth_date":"2999-01-01"}')$$,'22023','future birth date refused');
select pg_temp.fails($$insert into public.patients(first_name,last_name) values('a','b')$$,'42501','direct table write refused');
select pg_temp.fails($$select * from public.staff$$,'42501','staff list not readable');
select pg_temp.fails(format('select public.add_file(%L,%L,%L,%L,5,%L)',(select id from ids where k='b'),'ghost.pdf','g.pdf','application/pdf','ID'),'P0002','file row needs a stored file');
insert into storage.objects(bucket_id,name) values('patient-files','t.pdf');
insert into ids select 'f', public.add_file(id,'t.pdf','id.pdf','application/pdf',5,'ID') from ids where k='b';
select pg_temp.fails(format('select public.delete_file(%L)',(select id from ids where k='f')),'55000','row kept while stored file exists');
select public.merge_patients((select id from ids where k='a'),(select id from ids where k='b'));
select pg_temp.ok((select patient_id=(select id from ids where k='a') from public.patient_files where storage_path='t.pdf'), 'merge moves files');
select pg_temp.ok((select address='Purok 1' and phone='0917 555 1234' from public.patients where id=(select id from ids where k='a')), 'merge fills blanks only');
select pg_temp.ok((select count(*)=1 and min(id::text)=(select id::text from ids where k='a') from public.search_patients('penalosa')), 'merged record leaves the list');
select pg_temp.ok((select s.id=(select id from ids where k='a') from public.patients b, lateral public.search_patients('LP-'||b.patient_no) s where b.id=(select id from ids where k='b')), 'old number finds kept record');
select pg_temp.fails(format('select public.merge_patients(%L,%L)',(select id from ids where k='b'),(select id from ids where k='a')),'P0002','cannot merge into a closed record');
select pg_temp.fails(format('select public.merge_patients(%L,%L)',(select id from ids where k='a'),(select id from ids where k='a')),'22023','cannot merge with itself');
select pg_temp.fails(format('select public.update_patient(%L,%L)',(select id from ids where k='b'),'{"first_name":"Q","last_name":"Q"}'),'P0002','closed record cannot be edited');
delete from storage.objects where name='t.pdf';
select public.delete_file((select id from ids where k='f'));
select pg_temp.ok((select array_agg(action order by at, patient_no) @> array['merged','deleted','uploaded','created'] from public.patient_history((select id from ids where k='a'))), 'history covers both records');
-- Everyone who must be kept out
select pg_temp.login(u, p) , pg_temp.ok((select count(*)=0 from public.patients), 'no patients visible to '||u||'/'||p)
  from (values ('stranger','demo'),('off','demo'),('late','demo'),('t1','other-project')) v(u,p);
select pg_temp.fails($$select public.create_patient('{"first_name":"A","last_name":"B"}')$$,'42501','outsider cannot create');
select pg_temp.fails($$select public.log_drive_copy(gen_random_uuid(),1,'x')$$,'42501','outsider cannot log a Drive copy');
select pg_temp.fails($$insert into storage.objects(bucket_id,name) values('patient-files','x')$$,'42501','outsider cannot upload');
select set_config('request.jwt.claims','',true);
select pg_temp.ok((select count(*)=0 from public.patients) and (select count(*)=0 from public.history), 'nothing visible without login');
rollback;
