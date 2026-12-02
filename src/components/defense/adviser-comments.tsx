"use client";
import * as React from "react";
import { GraduationCap, Loader2, MessageSquarePlus, Paperclip, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { commentFileProblem, MAX_COMMENT_FILE_MB } from "@/lib/admin";
import { canAddAdviserComment, canSeeAdviserComments, type Viewer } from "@/lib/permissions";
import { useStore, type NewAdviserComment } from "@/lib/store";
import type { SessionBundle, User } from "@/lib/types";
import { fmtDateTime } from "@/lib/utils";
import { CommentAttachment } from "./comment-attachment";
import { appendDictation, DictationButton } from "./dictation";

/** The capstone adviser's comments on this defense, each with an optional PDF/Word file. */
export function AdviserComments({ bundle, viewer, userById, onAdd, onDelete }: {
  bundle: SessionBundle;
  viewer: Viewer;
  userById: (id: string) => User | undefined;
  onAdd: (c: NewAdviserComment) => Promise<void>;
  onDelete: (id: string) => void;
}) {
  const { ops } = useStore();
  const [text, setText] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const clearFile = () => { setFile(null); if (fileInput.current) fileInput.current.value = ""; };

  if (!canSeeAdviserComments(viewer, bundle)) return null;
  const comments = bundle.adviser_comments ?? [];
  const editable = canAddAdviserComment(viewer, bundle);
  if (!editable && comments.length === 0 && !viewer.isAdviser) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true); setError(null);
    try {
      const attachment_path = file ? await ops.uploadCommentFile(bundle.session.id, file) : null;
      await onAdd({ comment_text: text.trim(), attachment_path, attachment_name: file?.name ?? null });
      setText(""); clearFile();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="space-y-3 border-t p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><GraduationCap className="size-4" /> Adviser comments</h3>
      {editable ? (
        <form onSubmit={(e) => void submit(e)} className="space-y-2">
          <p className="text-xs text-muted-foreground">
            As the group&apos;s capstone adviser you can add comments here, with a PDF or Word file if needed. The panel, secretary and
            Program Chair see them now; the group sees them once the defense is locked.
          </p>
          <Label htmlFor="adv-text" className="sr-only">Adviser comment</Label>
          <DictationButton onText={(spoken) => setText((t) => appendDictation(t, spoken))} />
          <Textarea id="adv-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your comment here, or click Speak and say it…" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileInput} type="file" className="sr-only" aria-label="Attach a PDF or Word file to your adviser comment"
                accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  const problem = f ? commentFileProblem(f) : null;
                  setError(problem);
                  if (problem) clearFile(); else setFile(f);
                }} />
              {file ? (
                <span className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs">
                  <Paperclip className="size-3.5" /> <span className="max-w-[220px] truncate">{file.name}</span>
                  <button type="button" aria-label="Remove attached file" className="text-muted-foreground hover:text-foreground" onClick={clearFile}><X className="size-3.5" /></button>
                </span>
              ) : (
                <Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()}><Paperclip /> Attach PDF or Word</Button>
              )}
              <span className="text-[11px] text-muted-foreground">Optional · up to {MAX_COMMENT_FILE_MB} MB</span>
            </div>
            <Button size="sm" type="submit" disabled={!text.trim() || sending}>
              {sending ? <Loader2 className="animate-spin" /> : <MessageSquarePlus />} {sending ? "Saving…" : "Add comment"}
            </Button>
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </form>
      ) : viewer.isAdviser ? (
        <p className="text-xs text-muted-foreground">The defense is locked; adviser comments are frozen.</p>
      ) : null}

      <ul className="space-y-2">
        {comments.length === 0 && <li className="text-sm text-muted-foreground">No adviser comments yet.</li>}
        {comments.map((c) => (
          <li key={c.id} className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{userById(c.adviser_id ?? "")?.full_name ?? "Adviser"}</span> · Adviser · {fmtDateTime(c.created_at)}
              {editable && c.adviser_id === viewer.user.id && (
                <Button size="icon" variant="ghost" className="ml-auto size-7" onClick={() => onDelete(c.id)} aria-label="Delete adviser comment"><Trash2 /></Button>
              )}
            </div>
            <p className="whitespace-pre-line">{c.comment_text}</p>
            {c.attachment_path && <div className="mt-1"><CommentAttachment comment={c} /></div>}
          </li>
        ))}
      </ul>
    </section>
  );
}
