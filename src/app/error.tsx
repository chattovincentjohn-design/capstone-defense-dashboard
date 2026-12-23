"use client";
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { BrandLogo } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { isChunkError } from "@/lib/theme";

/** Shown instead of a blank "Application error" page when something on a page fails. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    console.error(error);
    // A newer CDEMS version was deployed while this page was open: reload once to get it.
    if (isChunkError(error)) {
      try {
        const k = "cdems-chunk-reload";
        if (Date.now() - Number(sessionStorage.getItem(k) || 0) < 30_000) return;
        sessionStorage.setItem(k, String(Date.now()));
      } catch { /* ignore */ }
      window.location.reload();
    }
  }, [error]);
  return (
    <div className="mx-auto my-16 flex max-w-md flex-col items-center gap-3 px-4 text-center">
      <BrandLogo size={72} />
      <h1 className="text-lg font-bold">Something went wrong on this page</h1>
      <p className="text-sm text-muted-foreground">
        CDEMS may have just been updated. Reload the page to continue. Your saved work is not affected.
      </p>
      <div className="flex gap-2">
        <Button onClick={() => window.location.reload()}><RefreshCw /> Reload page</Button>
        <Button variant="outline" onClick={() => reset()}>Try again</Button>
      </div>
    </div>
  );
}
