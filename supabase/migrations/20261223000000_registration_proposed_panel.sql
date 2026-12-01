-- Registration: the group proposes its panel (Chair + at least two members) and Defense Secretary.
-- They are suggestions: the Coordinator confirms or changes them when scheduling.

alter table public.group_registrations
  add column proposed_chair_id uuid references public.users (id) on delete set null,
  add column proposed_member_ids uuid[] not null default '{}',
  add column proposed_secretary_id uuid references public.users (id) on delete set null;
create index group_registrations_proposed_chair_idx on public.group_registrations (proposed_chair_id);
create index group_registrations_proposed_secretary_idx on public.group_registrations (proposed_secretary_id);
grant select (proposed_chair_id, proposed_member_ids, proposed_secretary_id) on public.group_registrations to authenticated;

-- The form also lists the secretaries to choose from.
create or replace function public.registration_form_info(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.registration_settings;
begin
  select * into s from public.registration_settings where id = 1;
  if s.id is null or not s.is_open or s.access_code = '' then
    return jsonb_build_object('open', false, 'valid', false, 'advisers', '[]'::jsonb, 'secretaries', '[]'::jsonb);
  end if;
  if lower(trim(coalesce(p_code, ''))) <> lower(trim(s.access_code)) then
    return jsonb_build_object('open', true, 'valid', false, 'advisers', '[]'::jsonb, 'secretaries', '[]'::jsonb);
  end if;
  return jsonb_build_object('open', true, 'valid', true,
    'advisers', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
        from public.users u join auth.users a on a.id = u.id
       where u.role in ('adviser', 'chair', 'panelist', 'admin', 'superadmin')
         and (a.banned_until is null or a.banned_until <= now())), '[]'::jsonb),
    'secretaries', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
        from public.users u join auth.users a on a.id = u.id
       where u.role in ('secretary', 'admin', 'superadmin')
         and (a.banned_until is null or a.banned_until <= now())), '[]'::jsonb));
end $$;

create or replace function public.submit_group_registration(p_code text, p_reg jsonb) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  s public.registration_settings;
  v_id uuid;
  v_adviser uuid := nullif(p_reg->>'adviser_id', '')::uuid;
  v_members jsonb := coalesce(p_reg->'members', '[]'::jsonb);
  v_idx int := coalesce((p_reg->>'authorized_index')::int, -1);
  v_pw text := coalesce(p_reg->>'password', '');
  v_endorsement text := trim(coalesce(p_reg->>'endorsement_path', ''));
  v_chair uuid := nullif(p_reg->>'proposed_chair_id', '')::uuid;
  v_secretary uuid := nullif(p_reg->>'proposed_secretary_id', '')::uuid;
  v_panel uuid[] := coalesce((select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(p_reg->'proposed_member_ids', '[]'::jsonb)) x), '{}');
  v_auth_email text;
  m jsonb;
  v_email_re text := '^[^@\s]+@[^@\s]+\.[^@\s]+$';
begin
  select * into s from public.registration_settings where id = 1;
  if s.id is null or not s.is_open or s.access_code = '' then raise exception 'Group registration is closed.'; end if;
  if lower(trim(coalesce(p_code, ''))) <> lower(trim(s.access_code)) then raise exception 'The registration code is incorrect.'; end if;

  if coalesce(trim(p_reg->>'group_label'), '') = '' then raise exception 'Group name is required.'; end if;
  if coalesce(trim(p_reg->>'title'), '') = '' then raise exception 'Project title is required.'; end if;
  if coalesce(trim(p_reg->>'academic_year'), '') !~ '^\d{4}-\d{4}$' then raise exception 'Academic year must look like 2026-2027.'; end if;
  if v_adviser is null or not exists (
       select 1 from public.users u join auth.users a on a.id = u.id
        where u.id = v_adviser and u.role in ('adviser', 'chair', 'panelist', 'admin', 'superadmin')
          and (a.banned_until is null or a.banned_until <= now())) then
    raise exception 'Choose your capstone adviser from the list. They verify your endorsement in CDEMS.';
  end if;
  if v_endorsement !~ '^incoming/[0-9a-f-]{36}\.(pdf|jpg|jpeg|png)$'
     or not exists (select 1 from storage.objects where bucket_id = 'endorsements' and name = v_endorsement) then
    raise exception 'Upload a digital or scanned copy of your endorsement before submitting.';
  end if;
  if exists (select 1 from public.group_registrations where endorsement_path = v_endorsement) then
    raise exception 'That endorsement file was already used. Upload it again.';
  end if;
  -- Proposed panel and secretary (the Coordinator confirms or changes them when scheduling)
  if v_chair is null then raise exception 'Choose your proposed Defense Chair.'; end if;
  if coalesce(array_length(v_panel, 1), 0) < 2 then raise exception 'Choose at least two proposed panel members.'; end if;
  if v_chair = any(v_panel) then raise exception 'The proposed Chair cannot also be a panel member.'; end if;
  if v_chair = v_adviser or v_adviser = any(v_panel) then raise exception 'Your adviser cannot sit on your panel.'; end if;
  if exists (select 1 from unnest(array_append(v_panel, v_chair)) f(id)
             where not exists (select 1 from public.users u where u.id = f.id and u.role in ('chair', 'panelist', 'adviser', 'admin', 'superadmin'))) then
    raise exception 'Choose the proposed panel from the faculty list.';
  end if;
  if v_secretary is null then raise exception 'Choose your proposed Defense Secretary.'; end if;
  if v_secretary = v_chair or v_secretary = any(v_panel) then raise exception 'The Defense Secretary cannot sit on the panel.'; end if;
  if not exists (select 1 from public.users where id = v_secretary and role in ('secretary', 'admin', 'superadmin')) then
    raise exception 'Choose the proposed Defense Secretary from the list.';
  end if;
  if jsonb_typeof(v_members) <> 'array' or jsonb_array_length(v_members) not between 1 and 10 then
    raise exception 'A group needs 1 to 10 members.';
  end if;
  for m in select * from jsonb_array_elements(v_members) loop
    if coalesce(trim(m->>'student_name'), '') = '' or coalesce(trim(m->>'student_number'), '') = ''
       or coalesce(trim(m->>'email'), '') !~ v_email_re
       or length(m->>'student_name') > 120 or length(m->>'student_number') > 40 or length(m->>'email') > 254 then
      raise exception 'Every member needs a full name, student number and valid email.';
    end if;
  end loop;
  if v_idx < 0 or v_idx >= jsonb_array_length(v_members) then raise exception 'Choose the group''s authorized member.'; end if;
  if length(v_pw) not between 8 and 72 then raise exception 'The group account password must be 8 to 72 characters.'; end if;
  v_auth_email := lower(trim(v_members->v_idx->>'email'));
  if exists (select 1 from public.users where lower(email) = v_auth_email and role <> 'student') then
    raise exception 'The authorized member''s email belongs to a faculty account. Use the student''s own email.';
  end if;
  if (select count(*) from public.group_registrations where status = 'pending') >= 300 then
    raise exception 'Too many pending registrations. Ask the Coordinator to review them first.';
  end if;

  insert into public.group_registrations
    (group_label, title, academic_year, adviser_id, adviser_name, members, manuscript_url, demo_url, abstract,
     contact_email, authorized_index, password_hash, endorsement_path, endorsement_status,
     proposed_chair_id, proposed_member_ids, proposed_secretary_id)
  values (
    trim(p_reg->>'group_label'), trim(p_reg->>'title'), trim(p_reg->>'academic_year'), v_adviser, '',
    (select jsonb_agg(jsonb_build_object(
        'student_name', trim(e->>'student_name'), 'student_number', trim(e->>'student_number'), 'email', lower(trim(e->>'email'))))
       from jsonb_array_elements(v_members) e),
    trim(coalesce(p_reg->>'manuscript_url', '')), trim(coalesce(p_reg->>'demo_url', '')), trim(coalesce(p_reg->>'abstract', '')),
    v_auth_email, v_idx, crypt(v_pw, gen_salt('bf')), v_endorsement, 'pending',
    v_chair, v_panel, v_secretary)
  returning id into v_id;
  return v_id;
end $$;

