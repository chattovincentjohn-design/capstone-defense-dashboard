"use client";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import { cn, TIME_ZONE } from "@/lib/utils";

const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TIME_ZONE });

/** Date, time and venue of a defense, large enough to notice at a glance (campus time). */
export function WhenWhere({ iso, room, className, compact = false }: {
  iso: string; room?: string | null; className?: string; compact?: boolean;
}) {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-PH", { weekday: compact ? "short" : "long", month: "long", day: "numeric", year: "numeric", timeZone: TIME_ZONE });
  const time = d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE });
  const now = new Date();
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000));
  const tag = dayKey(d) === today ? "Today" : dayKey(d) === tomorrow ? "Tomorrow" : null;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5", compact ? "text-sm" : "text-base", className)}>
      {tag && (
        <span className={cn("rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wide",
          tag === "Today" ? "bg-warning/20 text-warning" : "bg-primary/20 text-primary")}>{tag}</span>
      )}
      <span className="flex items-center gap-1.5 font-semibold text-foreground"><CalendarDays className="size-4 text-primary" /> {date}</span>
      <span className="flex items-center gap-1.5 font-semibold text-foreground"><Clock className="size-4 text-primary" /> {time}</span>
      <span className={cn("flex min-w-0 items-center gap-1.5 font-semibold", room?.trim() ? "text-foreground" : "text-muted-foreground")}>
        <MapPin className="size-4 shrink-0 text-primary" /> <span className="break-words">{room?.trim() || "Room to be announced"}</span>
      </span>
    </div>
  );
}
