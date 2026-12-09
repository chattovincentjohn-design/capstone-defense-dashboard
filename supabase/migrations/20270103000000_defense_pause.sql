-- Pause (suspend) a scheduled defense. The Program Chair or Super Admin pauses it with an optional
-- reason; while paused nobody can start it, run its timer, enter or submit ratings, or finalize it.
-- Resuming restores everything as it was. A paused defense can still be rescheduled or edited.

alter table public.defense_sessions
  add column paused_at    timestamptz,
  add column paused_by    uuid references public.users (id) on delete set null,
  add column pause_reason text check (length(pause_reason) <= 300);
create index defense_sessions_paused_by_idx on public.defense_sessions (paused_by);

create or replace function public.set_defense_paused(p_session uuid, p_paused boolean, p_reason text default null)
returns public.defense_sessions
language plpgsql security definer set search_path = public as $$
declare s public.defense_sessions; t jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only the Program Chair can pause or resume a defense.';
  end if;
  select * into s from public.defense_sessions where id = p_session for update;
  if s.id is null then raise exception 'Defense not found.'; end if;
  if s.is_locked then raise exception 'This defense is already finalized and locked.'; end if;
  if p_paused then
    t := s.timer;
    -- A running timer is paused where it is, so it can continue after resuming.
    if t is not null and coalesce((t->>'running')::boolean, false) then
      t := t || jsonb_build_object('running', false, 'started_at', null, 'elapsed',
        round(coalesce((t->>'elapsed')::numeric, 0)
              + case when t->>'started_at' is not null
                     then extract(epoch from now() - (t->>'started_at')::timestamptz) else 0 end));
    end if;
    update public.defense_sessions
       set timer = t, paused_at = coalesce(paused_at, now()), paused_by = auth.uid(),
           pause_reason = nullif(left(trim(coalesce(p_reason, '')), 300), '')
     where id = p_session returning * into s;
  else
    update public.defense_sessions set paused_at = null, paused_by = null, pause_reason = null
     where id = p_session returning * into s;
  end if;
  return s;
end $$;
revoke execute on function public.set_defense_paused(uuid, boolean, text) from public, anon;
grant execute on function public.set_defense_paused(uuid, boolean, text) to authenticated;

-- Guards: what a paused defense refuses.
create or replace function private.guard_paused_session() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.paused_at is null then return new; end if;
  if new.started_at is not null and old.started_at is null then
    raise exception 'This defense is paused. Resume it before starting.';
  end if;
  if new.is_locked and not old.is_locked then
    raise exception 'This defense is paused. Resume it before finalizing.';
  end if;
  if coalesce((new.timer->>'running')::boolean, false) then
    raise exception 'This defense is paused. Resume it before starting the timer.';
  end if;
  return new;
end $$;
create trigger defense_sessions_guard_paused before update on public.defense_sessions
  for each row execute function private.guard_paused_session();

create or replace function private.guard_paused_scoring() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.defense_sessions where id = new.session_id and paused_at is not null) then
    raise exception 'This defense is paused by the Program Chair. Ratings cannot be entered until it resumes.';
  end if;
  return new;
end $$;
create trigger rubric_scores_guard_paused before insert or update on public.rubric_scores
  for each row execute function private.guard_paused_scoring();
create trigger panel_assignments_guard_paused before update of has_submitted on public.panel_assignments
  for each row when (new.has_submitted and not old.has_submitted)
  execute function private.guard_paused_scoring();

revoke execute on function private.guard_paused_session() from public, anon, authenticated;
revoke execute on function private.guard_paused_scoring() from public, anon, authenticated;
