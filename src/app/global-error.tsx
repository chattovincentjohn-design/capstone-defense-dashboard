"use client";
import * as React from "react";
import { isChunkError } from "@/lib/theme";

/** Last-resort error page (replaces the whole layout). Kept plain: no app styles are guaranteed here. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  React.useEffect(() => {
    if (!isChunkError(error)) return;
    try {
      const k = "cdems-chunk-reload";
      if (Date.now() - Number(sessionStorage.getItem(k) || 0) < 30_000) return;
      sessionStorage.setItem(k, String(Date.now()));
    } catch { /* ignore */ }
    window.location.reload();
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: "64px 16px", background: "#f3f3f4", color: "#1d1c1f" }}>
        <h1 style={{ fontSize: 20 }}>CDEMS could not load this page</h1>
        <p style={{ fontSize: 14, color: "#5d5c63" }}>CDEMS may have just been updated. Reload to continue.</p>
        <button onClick={() => window.location.reload()}
          style={{ marginTop: 12, padding: "8px 16px", borderRadius: 8, border: 0, background: "#7a1f2b", color: "#fff", fontSize: 14, cursor: "pointer" }}>
          Reload page
        </button>
      </body>
    </html>
  );
}
