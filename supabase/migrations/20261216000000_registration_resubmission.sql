-- Registration follow-up:
--  * Every review action is logged with a comment (registration_events). Returning an
--    endorsement or rejecting a registration requires a written reason.
--  * The adviser or the Coordinator can return the endorsement asking for a new one.
--  * The group checks its registration at /register/status with the authorized member's
--    email and the group password it set, reads the comments, and re-uploads the
--    endorsement when it was returned.

create table public.registration_events (
  id              uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.group_registrations (id) on delete cascade,
  author_id       uuid references public.users (id) on delete set null,
  author_name     text not null default '' check (length(author_name) <= 160),
  author_role     text not null check (author_role in ('group', 'adviser', 'coordinator')),
  action          text not null check (action in ('submitted', 'comment', 'verified', 'returned', 'resubmitted', 'rejected', 'reopened', 'scheduled')),
  message         text not null default '' check (length(message) <= 1000),
  created_at      timestamptz not null default now()
);
create index registration_events_registration_idx on public.registration_events (registration_id, created_at);
create index registration_events_author_idx on public.registration_events (author_id);
alter table public.registration_events enable row level security;
create policy registration_events_read on public.registration_events for select to authenticated using (
  public.is_admin() or exists (select 1 from public.group_registrations r
                                where r.id = registration_events.registration_id and r.adviser_id = (select auth.uid())));
revoke insert, update, delete, truncate on public.registration_events from anon, authenticated;

-- Existing registrations start their history with the submission.
insert into public.registration_events (registration_id, author_role, action, created_at)
select id, 'group', 'submitted', created_at from public.group_registrations;

create or replace function private.log_registration(p_reg uuid, p_role text, p_action text, p_message text)
returns void language sql security definer set search_path = public as $$
  insert into public.registration_events (registration_id, author_id, author_name, author_role, action, message)
  values (p_reg, auth.uid(), coalesce((select full_name from public.users where id = auth.uid()), ''), p_role, p_action,
          left(trim(coalesce(p_message, '')), 1000));
$$;
revoke execute on function private.log_registration(uuid, text, text, text) from public, anon, authenticated;

-- New submissions are logged.
create or replace function public.log_registration_submitted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.registration_events (registration_id, author_role, action) values (new.id, 'group', 'submitted');
  return new;
end $$;
create trigger group_registrations_log_submitted after insert on public.group_registrations
  for each row execute function public.log_registration_submitted();

-- Uploads are allowed while registration is open, or while some group has been asked to resubmit.
create or replace function public.endorsement_upload_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select public.registration_is_open()
      or exists (select 1 from public.group_registrations where status = 'pending' and endorsement_status = 'returned')
$$;
revoke execute on function public.endorsement_upload_allowed() from public;
grant execute on function public.endorsement_upload_allowed() to anon, authenticated;

drop policy endorsements_upload on storage.objects;
create policy endorsements_upload on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'endorsements'
    and name ~ '^incoming/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png)$'
    and public.endorsement_upload_allowed());

-- Adviser: verify (comment optional) or return (comment required). Logged.
create or replace function public.review_endorsement(p_registration uuid, p_verified boolean, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
declare r public.group_registrations;
begin
  select * into r from public.group_registrations where id = p_registration for update;
  if r.id is null then raise exception 'Registration not found.'; end if;
  if r.adviser_id is distinct from auth.uid() then
    raise exception 'Only the group''s capstone adviser can verify this endorsement.';
  end if;
  if r.endorsement_path is null then raise exception 'This registration has no endorsement to verify.'; end if;
  if r.status <> 'pending' then raise exception 'This registration is already %.', r.status; end if;
  if not p_verified and length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'Write a comment telling the group what to fix before returning the endorsement.';
  end if;
  update public.group_registrations
     set endorsement_status = case when p_verified then 'verified' else 'returned' end,
         endorsement_note = left(trim(coalesce(p_note, '')), 1000),
         endorsement_reviewed_at = now(), endorsement_reviewed_by = auth.uid()
   where id = r.id;
  perform private.log_registration(r.id, 'adviser', case when p_verified then 'verified' else 'returned' end, p_note);
end $$;

-- Coordinator: ask for a new endorsement, reject, reopen, or just comment. A comment is required.
create or replace function public.coordinator_registration_action(p_registration uuid, p_action text, p_message text)
returns void
language plpgsql security definer set search_path = public as $$
declare r public.group_registrations; v_msg text := trim(coalesce(p_message, ''));
begin
  if not public.is_admin() then raise exception 'Only the Capstone Coordinator can do this.'; end if;
  select * into r from public.group_registrations where id = p_registration for update;
  if r.id is null then raise exception 'Registration not found.'; end if;
  if p_action not in ('returned', 'rejected', 'reopened', 'comment') then raise exception 'Unknown action.'; end if;
  if length(v_msg) < 5 then raise exception 'Write a comment (at least 5 characters) first.'; end if;
  if p_action = 'returned' then
    if r.status <> 'pending' then raise exception 'Only pending registrations can be asked for a new endorsement.'; end if;
    update public.group_registrations
       set endorsement_status = 'returned', endorsement_note = left(v_msg, 1000),
           endorsement_reviewed_at = now(), endorsement_reviewed_by = auth.uid()
     where id = r.id;
  elsif p_action = 'rejected' then
    if r.status <> 'pending' then raise exception 'Only pending registrations can be rejected.'; end if;
    update public.group_registrations set status = 'rejected' where id = r.id;
  elsif p_action = 'reopened' then
    if r.status = 'pending' then raise exception 'This registration is already pending.'; end if;
    update public.group_registrations set status = 'pending' where id = r.id;
  end if;
  perform private.log_registration(r.id, 'coordinator', p_action, v_msg);
end $$;
revoke execute on function public.coordinator_registration_action(uuid, text, text) from public, anon;
grant execute on function public.coordinator_registration_action(uuid, text, text) to authenticated;

-- Scheduling is logged too.
create or replace function public.log_registration_scheduled() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'scheduled' and old.status is distinct from 'scheduled' then
    insert into public.registration_events (registration_id, author_id, author_name, author_role, action)
    values (new.id, auth.uid(), coalesce((select full_name from public.users where id = auth.uid()), ''), 'coordinator', 'scheduled');
  end if;
  return new;
end $$;
create trigger group_registrations_log_scheduled after update of status on public.group_registrations
  for each row execute function public.log_registration_scheduled();

-- The group (signed out) looks up its registration with the authorized member's email and group password.
create or replace function private.registration_for_group(p_email text, p_password text)
returns public.group_registrations
language plpgsql security definer set search_path = public, extensions as $$
declare r public.group_registrations;
begin
  select * into r from public.group_registrations
   where contact_email = lower(trim(coalesce(p_email, ''))) and password_hash is not null
     and password_hash = crypt(coalesce(p_password, ''), password_hash)
   order by created_at desc limit 1;
  if r.id is null then
    raise exception 'No registration matches that email and group password. Use the authorized member''s email and the password your group set when registering.';
  end if;
  return r;
end $$;
revoke execute on function private.registration_for_group(text, text) from public, anon, authenticated;

create or replace function public.group_registration_status(p_email text, p_password text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.group_registrations;
begin
  r := private.registration_for_group(p_email, p_password);
  return jsonb_build_object(
    'id', r.id, 'group_label', r.group_label, 'title', r.title, 'academic_year', r.academic_year,
    'adviser_name', coalesce((select full_name from public.users where id = r.adviser_id), r.adviser_name),
    'members', r.members, 'status', r.status, 'endorsement_status', r.endorsement_status,
    'endorsement_note', r.endorsement_note, 'created_at', r.created_at,
    'events', coalesce((select jsonb_agg(jsonb_build_object('action', e.action, 'author_role', e.author_role,
        'author_name', e.author_name, 'message', e.message, 'created_at', e.created_at) order by e.created_at)
      from public.registration_events e where e.registration_id = r.id), '[]'::jsonb));
end $$;

create or replace function public.resubmit_endorsement(p_email text, p_password text, p_path text, p_message text default '')
returns void
language plpgsql security definer set search_path = public, storage as $$
declare r public.group_registrations;
begin
  r := private.registration_for_group(p_email, p_password);
  if r.status <> 'pending' or r.endorsement_status <> 'returned' then
    raise exception 'Your endorsement was not returned, so there is nothing to resubmit.';
  end if;
  if coalesce(p_path, '') !~ '^incoming/[0-9a-f-]{36}\.(pdf|jpg|jpeg|png)$'
     or not exists (select 1 from storage.objects where bucket_id = 'endorsements' and name = p_path) then
    raise exception 'Upload the corrected endorsement first.';
  end if;
  if exists (select 1 from public.group_registrations where endorsement_path = p_path) then
    raise exception 'That file was already used. Upload it again.';
  end if;
  update public.group_registrations
     set endorsement_path = p_path, endorsement_status = 'pending', endorsement_note = '',
         endorsement_reviewed_at = null, endorsement_reviewed_by = null
   where id = r.id;
  insert into public.registration_events (registration_id, author_name, author_role, action, message)
  values (r.id, coalesce(r.members->r.authorized_index->>'student_name', ''), 'group', 'resubmitted', left(trim(coalesce(p_message, '')), 1000));
end $$;

revoke execute on function public.group_registration_status(text, text), public.resubmit_endorsement(text, text, text, text) from public;
grant execute on function public.group_registration_status(text, text), public.resubmit_endorsement(text, text, text, text) to anon, authenticated;
