"use client";
import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Eye, EyeOff, FileCheck2, LogIn, RefreshCw, Send, Upload, XCircle } from "lucide-react";
import { BrandLogo } from "@/components/app/brand";
import { EndorsementBadge } from "@/components/app/endorsement-badge";
import { RegistrationTimeline } from "@/components/app/registration-history";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EMAIL_RE, endorsementFileProblem, MAX_ENDORSEMENT_MB } from "@/lib/admin";
import { useStore } from "@/lib/store";
import type { GroupRegistrationView, RegistrationStatus } from "@/lib/types";
import { fmtDateTime } from "@/lib/utils";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));
const STATUS: Record<RegistrationStatus, { label: string; variant: "warning" | "success" | "destructive" }> = {
  pending: { label: "Pending", variant: "warning" },
  scheduled: { label: "Scheduled", variant: "success" },
  rejected: { label: "Rejected", variant: "destructive" },
};

/** The group checks its registration, reads reviewers' comments and re-uploads a returned endorsement. */
export default function RegistrationStatusPage() {
  const { ops } = useStore();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPw, setShowPw] = React.useState(false);
  const [view, setView] = React.useState<GroupRegistrationView | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [message, setMessage] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [justRegistered, setJustRegistered] = React.useState(false);
  const pwRef = React.useRef<HTMLInputElement>(null);
  // Arriving straight from a successful registration: fill in the email and ask only for the password.
  React.useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const e = q.get("email");
    if (e) { setEmail(e); setTimeout(() => pwRef.current?.focus(), 0); }
    if (q.get("new") === "1") setJustRegistered(true);
  }, []);

  const load = async () => {
    setBusy(true); setError(null);
    try { setView(await ops.groupRegistrationStatus(email, password)); } catch (e) { setError(errorText(e)); setView(null); } finally { setBusy(false); }
  };
  const resubmit = async () => {
    const problem = endorsementFileProblem(file);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      await ops.resubmitEndorsement(email, password, file!, message);
      setFile(null); setMessage(""); setSent(true);
      setView(await ops.groupRegistrationStatus(email, password));
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  const errorLine = error && <p role="alert" className="flex gap-1.5 text-xs text-destructive"><XCircle className="mt-px size-3.5 shrink-0" />{error}</p>;

  return (
    <div className="mx-auto my-10 max-w-2xl px-4">
      <div className="mb-5 flex flex-col items-center gap-2 text-center">
        <BrandLogo size={80} />
        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">JHCSC · School of Computing Studies</p>
        <h1 className="text-lg font-bold uppercase tracking-wider">Registration Status</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          See where your group&apos;s registration is, read your adviser&apos;s and the Program Chair&apos;s comments, and upload a corrected
          endorsement if they ask for one.
        </p>
      </div>

      {justRegistered && !view && (
        <div role="status" className="mx-auto mb-4 max-w-md rounded-md border border-success/40 bg-success/10 p-3 text-xs">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-success"><CheckCircle2 className="size-4" /> Your registration was received.</p>
          <p className="mt-1 text-muted-foreground">
            Enter your group password below to see its status. Come back to this page any time to check for updates:{" "}
            <b className="break-all text-foreground">capstone-defense-dashboard.vercel.app/register/status</b>
          </p>
        </div>
      )}
      {!view ? (
        <Card className="mx-auto max-w-md">
          <CardHeader><CardTitle>Check your registration</CardTitle></CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void load(); }}>
              <div className="space-y-1">
                <Label htmlFor="st-email">Authorized member&apos;s email</Label>
                <Input id="st-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
              </div>
              <div className="space-y-1">
                <Label htmlFor="st-pw">Group password</Label>
                <div className="relative">
                  <Input id="st-pw" ref={pwRef} type={showPw ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} className="pr-9" autoComplete="current-password" />
                  <button type="button" className="absolute inset-y-0 right-2 flex items-center text-muted-foreground"
                    aria-label={showPw ? "Hide password" : "Show password"} onClick={() => setShowPw((v) => !v)}>
                    {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">The password your group set when registering.</p>
              </div>
              <Button type="submit" className="w-full" disabled={busy || !EMAIL_RE.test(email.trim()) || !password}><LogIn /> {busy ? "Checking…" : "Show my registration"}</Button>
              {errorLine}
              <p className="text-center text-xs text-muted-foreground">
                Not registered yet? <Link href="/register" className="text-primary hover:underline">Register your group</Link>
              </p>
            </form>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="normal-case tracking-normal">{view.group_label}: {view.title}</CardTitle>
                <p className="text-xs text-muted-foreground">A.Y. {view.academic_year} · Adviser: {view.adviser_name || "—"} · Registered {fmtDateTime(view.created_at)}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {view.status === "pending" && <EndorsementBadge status={view.endorsement_status} />}
                <Badge variant={STATUS[view.status].variant}>{STATUS[view.status].label}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-xs text-muted-foreground">Members: {view.members.map((m) => m.student_name).join(", ")}</p>
              {view.status === "pending" && view.endorsement_status === "pending" && (
                <div role="status" className="rounded-md border-2 border-warning bg-warning/15 p-3 text-center">
              <p className="text-base font-bold uppercase tracking-wide text-warning">Ask your adviser to verify your defense</p>
              <p className="mt-1 text-xs text-muted-foreground">Your adviser{view.adviser_name ? <> (<b>{view.adviser_name}</b>)</> : null} must sign in to CDEMS and verify your endorsement before the Program Chair can schedule your defense. Check back here after they verify.</p>
            </div>
              )}
              {view.status === "pending" && view.endorsement_status === "verified" && (
                <p className="text-success">Your adviser verified your endorsement. The Program Chair will schedule your defense.</p>
              )}
              {view.status === "scheduled" && (
                <p className="flex items-center gap-1.5 text-success"><CheckCircle2 className="size-4" /> Your defense is scheduled. Sign in on the <Link href="/login" className="underline">sign-in page</Link> with your email and group password.</p>
              )}
              {view.status === "rejected" && (
                <p className="text-destructive">Your registration was rejected. Read the comments below and contact the Program Chair.</p>
              )}
              {sent && <p role="status" className="text-success">Corrected endorsement sent. Your adviser will check it again.</p>}
            </CardContent>
          </Card>

          {view.status === "pending" && view.endorsement_status === "returned" && (
            <Card className="border-destructive/60">
              <CardHeader><CardTitle>Upload a corrected endorsement</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {view.endorsement_note && (
                  <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs"><b>What to fix:</b> {view.endorsement_note}</p>
                )}
                <label htmlFor="st-file" className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed p-3 hover:bg-accent/40">
                  {file ? <FileCheck2 className="size-5 shrink-0 text-success" /> : <Upload className="size-5 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 flex-1">
                    {file ? <><b className="break-all">{file.name}</b> <span className="text-xs text-muted-foreground">· click to change</span></>
                      : <>Choose the corrected file <span className="text-xs text-muted-foreground">(PDF, JPG or PNG, up to {MAX_ENDORSEMENT_MB} MB)</span></>}
                  </span>
                </label>
                <input id="st-file" type="file" className="sr-only" aria-label="Corrected endorsement file"
                  accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <Textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} aria-label="Message to your adviser"
                  placeholder="Optional message to your adviser, e.g. Signed copy attached" />
                <Button disabled={busy || !file} onClick={() => void resubmit()}><Send /> {busy ? "Sending…" : "Resubmit endorsement"}</Button>
                {errorLine}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>History and comments</CardTitle>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void load()}><RefreshCw /> Refresh</Button>
            </CardHeader>
            <CardContent><RegistrationTimeline events={view.events} /></CardContent>
          </Card>
          <Button variant="ghost" size="sm" onClick={() => { setView(null); setPassword(""); setSent(false); setError(null); }}>Sign out of this page</Button>
        </div>
      )}
    </div>
  );
}
