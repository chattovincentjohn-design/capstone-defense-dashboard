"use client";
import * as React from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAPTER_TITLES, FULL_MANUSCRIPT, manuscriptPartLabel, sortedManuscriptParts } from "@/lib/admin";
import { useStore } from "@/lib/store";
import type { CapstoneProject } from "@/lib/types";
import { cn, fmtDateTime } from "@/lib/utils";

/** Manuscript (per chapter when the group uploaded chapters) and abstract. */
export function ArtifactsPane({ project }: { project: CapstoneProject }) {
  const { ops } = useStore();
  const chapters = sortedManuscriptParts(project.manuscript_chapters);
  const docs: { key: string; label: string; src: string }[] = chapters.length
    ? chapters.map(([n, path]) => ({ key: n, label: manuscriptPartLabel(n), src: `storage:${path}` }))
    : project.manuscript_url ? [{ key: "ms", label: "Manuscript", src: project.manuscript_url }] : [];
  const [active, setActive] = React.useState(docs[0]?.key ?? "");
  const current = docs.find((d) => d.key === active) ?? docs[0];

  // Uploaded files are private: turn "storage:…" into a short-lived link.
  const [link, setLink] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!current) { setLink(null); return; }
    if (!current.src.startsWith("storage:")) { setLink(current.src); return; }
    let live = true;
    setLink(null);
    ops.manuscriptLink(current.src).then((u) => live && setLink(u)).catch(() => live && setLink(null));
    return () => { live = false; };
  }, [ops, current?.src]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      {docs.length > 1 && (
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Manuscript chapters">
          {docs.map((d) => (
            <button key={d.key} role="tab" aria-selected={d.key === current?.key} onClick={() => setActive(d.key)}
              title={CHAPTER_TITLES[Number(d.key)] ?? d.label}
              className={cn("rounded-md border px-2.5 py-1 text-xs transition-colors", d.key === current?.key ? "border-primary bg-primary/15 text-primary" : "hover:bg-accent")}>
              {d.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {link && (
          <Button asChild size="sm" variant="outline">
            <a href={link} target="_blank" rel="noreferrer"><FileText /> Open {current && current.key !== "ms" && current.key !== FULL_MANUSCRIPT && chapters.length ? (/^\d$/.test(current.key) ? `Chapter ${current.key}` : current.label) : "Manuscript"}</a>
          </Button>
        )}
        {project.manuscript_updated_at && (
          <span className="rounded-full bg-warning/20 px-2 py-0.5 text-[11px] font-medium text-warning">Updated by the group {fmtDateTime(project.manuscript_updated_at)}</span>
        )}
      </div>
      {project.abstract && (
        <p className="rounded-md border bg-background/40 p-3 text-sm"><span className="font-semibold">Abstract. </span>{project.abstract}</p>
      )}
      {link ? (
        <iframe src={link} title={current && chapters.length && current.key !== FULL_MANUSCRIPT ? `Chapter ${current.key} PDF` : "Manuscript PDF"} className="min-h-[520px] w-full flex-1 rounded-md border bg-white" />
      ) : (
        <p className="text-sm text-muted-foreground">{docs.length ? "Loading…" : "No manuscript uploaded."}</p>
      )}
    </div>
  );
}
