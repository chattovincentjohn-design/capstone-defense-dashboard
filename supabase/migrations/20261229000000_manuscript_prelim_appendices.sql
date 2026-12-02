-- One PDF per chapter can now also carry two optional PDFs: Preliminaries ("prelim")
-- and Appendices ("appendix"). Each must be a PDF uploaded under the project's folder.

create or replace function public.submit_defense_request(
  p_project uuid, p_stage public.defense_stage, p_preferred_at timestamptz, p_chair uuid, p_members uuid[],
  p_chapters jsonb, p_abstract text, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = public, storage as $$
declare v_id uuid; v_adviser uuid; v_bad int; ch int; v_key text; v_path text; v_chapters jsonb := '{}'::jsonb;
begin
  if not exists (select 1 from public.project_members where project_id = p_project and user_id = auth.uid()) then
    raise exception 'Only your group''s account can request its defense.';
  end if;
  if exists (select 1 from public.defense_requests where project_id = p_project and status = 'pending') then
    raise exception 'Your group already has a pending request. Wait for the Program Chair, or cancel it first.';
  end if;
  if coalesce(p_chapters, '{}'::jsonb) ? 'full' then
    v_path := trim(coalesce(p_chapters->>'full', ''));
    if v_path = '' or split_part(v_path, '/', 1) <> p_project::text or lower(v_path) not like '%.pdf'
       or not exists (select 1 from storage.objects where bucket_id = 'manuscripts' and name = v_path) then
      raise exception 'Upload the manuscript PDF before submitting.';
    end if;
    v_chapters := jsonb_build_object('full', v_path);
  else
    foreach ch in array public.required_chapters(p_stage) loop
      v_path := trim(coalesce(p_chapters->>ch::text, ''));
      if v_path = '' or split_part(v_path, '/', 1) <> p_project::text or lower(v_path) not like '%.pdf'
         or not exists (select 1 from storage.objects where bucket_id = 'manuscripts' and name = v_path) then
        raise exception 'Upload Chapter % as a PDF before submitting.', ch;
      end if;
      v_chapters := v_chapters || jsonb_build_object(ch::text, v_path);
    end loop;
    foreach v_key in array array['prelim', 'appendix'] loop
      v_path := trim(coalesce(p_chapters->>v_key, ''));
      continue when v_path = '';
      if split_part(v_path, '/', 1) <> p_project::text or lower(v_path) not like '%.pdf'
         or not exists (select 1 from storage.objects where bucket_id = 'manuscripts' and name = v_path) then
        raise exception 'Upload the % as a PDF again.', case v_key when 'prelim' then 'Preliminaries' else 'Appendices' end;
      end if;
      v_chapters := v_chapters || jsonb_build_object(v_key, v_path);
    end loop;
  end if;
  if length(trim(coalesce(p_abstract, ''))) < 50 then raise exception 'Write the abstract (at least 50 characters) before submitting.'; end if;
  if length(p_abstract) > 5000 then raise exception 'The abstract is too long (5,000 characters at most).'; end if;
  select adviser_id into v_adviser from public.capstone_projects where id = p_project;
  if p_chair is null then raise exception 'Choose the Defense Chair.'; end if;
  if coalesce(array_length(p_members, 1), 0) < 2 then raise exception 'Choose at least two panel members.'; end if;
  if p_chair = any(p_members) then raise exception 'The Chair cannot also be a panel member.'; end if;
  if v_adviser is not null and (p_chair = v_adviser or v_adviser = any(p_members)) then
    raise exception 'Your adviser cannot sit on your panel.';
  end if;
  select count(*) into v_bad from unnest(array_append(p_members, p_chair)) f(id)
   where not exists (select 1 from public.users u where u.id = f.id and u.role in ('chair', 'panelist', 'adviser', 'admin', 'superadmin'));
  if v_bad > 0 then raise exception 'Choose the panel from the faculty list.'; end if;

  insert into public.defense_requests (project_id, requested_by, stage, preferred_at, chair_id, member_ids, manuscript_path, chapter_paths, abstract, note)
  values (p_project, auth.uid(), p_stage, p_preferred_at, p_chair, (select array_agg(distinct x) from unnest(p_members) x),
          coalesce(v_chapters->>'full', v_chapters->>'1'), v_chapters, trim(p_abstract), trim(coalesce(p_note, '')))
  returning id into v_id;
  return v_id;
end $$;
