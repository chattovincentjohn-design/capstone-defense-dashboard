-- Defense timer: a Stop action (ends the countdown and returns to the first part),
-- allowed even after the defense is locked. Locking a defense stops its timer automatically.

create or replace function public.timer_action(p_session uuid, p_action text, p_phases jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.defense_sessions;
  t jsonb;
  ph jsonb;
  n int;
  v_elapsed numeric;
  e jsonb;
begin
  if not (public.is_chair(p_session) or public.is_admin()) then
    raise exception 'Only the Defense Chair (or the Program Chair) can control the timer';
  end if;
  select * into s from public.defense_sessions where id = p_session for update;
  if s.id is null then raise exception 'Defense not found'; end if;
  if s.is_locked and p_action <> 'stop' then raise exception 'This defense is locked'; end if;

  t := coalesce(s.timer, jsonb_build_object(
    'phases', '[{"label":"Presentation","minutes":20},{"label":"Q&A","minutes":20},{"label":"Deliberation","minutes":15}]'::jsonb,
    'phase', 0, 'running', false, 'started_at', null, 'elapsed', 0));
  n := jsonb_array_length(t->'phases');
  v_elapsed := coalesce((t->>'elapsed')::numeric, 0)
             + case when (t->>'running')::boolean and t->>'started_at' is not null
                    then extract(epoch from now() - (t->>'started_at')::timestamptz) else 0 end;

  if p_action = 'start' then
    t := t || jsonb_build_object('running', true, 'started_at', now(), 'stopped', false);
  elsif p_action = 'pause' then
    t := t || jsonb_build_object('running', false, 'started_at', null, 'elapsed', round(v_elapsed));
  elsif p_action = 'stop' then
    t := t || jsonb_build_object('phase', 0, 'running', false, 'started_at', null, 'elapsed', 0, 'stopped', true);
  elsif p_action = 'next' then
    t := t || jsonb_build_object('phase', ((t->>'phase')::int + 1) % n, 'running', false, 'started_at', null, 'elapsed', 0, 'stopped', false);
  elsif p_action = 'reset' then
    t := t || jsonb_build_object('running', false, 'started_at', null, 'elapsed', 0, 'stopped', false);
  elsif p_action = 'configure' then
    if p_phases is null or jsonb_typeof(p_phases) <> 'array' or jsonb_array_length(p_phases) not between 1 and 6 then
      raise exception 'Set 1 to 6 parts';
    end if;
    for e in select * from jsonb_array_elements(p_phases) loop
      if coalesce(trim(e->>'label'), '') = '' or length(e->>'label') > 40 then raise exception 'Each part needs a name (up to 40 characters)'; end if;
      if (e->>'minutes') is null or (e->>'minutes')::numeric not between 1 and 180 or (e->>'minutes')::numeric <> floor((e->>'minutes')::numeric) then
        raise exception 'Minutes must be a whole number from 1 to 180';
      end if;
    end loop;
    ph := (select jsonb_agg(jsonb_build_object('label', trim(x->>'label'), 'minutes', (x->>'minutes')::int)) from jsonb_array_elements(p_phases) x);
    t := t || jsonb_build_object('phases', ph, 'phase', least((t->>'phase')::int, jsonb_array_length(ph) - 1),
                                 'running', false, 'started_at', null, 'elapsed', 0, 'stopped', false);
  else
    raise exception 'Unknown timer action';
  end if;

  update public.defense_sessions set timer = t where id = p_session;
  return t;
end $$;

-- Locking a defense stops its timer.
create or replace function private.stop_timer_on_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.is_locked and not coalesce(old.is_locked, false) and new.timer is not null then
    new.timer := new.timer || jsonb_build_object('phase', 0, 'running', false, 'started_at', null, 'elapsed', 0, 'stopped', true);
  end if;
  return new;
end $$;
revoke all on function private.stop_timer_on_lock() from public, anon, authenticated;

drop trigger if exists stop_timer_on_lock on public.defense_sessions;
create trigger stop_timer_on_lock before update of is_locked on public.defense_sessions
  for each row execute function private.stop_timer_on_lock();

-- Stop timers still running on defenses that are already locked.
update public.defense_sessions
   set timer = timer || jsonb_build_object('phase', 0, 'running', false, 'started_at', null, 'elapsed', 0, 'stopped', true)
 where is_locked and timer is not null and coalesce((timer->>'running')::boolean, false);
