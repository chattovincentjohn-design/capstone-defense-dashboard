-- A panel comment may carry one attached file (PDF or Word), e.g. a marked-up page.
-- Private bucket "comment-files": <session_id>/<random uuid>.<pdf|doc|docx>.
-- Whoever can read the comment (comments_read) can open its file.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comment-files', 'comment-files', false, 26214400, array[
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

alter table public.panel_comments
  add column attachment_path text,
  add column attachment_name text check (attachment_name is null or length(attachment_name) <= 200),
  add constraint panel_comments_attachment_in_session
    check (attachment_path is null or attachment_path like session_id::text || '/%');

create policy comment_files_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'comment-files'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|doc|docx)$'
    and public.is_panelist(((storage.foldername(name))[1])::uuid)
    and not public.session_locked(((storage.foldername(name))[1])::uuid));
create policy comment_files_read on storage.objects for select to authenticated
  using (bucket_id = 'comment-files' and (
    public.is_admin()
    or exists (select 1 from public.panel_comments c where c.attachment_path = storage.objects.name)));
create policy comment_files_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'comment-files' and public.is_admin());
