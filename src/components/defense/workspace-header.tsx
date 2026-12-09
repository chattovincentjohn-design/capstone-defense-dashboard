"use client";
import { BrandLogo } from "@/components/app/brand";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Lock, Menu } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WhenWhere } from "@/components/app/when-where";
import { DefenseTimer } from "./defense-timer";
import { panelState } from "./panel-status";
import { RoleSwitcher } from "./role-switcher";
import { STAGE_LABEL, VERDICT_LABEL, type SessionBundle, type User } from "@/lib/types";
import type { TimerAction, TimerPhase } from "@/lib/timer";
import { fmtDateTime } from "@/lib/utils";

export function WorkspaceHeader({ bundle, order, userById, canControlTimer = false, onTimer }: {
  bundle: SessionBundle; order: string[]; userById: (id: string) => User | undefined;
  /** Defense Chair (or Program Chair) controls the shared timer. */
  canControlTimer?: boolean;
  onTimer?: (action: TimerAction, phases?: TimerPhase[]) => Promise<void> | void;
}) {
  const { session, project, members, assignments } = bundle;
  const idx = order.indexOf(session.id);
  const prev = order[(idx - 1 + order.length) % order.length];
  const next = order[(idx + 1) % order.length];

  return (
    <header className="relative z-40 border-b bg-card/80 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-3 py-2">
        <Button asChild size="icon" variant="ghost" aria-label="All sessions"><Link href="/"><Menu /></Link></Button>
        <h1 className="flex flex-1 items-center justify-center gap-2 text-center text-sm font-bold uppercase tracking-wider sm:text-lg">
          <BrandLogo size={32} /> <span className="hidden lg:inline">Capstone Defense Evaluation and Management System (CDEMS)</span><span className="lg:hidden">CDEMS</span>
        </h1>
        <RoleSwitcher />
      </div>

      <WhenWhere iso={session.scheduled_at} room={session.room_or_link}
        className="justify-center border-b bg-primary/5 px-4 py-2" />

      <div className="grid gap-3 px-4 py-3 lg:grid-cols-[1fr_auto_1fr] lg:items-center">
        <div className="space-y-1 text-sm">
          <p><span className="text-muted-foreground">Proponents: </span>{members.map((m) => m.student_name).join(", ")}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">Panel:</span>
            {assignments.map((a) => {
              const st = panelState(a, bundle);
              const name = userById(a.faculty_id)?.full_name.split(" ").slice(-1)[0];
              return (
                <Badge key={a.id} variant={st.variant} title={userById(a.faculty_id)?.full_name}>
                  {a.panel_role === "chair" ? "Chair" : "Panel"} {name}: {st.label}
                </Badge>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Badge variant="outline">{STAGE_LABEL[session.stage]}</Badge>
            <h2 className="text-center text-base font-semibold">{project.group_label}: {project.title}</h2>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <DefenseTimer timer={session.timer} locked={session.is_locked} canControl={canControlTimer && !session.paused_at} onAction={(a, ph) => onTimer?.(a, ph)} />
            {session.paused_at && !session.is_locked && (
              <span role="status" className="rounded-md border border-destructive/60 bg-destructive/15 px-3 py-1.5 text-sm font-bold uppercase tracking-wide text-destructive"
                title={session.pause_reason ?? "Paused by the Program Chair"}>⏸ Defense paused</span>
            )}
            <div className="rounded-md border border-primary/40 bg-secondary/50 px-3 py-1.5 text-sm">
              <span className="font-semibold">VERDICT: </span>
              {session.verdict ? (
                <span className="text-success">{VERDICT_LABEL[session.verdict]}</span>
              ) : (
                <span className="text-warning">(Draft Pending)</span>
              )}
              {session.is_locked && <Lock className="ml-1.5 inline size-3.5 text-success" aria-label="Locked" />}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button asChild variant="outline" size="sm"><Link href={`/defense/${prev}`}><ChevronLeft /> Prev</Link></Button>
          <Button asChild variant="outline" size="sm"><Link href={`/defense/${next}`}>Next <ChevronRight /></Link></Button>
        </div>
      </div>
    </header>
  );
}
