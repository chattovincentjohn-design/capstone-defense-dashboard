-- A group can replace any part of its uploaded manuscript (Preliminaries, a chapter, Appendices).
--   · While its defense request is pending, the new PDF replaces that part of the request.
--   · After scheduling, it replaces that part of the project's manuscript the panel reads.
-- The old PDF stays in storage; only the link changes. manuscript_updated_at tells the panel it changed.

alter table public.capstone_projects add column if not exists manuscript_updated_at timestamptz;
alter table public.defense_requests add column if not exists manuscript_updated_at timestamptz;
grant select (manuscript_updated_at) on public.capstone_projects to anon, authenticated;
grant select (manuscript_updated_at) on public.defense_requests to anon, authenticated;

create or replace function public.update_manuscript(p_project uuid, p_parts jsonb) returns text
language plpgsql security definer set search_path = public, storage as $$
declare
  r public.defense_requests; v_current jsonb; v_key text; v_path text; v_allowed text[];
begin
  if not (public.is_admin() or exists (select 1 from public.project_members where project_id = p_project and user_id = auth.uid())) then
    raise exception 'Only your group''s account can update its manuscript.';
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'object' or p_parts = '{}'::jsonb then
    raise exception 'Choose a PDF to upload.';
  end if;

  select * into r from public.defense_requests where project_id = p_project and status = 'pending'
   order by created_at desc limit 1 for update;
  if r.id is not null then
    v_current := coalesce(r.chapter_paths, '{}'::jsonb);
  else
    select coalesce(manuscript_chapters, '{}'::jsonb) into v_current from public.capstone_projects where id = p_project for update;
    if v_current is null then raise exception 'Project not found.'; end if;
  end if;

  if p_parts ? 'full' and (select count(*) from jsonb_object_keys(p_parts)) > 1 then
    raise exception 'Upload either the whole manuscript or its parts, not both.';
  end if;
  -- One-PDF manuscripts replace only the PDF; per-part manuscripts replace their parts.
  -- A project with no stored parts yet (registration manuscript) may take one full PDF or parts.
  if v_current ? 'full' then
    v_allowed := array['full'];
  elsif r.id is not null then
    v_allowed := array['prelim', 'appendix'] || (select array_agg(x::text) from unnest(public.required_chapters(r.stage)) x);
  else
    v_allowed := array['prelim', '1', '2', '3', '4', '5', 'appendix']
                 || case when v_current = '{}'::jsonb then array['full'] else array[]::text[] end;
  end if;

  for v_key, v_path in select key, trim(value) from jsonb_each_text(p_parts) loop
    if not v_key = any(v_allowed) then raise exception 'This part of the manuscript cannot be replaced here.'; end if;
    if v_path = '' or split_part(v_path, '/', 1) <> p_project::text or lower(v_path) not like '%.pdf'
       or not exists (select 1 from storage.objects where bucket_id = 'manuscripts' and name = v_path) then
      raise exception 'Upload the new file as a PDF first.';
    end if;
    v_current := v_current || jsonb_build_object(v_key, v_path);
  end loop;

  if r.id is not null then
    update public.defense_requests
       set chapter_paths = v_current, manuscript_path = coalesce(v_current->>'full', v_current->>'1', manuscript_path),
           manuscript_updated_at = now()
     where id = r.id;
    return 'request';
  end if;
  update public.capstone_projects
     set manuscript_chapters = v_current,
         manuscript_url = coalesce('storage:' || coalesce(v_current->>'full', v_current->>'1'), manuscript_url),
         manuscript_updated_at = now()
   where id = p_project;
  return 'project';
end $$;

revoke all on function public.update_manuscript(uuid, jsonb) from public, anon;
grant execute on function public.update_manuscript(uuid, jsonb) to authenticated;
