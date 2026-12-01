"use client";
import * as React from "react";
import { Paperclip } from "lucide-react";
import { useStore } from "@/lib/store";
import type { PanelComment } from "@/lib/types";

/** Link to a comment's attached PDF/Word file (opened through a short-lived private link). */
export function CommentAttachment({ comment }: { comment: Pick<PanelComment, "attachment_path" | "attachment_name"> }) {
  const { ops } = useStore();
  const [error, setError] = React.useState<string | null>(null);
  if (!comment.attachment_path) return null;
  const name = comment.attachment_name || "Attached file";
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        onClick={async () => {
          const tab = window.open("", "_blank");
          setError(null);
          try {
            const url = await ops.commentFileLink(comment.attachment_path!);
            if (tab) tab.location.href = url; else window.location.assign(url);
          } catch (e) {
            tab?.close();
            setError(e instanceof Error ? e.message : String(e));
          }
        }}>
        <Paperclip className="size-3.5" /> {name}
      </button>
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  );
}
