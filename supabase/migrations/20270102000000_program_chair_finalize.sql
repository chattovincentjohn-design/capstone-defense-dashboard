-- The Program Chair can finalize a defense on behalf of the Defense Chair once every panelist
-- has submitted. finalized_by records who actually finalized (the chair or the Program Chair).

alter table public.defense_sessions add column if not exists finalized_by uuid references public.users(id);

-- Earlier locked defenses were finalized by their Defense Chair.
update public.defense_sessions s
   set finalized_by = a.faculty_id
  from public.panel_assignments a
 where a.session_id = s.id and a.panel_role = 'chair' and s.is_locked and s.finalized_by is null;

create or replace function public.finalize_defense(p_session uuid, p_verdict public.defense_verdict)
returns public.defense_sessions
language plpgsql security definer set search_path = public as $$
declare
  s public.defense_sessions;
  v_now timestamptz := now();
  v_payload text;
begin
  if not (public.is_chair(p_session) or public.is_admin()) then
    raise exception 'Only the Defense Chair or the Program Chair can finalize';
  end if;
  if not public.all_panel_submitted(p_session) then raise exception 'Not all panelists have submitted'; end if;

  select string_agg(signature_hash, ',' order by id) into v_payload
    from public.panel_assignments where session_id = p_session;

  update public.defense_minutes set chair_approved_at = v_now, ended_at = coalesce(ended_at, v_now)
   where session_id = p_session;

  update public.defense_sessions
     set verdict = p_verdict, is_locked = true, locked_at = v_now, finalized_by = auth.uid(),
         chair_signature_hash = encode(extensions.digest(auth.uid()::text || '|' || to_char(v_now at time zone 'utc',
                                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') || '|' || p_verdict::text || '|' || v_payload, 'sha256'), 'hex')
   where id = p_session and not is_locked
  returning * into s;
  if s.id is null then raise exception 'Session already locked'; end if;
  return s;
end $$;

-- The Program Chair sees the consolidated scores once everyone has submitted (to decide the verdict).
drop policy if exists scores_read on public.rubric_scores;
create policy scores_read on public.rubric_scores for select to authenticated using (
  owns_assignment(panel_assignment_id)
  or (session_locked(session_id) and (is_admin() or is_panelist(session_id) or is_secretary(session_id)
      or is_session_adviser(session_id) or is_session_student(session_id)))
  or ((is_chair(session_id) or is_admin()) and all_panel_submitted(session_id))
  or (is_panelist(session_id) and (my_assignment(session_id)).has_submitted and assignment_submitted(panel_assignment_id))
);
