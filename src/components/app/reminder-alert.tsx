"use client";
import * as React from "react";
import Link from "next/link";
import { BellRing, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { playBuzzer, unlockAudioOnFirstGesture } from "@/lib/buzzer";
import { useStore } from "@/lib/store";
import { STAGE_LABEL, type RatingReminder } from "@/lib/types";

/** Shows the signed-in panel member's "complete your ratings" reminders, live, on every page. */
export function ReminderAlert() {
  const { ops, currentUser, state, reminderVersion } = useStore();
  const [list, setList] = React.useState<RatingReminder[]>([]);
  const seen = React.useRef<Set<string>>(new Set());
  const faculty = currentUser && currentUser.role !== "student";
  React.useEffect(() => unlockAudioOnFirstGesture(), []);

  React.useEffect(() => {
    if (!faculty || !state.hydrated) { setList([]); return; }
    let alive = true;
    ops.listMyReminders().then((r) => {
      if (!alive) return;
      // Only the newest reminder per defense, and only while that defense is still waiting on me.
      const latest = new Map<string, RatingReminder>();
      r.forEach((x) => { const cur = latest.get(x.session_id); if (!cur || cur.created_at < x.created_at) latest.set(x.session_id, x); });
      const open = [...latest.values()].filter((x) => {
        const b = state.bundles[x.session_id];
        const mine = b?.assignments.find((a) => a.faculty_id === currentUser.id);
        return !b || (!b.session.is_locked && !mine?.has_submitted);
      });
      if (open.some((x) => !seen.current.has(x.id))) {
        open.forEach((x) => seen.current.add(x.id));
        try { playBuzzer(); } catch { /* sound is optional */ }
      }
      setList(open);
    }).catch(() => { /* not critical */ });
    return () => { alive = false; };
  }, [ops, faculty, currentUser.id, state.hydrated, state.bundles, reminderVersion]);

  if (!list.length) return null;
  const dismiss = async (id: string) => {
    setList((l) => l.filter((x) => x.id !== id));
    try { await ops.dismissReminder(id); } catch { /* ignore */ }
  };

  return (
    <div className="fixed inset-x-3 top-3 z-50 mx-auto max-w-lg space-y-2">
      {list.map((r) => {
        const b = state.bundles[r.session_id];
        const what = b ? `${b.project.group_label} · ${STAGE_LABEL[b.session.stage]}` : "a defense";
        return (
          <div key={r.id} role="alert" className="flex items-start gap-2 rounded-md border border-warning/60 bg-card px-3 py-2.5 text-sm shadow-lg">
            <BellRing className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1 space-y-1">
              <p><b>{r.sent_by_name || "The Chair"}</b> asks you to complete and submit your ratings for <b>{what}</b>.</p>
              {r.message && <p className="whitespace-pre-line text-xs text-muted-foreground">“{r.message}”</p>}
              <Button asChild size="sm" className="h-7"><Link href={`/defense/${r.session_id}`} onClick={() => void dismiss(r.id)}>Open the defense</Link></Button>
            </div>
            <button onClick={() => void dismiss(r.id)} aria-label="Dismiss reminder" className="rounded p-0.5 hover:bg-accent"><X className="size-4" /></button>
          </div>
        );
      })}
    </div>
  );
}
