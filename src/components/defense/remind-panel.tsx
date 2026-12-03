"use client";
import * as React from "react";
import { BellRing, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { playDing } from "@/lib/buzzer";
import { useStore } from "@/lib/store";
import { STAGE_LABEL, type SessionBundle, type User } from "@/lib/types";

/**
 * Defense Chair / Program Chair: notify the panel members who have not submitted their ratings.
 * They get a live alert in CDEMS; "Email them" opens a ready email as a backup.
 */
export function RemindPanel({ bundle, currentUserId, userById }: {
  bundle: SessionBundle; currentUserId: string; userById: (id: string) => User | undefined;
}) {
  const { ops } = useStore();
  const [open, setOpen] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; text: string } | null>(null);

  const pending = bundle.assignments.filter((a) => !a.has_submitted && a.faculty_id !== currentUserId);
  if (bundle.session.is_locked || pending.length === 0) return null;
  const names = pending.map((a) => userById(a.faculty_id)?.full_name ?? "Panel member");
  const emails = pending.map((a) => userById(a.faculty_id)?.email).filter(Boolean) as string[];
  const what = `${bundle.project.group_label} · ${STAGE_LABEL[bundle.session.stage]}`;
  const link = typeof window !== "undefined" ? `${window.location.origin}/defense/${bundle.session.id}` : "";
  const mailto = `mailto:${emails.join(",")}?subject=${encodeURIComponent(`Please complete your ratings: ${what}`)}&body=${encodeURIComponent(
    `Good day,\n\nPlease complete and submit your ratings for ${what} in CDEMS:\n${link}\n${message.trim() ? `\n${message.trim()}\n` : ""}\nThank you.`)}`;

  const send = async () => {
    setBusy(true);
    setResult(null);
    try {
      const n = await ops.remindPanel(bundle.session.id, message);
      try { playDing(); } catch { /* sound is optional */ }
      setResult({ ok: true, text: `Reminder sent to ${n === names.length ? names.join(", ") : `${n} panel member${n === 1 ? "" : "s"}`}. They see it in CDEMS right away.` });
      setOpen(false);
      setMessage("");
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 border-t pt-3 sm:col-span-2">
      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" className="border-warning/60 text-warning hover:bg-warning/10" onClick={() => { setOpen(true); setResult(null); }}>
            <BellRing /> Notify panel to complete ratings ({pending.length})
          </Button>
          <span className="text-xs text-muted-foreground">Not yet submitted: {names.join(", ")}</span>
        </div>
      ) : (
        <div className="space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3">
          <p className="text-sm">Send a reminder to <b>{names.join(", ")}</b> to complete and submit their ratings.</p>
          <Textarea rows={2} maxLength={500} placeholder="Message (optional), e.g. We are waiting for your rating to finalize the result."
            value={message} onChange={(e) => setMessage(e.target.value)} aria-label="Reminder message" />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy} onClick={send}><BellRing /> {busy ? "Sending…" : "Send reminder"}</Button>
            {emails.length > 0 && (
              <Button asChild size="sm" variant="outline"><a href={mailto}><Mail /> Email them too</a></Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {result && (
        <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-xs text-success" : "text-xs text-destructive"}>{result.text}</p>
      )}
    </div>
  );
}
