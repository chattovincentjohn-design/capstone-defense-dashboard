"use client";
import * as React from "react";
import { Archive, ExternalLink, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ARCHIVE_CATEGORIES, type ArchiveStatus } from "@/lib/archive";

const read = async (res: Response): Promise<ArchiveStatus> => {
  try { return (await res.json()) as ArchiveStatus; } catch { return { configured: true, error: "CDEMS did not answer. Please try again." }; }
};

/** Program Chair: puts a passed final defense into the Capstone Research Archive. */
export function SendToArchive({ sessionId, openRevisions }: { sessionId: string; openRevisions: number }) {
  const [status, setStatus] = React.useState<ArchiveStatus | null>(null);
  const [keywords, setKeywords] = React.useState("");
  const [category, setCategory] = React.useState<string>("WEB_MOBILE");
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const offline = "Could not reach CDEMS. Check your connection and try again.";

  const load = React.useCallback(async () => {
    try {
      const s = await fetch(`/api/archive?session=${sessionId}`).then(read);
      setStatus(s);
      setError(s.error ?? null);
    } catch { setError(offline); }
  }, [sessionId]);
  // Checked again whenever a revision is resolved or reopened.
  React.useEffect(() => { void load(); }, [load, openRevisions]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await fetch("/api/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session: sessionId, keywords, category }) }).then(read);
      if (s.error) setError(s.error); else setStatus(s);
    } catch { setError(offline); }
    setBusy(false);
    setConfirming(false);
  };

  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Archive className="size-4" /> Research Archive</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!status && !error && <p className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Checking the archive…</p>}
        {status && !status.configured && <p className="text-muted-foreground">The link to the archive is not set up yet.</p>}
        {status?.archived && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>This paper is in the archive{status.hasManuscript === false ? ", without a PDF" : ""}.</p>
            <Button asChild size="sm" variant="outline"><a href={status.url} target="_blank" rel="noopener"><ExternalLink /> Open the record</a></Button>
          </div>
        )}
        {status?.configured && status.archived === false && (status.blocked ? (
          <p className="text-muted-foreground">Not ready for the archive: {status.blocked}</p>
        ) : (
          <>
            <p className="text-muted-foreground">Sends the title, abstract, names, adviser and manuscript. The title and abstract become public; the full PDF opens only on an approved request.</p>
            {status.warning && <p className="rounded-md border border-warning/50 bg-warning/10 p-2 text-xs">{status.warning}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="archive-keywords">Keywords, separated by commas</Label>
                <Input id="archive-keywords" value={keywords} onChange={(e) => setKeywords(e.target.value)} maxLength={400} placeholder="e.g. attendance, qr code" /></div>
              <div className="space-y-1"><Label htmlFor="archive-category">Area</Label>
                <NativeSelect id="archive-category" value={category} onChange={(e) => setCategory(e.target.value)}>{ARCHIVE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</NativeSelect></div>
            </div>
            {confirming ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">Send now? It appears in the archive right away.</span>
                <Button size="sm" disabled={busy} onClick={() => void send()}>{busy ? <Loader2 className="animate-spin" /> : <Send />} {busy ? "Sending…" : "Send"}</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
              </div>
            ) : (
              <Button size="sm" disabled={!keywords.trim()} onClick={() => setConfirming(true)}><Send /> Send to archive</Button>
            )}
          </>
        ))}
        {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-destructive">{error}{!status?.configured && <Button size="sm" variant="ghost" onClick={() => void load()}>Try again</Button>}</div>}
      </CardContent>
    </Card>
  );
}
