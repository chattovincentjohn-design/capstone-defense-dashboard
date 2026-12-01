-- Accounts can be kept off the faculty pick-lists (adviser, panel, secretary) that groups see.
alter table public.users add column show_in_lists boolean not null default true;
update public.users set show_in_lists = false where lower(email) = 'vincejohnchatto@gmail.com';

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
       where u.role in ('adviser', 'chair', 'panelist', 'admin', 'superadmin') and u.show_in_lists
         and (a.banned_until is null or a.banned_until <= now())), '[]'::jsonb),
    'secretaries', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
        from public.users u join auth.users a on a.id = u.id
       where u.role in ('secretary', 'admin', 'superadmin') and u.show_in_lists
         and (a.banned_until is null or a.banned_until <= now())), '[]'::jsonb));
end $$;
