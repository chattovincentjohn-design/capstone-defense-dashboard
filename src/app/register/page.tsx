"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Eye, EyeOff, FileCheck2, KeyRound, Loader2, Plus, Search, Send, Trash2, Upload, X, XCircle } from "lucide-react";
import { BrandLogo } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { endorsementFileProblem, manuscriptFileProblem, MAX_ENDORSEMENT_MB, MAX_GROUP_MEMBERS, MAX_MANUSCRIPT_MB, registrationProblems } from "@/lib/admin";
import { useStore } from "@/lib/store";
import type { MemberInput, RegistrationFormInfo, RegistrationInput } from "@/lib/types";

const blankMember = (): MemberInput => ({ student_name: "", student_number: "", email: "" });
const currentAy = () => {
  const now = new Date();
  const start = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1; // school year starts mid-year
  return `${start}-${start + 1}`;
};
const blank = (): RegistrationInput => ({
  group_label: "", title: "", academic_year: currentAy(), adviser_id: null, adviser_name: "",
  members: [blankMember(), blankMember(), blankMember()], manuscript_url: "", demo_url: "", abstract: "", contact_email: "",
  authorized_index: 0, password: "", endorsement_path: "",
  proposed_chair_id: null, proposed_member_ids: [], proposed_secretary_id: null,
});
const errorText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));

const REDIRECT_SECONDS = 10;

export default function RegisterPage() {
  const { ops, state } = useStore();
  const [code, setCode] = React.useState("");
  const [info, setInfo] = React.useState<RegistrationFormInfo | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [codeError, setCodeError] = React.useState<string | null>(null);
  const [f, setF] = React.useState<RegistrationInput>(blank);
  const [endorsement, setEndorsement] = React.useState<File | null>(null);
  const [msName, setMsName] = React.useState("");
  const [msBusy, setMsBusy] = React.useState(false);
  const [msError, setMsError] = React.useState<string | null>(null);
  const msInput = React.useRef<HTMLInputElement>(null);
  const uploadManuscript = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setMsError(null);
    const problem = manuscriptFileProblem(file);
    if (problem) { setMsError(problem); return; }
    setMsBusy(true);
    try {
      const url = await ops.uploadRegistrationManuscript(file);
      setF((x) => ({ ...x, manuscript_url: url }));
      setMsName(file.name);
    } catch (e) {
      setMsError(errorText(e));
    } finally {
      setMsBusy(false);
    }
  };
  const [attempted, setAttempted] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<RegistrationInput | null>(null);
  // After a successful registration, take the group to its status page so it can follow updates.
  const [redirectIn, setRedirectIn] = React.useState<number | null>(null);
  const statusHref = done ? `/register/status?new=1&email=${encodeURIComponent(done.members[done.authorized_index]?.email ?? "")}` : "/register/status";
  React.useEffect(() => { if (done) setRedirectIn(REDIRECT_SECONDS); }, [done]);
  React.useEffect(() => {
    if (redirectIn === null) return;
    if (redirectIn <= 0) { window.location.assign(statusHref); return; }
    const t = setTimeout(() => setRedirectIn((n) => (n === null ? null : n - 1)), 1000);
    return () => clearTimeout(t);
  }, [redirectIn, statusHref]);

  // Show "closed" before asking for a code.
  const [closed, setClosed] = React.useState(false);
  React.useEffect(() => {
    // The check works signed out; re-run once demo data has loaded from the browser.
    ops.registrationInfo("").then((i) => setClosed(!i.open)).catch(() => setClosed(false));
  }, [ops, state.hydrated]);

  const set = <K extends keyof RegistrationInput>(k: K, v: RegistrationInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const setMember = (i: number, k: keyof MemberInput, v: string) =>
    setF((x) => ({ ...x, members: x.members.map((m, j) => (j === i ? { ...m, [k]: v } : m)) }));

  // Ignore rows the group left completely empty.
  const [confirmPw, setConfirmPw] = React.useState("");
  const [showPw, setShowPw] = React.useState(false);
  // Ignore rows the group left completely empty; the authorized member is picked by row.
  const rows = f.members.map((m, i) => ({ m, i })).filter(({ m }) => m.student_name.trim() || m.student_number.trim() || m.email.trim());
  const filled: RegistrationInput = {
    ...f, members: rows.map((r) => r.m),
    authorized_index: rows.findIndex((r) => r.i === f.authorized_index),
  };
  // Faculty who may sit on the panel: everyone on the adviser list except the group's own adviser.
  const panelPool = (info?.advisers ?? []).filter((a) => a.id !== f.adviser_id);
  const problems = [
    ...registrationProblems(filled),
    ...(f.password.length >= 8 && f.password !== confirmPw ? ["The two passwords do not match."] : []),
    ...[endorsementFileProblem(endorsement)].filter((x): x is string => !!x),
  ];

  const checkCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    setCodeError(null);
    try {
      const i = await ops.registrationInfo(code);
      if (!i.open) { setClosed(true); return; }
      if (!i.valid) { setCodeError("That code is not correct. Ask your Program Chair for the group registration code."); return; }
      setInfo(i);
    } catch (err) {
      setCodeError(errorText(err));
    } finally {
      setChecking(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (problems.length) return;
    setBusy(true);
    setServerError(null);
    try {
      // Upload the endorsement first; the registration is checked against the stored file.
      const endorsement_path = await ops.uploadEndorsement(endorsement!);
      await ops.submitRegistration(code, { ...filled, endorsement_path });
      setEndorsement(null);
      setDone({ ...filled, password: "" });
      setConfirmPw("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setServerError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <div className="mb-5 flex flex-col items-center gap-2 text-center">
      <BrandLogo size={80} />
      <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">JHCSC · School of Computing Studies</p>
      <h1 className="text-lg font-bold uppercase tracking-wider">Group Registration</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Register your capstone group for CDEMS. One submission per group, filled in by the group leader.
      </p>
    </div>
  );

  if (done) {
    return (
      <div className="mx-auto my-10 max-w-xl px-4">
        {header}
        <Card>
          <CardContent className="space-y-3 p-6 text-sm">
            <p className="flex items-center gap-2 text-base font-semibold text-success"><CheckCircle2 className="size-5" /> Registration received</p>
            {redirectIn !== null && (
              <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 p-3 text-xs">
                <span>Taking you to <b>Registration Status</b> in {redirectIn} second{redirectIn === 1 ? "" : "s"}, where you can check for updates.</span>
                <span className="flex gap-2">
                  <Button size="sm" asChild><Link href={statusHref}>Go now</Link></Button>
                  <Button size="sm" variant="ghost" onClick={() => setRedirectIn(null)}>Stay here</Button>
                </span>
              </div>
            )}
            <div role="status" className="rounded-md border-2 border-warning bg-warning/15 p-3 text-center">
              <p className="text-base font-bold uppercase tracking-wide text-warning">Ask your adviser to verify your defense</p>
              <p className="mt-1 text-xs text-muted-foreground">Your capstone adviser{info?.advisers.find((x) => x.id === done.adviser_id) ? <> (<b>{info.advisers.find((x) => x.id === done.adviser_id)!.full_name}</b>)</> : null} must sign in to CDEMS and verify your endorsement before the Program Chair can schedule your defense.</p>
            </div>
            <p><span className="text-muted-foreground">Group:</span> {done.group_label} · {done.title}</p>
            <p><span className="text-muted-foreground">Members:</span> {done.members.map((m) => m.student_name).join(", ")}</p>
            <p><span className="text-muted-foreground">Group account:</span> {done.members[done.authorized_index]?.student_name} ({done.members[done.authorized_index]?.email})</p>
            <p><span className="text-muted-foreground">Endorsement:</span> uploaded · waiting for your adviser to verify it in CDEMS</p>
            <p className="text-muted-foreground">
              Your adviser verifies the endorsement first; then the Program Chair reviews the registration and schedules your defense. Once scheduled, the group account signs in
              with that email and the password you chose, and can see the whole group&apos;s defense, grades and revisions.
              If you made a mistake, contact the Program Chair instead of submitting again.
            </p>
            <p className="text-muted-foreground">
              Follow your registration, read comments and re-upload the endorsement if asked at{" "}
              <Link href={statusHref} className="text-primary hover:underline">Registration Status</Link>, using {done.members[done.authorized_index]?.email} and
              your group password.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild><Link href={statusHref}><Search /> Registration status</Link></Button>
              <Button variant="outline" onClick={() => {
                // Close the tab when the browser allows it; otherwise go to the sign-in page.
                window.close();
                setTimeout(() => window.location.assign("/login"), 150);
              }}><X /> Close</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (closed && !info) {
    return (
      <div className="mx-auto my-10 max-w-md px-4">
        {header}
        <Card>
          <CardContent className="space-y-2 p-6 text-center text-sm">
            <p className="font-semibold">Group registration is closed right now.</p>
            <p className="text-muted-foreground">Ask your Program Chair when it opens.</p>
            <Link href="/login" className="text-xs text-primary hover:underline">Faculty and students: sign in</Link>
            <p className="text-xs"><Link href="/register/status" className="text-primary hover:underline">Already registered? Check your registration status</Link></p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="mx-auto my-10 max-w-md px-4">
        {header}
        <Card>
          <CardHeader><CardTitle>Registration code</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={checkCode} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="reg-code">Enter the code from your Program Chair</Label>
                <Input id="reg-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoFocus placeholder="e.g. SCS-2026" />
              </div>
              <Button type="submit" className="w-full" disabled={checking || !code.trim()}>
                <KeyRound /> {checking ? "Checking…" : "Continue"}
              </Button>
              {codeError && <p role="alert" className="text-xs text-destructive">{codeError}</p>}
              <p className="text-center text-xs text-muted-foreground">
                Already registered? <Link href="/register/status" className="text-primary hover:underline">Check your registration status</Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto my-10 max-w-3xl px-4">
      {header}
      <form onSubmit={submit} noValidate className="space-y-4">
        <Card>
          <CardHeader><CardTitle>1 · Project</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="r-title">Project title</Label>
              <Input id="r-title" value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="Complete title, exactly as on your manuscript" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="r-group">Group name</Label>
              <Input id="r-group" value={f.group_label} onChange={(e) => set("group_label", e.target.value)} placeholder="As assigned, e.g. Group 9" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="r-ay">Academic year</Label>
              <Input id="r-ay" value={f.academic_year} onChange={(e) => set("academic_year", e.target.value)} placeholder="2026-2027" />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="r-adviser">Capstone adviser</Label>
              <NativeSelect id="r-adviser" value={f.adviser_id ?? ""} onChange={(e) => {
                const v = e.target.value || null;
                setF((x) => ({ ...x, adviser_id: v, proposed_chair_id: x.proposed_chair_id === v ? null : x.proposed_chair_id,
                  proposed_member_ids: x.proposed_member_ids.filter((id) => id !== v) }));
              }}>
                <option value="">— Choose your adviser —</option>
                {info.advisers.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </NativeSelect>
              <p className="text-[11px] text-muted-foreground">
                Your adviser verifies your endorsement in CDEMS. Not in the list? Ask them to create their CDEMS account first.
              </p>
            </div>
            <div className="space-y-2 rounded-md border bg-background/40 p-3 sm:col-span-2">
              <p className="text-sm font-medium">Proposed panel and Defense Secretary</p>
              <p className="text-[11px] text-muted-foreground">
                Suggest who will evaluate your defense. The Program Chair confirms or changes them when scheduling. Your adviser is not listed.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="r-chair">Defense Chair</Label>
                  <NativeSelect id="r-chair" value={f.proposed_chair_id ?? ""} onChange={(e) => {
                    const v = e.target.value || null;
                    setF((x) => ({ ...x, proposed_chair_id: v, proposed_member_ids: x.proposed_member_ids.filter((id) => id !== v) }));
                  }}>
                    <option value="">— Choose the Chair —</option>
                    {panelPool.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="r-sec">Defense Secretary</Label>
                  <NativeSelect id="r-sec" value={f.proposed_secretary_id ?? ""} onChange={(e) => set("proposed_secretary_id", e.target.value || null)}>
                    <option value="">— Choose the Secretary —</option>
                    {(info.secretaries ?? []).filter((x) => x.id !== f.proposed_chair_id && !f.proposed_member_ids.includes(x.id))
                      .map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
                  </NativeSelect>
                </div>
              </div>
              <fieldset className="space-y-1">
                <legend className="text-xs font-medium text-muted-foreground">Panel members (choose at least two)</legend>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {panelPool.filter((a) => a.id !== f.proposed_chair_id).map((a) => {
                    const on = f.proposed_member_ids.includes(a.id);
                    return (
                      <li key={a.id}>
                        <label className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${on ? "border-primary bg-primary/10" : ""}`}>
                          <Checkbox checked={on} onCheckedChange={(v) => setF((x) => ({
                            ...x,
                            proposed_member_ids: v ? [...x.proposed_member_ids, a.id] : x.proposed_member_ids.filter((id) => id !== a.id),
                            proposed_secretary_id: v && x.proposed_secretary_id === a.id ? null : x.proposed_secretary_id,
                          }))} />
                          {a.full_name}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="r-ms">Manuscript (PDF)</Label>
              {f.manuscript_url.startsWith("storage:") ? (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-success/40 p-2 text-sm">
                  <FileCheck2 className="size-4 text-success" />
                  <span className="min-w-0 flex-1 break-all">{msName || "Manuscript PDF"} <span className="text-xs text-success">uploaded</span></span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => { set("manuscript_url", ""); setMsName(""); }}><X /> Remove</Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <input ref={msInput} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Upload manuscript PDF"
                    onChange={(e) => void uploadManuscript(e.target)} />
                  <Button type="button" size="sm" variant="outline" disabled={msBusy} onClick={() => msInput.current?.click()}>
                    {msBusy ? <Loader2 className="animate-spin" /> : <Upload />} {msBusy ? "Uploading…" : "Upload PDF"}
                  </Button>
                  <span className="text-xs text-muted-foreground">or paste a link:</span>
                  <Input id="r-ms" type="url" className="min-w-[220px] flex-1" value={f.manuscript_url} onChange={(e) => set("manuscript_url", e.target.value)}
                    aria-label="Manuscript link" />
                </div>
              )}
              {msError && <p role="alert" className="text-xs text-destructive">{msError}</p>}
              <p className="text-[11px] text-muted-foreground">
                Optional. Upload the PDF (up to {MAX_MANUSCRIPT_MB} MB), or paste a link with sharing set to &quot;Anyone at JHCSC with the link can view&quot;.
              </p>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="r-abs">Abstract</Label>
              <Textarea id="r-abs" rows={4} value={f.abstract} onChange={(e) => set("abstract", e.target.value)} placeholder="Short summary of the project (about 150–250 words)" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>2 · Members</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              List every member exactly as on official documents. One member will sign in for the whole group (next section).
            </p>
            <div className="space-y-2">
              {f.members.map((m, i) => (
                <div key={i} className="grid gap-2 rounded-md border bg-background/40 p-2 sm:grid-cols-[1.4fr_1fr_1.4fr_auto] sm:items-center">
                  <Input aria-label={`Member ${i + 1} full name`} value={m.student_name} onChange={(e) => setMember(i, "student_name", e.target.value)} placeholder={`Member ${i + 1}: full name`} />
                  <Input aria-label={`Member ${i + 1} student number`} value={m.student_number} onChange={(e) => setMember(i, "student_number", e.target.value)} placeholder="Student No., e.g. 2022-00811" />
                  <Input aria-label={`Member ${i + 1} email`} type="email" value={m.email} onChange={(e) => setMember(i, "email", e.target.value)} placeholder="Email" />
                  <Button type="button" size="icon" variant="ghost" aria-label={`Remove member ${i + 1}`} disabled={f.members.length === 1}
                    onClick={() => setF((x) => ({
                      ...x, members: x.members.filter((_, j) => j !== i),
                      authorized_index: x.authorized_index === i ? 0 : x.authorized_index > i ? x.authorized_index - 1 : x.authorized_index,
                    }))}><Trash2 /></Button>
                </div>
              ))}
            </div>
            <Button type="button" size="sm" variant="outline" disabled={f.members.length >= MAX_GROUP_MEMBERS}
              onClick={() => setF((x) => ({ ...x, members: [...x.members, blankMember()] }))}><Plus /> Add member</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>3 · Endorsement</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Upload a digital or scanned copy of your <b>signed endorsement</b>. Required: your capstone adviser checks it in CDEMS
              before the Program Chair can schedule your defense.
            </p>
            <label htmlFor="r-endorse" className={`flex cursor-pointer items-center gap-3 rounded-md border border-dashed p-3 text-sm hover:bg-accent/40 ${attempted && endorsementFileProblem(endorsement) ? "border-destructive" : ""}`}>
              {endorsement ? <FileCheck2 className="size-5 shrink-0 text-success" /> : <Upload className="size-5 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1">
                {endorsement
                  ? <><b className="break-all">{endorsement.name}</b> <span className="text-xs text-muted-foreground">({(endorsement.size / 1024 / 1024).toFixed(2)} MB) · click to change</span></>
                  : <>Choose the endorsement file <span className="text-xs text-muted-foreground">(PDF, JPG or PNG, up to {MAX_ENDORSEMENT_MB} MB)</span></>}
              </span>
            </label>
            <input id="r-endorse" type="file" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" className="sr-only"
              aria-label="Endorsement file" onChange={(e) => setEndorsement(e.target.files?.[0] ?? null)} />
            {endorsement && endorsementFileProblem(endorsement) && <p className="text-xs text-destructive">{endorsementFileProblem(endorsement)}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>4 · Group account</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Each group has <b>one</b> CDEMS account. Choose the authorized member who signs in for the group and set its password.
              They sign in with their own email (from the list above).
            </p>
            <div className="space-y-1">
              <Label htmlFor="r-auth">Authorized member</Label>
              <NativeSelect id="r-auth" value={String(f.authorized_index)} onChange={(e) => set("authorized_index", Number(e.target.value))}>
                {f.members.map((m, i) => (
                  <option key={i} value={i}>{m.student_name.trim() || `Member ${i + 1}`}{m.email.trim() ? ` — ${m.email.trim()}` : ""}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="r-pw">Password</Label>
                <div className="relative">
                  <Input id="r-pw" type={showPw ? "text" : "password"} value={f.password} onChange={(e) => set("password", e.target.value)}
                    autoComplete="new-password" className="pr-9" />
                  <button type="button" className="absolute inset-y-0 right-2 flex items-center text-muted-foreground"
                    aria-label={showPw ? "Hide password" : "Show password"} onClick={() => setShowPw((v) => !v)}>
                    {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">At least 8 characters. Keep it within your group.</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="r-pw2">Confirm password</Label>
                <Input id="r-pw2" type={showPw ? "text" : "password"} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
              </div>
            </div>
          </CardContent>
        </Card>

        {((attempted && problems.length > 0) || serverError) && (
          <Card className="border-destructive/60">
            <CardContent className="p-4">
              <ul className="space-y-1 text-xs text-destructive" aria-live="polite">
                {attempted && problems.map((p) => <li key={p} className="flex gap-1.5"><XCircle className="mt-px size-3.5 shrink-0" />{p}</li>)}
                {serverError && <li className="flex gap-1.5"><XCircle className="mt-px size-3.5 shrink-0" />{serverError}</li>}
              </ul>
            </CardContent>
          </Card>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">Check every name and student number. They appear on official documents.</p>
          <Button type="submit" disabled={busy || (attempted && problems.length > 0)}>
            <Send /> {busy ? "Submitting…" : "Submit registration"} {!busy && <ArrowRight />}
          </Button>
        </div>
      </form>
    </div>
  );
}
