-- Block double-booking: the same panelist, Defense Secretary or room in two open defenses
-- less than 2 hours apart. Only the Super Admin may override (the app shows a warning).

create or replace function private.booking_conflict(p_session uuid, p_at timestamptz, p_people uuid[], p_room text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select format('%s is also booked for %s at %s.', u.full_name, p.group_label, to_char(s.scheduled_at at time zone 'Asia/Manila', 'HH12:MI AM'))
       from public.defense_sessions s
       join public.capstone_projects p on p.id = s.project_id
       join public.users u on u.id = any(p_people)
      where s.id <> p_session and not s.is_locked
        and abs(extract(epoch from (s.scheduled_at - p_at))) < 7200
        and (u.id = s.secretary_id or exists (select 1 from public.panel_assignments a where a.session_id = s.id and a.faculty_id = u.id))
      limit 1),
    (select format('Room "%s" is already booked for %s at %s.', p_room, p.group_label, to_char(s.scheduled_at at time zone 'Asia/Manila', 'HH12:MI AM'))
       from public.defense_sessions s
       join public.capstone_projects p on p.id = s.project_id
      where s.id <> p_session and not s.is_locked and coalesce(trim(p_room), '') <> ''
        and lower(trim(s.room_or_link)) = lower(trim(p_room))
        and abs(extract(epoch from (s.scheduled_at - p_at))) < 7200
      limit 1))
$$;
revoke execute on function private.booking_conflict(uuid, timestamptz, uuid[], text) from public, anon, authenticated;

create or replace function public.check_session_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_msg text;
begin
  if public.is_superadmin() or new.is_locked then return new; end if;
  v_msg := private.booking_conflict(new.id, new.scheduled_at,
    array_remove(array_append((select coalesce(array_agg(faculty_id), '{}') from public.panel_assignments where session_id = new.id), new.secretary_id), null),
    new.room_or_link);
  if v_msg is not null then raise exception 'Schedule conflict: % Choose another time, room or person.', v_msg; end if;
  return new;
end $$;
create trigger defense_sessions_check_booking
  before insert or update of scheduled_at, room_or_link, secretary_id on public.defense_sessions
  for each row execute function public.check_session_booking();

create or replace function public.check_assignment_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.defense_sessions; v_msg text;
begin
  if public.is_superadmin() then return new; end if;
  select * into s from public.defense_sessions where id = new.session_id;
  if s.id is null or s.is_locked then return new; end if;
  v_msg := private.booking_conflict(s.id, s.scheduled_at, array[new.faculty_id], null);
  if v_msg is not null then raise exception 'Schedule conflict: % Choose another time, room or person.', v_msg; end if;
  return new;
end $$;
create trigger panel_assignments_check_booking
  before insert or update of faculty_id on public.panel_assignments
  for each row execute function public.check_assignment_booking();
