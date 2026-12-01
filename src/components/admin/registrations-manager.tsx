"use client";
import * as React from "react";
import { CalendarPlus, FileWarning, MessageSquare, RotateCcw, ShieldCheck, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { RegistrationHistory } from "@/components/app/registration-history";
import { useStore } from "@/lib/store";
import { AccessCodeCard } from "./access-code-card";
import { EndorsementBadge, OpenEndorsementButton } from "@/components/app/endorsement-badge";
import { endorsementCleared } from "@/lib/admin";
import type { GroupRegistration, RegistrationStatus } from "@/lib/types";
import { fmtDateTime } from "@/lib/utils";

const STATUS_LABEL: Record<RegistrationStatus, string> = { pending: "Pending", scheduled: "Scheduled", rejected: "Rejected" };
const STATUS_VARIANT: Record<RegistrationStatus, "warning" | "success" | "muted"> = { pending: "warning", scheduled: "success", rejected: "muted" };
const errorText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));

export function RegistrationsManager({ onSchedule }: { onSchedule: (r: GroupRegistration) => void }) {
  const { ops, users, state, currentUser } = useStore();
  const [regs, setRegs] = React.useState<GroupRegistration[] | null>(null);
  const [filter, setFilter] = React.useState<RegistrationStatus | "all">("pending");
  const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState<string | null>(null);
  const [comment, setComment] = React.useState<Record<string, string>>({});
  const [tick, setTick] = React.useState(0);

  const reload = React.useCallback(async () => {
    try {
      setRegs(await ops.listRegistrations());
    } catch (e) {
      setNotice({ ok: false, text: `Could not load registrations: ${errorText(e)}` });
    }
  }, [ops]);
  // Demo data lives in the store, so reload when it changes (e.g. a submission from another tab).
  React.useEffect(() => { void reload(); }, [reload, state.hydrated]);

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
      setNotice({ ok: true, text: ok });
      await reload();
      setTick((t) => t + 1);
    } catch (e) {
      setNotice({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  // First come, first served: the earliest registration is at the top.
  const shown = (regs ?? []).filter((r) => filter === "all" || r.status === filter)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const count = (s: RegistrationStatus) => (regs ?? []).filter((r) => r.status === s).length;
  const adviserName = (r: GroupRegistration) => users.find((u) => u.id === r.adviser_id)?.full_name;
  return (
    <div className="space-y-4">
      {notice && (
        <p role="status" className={notice.ok ? "text-sm text-success" : "text-sm text-destructive"}>{notice.text}</p>
      )}

      <AccessCodeCard
        title="Group registration page"
        description="Group leaders fill in their project and members on this page. They need the code below."
        path="/register" prefix="SCS" audience="group leaders"
        load={ops.getRegistrationSettings} save={ops.saveRegistrationSettings} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {regs ? `${count("pending")} pending · ${count("scheduled")} scheduled · ${count("rejected")} rejected` : "Loading…"}
        </p>
        <NativeSelect aria-label="Show registrations" className="h-9 w-44" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="pending">Pending</option>
          <option value="scheduled">Scheduled</option>
          <option value="rejected">Rejected</option>
          <option value="all">All</option>
        </NativeSelect>
      </div>

      {regs && shown.length === 0 && (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
          {filter === "pending" ? "No registrations waiting. New submissions appear here." : "Nothing to show."}
        </CardContent></Card>
      )}

      {shown.map((r) => (
        <Card key={r.id}>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="normal-case tracking-normal">{r.group_label}: {r.title}</CardTitle>
              <p className="text-xs text-muted-foreground">
                A.Y. {r.academic_year} · Submitted {fmtDateTime(r.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {r.status === "pending" && <EndorsementBadge status={r.endorsement_status} />}
              <Badge variant={STATUS_VARIANT[r.status]}>{STATUS_LABEL[r.status]}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              <span className="text-muted-foreground">Group account: </span>
              {r.members[r.authorized_index]?.student_name} <span className="text-xs text-muted-foreground">({r.members[r.authorized_index]?.email})</span>
              {r.status === "pending" && <span className="ml-1 text-xs text-muted-foreground">· password set by the group; created when you schedule</span>}
            </p>
            <p>
              <span className="text-muted-foreground">Adviser: </span>
              {adviserName(r) ?? (r.adviser_name
                ? <>{r.adviser_name} <Badge variant="warning" className="ml-1">No CDEMS account yet</Badge></>
                : "—")}
            </p>
            {r.proposed_chair_id && (
              <p>
                <span className="text-muted-foreground">Proposed panel: </span>
                Chair {users.find((u) => u.id === r.proposed_chair_id)?.full_name ?? "—"}
                {r.proposed_member_ids?.length ? <> · Members {r.proposed_member_ids.map((id) => users.find((u) => u.id === id)?.full_name ?? "—").join(", ")}</> : null}
                {r.proposed_secretary_id && <> · Secretary {users.find((u) => u.id === r.proposed_secretary_id)?.full_name ?? "—"}</>}
                <span className="ml-1 text-xs text-muted-foreground">(you can change it when scheduling)</span>
              </p>
            )}
            {r.endorsement_status !== "none" && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border bg-background/40 p-2 text-xs">
                <OpenEndorsementButton reg={r} />
                {r.endorsement_status === "pending" && <span className="text-muted-foreground">The adviser verifies it from their CDEMS dashboard. You can schedule once it is verified.{currentUser.role === "superadmin" && <> As Super Admin you can also click <b className="text-foreground">Verify for adviser</b> below.</>}</span>}
                {r.endorsement_status === "verified" && <span className="text-success">Verified{r.endorsement_reviewed_at ? ` ${fmtDateTime(r.endorsement_reviewed_at)}` : ""}{r.endorsement_note ? ` · "${r.endorsement_note}"` : ""}</span>}
                {r.endorsement_status === "returned" && <span className="text-destructive">Returned: {r.endorsement_note}. Waiting for the group to upload a corrected endorsement.</span>}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-xs">
                <thead className="text-muted-foreground">
                  <tr className="border-b"><th className="py-1.5 text-left font-medium">Member</th><th className="text-left font-medium">Student No.</th><th className="text-left font-medium">Email</th></tr>
                </thead>
                <tbody>
                  {r.members.map((m) => (
                    <tr key={m.student_number + m.email} className="border-b last:border-0">
                      <td className="py-1.5">{m.student_name}</td><td className="font-mono">{m.student_number}</td><td>{m.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {r.manuscript_url && (
              <p className="text-xs">
                <button type="button" className="text-primary hover:underline" onClick={() => {
                  const tab = window.open("", "_blank");
                  void ops.manuscriptLink(r.manuscript_url).then((u) => { if (tab) tab.location.href = u; else window.open(u, "_blank", "noopener"); })
                    .catch((e) => { tab?.close(); setNotice({ ok: false, text: `Could not open the manuscript: ${errorText(e)}` }); });
                }}>{r.manuscript_url.startsWith("storage:") ? "Manuscript (uploaded PDF) ↗" : "Manuscript ↗"}</button>
              </p>
            )}
            {r.abstract && <p className="whitespace-pre-line rounded-md border bg-background/40 p-2 text-xs text-muted-foreground">{r.abstract}</p>}

            <details className="rounded-md border bg-background/40 p-2">
              <summary className="cursor-pointer text-xs font-medium">History and comments</summary>
              <div className="pt-2"><RegistrationHistory registrationId={r.id} refreshKey={tick} /></div>
            </details>

            <div className="space-y-1.5">
              <Textarea rows={2} value={comment[r.id] ?? ""} onChange={(e) => setComment((c) => ({ ...c, [r.id]: e.target.value }))}
                aria-label={`Comment for ${r.group_label}`}
                placeholder={r.status === "pending" ? "Comment to the group (required for every action below except Schedule)" : "Reason for moving it back to pending"} />
              <p className="text-[11px] text-muted-foreground">The group sees your comment on its registration status page.</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {r.status === "pending" && (
                <>
                  <Button size="sm" disabled={!endorsementCleared(r)} onClick={() => onSchedule(r)}
                    title={endorsementCleared(r) ? undefined : "Waiting for the adviser to verify the endorsement"}><CalendarPlus /> Schedule defense</Button>
                  {currentUser.role === "superadmin" && (r.endorsement_status === "pending" || r.endorsement_status === "returned") && (
                    <Button size="sm" disabled={busy}
                      title="Verify the endorsement on the adviser's behalf (your comment, if any, is recorded)"
                      onClick={() => void act(() => ops.coordinatorRegistrationAction(r.id, "verified",
                        (comment[r.id] ?? "").trim().length >= 5 ? (comment[r.id] ?? "") : "Endorsement verified by the Super Admin on behalf of the adviser."),
                        `${r.group_label}'s endorsement is verified. You can now schedule the defense.`).then(() => setComment((c) => ({ ...c, [r.id]: "" })))}>
                      <ShieldCheck /> Verify for adviser</Button>
                  )}
                  {r.endorsement_status !== "none" && r.endorsement_status !== "returned" && (
                    <Button size="sm" variant="outline" disabled={busy || (comment[r.id] ?? "").trim().length < 5}
                      onClick={() => void act(() => ops.coordinatorRegistrationAction(r.id, "returned", comment[r.id] ?? ""), `${r.group_label} was asked for a new endorsement.`).then(() => setComment((c) => ({ ...c, [r.id]: "" })))}>
                      <FileWarning /> Ask for new endorsement</Button>
                  )}
                  <Button size="sm" variant="outline" disabled={busy || (comment[r.id] ?? "").trim().length < 5}
                    onClick={() => void act(() => ops.coordinatorRegistrationAction(r.id, "rejected", comment[r.id] ?? ""), `${r.group_label}'s registration was rejected.`).then(() => setComment((c) => ({ ...c, [r.id]: "" })))}><X /> Reject</Button>
                </>
              )}
              {r.status !== "pending" && (
                <Button size="sm" variant="outline" disabled={busy || (comment[r.id] ?? "").trim().length < 5}
                  onClick={() => void act(() => ops.coordinatorRegistrationAction(r.id, "reopened", comment[r.id] ?? ""), `${r.group_label} is back in Pending.`).then(() => setComment((c) => ({ ...c, [r.id]: "" })))}><RotateCcw /> Move back to pending</Button>
              )}
              <Button size="sm" variant="ghost" disabled={busy || (comment[r.id] ?? "").trim().length < 5}
                onClick={() => void act(() => ops.coordinatorRegistrationAction(r.id, "comment", comment[r.id] ?? ""), "Comment added.").then(() => setComment((c) => ({ ...c, [r.id]: "" })))}><MessageSquare /> Add comment</Button>
              {confirmDelete === r.id ? (
                <>
                  <span className="text-xs text-muted-foreground">Delete this submission?</span>
                  <Button size="sm" variant="destructive" disabled={busy}
                    onClick={() => void act(() => ops.deleteRegistration(r.id), "Submission deleted.").then(() => setConfirmDelete(null))}>Delete</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Keep</Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(r.id)}><Trash2 /> Delete</Button>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
