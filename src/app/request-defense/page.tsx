"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Circle, FileText, Loader2, Send, Upload, XCircle } from "lucide-react";
import { BrandLogo } from "@/components/app/brand";
import { ManuscriptUpdater } from "@/components/defense/manuscript-updater";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  CHAPTER_TITLES, chapterRange, EXTRA_PARTS, manuscriptPartLabel, defenseRequestChecklist, FULL_MANUSCRIPT, defenseRequestReady, FACULTY_ROLES, REQUIRED_CHAPTERS, fromManilaInput, MAX_MANUSCRIPT_MB, MIN_ABSTRACT, manuscriptFileProblem,
} from "@/lib/admin";
import { useStore } from "@/lib/store";
import { STAGE_LABEL, type DefenseRequest, type DefenseRequestInput, type DefenseStage } from "@/lib/types";
import { cn, fmtDateTime } from "@/lib/utils";

const STAGES: DefenseStage[] = ["title", "proposal", "final"];
const STATUS: Record<DefenseRequest["status"], { label: string; variant: "warning" | "success" | "muted" }> = {
  pending: { label: "Waiting for the Program Chair", variant: "warning" },
  scheduled: { label: "Scheduled", variant: "success" },
  rejected: { label: "Not approved", variant: "muted" },
  cancelled: { label: "Cancelled", variant: "muted" },
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));

/** The "One PDF file" option (everything in one PDF) is hidden: groups upload one PDF per part. */
const SHOW_SINGLE_PDF = false;

export default function RequestDefensePage() {
  const { state, users, currentUser, ops } = useStore();
  const bundles = Object.values(state.bundles).filter((b) => b.members.some((m) => m.user_id === currentUser.id));
  const project = bundles[0]?.project;
  // Suggest the stage after the group's latest one (a group past its final defense re-requests the final).
  const latest = Math.max(-1, ...bundles.map((b) => STAGES.indexOf(b.session.stage)));
  const nextStage: DefenseStage = STAGES[Math.min(latest + 1, STAGES.length - 1)];

  const [requests, setRequests] = React.useState<DefenseRequest[] | null>(null);
  const [f, setF] = React.useState<DefenseRequestInput | null>(null);
  const [when, setWhen] = React.useState("");
  const [fileNames, setFileNames] = React.useState<Record<string, string>>({});
  const [uploading, setUploading] = React.useState<string | null>(null);
  /** "chapters": one PDF per part · "single": one PDF with everything (hidden: SHOW_SINGLE_PDF). */
  const [mode, setMode] = React.useState<"chapters" | "single">("chapters");
  const [confirmAll, setConfirmAll] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    try { setRequests(await ops.listDefenseRequests()); } catch (e) { setError(errorText(e)); }
  }, [ops]);
  // Demo mode keeps requests in the shared state: reload when they change there too.
  React.useEffect(() => { if (state.hydrated) void reload(); }, [reload, state.hydrated, state.defenseRequests]);
  React.useEffect(() => {
    if (project && !f) {
      setF({ project_id: project.id, stage: nextStage, preferred_at: null, chair_id: "", member_ids: [], manuscript_path: "", chapter_paths: {}, abstract: project.abstract ?? "", note: "" });
    }
  }, [project, f, nextStage]);

  const header = (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <BrandLogo size={48} />
        <div>
          <h1 className="text-lg font-bold uppercase tracking-wider">Request a Defense</h1>
          <p className="text-xs text-muted-foreground">{project ? `${project.group_label} · ${project.title}` : "Your capstone group"}</p>
        </div>
      </div>
      <Button asChild size="sm" variant="ghost"><Link href="/"><ArrowLeft /> Back to dashboard</Link></Button>
    </header>
  );

  if (!state.hydrated) return <p className="p-10 text-center text-sm text-muted-foreground">Loading…</p>;
  if (currentUser.role !== "student" || !project) {
    return (
      <div className="mx-auto my-10 max-w-xl px-4">
        {header}
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Only a capstone group&apos;s account can request a defense, and the group must already be in CDEMS.
        </CardContent></Card>
      </div>
    );
  }

  const pending = requests?.find((r) => r.status === "pending");
  const faculty = users.filter((u) => FACULTY_ROLES.includes(u.role) && u.id !== project.adviser_id && u.show_in_lists !== false)
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const name = (id: string | null) => users.find((u) => u.id === id)?.full_name ?? "—";
  const checklist = f ? [
    ...defenseRequestChecklist(f, project.adviser_id),
    ...(mode === "single" ? [{ label: "Confirmed the PDF has the Preliminaries, all required chapters and the Appendices", ok: confirmAll }] : []),
  ] : [];
  const ready = !!f && defenseRequestReady(f, project.adviser_id) && !uploading && (mode === "chapters" || confirmAll);

  const switchMode = (m: "chapters" | "single") => {
    if (m === mode || !f) return;
    setMode(m); setConfirmAll(false); setFileNames({}); setError(null);
    setF({ ...f, chapter_paths: {}, manuscript_path: "" });
  };
  const uploadFull = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file || !f) return;
    setError(null);
    const problem = manuscriptFileProblem(file);
    if (problem) { setError(problem); input.value = ""; return; }
    setUploading(FULL_MANUSCRIPT);
    try {
      const path = await ops.uploadManuscript(project.id, file);
      setF((cur) => (cur ? { ...cur, chapter_paths: { [FULL_MANUSCRIPT]: path }, manuscript_path: path } : cur));
      setFileNames({ [FULL_MANUSCRIPT]: file.name });
    } catch (e) {
      setError(`Upload failed: ${errorText(e)}`);
    } finally {
      setUploading(null);
    }
  };

  /** One part: "1".."5", "prelim" or "appendix". */
  const upload = async (key: string, input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file || !f) return;
    setError(null);
    const name = /^\d$/.test(key) ? `Chapter ${key}` : manuscriptPartLabel(key);
    const problem = manuscriptFileProblem(file);
    if (problem) { setError(`${name}: ${problem}`); input.value = ""; return; }
    setUploading(key);
    try {
      const path = await ops.uploadManuscript(project.id, file);
      setF((cur) => (cur ? { ...cur, chapter_paths: { ...cur.chapter_paths, [key]: path }, manuscript_path: key === "1" ? path : cur.manuscript_path } : cur));
      setFileNames((n) => ({ ...n, [key]: file.name }));
    } catch (e) {
      setError(`${name} upload failed: ${errorText(e)}`);
    } finally {
      setUploading(null);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f || !ready) return;
    setBusy(true);
    setError(null);
    try {
      await ops.submitDefenseRequest({ ...f, preferred_at: when ? fromManilaInput(when) : null });
      setNotice("Request sent. The Program Chair will confirm the panel and schedule your defense; you will see it on your dashboard.");
      setF(null);
      setWhen("");
      setFileNames({});
      setConfirmAll(false);
      await reload();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto my-8 max-w-3xl space-y-4 px-4">
      {header}
      {notice && <p role="status" className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success">{notice}</p>}

      {requests && requests.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Your requests</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {requests.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-0">
                <span>
                  <b>{STAGE_LABEL[r.stage]}</b>
                  <span className="text-xs text-muted-foreground"> · sent {fmtDateTime(r.created_at)}
                    {r.preferred_at ? ` · preferred ${fmtDateTime(r.preferred_at)}` : ""} · Chair: {name(r.chair_id)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                  {r.status === "pending" && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void ops.cancelDefenseRequest(r.id).then(reload).catch((e) => setError(errorText(e)))}>Cancel</Button>
                  )}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {(pending || Object.keys(project.manuscript_chapters ?? {}).length > 0 || !!project.manuscript_url) && (
        <ManuscriptUpdater project={project} pending={pending} stage={STAGES[Math.max(0, latest)]} onChanged={reload} />
      )}

      {pending ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">
          Your {STAGE_LABEL[pending.stage].toLowerCase()} request is waiting for the Program Chair. You can still replace any manuscript PDF above. You can send a new request after this one is scheduled, or cancel it.
        </CardContent></Card>
      ) : f && (
        <form onSubmit={submit} noValidate className="space-y-4">
          <Card>
            <CardHeader><CardTitle>1 · Defense</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="rq-stage">Defense stage</Label>
                <NativeSelect id="rq-stage" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value as DefenseStage })}>
                  {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rq-when">Preferred date &amp; time (optional)</Label>
                <Input id="rq-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>2 · Proposed panel</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">The Program Chair confirms or changes the panel when scheduling. Your adviser is not listed.</p>
              <div className="space-y-1">
                <Label htmlFor="rq-chair">Defense Chair</Label>
                <NativeSelect id="rq-chair" value={f.chair_id}
                  onChange={(e) => setF({ ...f, chair_id: e.target.value, member_ids: f.member_ids.filter((m) => m !== e.target.value) })}>
                  <option value="">— Choose the Chair —</option>
                  {faculty.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                </NativeSelect>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Panel members (choose at least two)</p>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {faculty.filter((u) => u.id !== f.chair_id).map((u) => {
                    const on = f.member_ids.includes(u.id);
                    return (
                      <li key={u.id}>
                        <label className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm", on && "border-primary bg-primary/10")}>
                          <Checkbox checked={on} onCheckedChange={(v) => setF({ ...f, member_ids: v ? [...f.member_ids, u.id] : f.member_ids.filter((x) => x !== u.id) })} />
                          {u.full_name}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>3 · Required documents</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <p className="text-sm font-medium">Manuscript: Preliminaries, {chapterRange(f.stage)} and Appendices <span className="text-destructive">*</span></p>
                {SHOW_SINGLE_PDF && <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="How to upload the manuscript">
                  {([
                    ["single", "One PDF file", `Preliminaries, ${chapterRange(f.stage)} and Appendices in a single PDF`],
                    ["chapters", "One PDF per chapter", "A separate PDF for the Preliminaries, each chapter and the Appendices"],
                  ] as const).map(([m, title, hint]) => (
                    <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => switchMode(m)}
                      className={cn("rounded-md border p-2.5 text-left text-sm transition-colors", mode === m ? "border-primary bg-primary/10" : "hover:bg-accent")}>
                      <span className="font-medium">{title}</span>
                      <span className="block text-[11px] text-muted-foreground">{hint}</span>
                    </button>
                  ))}
                </div>}
                <p className="text-[11px] text-muted-foreground">
                  Upload <b>one PDF for each part</b>: the Preliminaries, each chapter and the Appendices.{" "}
                  <b>PDF only</b> (up to {MAX_MANUSCRIPT_MB} MB per file). Word, image and other files are not accepted.
                  {f.stage === "title" ? " Title defense: Chapter 1." : f.stage === "proposal" ? " Proposal defense: Chapters 1–3." : " Final defense: Chapters 1–5."}
                </p>
                {mode === "single" && (
                  <div className={cn("space-y-2 rounded-md border p-2", f.chapter_paths[FULL_MANUSCRIPT] ? "border-success/40" : "border-dashed")}>
                    <div className="grid gap-2 sm:grid-cols-[13rem_1fr] sm:items-center">
                      <Label htmlFor="rq-full" className="text-sm">
                        Manuscript PDF <span className="block text-[11px] font-normal text-muted-foreground">Preliminaries, {chapterRange(f.stage)} and Appendices in one file</span>
                      </Label>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input id="rq-full" type="file" accept="application/pdf,.pdf" className="max-w-xs cursor-pointer"
                          aria-label="Manuscript PDF (all chapters)" disabled={!!uploading} onChange={(e) => void uploadFull(e.target)} />
                        {uploading === FULL_MANUSCRIPT && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Uploading…</span>}
                        {uploading !== FULL_MANUSCRIPT && f.chapter_paths[FULL_MANUSCRIPT] && (
                          <span className="flex items-center gap-1 text-xs text-success"><FileText className="size-3.5" /> {fileNames[FULL_MANUSCRIPT] ?? "Manuscript"} uploaded</span>
                        )}
                      </div>
                    </div>
                    <label className="flex items-start gap-2 text-xs">
                      <Checkbox checked={confirmAll} onCheckedChange={(v) => setConfirmAll(!!v)} aria-label="Confirm the PDF contains all required chapters" />
                      <span>I confirm this PDF contains the <b>Preliminaries</b>, <b>{chapterRange(f.stage)}</b> ({REQUIRED_CHAPTERS[f.stage].map((n) => CHAPTER_TITLES[n]).join("; ")}) and the <b>Appendices</b>.</span>
                    </label>
                  </div>
                )}
                {mode === "chapters" && (
                <ul className="space-y-2">
                  {[
                    { key: EXTRA_PARTS[0].key, title: EXTRA_PARTS[0].title, hint: EXTRA_PARTS[0].hint, optional: false },
                    ...REQUIRED_CHAPTERS[f.stage].map((n) => ({ key: String(n), title: `Chapter ${n}`, hint: CHAPTER_TITLES[n], optional: false })),
                    { key: EXTRA_PARTS[1].key, title: EXTRA_PARTS[1].title, hint: EXTRA_PARTS[1].hint, optional: false },
                  ].map(({ key, title, hint, optional }) => {
                    const done = !!f.chapter_paths[key];
                    return (
                      <li key={key} className={cn("grid gap-2 rounded-md border p-2 sm:grid-cols-[13rem_1fr] sm:items-center", done ? "border-success/40" : "border-dashed")}>
                        <Label htmlFor={`rq-part-${key}`} className="text-sm">
                          {title}{optional ? <span className="font-normal text-muted-foreground"> (optional)</span> : <span className="text-destructive"> *</span>}
                          <span className="block text-[11px] font-normal text-muted-foreground">{hint}</span>
                        </Label>
                        <div className="flex flex-wrap items-center gap-2">
                          <Input id={`rq-part-${key}`} type="file" accept="application/pdf,.pdf" className="max-w-xs cursor-pointer"
                            aria-label={`${title} PDF`} disabled={!!uploading} onChange={(e) => void upload(key, e.target)} />
                          {uploading === key && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Uploading…</span>}
                          {uploading !== key && done && (
                            <span className="flex items-center gap-1 text-xs text-success"><FileText className="size-3.5" /> {fileNames[key] ?? title} uploaded</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="rq-abs">Abstract <span className="text-destructive">*</span></Label>
                <Textarea id="rq-abs" rows={6} value={f.abstract} onChange={(e) => setF({ ...f, abstract: e.target.value })}
                  placeholder="Summary of the study: problem, objectives, method and expected results." />
                <p className={cn("text-[11px]", f.abstract.trim().length >= MIN_ABSTRACT ? "text-muted-foreground" : "text-warning")}>
                  {f.abstract.trim().length} characters{f.abstract.trim().length < MIN_ABSTRACT ? ` · at least ${MIN_ABSTRACT} needed` : ""}
                </p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rq-note">Note to the Program Chair (optional)</Label>
                <Input id="rq-note" value={f.note} maxLength={1000} onChange={(e) => setF({ ...f, note: e.target.value })} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-3 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Before you can submit</p>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {checklist.map((c) => (
                  <li key={c.label} className={cn("flex items-center gap-2", c.ok ? "text-success" : "text-muted-foreground")}>
                    {c.ok ? <CheckCircle2 className="size-4" /> : <Circle className="size-4" />} {c.label}
                  </li>
                ))}
              </ul>
              {error && <p role="alert" className="flex gap-1.5 text-xs text-destructive"><XCircle className="mt-px size-3.5 shrink-0" />{error}</p>}
              <Button type="submit" className="w-full" disabled={!ready || busy}
                title={!ready ? "Complete every item above first" : undefined}>
                {uploading ? <Upload /> : <Send />} {busy ? "Sending…" : ready ? "Submit defense request" : "Complete the required items to submit"}
              </Button>
            </CardContent>
          </Card>
        </form>
      )}
    </div>
  );
}
