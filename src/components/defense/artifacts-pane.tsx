"use client";
import * as React from "react";
import { ExternalLink, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAPTER_TITLES } from "@/lib/admin";
import { useStore } from "@/lib/store";
import type { CapstoneProject } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Manuscript (per chapter when the group uploaded chapters), abstract and demo link. */
export function ArtifactsPane({ project }: { project: CapstoneProject }) {
  const { ops } = useStore();
  const chapters = Object.entries(project.manuscript_chapters ?? {}).sort(([a], [b]) => Number(a) - Number(b));
  const docs: { key: string; label: string; src: string }[] = chapters.length
    ? chapters.map(([n, path]) => ({ key: n, label: `Ch. ${n}`, src: `storage:${path}` }))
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
            <a href={link} target="_blank" rel="noreferrer"><FileText /> Open {current && current.key !== "ms" && chapters.length ? `Chapter ${current.key}` : "Manuscript"}</a>
          </Button>
        )}
        {project.demo_url ? (
          <Button asChild size="sm" variant="outline">
            <a href={project.demo_url} target="_blank" rel="noreferrer"><ExternalLink /> Live System Demo</a>
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">No live demo link (proposal stage)</span>
        )}
      </div>
      {project.abstract && (
        <p className="rounded-md border bg-background/40 p-3 text-sm"><span className="font-semibold">Abstract. </span>{project.abstract}</p>
      )}
      {link ? (
        <iframe src={link} title={current && chapters.length ? `Chapter ${current.key} PDF` : "Manuscript PDF"} className="min-h-[520px] w-full flex-1 rounded-md border bg-white" />
      ) : (
        <p className="text-sm text-muted-foreground">{docs.length ? "Loading…" : "No manuscript uploaded."}</p>
      )}
    </div>
  );
}
