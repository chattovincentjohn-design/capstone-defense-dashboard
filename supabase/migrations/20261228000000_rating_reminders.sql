-- "Notify panel": the Defense Chair, Program Chair or Super Admin reminds panel members who
-- have not submitted their ratings. Each reminded member sees it live in CDEMS until they
-- submit or dismiss it.

create table public.rating_reminders (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null references public.defense_sessions (id) on delete cascade,
  faculty_id   uuid not null references public.users (id) on delete cascade,
  sent_by      uuid references public.users (id) on delete set null,
  sent_by_name text not null default '' check (length(sent_by_name) <= 160),
  message      text not null default '' check (length(message) <= 500),
  created_at   timestamptz not null default now(),
  seen_at      timestamptz
);
create index rating_reminders_faculty_idx on public.rating_reminders (faculty_id, seen_at);
create index rating_reminders_session_idx on public.rating_reminders (session_id);
create index rating_reminders_sent_by_idx on public.rating_reminders (sent_by);
alter table public.rating_reminders enable row level security;
create policy rating_reminders_read on public.rating_reminders for select to authenticated using (
  faculty_id = (select auth.uid()) or public.is_admin() or public.is_chair(session_id));
revoke insert, update, delete, truncate on public.rating_reminders from anon, authenticated;

-- Sends a reminder to every panel member (not the sender) who has not submitted. Returns how many.
create or replace function public.remind_panel(p_session uuid, p_message text default '')
returns int
language plpgsql security definer set search_path = public as $$
declare s public.defense_sessions; n int;
begin
  if not (public.is_admin() or public.is_chair(p_session)) then
    raise exception 'Only the Defense Chair or the Program Chair can notify the panel.';
  end if;
  select * into s from public.defense_sessions where id = p_session;
  if s.id is null then raise exception 'Defense not found.'; end if;
  if s.is_locked then raise exception 'This defense is already locked.'; end if;
  if exists (select 1 from public.rating_reminders where session_id = p_session and sent_by = auth.uid()
              and created_at > now() - interval '1 minute') then
    raise exception 'You just sent a reminder. Wait a minute before sending another.';
  end if;
  insert into public.rating_reminders (session_id, faculty_id, sent_by, sent_by_name, message)
  select p_session, a.faculty_id, auth.uid(), coalesce((select full_name from public.users where id = auth.uid()), ''),
         left(trim(coalesce(p_message, '')), 500)
    from public.panel_assignments a
   where a.session_id = p_session and not a.has_submitted and a.faculty_id <> auth.uid();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Everyone else on the panel has already submitted.'; end if;
  -- Older unread reminders for the same defense are replaced by this one.
  update public.rating_reminders set seen_at = now()
   where session_id = p_session and seen_at is null and created_at < now();
  return n;
end $$;
revoke execute on function public.remind_panel(uuid, text) from public, anon;
grant execute on function public.remind_panel(uuid, text) to authenticated;

-- The reminded member dismisses it.
create or replace function public.dismiss_rating_reminder(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.rating_reminders set seen_at = now()
   where id = p_id and faculty_id = auth.uid() and seen_at is null;
$$;
revoke execute on function public.dismiss_rating_reminder(uuid) from public, anon;
grant execute on function public.dismiss_rating_reminder(uuid) to authenticated;

-- Submitting the ratings clears that member's reminders for the defense.
create or replace function public.clear_rating_reminders() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.has_submitted and not old.has_submitted then
    update public.rating_reminders set seen_at = now()
     where session_id = new.session_id and faculty_id = new.faculty_id and seen_at is null;
  end if;
  return new;
end $$;
create trigger panel_assignments_clear_reminders after update of has_submitted on public.panel_assignments
  for each row execute function public.clear_rating_reminders();

alter publication supabase_realtime add table public.rating_reminders;

revoke execute on function public.clear_rating_reminders() from public, anon, authenticated;
