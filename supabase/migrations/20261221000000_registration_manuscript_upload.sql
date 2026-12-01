-- Groups may upload their manuscript PDF while registering (signed out): manuscripts/registrations/<uuid>.pdf
create policy manuscripts_registration_upload on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'manuscripts'
    and name ~ '^registrations/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    and public.registration_is_open());

-- Readable by the Coordinator, the registration's adviser, and anyone who can view the project it became.
create policy manuscripts_registration_read on storage.objects for select to authenticated
  using (bucket_id = 'manuscripts' and name like 'registrations/%' and (
    public.is_admin()
    or exists (select 1 from public.group_registrations r
                where r.manuscript_url = 'storage:' || storage.objects.name and r.adviser_id = (select auth.uid()))
    or exists (select 1 from public.capstone_projects p
                where p.manuscript_url = 'storage:' || storage.objects.name and public.can_view_project(p.id))));
