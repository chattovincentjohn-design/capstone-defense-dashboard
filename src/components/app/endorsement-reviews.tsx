"use client";
import * as React from "react";
import { CheckCircle2, FileSignature, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useStore } from "@/lib/store";
import type { GroupRegistration } from "@/lib/types";
import { fmtDateTime } from "@/lib/utils";
import { EndorsementBadge, OpenEndorsementButton } from "./endorsement-badge";
import { RegistrationHistory } from "./registration-history";

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));

/**
 * Adviser's dashboard card: groups that named this faculty member as capstone adviser upload an
 * endorsement when they register; the adviser verifies it (or returns it with a reason) here.
 */
export function EndorsementReviews() {
  const { ops, currentUser, state } = useStore();
  const [regs, setRegs] = React.useState<GroupRegistration[] | null>(null);
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [tick, setTick] = React.useState(0);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null);
  const faculty = !!currentUser.id && currentUser.role !== "student";

  const reload = React.useCallback(async () => {
    if (!faculty) return;
    try { setRegs(await ops.listMyAdviseeRegistrations()); } catch { setRegs([]); }
  }, [ops, faculty]);
  React.useEffect(() => { void reload(); }, [reload, state.hydrated, currentUser.id]);

  const open = (regs ?? []).filter((r) => r.status === "pending" && r.endorsement_status !== "none")
    .sort((a, b) => a.created_at.localeCompare(b.created_at)); // earliest first
  if (!faculty || open.length === 0) return null;
  const waiting = open.filter((r) => r.endorsement_status === "pending").length;

  const review = async (r: GroupRegistration, verified: boolean, text: string) => {
    setBusy(r.id); setNotice(null);
    try {
      await ops.reviewEndorsement(r.id, verified, text);
      setNotice({ ok: true, text: verified ? `${r.group_label}'s endorsement is verified. The Program Chair can now schedule them.` : `${r.group_label}'s endorsement was returned.` });
      setNotes((n) => ({ ...n, [r.id]: "" }));
      await reload();
      setTick((t) => t + 1);
    } catch (e) {
      setNotice({ ok: false, text: errText(e) });
    } finally { setBusy(null); }
  };

  return (
    <Card className={waiting ? "border-warning/60" : undefined}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FileSignature className="size-4" /> Endorsements to verify {waiting > 0 && `(${waiting})`}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          These groups named you as their capstone adviser and uploaded an endorsement. Check that it is the one you signed.
          The Program Chair can schedule a group only after you verify it. If something is wrong, write what to fix and return it:
          the group uploads a corrected one.
        </p>
        {notice && <p role={notice.ok ? "status" : "alert"} className={notice.ok ? "text-sm text-success" : "text-sm text-destructive"}>{notice.text}</p>}
        {open.map((r) => (
          <div key={r.id} className="space-y-2 rounded-md border bg-background/40 p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{r.group_label}: {r.title}</p>
                <p className="text-xs text-muted-foreground">
                  {r.members.map((m) => m.student_name).join(", ")} · A.Y. {r.academic_year} · Registered {fmtDateTime(r.created_at)}
                </p>
              </div>
              <EndorsementBadge status={r.endorsement_status} />
            </div>
            {r.endorsement_status === "returned" && (
              <p className="text-xs text-destructive">Returned. Waiting for the group to upload a corrected endorsement.</p>
            )}
            <details className="rounded-md border p-2">
              <summary className="cursor-pointer text-xs font-medium">History and comments</summary>
              <div className="pt-2"><RegistrationHistory registrationId={r.id} refreshKey={tick} /></div>
            </details>
            {r.endorsement_status === "pending" && (
              <>
                <Textarea rows={2} value={notes[r.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                  aria-label={`Comment for ${r.group_label}`}
                  placeholder="Your comment to the group (required to return; optional when verifying), e.g. Not signed, wrong title, unreadable scan" />
                <div className="flex flex-wrap items-center gap-2">
                  <OpenEndorsementButton reg={r} />
                  <Button size="sm" disabled={busy === r.id} onClick={() => void review(r, true, notes[r.id] ?? "")}><CheckCircle2 /> Verify — I endorsed this group</Button>
                  <Button size="sm" variant="outline" disabled={busy === r.id || (notes[r.id] ?? "").trim().length < 5}
                    title={(notes[r.id] ?? "").trim().length < 5 ? "Write a comment first" : undefined}
                    onClick={() => void review(r, false, notes[r.id] ?? "")}><Undo2 /> Return — ask for a new one</Button>
                </div>
              </>
            )}
            {r.endorsement_status === "verified" && <div><OpenEndorsementButton reg={r} /></div>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
