-- The Super Admin may verify an endorsement on the adviser's behalf (comment required, logged).
alter table public.registration_events drop constraint registration_events_author_role_check;
alter table public.registration_events add constraint registration_events_author_role_check
  check (author_role in ('group', 'adviser', 'coordinator', 'superadmin'));

create or replace function public.coordinator_registration_action(p_registration uuid, p_action text, p_message text)
returns void
language plpgsql security definer set search_path = public as $$
declare r public.group_registrations; v_msg text := trim(coalesce(p_message, ''));
begin
  if not public.is_admin() then raise exception 'Only the Capstone Coordinator can do this.'; end if;
  select * into r from public.group_registrations where id = p_registration for update;
  if r.id is null then raise exception 'Registration not found.'; end if;
  if p_action not in ('returned', 'rejected', 'reopened', 'comment', 'verified') then raise exception 'Unknown action.'; end if;
  if length(v_msg) < 5 then raise exception 'Write a comment (at least 5 characters) first.'; end if;
  if p_action = 'verified' then
    if not public.is_superadmin() then raise exception 'Only the Super Admin can verify an endorsement on the adviser''s behalf.'; end if;
    if r.status <> 'pending' then raise exception 'Only pending registrations can be verified.'; end if;
    if r.endorsement_path is null then raise exception 'This registration has no endorsement to verify.'; end if;
    update public.group_registrations
       set endorsement_status = 'verified', endorsement_note = left(v_msg, 1000),
           endorsement_reviewed_at = now(), endorsement_reviewed_by = auth.uid()
     where id = r.id;
    perform private.log_registration(r.id, 'superadmin', 'verified', v_msg);
    return;
  elsif p_action = 'returned' then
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
