"use client";
import * as React from "react";
import Link from "next/link";
import { CalendarPlus, Download, ExternalLink, FileText, Lock, Pause, Pencil, Play, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DefenseCalendar, useScheduleView, ViewSwitch } from "@/components/app/defense-calendar";
import { endorsementCleared, scheduleConflicts, gradesCsv, manuscriptPartLabel, sortedManuscriptParts, sessionHasScores, type ScheduleDraft } from "@/lib/admin";
import { useStore } from "@/lib/store";
import { STAGE_LABEL, VERDICT_LABEL, type DefenseRequest, type GroupRegistration, type SessionBundle } from "@/lib/types";
import { fmtDateTime, TIME_ZONE } from "@/lib/utils";
import { ScheduleForm } from "./schedule-form";

const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-PH", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: TIME_ZONE });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });

export function ScheduleManager({ prefill = null, onPrefillDone }: {
  prefill?: GroupRegistration | null;
  onPrefillDone?: () => void;
} = {}) {
  const { state, users, ops, error: storeError } = useStore();
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<{ kind: "closed" } | { kind: "new" } | { kind: "edit"; id: string }>({ kind: "closed" });
  const [confirmDelete, setConfirmDelete] = React.useState<string | null>(null);
  const [confirmStart, setConfirmStart] = React.useState<string | null>(null);
  const [starting, setStarting] = React.useState<string | null>(null);
  const [confirmPause, setConfirmPause] = React.useState<string | null>(null);
  const [pauseReason, setPauseReason] = React.useState("");
  const pauseOrResume = (b: SessionBundle, paused: boolean) => {
    setConfirmPause(null);
    void run(async () => {
      await ops.setDefensePaused(b.session.id, paused, paused ? pauseReason : undefined);
      setPauseReason("");
      return paused
        ? `${b.project.group_label}'s defense is paused. Nobody can start it, score it or finalize it until you resume it.`
        : `${b.project.group_label}'s defense has resumed.`;
    }).then(setFailure);
  };
  const [startedId, setStartedId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const formRef = React.useRef<HTMLDivElement>(null);
  const [requests, setRequests] = React.useState<DefenseRequest[]>([]);
  const [fromRequest, setFromRequest] = React.useState<DefenseRequest | null>(null);
  const [confirmReject, setConfirmReject] = React.useState<string | null>(null);
  const loadRequests = React.useCallback(async () => {
    try { setRequests(await ops.listDefenseRequests()); } catch { /* shown elsewhere */ }
  }, [ops]);
  React.useEffect(() => { void loadRequests(); }, [loadRequests, state]);
  const pendingRequests = requests.filter((r) => r.status === "pending");

  const [view, setView] = useScheduleView("cdems-schedule-view-admin");
  const sessions = state.order.map((id) => state.bundles[id]).filter(Boolean);
  const byDay = new Map<string, SessionBundle[]>();
  sessions.forEach((b) => byDay.set(dayKey(b.session.scheduled_at), [...(byDay.get(dayKey(b.session.scheduled_at)) ?? []), b]));
  const locked = sessions.filter((b) => b.session.is_locked);
  const conflicts = scheduleConflicts(sessions, users);
  const name = (id: string | null | undefined) => users.find((u) => u.id === id)?.full_name ?? "—";
  const surname = (id: string) => name(id).split(" ").slice(-1)[0];

  const open = (m: typeof mode) => {
    setMode(m);
    setNotice(null);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  /** Runs a coordinator operation; returns an error message for the form or null on success. */
  const run = async (fn: () => Promise<string>): Promise<string | null> => {
    setBusy(true);
    setFailure(null);
    try {
      setNotice(await fn());
      setMode({ kind: "closed" });
      return null;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
      setNotice(null);
      return msg;
    } finally {
      setBusy(false);
    }
  };

  // Opening from a registration: show a new, pre-filled form.
  React.useEffect(() => {
    if (prefill) open({ kind: "new" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const submit = (d: ScheduleDraft) => run(async () => {
    if (d.sessionId) return ops.updateSchedule(d);
    if (prefill && d.projectId === "new" && !endorsementCleared(prefill)) {
      throw new Error("The adviser has not verified this group's endorsement yet.");
    }
    const msg = await ops.schedule(d);
    if (fromRequest) {
      const r = fromRequest;
      setFromRequest(null);
      try {
        await ops.completeDefenseRequest(r.id);
        await loadRequests();
        return `${msg} The group's request is marked Scheduled, and its uploaded manuscript and abstract are now on the project.`;
      } catch (e) {
        return `${msg} (Could not mark the request scheduled: ${e instanceof Error ? e.message : String(e)})`;
      }
    }
    if (prefill && d.projectId === "new") {
      await ops.setRegistrationStatus(prefill.id, "scheduled");
      onPrefillDone?.();
      let account = "";
      try {
        const a = await ops.activateGroupAccount(prefill.id);
        account = a.status === "created"
          ? ` Group account ready: ${a.name} signs in with ${a.email} and the password the group chose.`
          : a.status === "linked" ? ` ${a.name}'s existing account (${a.email}) is now the group account.`
          : a.status === "exists" ? ` The group already has its account (${a.name}).`
          : ` Create the group account in Group Accounts (${a.status === "no_password" ? "no password was saved" : "authorized member not found"}).`;
      } catch (e) {
        account = ` The group account could not be created: ${e instanceof Error ? e.message : String(e)} Create it in Group Accounts.`;
      }
      return `${msg} ${prefill.group_label}'s registration is marked Scheduled.${account}`;
    }
    return msg;
  });

  const exportCsv = () => {
    const blob = new Blob(["﻿" + gradesCsv(locked, users)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `consolidated-grades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const editing = mode.kind === "edit" ? state.bundles[mode.id] : undefined;

  const projectOf = (id: string) => Object.values(state.bundles).find((b) => b.project.id === id)?.project;
  const openRequest = (r: DefenseRequest) => {
    setFromRequest(r);
    onPrefillDone?.();
    open({ kind: "new" });
  };

  return (
    <div className="space-y-4">
      {pendingRequests.length > 0 && (
        <Card className="border-primary/50">
          <CardHeader><CardTitle>Defense requests ({pendingRequests.length})</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {pendingRequests.map((r) => {
              const p = projectOf(r.project_id);
              return (
                <div key={r.id} className="space-y-2 rounded-md border bg-background/40 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p><b>{p?.group_label ?? "Group"}</b>: {p?.title} <Badge variant="outline" className="ml-1">{STAGE_LABEL[r.stage]}</Badge></p>
                    <span className="text-xs text-muted-foreground">Sent {fmtDateTime(r.created_at)}
                      {r.manuscript_updated_at && <b className="text-warning"> · Manuscript updated {fmtDateTime(r.manuscript_updated_at)}</b>}</span>
                  </div>
                  <p className="text-xs">
                    <span className="text-muted-foreground">Preferred:</span> {r.preferred_at ? fmtDateTime(r.preferred_at) : "any time"} ·{" "}
                    <span className="text-muted-foreground">Proposed Chair:</span> {name(r.chair_id)} ·{" "}
                    <span className="text-muted-foreground">Members:</span> {r.member_ids.map(name).join(", ")}
                  </p>
                  <p className="line-clamp-3 text-xs text-muted-foreground"><b className="text-foreground">Abstract.</b> {r.abstract}</p>
                  {r.note && <p className="text-xs"><span className="text-muted-foreground">Note:</span> {r.note}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {(Object.keys(r.chapter_paths ?? {}).length ? sortedManuscriptParts(r.chapter_paths) : [["", r.manuscript_path]])
                      .map(([n, path]) => (
                        <Button key={n || "ms"} size="sm" variant="outline" onClick={() => {
                          const tab = window.open("", "_blank");
                          void ops.manuscriptLink(`storage:${path}`).then((u) => { if (tab) tab.location.href = u; else window.open(u, "_blank", "noopener"); })
                            .catch(() => tab?.close());
                        }}><FileText /> {n ? manuscriptPartLabel(n) : "Open manuscript"}</Button>
                      ))}
                    {(() => {
                      const existing = sessions.find((b) => b.project.id === r.project_id && b.session.stage === r.stage && !b.session.is_locked);
                      if (!existing) return <Button size="sm" onClick={() => openRequest(r)}><CalendarPlus /> Schedule defense</Button>;
                      return (
                        <>
                          <span className="text-xs text-warning">
                            Already scheduled: {STAGE_LABEL[existing.session.stage]} on {fmtDateTime(existing.session.scheduled_at)}.
                          </span>
                          <Button size="sm" onClick={() => void ops.completeDefenseRequest(r.id)
                            .then(() => { setNotice(`${p?.group_label ?? "The group"}'s request is linked to its scheduled defense; the uploaded manuscript and abstract are now on the defense.`); return loadRequests(); })
                            .catch((e) => setFailure(e instanceof Error ? e.message : String(e)))}>
                            <CalendarPlus /> Use the scheduled defense
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => open({ kind: "edit", id: existing.session.id })}>Edit that defense</Button>
                        </>
                      );
                    })()}
                    {confirmReject === r.id ? (
                      <>
                        <Button size="sm" variant="destructive" onClick={() => void ops.rejectDefenseRequest(r.id)
                          .then(() => { setConfirmReject(null); setNotice(`${p?.group_label ?? "The group"}'s request was not approved.`); return loadRequests(); })}>Reject</Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmReject(null)}>Keep</Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmReject(r.id)}><X /> Reject</Button>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {sessions.length} defenses · {sessions.filter((b) => !b.session.is_locked).length} open · {locked.length} locked
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch view={view} onChange={setView} />
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={locked.length === 0}
            title={locked.length ? "Download grades for all locked defenses" : "No locked defenses yet"}>
            <Download /> Export grades (CSV)
          </Button>
          <Button size="sm" onClick={() => open({ kind: "new" })}><CalendarPlus /> Schedule defense</Button>
        </div>
      </div>

      {failure && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{failure}</p>}
      {startedId && state.bundles[startedId] && (state.bundles[startedId].session.started_at ? (
        <p role="status" className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success">
          {state.bundles[startedId].project.group_label}&apos;s defense has started. The panel can now enter ratings.{" "}
          <Link className="underline" href={`/defense/${startedId}`}>Open it</Link>
        </p>
      ) : starting !== startedId && storeError ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">Could not start: {storeError}</p>
      ) : null)}
      {notice && <p role="status" className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success">{notice}</p>}

      {view === "calendar" && <Card><CardContent className="p-4"><DefenseCalendar sessions={sessions} /></CardContent></Card>}

      {view === "list" && [...byDay].map(([day, list]) => (
        <Card key={day}>
          <CardHeader><CardTitle className="normal-case tracking-normal">{day}</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-4 py-2 text-left font-medium">Time</th>
                  <th className="px-2 py-2 text-left font-medium">Project</th>
                  <th className="px-2 py-2 text-left font-medium">Venue</th>
                  <th className="px-2 py-2 text-left font-medium">Panel</th>
                  <th className="px-2 py-2 text-left font-medium">Status</th>
                  <th className="px-4 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((b) => {
                  const chair = b.assignments.find((a) => a.panel_role === "chair");
                  const submitted = b.assignments.filter((a) => a.has_submitted).length;
                  const hasScores = sessionHasScores(b);
                  return (
                    <tr key={b.session.id} className="border-b align-top last:border-0">
                      <td className="px-4 py-2.5 tabular-nums">{timeOf(b.session.scheduled_at)}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">{STAGE_LABEL[b.session.stage]}</Badge>
                          <span className="font-medium">{b.project.group_label}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">{b.project.title}</p>
                        {b.members.length > 0 && (
                          <p className="mt-1 text-xs">
                            <span className="text-muted-foreground">Researchers:</span> {b.members.map((m) => m.student_name).join(", ")}
                          </p>
                        )}
                      </td>
                      <td className="max-w-40 break-words px-2 py-2.5 text-xs">{b.session.room_or_link?.trim() || <span className="text-muted-foreground">To be announced</span>}</td>
                      <td className="px-2 py-2.5 text-xs">
                        <p><span className="text-muted-foreground">Chair:</span> {chair ? name(chair.faculty_id) : "—"}</p>
                        <p><span className="text-muted-foreground">Members:</span> {b.assignments.filter((a) => a.panel_role === "member").map((a) => surname(a.faculty_id)).join(", ") || "—"}</p>
                        <p><span className="text-muted-foreground">Secretary:</span> {name(b.session.secretary_id)}</p>
                      </td>
                      <td className="px-2 py-2.5">
                        {conflicts.has(b.session.id) && (
                          <Badge variant="destructive" className="mb-1" title={conflicts.get(b.session.id)!.join("; ")}>⚠ Conflict</Badge>
                        )}
                        {b.session.is_locked ? (
                          <Badge variant="success"><Lock className="size-3" /> {VERDICT_LABEL[b.session.verdict!]}</Badge>
                        ) : b.session.paused_at ? (
                          <div>
                            <Badge variant="destructive"><Pause className="size-3" /> Paused</Badge>
                            {b.session.pause_reason && <p className="mt-1 max-w-40 text-xs text-muted-foreground">{b.session.pause_reason}</p>}
                          </div>
                        ) : hasScores || b.session.started_at ? (
                          <Badge variant="warning">{hasScores ? `In progress · ${submitted}/${b.assignments.length}` : "Started"}</Badge>
                        ) : (
                          <Badge variant="muted">Scheduled</Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-1">
                          {!b.session.is_locked && (b.session.paused_at ? (
                            <Button size="sm" variant="outline" className="h-8" disabled={busy}
                              title="Resume the defense: everything continues where it was paused."
                              aria-label={`Resume ${b.project.group_label} defense`} onClick={() => pauseOrResume(b, false)}><Play /> Resume</Button>
                          ) : confirmPause === b.session.id ? (
                            <span className="flex items-center gap-1">
                              <input className="h-8 w-44 rounded-md border bg-background px-2 text-xs" placeholder="Reason (optional)" maxLength={300}
                                aria-label="Reason for pausing" value={pauseReason} onChange={(e) => setPauseReason(e.target.value)} autoFocus />
                              <Button size="sm" variant="destructive" disabled={busy} onClick={() => pauseOrResume(b, true)}><Pause /> Pause</Button>
                              <Button size="sm" variant="ghost" onClick={() => { setConfirmPause(null); setPauseReason(""); }}>Cancel</Button>
                            </span>
                          ) : (
                            <Button size="sm" variant="outline" className="h-8"
                              title="Pause (suspend) this defense: nobody can start it, score it or finalize it until you resume it."
                              aria-label={`Pause ${b.project.group_label} defense`} onClick={() => { setConfirmPause(b.session.id); setPauseReason(""); }}><Pause /> Pause</Button>
                          ))}
                          {!b.session.is_locked && !b.session.started_at && !b.session.paused_at && (confirmStart === b.session.id ? (
                            <span className="flex items-center gap-1">
                              <Button size="sm" disabled={starting === b.session.id} onClick={async () => {
                                setStarting(b.session.id);
                                await ops.startDefense(b.session.id);
                                setStarting(null);
                                setConfirmStart(null);
                                setStartedId(b.session.id);
                              }}><Play /> {starting === b.session.id ? "Starting…" : "Start now"}</Button>
                              <Button size="sm" variant="ghost" onClick={() => setConfirmStart(null)}>Cancel</Button>
                            </span>
                          ) : (
                            <Button size="sm" variant="outline" className="h-8" title="Start the defense: the panel can then enter ratings. This cannot be undone."
                              aria-label={`Start ${b.project.group_label} defense`} onClick={() => setConfirmStart(b.session.id)}><Play /> Start</Button>
                          ))}
                          <Button asChild size="icon" variant="ghost" className="size-8" aria-label={`Open ${b.project.group_label} workspace`}>
                            <Link href={`/defense/${b.session.id}`}><ExternalLink /></Link>
                          </Button>
                          <Button size="icon" variant="ghost" className="size-8" disabled={b.session.is_locked}
                            aria-label={`Edit ${b.project.group_label}`} onClick={() => open({ kind: "edit", id: b.session.id })}><Pencil /></Button>
                          {confirmDelete === b.session.id ? (
                            <span className="flex items-center gap-1">
                              <Button size="sm" variant="destructive" onClick={() => {
                                setConfirmDelete(null);
                                void run(() => ops.deleteSession(b.session.id)).then(setFailure);
                              }}>Delete</Button>
                              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Keep</Button>
                            </span>
                          ) : (
                            <Button size="icon" variant="ghost" className="size-8" disabled={hasScores}
                              title={hasScores ? "Sessions with recorded scores cannot be deleted" : "Delete"}
                              aria-label={`Delete ${b.project.group_label}`} onClick={() => setConfirmDelete(b.session.id)}><Trash2 /></Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ))}
      {sessions.length === 0 && <p className="text-sm text-muted-foreground">No defenses scheduled.</p>}

      <div ref={formRef} className="scroll-mt-4">
        {mode.kind !== "closed" && (
          <Card>
            <CardHeader>
              <CardTitle>{editing ? `Edit — ${editing.project.group_label}: ${editing.project.title}` : "Schedule a Defense"}</CardTitle>
            </CardHeader>
            <CardContent>
              {editing && sessionHasScores(editing) && (
                <p className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  Scoring has started. You can reschedule or add panelists, but the stage and the seats of panelists who already scored are locked.
                </p>
              )}
              <ScheduleForm key={mode.kind === "edit" ? mode.id : `new-${prefill?.id ?? ""}-${fromRequest?.id ?? ""}`} state={state} users={users} editing={editing} busy={busy}
                prefill={mode.kind === "new" && !fromRequest ? prefill ?? undefined : undefined}
                request={mode.kind === "new" ? fromRequest ?? undefined : undefined}
                onSubmit={submit} onCancel={() => { setMode({ kind: "closed" }); setFromRequest(null); onPrefillDone?.(); }} />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
