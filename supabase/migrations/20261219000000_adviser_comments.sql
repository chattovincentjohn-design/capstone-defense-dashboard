-- The group's capstone adviser can comment on a defense and attach a PDF or Word file.
-- Visible to the adviser, the Coordinator, the panel and the secretary; the group sees them
-- once the defense is locked (like panel comments). Frozen when the defense is locked.

create table public.adviser_comments (
  id              uuid primary key default gen_random_uuid(),
  session_id      uuid not null references public.defense_sessions (id) on delete cascade,
  adviser_id      uuid references public.users (id) on delete set null,
  comment_text    text not null check (length(trim(comment_text)) between 1 and 5000),
  attachment_path text,
  attachment_name text check (attachment_name is null or length(attachment_name) <= 200),
  created_at      timestamptz not null default now(),
  constraint adviser_comments_attachment_in_session
    check (attachment_path is null or attachment_path like session_id::text || '/%')
);
create index adviser_comments_session_idx on public.adviser_comments (session_id, created_at);
create index adviser_comments_adviser_idx on public.adviser_comments (adviser_id);
alter table public.adviser_comments enable row level security;

create policy adviser_comments_read on public.adviser_comments for select to authenticated using (
  public.is_admin() or public.is_session_adviser(session_id) or public.is_panelist(session_id) or public.is_secretary(session_id)
  or (public.session_locked(session_id) and public.can_view_session(session_id)));
create policy adviser_comments_insert on public.adviser_comments for insert to authenticated
  with check (adviser_id = (select auth.uid()) and public.is_session_adviser(session_id) and not public.session_locked(session_id));
create policy adviser_comments_delete on public.adviser_comments for delete to authenticated
  using (adviser_id = (select auth.uid()) and not public.session_locked(session_id));

-- Attachments: the adviser may upload too; anyone who can read a comment can open its file.
drop policy comment_files_upload on storage.objects;
create policy comment_files_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'comment-files'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|doc|docx)$'
    and (public.is_panelist(((storage.foldername(name))[1])::uuid) or public.is_session_adviser(((storage.foldername(name))[1])::uuid))
    and not public.session_locked(((storage.foldername(name))[1])::uuid));
drop policy comment_files_read on storage.objects;
create policy comment_files_read on storage.objects for select to authenticated
  using (bucket_id = 'comment-files' and (
    public.is_admin()
    or exists (select 1 from public.panel_comments c where c.attachment_path = storage.objects.name)
    or exists (select 1 from public.adviser_comments c where c.attachment_path = storage.objects.name)));

alter publication supabase_realtime add table public.adviser_comments;
