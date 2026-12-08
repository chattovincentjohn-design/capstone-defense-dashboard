"use client";
import * as React from "react";
import { CheckCircle2, ExternalLink, FileText, Loader2, RefreshCw, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CHAPTER_TITLES, EXTRA_PARTS, FULL_MANUSCRIPT, manuscriptFileProblem, manuscriptPartLabel, REQUIRED_CHAPTERS, sortedManuscriptParts } from "@/lib/admin";
import { useStore } from "@/lib/store";
import type { CapstoneProject, DefenseRequest, DefenseStage } from "@/lib/types";
import { cn, fmtDateTime } from "@/lib/utils";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e));
const partName = (key: string) => (/^\d$/.test(key) ? `Chapter ${key}` : manuscriptPartLabel(key));
const fileNameOf = (src: string) => {
  if (/^https?:/i.test(src)) return "Open the current link";
  const path = src.replace(/^storage:/, "");
  if (path.startsWith("registrations/")) return "Manuscript from your registration";
  return path.split("/").pop()?.replace(/^\d{10,}-/, "") || "Current manuscript";
};

function partHint(key: string) {
  if (key === FULL_MANUSCRIPT) return "The whole manuscript in one PDF";
  return EXTRA_PARTS.find((p) => p.key === key)?.hint ?? CHAPTER_TITLES[Number(key)] ?? "";
}

/**
 * The group replaces any part of its uploaded manuscript with a new PDF.
 * With a pending request the change goes to the request; otherwise to the manuscript the panel reads.
 */
export function ManuscriptUpdater({ project, pending, stage, onChanged }: {
  project: CapstoneProject;
  pending: DefenseRequest | undefined;
  /** The group's latest defense stage (decides which chapters are listed when nothing is pending). */
  stage: DefenseStage;
  onChanged: () => void | Promise<void>;
}) {
  const { ops } = useStore();
  const stored: Record<string, string> = (pending ? pending.chapter_paths : project.manuscript_chapters) ?? {};
  const updatedAt = pending ? pending.manuscript_updated_at : project.manuscript_updated_at;
  /** Registered with one manuscript (a PDF or a link) and no parts yet: replace it as one PDF. */
  const single = !pending && !Object.keys(stored).length;
  /** Part key → "storage:<path>", a plain link, or "" when not uploaded yet. */
  const rows: [string, string][] = single
    ? [[FULL_MANUSCRIPT, project.manuscript_url ?? ""]]
    : sortedManuscriptParts(Object.fromEntries([...new Set(stored[FULL_MANUSCRIPT] ? [FULL_MANUSCRIPT]
        : ["prelim", ...REQUIRED_CHAPTERS[pending?.stage ?? stage].map(String), ...Object.keys(stored).filter((k) => /^\d$/.test(k)), "appendix"])]
        .map((k) => [k, stored[k] ? `storage:${stored[k]}` : ""])));

  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);

  const view = (src: string) => {
    setError(null);
    const tab = window.open("", "_blank");
    ops.manuscriptLink(src)
      .then((u) => { if (tab) tab.location.href = u; else window.open(u, "_blank", "noopener"); })
      .catch((e) => { tab?.close(); setError(errorText(e)); });
  };

  const replace = async (key: string, input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    const label = partName(key);
    setError(null); setDone(null);
    const problem = manuscriptFileProblem(file);
    if (problem) { setError(`${label}: ${problem}`); input.value = ""; return; }
    setBusy(key);
    try {
      const path = await ops.uploadManuscript(project.id, file);
      await ops.updateManuscript(project.id, { [key]: path });
      setDone(`${label} updated with “${file.name}”.`);
      await onChanged();
    } catch (e) {
      setError(`${label}: ${errorText(e)}`);
    } finally {
      setBusy(null);
      input.value = "";
    }
  };

  return (
    <Card id="manuscript" className="scroll-mt-4">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2"><FileText className="size-4" /> Your manuscript</CardTitle>
        {updatedAt && <Badge variant="muted">Last updated {fmtDateTime(updatedAt)}</Badge>}
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Need to fix something? Choose <b>Replace</b> and pick the new PDF. {pending
            ? "It replaces that part of your pending request."
            : "The Program Chair and your panel will see the new file right away."}
          {single && " Your group registered with one manuscript file, so the new PDF should contain the whole manuscript."}
        </p>
        <ul className="space-y-2">
          {rows.map(([key, path]) => (
            <li key={key} className={cn("grid gap-2 rounded-md border p-2 sm:grid-cols-[13rem_1fr_auto] sm:items-center", path ? "border-success/40" : "border-dashed")}>
              <div className="text-sm font-medium">
                {single ? "Manuscript (one PDF)" : partName(key)}
                <span className="block text-[11px] font-normal text-muted-foreground">{partHint(key)}</span>
              </div>
              <div className="min-w-0 text-xs">
                {busy === key ? (
                  <span className="flex items-center gap-1 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Uploading…</span>
                ) : path ? (
                  <button type="button" onClick={() => view(path)} className="flex max-w-full items-center gap-1 truncate text-primary underline-offset-2 hover:underline">
                    <ExternalLink className="size-3.5 shrink-0" /> <span className="truncate">{fileNameOf(path)}</span>
                  </button>
                ) : (
                  <span className="text-warning">Not uploaded yet</span>
                )}
              </div>
              <Button asChild size="sm" variant="outline" className={cn(busy && "pointer-events-none opacity-50")}>
                <label className="cursor-pointer">
                  <RefreshCw /> {path ? "Replace" : "Upload"}
                  <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={!!busy}
                    aria-label={`${path ? "Replace" : "Upload"} ${partName(key)} PDF`} onChange={(e) => void replace(key, e.target)} />
                </label>
              </Button>
            </li>
          ))}
        </ul>
        {done && <p role="status" className="flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="size-3.5" />{done}</p>}
        {error && <p role="alert" className="flex gap-1.5 text-xs text-destructive"><XCircle className="mt-px size-3.5 shrink-0" />{error}</p>}
      </CardContent>
    </Card>
  );
}
