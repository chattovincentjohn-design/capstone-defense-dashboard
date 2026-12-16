"use client";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STAGE_LABEL, type SessionBundle } from "@/lib/types";
import { cn } from "@/lib/utils";
import { scheduleConflicts } from "@/lib/admin";
import { useStore } from "@/lib/store";

/** Campus time (UTC+8, no daylight saving). */
const MANILA_MS = 8 * 3600_000;
const manila = (iso: string) => new Date(new Date(iso).getTime() + MANILA_MS);
const dayKey = (d: Date) => d.toISOString().slice(0, 10); // a Manila-shifted date → YYYY-MM-DD
const todayKey = () => dayKey(new Date(Date.now() + MANILA_MS));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STAGE_SHORT = { title: "Title", proposal: "Proposal", final: "Final" } as const;

const timeLabel = (iso: string) => {
  const d = manila(iso);
  const h = d.getUTCHours();
  return `${((h + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

function tone(b: SessionBundle) {
  if (b.session.is_locked) return "border-success/50 bg-success/15 text-success";
  if (b.session.paused_at) return "border-destructive/50 bg-destructive/15 text-destructive";
  if (b.session.started_at || b.scores.length) return "border-warning/50 bg-warning/15 text-warning";
  return "border-primary/50 bg-primary/15 text-primary";
}

/**
 * Month calendar of scheduled defenses (campus time). Each entry links to the defense.
 * Opens on the month of the next upcoming defense, or the current month.
 */
export function DefenseCalendar({ sessions }: { sessions: SessionBundle[] }) {
  const { users, state } = useStore();
  // Conflicts are judged against every defense CDEMS can see, not only the ones shown.
  const conflicts = React.useMemo(() => scheduleConflicts(Object.values(state.bundles), users), [state.bundles, users]);
  const byDay = React.useMemo(() => {
    const m = new Map<string, SessionBundle[]>();
    [...sessions].sort((a, b) => a.session.scheduled_at.localeCompare(b.session.scheduled_at))
      .forEach((b) => { const k = dayKey(manila(b.session.scheduled_at)); m.set(k, [...(m.get(k) ?? []), b]); });
    return m;
  }, [sessions]);

  const [month, setMonth] = React.useState(() => {
    const today = todayKey();
    const next = [...byDay.keys()].sort().find((k) => k >= today);
    const base = next ?? today;
    return { y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 };
  });
  const shift = (n: number) => setMonth(({ y, m }) => ({ y: y + Math.floor((m + n) / 12), m: (((m + n) % 12) + 12) % 12 }));
  const goToday = () => { const t = todayKey(); setMonth({ y: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)) - 1 }); };

  const first = new Date(Date.UTC(month.y, month.m, 1));
  const daysInMonth = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
  const lead = first.getUTCDay();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => dayKey(new Date(Date.UTC(month.y, month.m, i + 1)))),
  ];
  while (cells.length % 7) cells.push(null);
  const today = todayKey();
  const inMonth = cells.filter((c): c is string => !!c).flatMap((k) => byDay.get(k) ?? []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="size-8" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft /></Button>
          <Button size="icon" variant="outline" className="size-8" onClick={() => shift(1)} aria-label="Next month"><ChevronRight /></Button>
          <h3 className="ml-2 text-base font-semibold">{MONTHS[month.m]} {month.y}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-primary/60" /> Scheduled</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-warning/60" /> In progress</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-success/60" /> Done (locked)</span>
          <span className="flex items-center gap-1 text-destructive"><AlertTriangle className="size-3" /> Conflict</span>
          <Button size="sm" variant="ghost" onClick={goToday}>Today</Button>
        </div>
      </div>

      {/* Month grid (tablets and computers) */}
      <div className="hidden overflow-hidden rounded-md border sm:block">
        <div className="grid grid-cols-7 border-b bg-secondary/40 text-center text-xs font-medium text-muted-foreground">
          {WEEKDAYS.map((d) => <div key={d} className="py-1.5">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((k, i) => {
            const list = k ? byDay.get(k) ?? [] : [];
            return (
              <div key={k ?? `e${i}`} className={cn("min-h-[96px] border-b border-r p-1.5 text-xs [&:nth-child(7n)]:border-r-0",
                !k && "bg-secondary/20", k === today && "bg-primary/5")}>
                {k && (
                  <p className={cn("mb-1 text-right tabular-nums text-muted-foreground", k === today && "font-bold text-primary")}>
                    {Number(k.slice(8))}
                  </p>
                )}
                <ul className="space-y-1">
                  {list.map((b) => (
                    <li key={b.session.id}>
                      <Link href={`/defense/${b.session.id}`}
                        title={`${b.project.group_label}: ${b.project.title}\n${STAGE_LABEL[b.session.stage]} · ${timeLabel(b.session.scheduled_at)} · ${b.session.room_or_link ?? ""}${conflicts.has(b.session.id) ? `\nConflict: ${conflicts.get(b.session.id)!.join("; ")}` : ""}`}
                        className={cn("block truncate rounded border px-1.5 py-1 leading-tight hover:opacity-80", tone(b),
                          conflicts.has(b.session.id) && "border-2 border-destructive")}>
                        {conflicts.has(b.session.id) && <AlertTriangle className="mr-0.5 inline size-3 text-destructive" aria-label="Schedule conflict" />}
                        <span className="font-semibold tabular-nums">{timeLabel(b.session.scheduled_at)}</span>{" "}
                        {b.session.paused_at && !b.session.is_locked && <span className="font-bold">PAUSED · </span>}
                        {b.project.group_label}
                        <span className="block truncate text-[10px] opacity-80">{STAGE_SHORT[b.session.stage]} · {b.session.room_or_link?.trim() || "Room TBA"}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      {/* Agenda (phones) */}
      <ul className="space-y-2 sm:hidden">
        {inMonth.length === 0 && <li className="text-sm text-muted-foreground">No defenses this month.</li>}
        {inMonth.map((b) => {
          const d = manila(b.session.scheduled_at);
          return (
            <li key={b.session.id}>
              <Link href={`/defense/${b.session.id}`} className={cn("flex gap-3 rounded-md border p-2 text-sm", tone(b))}>
                <span className="w-12 shrink-0 text-center">
                  <span className="block text-[10px] uppercase">{WEEKDAYS[d.getUTCDay()]}</span>
                  <span className="block text-lg font-bold leading-none">{d.getUTCDate()}</span>
                </span>
                <span className="min-w-0">
                  {conflicts.has(b.session.id) && (
                    <span className="block text-[11px] font-semibold text-destructive">⚠ Conflict: {conflicts.get(b.session.id)!.join("; ")}</span>
                  )}
                  <span className="block font-semibold">{timeLabel(b.session.scheduled_at)} · {b.project.group_label}</span>
                  <span className="block truncate text-xs opacity-80">{STAGE_LABEL[b.session.stage]} · {b.session.room_or_link?.trim() || "Room TBA"}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {inMonth.length === 0 && <p className="hidden text-center text-sm text-muted-foreground sm:block">No defenses scheduled in {MONTHS[month.m]}.</p>}
    </div>
  );
}

/** "List" / "Calendar" switch remembered in this browser. */
export function useScheduleView(key: string): ["list" | "calendar", (v: "list" | "calendar") => void] {
  const [view, setView] = React.useState<"list" | "calendar">("list");
  React.useEffect(() => {
    try { const v = localStorage.getItem(key); if (v === "calendar" || v === "list") setView(v); } catch { /* ignore */ }
  }, [key]);
  const set = (v: "list" | "calendar") => { setView(v); try { localStorage.setItem(key, v); } catch { /* ignore */ } };
  return [view, set];
}

export function ViewSwitch({ view, onChange }: { view: "list" | "calendar"; onChange: (v: "list" | "calendar") => void }) {
  return (
    <div className="inline-flex rounded-md border p-0.5" role="radiogroup" aria-label="Schedule view">
      {(["list", "calendar"] as const).map((v) => (
        <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => onChange(v)}
          className={cn("rounded px-2.5 py-1 text-xs font-medium capitalize", view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          {v}
        </button>
      ))}
    </div>
  );
}
