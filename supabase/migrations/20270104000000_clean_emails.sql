-- Emails pasted from chat apps can carry invisible characters (e.g. a left-to-right mark, U+200E)
-- that look right but never match at sign-in. Strip them (and spaces) and lowercase every stored email.

create or replace function private.clean_email(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(p, '[\s\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]', '', 'g'))
$$;

-- security definer: it also runs for the auth service's own writes to auth.users.
create or replace function private.clean_email_column() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'group_registrations' then
    new.contact_email := private.clean_email(new.contact_email);
    if new.members is not null and jsonb_typeof(new.members) = 'array' then
      new.members := (select coalesce(jsonb_agg(case when m ? 'email'
                        then jsonb_set(m, '{email}', to_jsonb(private.clean_email(m->>'email'))) else m end), '[]'::jsonb)
                        from jsonb_array_elements(new.members) m);
    end if;
  else
    new.email := private.clean_email(new.email);
  end if;
  return new;
end $$;

create trigger users_clean_email before insert or update of email on public.users
  for each row execute function private.clean_email_column();
create trigger project_members_clean_email before insert or update of email on public.project_members
  for each row execute function private.clean_email_column();
create trigger group_registrations_clean_email before insert or update of contact_email, members on public.group_registrations
  for each row execute function private.clean_email_column();
create trigger auth_users_clean_email before insert or update of email on auth.users
  for each row execute function private.clean_email_column();

revoke execute on function private.clean_email(text) from public, anon, authenticated;
revoke execute on function private.clean_email_column() from public, anon, authenticated;

-- Fix any already stored.
update auth.users set email = private.clean_email(email) where email <> private.clean_email(email);
update public.users set email = private.clean_email(email) where email <> private.clean_email(email);
update public.project_members set email = private.clean_email(email) where email <> private.clean_email(email);
update public.group_registrations set contact_email = contact_email where true;
