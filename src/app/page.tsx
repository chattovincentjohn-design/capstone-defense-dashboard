"use client";
import { BrandLogo } from "@/components/app/brand";
import { InstallApp } from "@/components/app/install-app";
import { EndorsementReviews } from "@/components/app/endorsement-reviews";
import { DefenseCalendar, useScheduleView, ViewSwitch } from "@/components/app/defense-calendar";
import { WhenWhere } from "@/components/app/when-where";
import Link from "next/link";
import { CalendarClock, FileUp, RotateCcw, Send, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RoleSwitcher } from "@/components/defense/role-switcher";
import { useStore } from "@/lib/store";
import { STAGE_LABEL, VERDICT_LABEL } from "@/lib/types";
import { fmtDateTime } from "@/lib/utils";

export default function Home() {
  const { mode, state, reset, currentUser } = useStore();
  const [view, setView] = useScheduleView("cdems-schedule-view-home");
  const sessions = state.order.map((id) => state.bundles[id]);
  const mine = sessions.filter((b) =>
    currentUser.role === "admin" || currentUser.role === "superadmin" ||
    b.assignments.some((a) => a.faculty_id === currentUser.id) ||
    b.session.secretary_id === currentUser.id ||
    b.project.adviser_id === currentUser.id ||
    b.members.some((m) => m.user_id === currentUser.id));

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandLogo size={56} />
          <div>
          <h1 className="text-xl font-bold uppercase tracking-wider">Capstone Defense Evaluation and Management System (CDEMS)</h1>
          <p className="text-sm text-muted-foreground">
            {mode === "demo" ? "Demo mode · data persists in this browser. Switch identity to test each role." : "Live · changes are shared with the whole panel in real time."}
          </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InstallApp />
          {(currentUser.role === "admin" || currentUser.role === "superadmin") && (
            <Button asChild size="sm" variant="outline"><Link href="/admin"><Settings2 /> {currentUser.role === "superadmin" ? "Super admin console" : "Program Chair console"}</Link></Button>
          )}
          <RoleSwitcher />
        </div>
      </header>

      {currentUser.role === "student" && sessions.some((b) => b.members.some((m) => m.user_id === currentUser.id)) && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-semibold">Ready for your next defense?</p>
              <p className="text-sm text-muted-foreground">Propose your panel, upload the manuscript (PDF) and the abstract. The Program Chair confirms and schedules it.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline"><Link href="/request-defense#manuscript"><FileUp /> Update manuscript</Link></Button>
              <Button asChild><Link href="/request-defense"><Send /> Request a defense</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}

      <EndorsementReviews />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CalendarClock className="size-4" /> Defense Schedule</CardTitle>
          {mine.length > 0 && <ViewSwitch view={view} onChange={setView} />}
          {mode === "demo" && <Button size="sm" variant="ghost" onClick={reset}><RotateCcw /> Reset demo data</Button>}
        </CardHeader>
        <CardContent className="space-y-3">
          {!state.hydrated && <p className="text-sm text-muted-foreground">Loading…</p>}
          {state.hydrated && mine.length === 0 && <p className="text-sm text-muted-foreground">No defense sessions assigned to {currentUser.full_name}.</p>}
          {view === "calendar" && mine.length > 0 && <DefenseCalendar sessions={mine} />}
          {view === "list" && mine.map((b) => (
            <Link key={b.session.id} href={`/defense/${b.session.id}`}
              className="block rounded-md border bg-background/40 p-4 text-foreground transition-colors hover:border-primary">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{STAGE_LABEL[b.session.stage]}</Badge>
                <span className="font-semibold">{b.project.group_label}: {b.project.title}</span>
                {b.session.verdict
                  ? <Badge variant="success" className="ml-auto">{VERDICT_LABEL[b.session.verdict]}</Badge>
                  : b.session.paused_at
                  ? <Badge variant="destructive" className="ml-auto" title={b.session.pause_reason ?? undefined}>Paused{b.session.pause_reason ? ` · ${b.session.pause_reason}` : ""}</Badge>
                  : <Badge variant="warning" className="ml-auto">In progress · {b.assignments.filter((a) => a.has_submitted).length}/{b.assignments.length} submitted</Badge>}
              </div>
              <WhenWhere iso={b.session.scheduled_at} room={b.session.room_or_link} className="mt-2.5 rounded-md border border-primary/30 bg-primary/5 px-3 py-2" />
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
