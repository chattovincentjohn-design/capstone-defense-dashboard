"use client";
import * as React from "react";
import { useStore } from "@/lib/store";
import type { RegistrationAction, RegistrationEvent } from "@/lib/types";
import { cn, fmtDateTime } from "@/lib/utils";

export const ACTION_LABEL: Record<RegistrationAction, string> = {
  submitted: "Registration submitted",
  comment: "Comment",
  verified: "Endorsement verified",
  returned: "Endorsement returned — new one requested",
  resubmitted: "Corrected endorsement uploaded",
  rejected: "Registration rejected",
  reopened: "Moved back to pending",
  scheduled: "Defense scheduled",
};
const ROLE_LABEL = { group: "Group", adviser: "Adviser", coordinator: "Program Chair", superadmin: "Super Admin" } as const;
const TONE: Partial<Record<RegistrationAction, string>> = {
  verified: "text-success", scheduled: "text-success", returned: "text-destructive", rejected: "text-destructive", resubmitted: "text-primary",
};

/** Timeline of a registration: who did what, with their comment. */
export function RegistrationTimeline({ events }: { events: RegistrationEvent[] }) {
  if (!events.length) return <p className="text-xs text-muted-foreground">No history yet.</p>;
  return (
    <ol className="space-y-2 border-l pl-3">
      {events.map((e, i) => (
        <li key={i} className="relative text-xs">
          <span className="absolute -left-[17px] top-1 size-2 rounded-full bg-border" aria-hidden />
          <p>
            <b className={cn(TONE[e.action])}>{ACTION_LABEL[e.action]}</b>
            <span className="text-muted-foreground"> · {ROLE_LABEL[e.author_role]}{e.author_name ? ` (${e.author_name})` : ""} · {fmtDateTime(e.created_at)}</span>
          </p>
          {e.message && <p className="mt-0.5 whitespace-pre-line rounded-md border bg-background/40 px-2 py-1">{e.message}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Loads and shows a registration's history (Program Chair or its adviser). */
export function RegistrationHistory({ registrationId, refreshKey }: { registrationId: string; refreshKey?: unknown }) {
  const { ops } = useStore();
  const [events, setEvents] = React.useState<RegistrationEvent[] | null>(null);
  React.useEffect(() => {
    let live = true;
    ops.listRegistrationEvents(registrationId).then((e) => live && setEvents(e)).catch(() => live && setEvents([]));
    return () => { live = false; };
  }, [ops, registrationId, refreshKey]);
  if (!events) return <p className="text-xs text-muted-foreground">Loading history…</p>;
  return <RegistrationTimeline events={events} />;
}
