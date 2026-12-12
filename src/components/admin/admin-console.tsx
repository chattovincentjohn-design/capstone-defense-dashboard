"use client";
import { TopBar } from "@/components/app/brand";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, ClipboardList, GraduationCap, ListChecks, ShieldAlert, UserRound, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RoleSwitcher } from "@/components/defense/role-switcher";
import { useStore } from "@/lib/store";
import type { GroupRegistration } from "@/lib/types";
import { AccountsManager } from "./accounts-manager";
import { GroupAccountsManager } from "./group-accounts-manager";
import { GroupsManager } from "./groups-manager";
import { RegistrationsManager } from "./registrations-manager";
import { RubricEditor } from "./rubric-editor";
import { ScheduleManager } from "./schedule-manager";

export type ConsoleTab = "schedule" | "registrations" | "groups" | "rubric" | "accounts" | "groupAccounts";
const TAB_PATH: Record<ConsoleTab, string> = {
  schedule: "/admin", registrations: "/admin/registrations", groups: "/admin/groups", rubric: "/admin/rubric", accounts: "/admin/accounts", groupAccounts: "/admin/group-accounts",
};

export function AdminConsole({ initialTab = "schedule" }: { initialTab?: ConsoleTab }) {
  const { currentUser, state } = useStore();
  const [tab, setTab] = React.useState<ConsoleTab>(initialTab);
  /** A group's registration waiting to be scheduled (fills in the schedule form). */
  const [prefill, setPrefill] = React.useState<GroupRegistration | null>(null);
  const go = (t: ConsoleTab) => {
    setTab(t);
    window.history.replaceState(null, "", TAB_PATH[t]);
  };

  return (
    <div className="min-h-screen">
      <TopBar left={<Button asChild size="icon" variant="ghost" aria-label="Back to dashboard"><Link href="/"><ArrowLeft /></Link></Button>}>
        <RoleSwitcher />
      </TopBar>

      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        <div className="mb-5">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{currentUser.role === "superadmin" ? "Super admin console" : "Program Chair console"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Defense scheduling · Registrations · Groups · Rubric · Faculty & group accounts</p>
        </div>
        {!state.hydrated ? (
          <p className="p-10 text-center text-sm text-muted-foreground">Loading…</p>
        ) : currentUser.role !== "admin" && currentUser.role !== "superadmin" ? (
          <Card className="mx-auto mt-10 max-w-md">
            <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
              <ShieldAlert className="size-8 text-warning" />
              <p className="font-semibold">Program Chair access only</p>
              <p className="text-sm text-muted-foreground">
                {currentUser.full_name} cannot manage schedules or rubrics. Switch to the Program Chair above to continue.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Tabs value={tab} className="space-y-4" onValueChange={(v) => go(v as ConsoleTab)}>
            <Card className="overflow-hidden">
              <TabsList className="border-0">
                <TabsTrigger value="schedule"><CalendarDays /> Defense Schedule</TabsTrigger>
                <TabsTrigger value="registrations"><ClipboardList /> Registrations</TabsTrigger>
                <TabsTrigger value="groups"><GraduationCap /> Groups</TabsTrigger>
                <TabsTrigger value="rubric"><ListChecks /> Rubric Configuration</TabsTrigger>
                <TabsTrigger value="accounts"><Users /> Faculty Accounts</TabsTrigger>
                <TabsTrigger value="groupAccounts"><UserRound /> Group Accounts</TabsTrigger>
              </TabsList>
            </Card>
            <TabsContent value="schedule">
              <ScheduleManager prefill={prefill} onPrefillDone={() => setPrefill(null)} />
            </TabsContent>
            <TabsContent value="registrations">
              <RegistrationsManager onSchedule={(r) => { setPrefill(r); go("schedule"); }} />
            </TabsContent>
            <TabsContent value="groups"><GroupsManager /></TabsContent>
            <TabsContent value="rubric"><RubricEditor /></TabsContent>
            <TabsContent value="accounts"><AccountsManager audience="faculty" /></TabsContent>
            <TabsContent value="groupAccounts"><GroupAccountsManager /></TabsContent>
          </Tabs>
        )}
      </main>
    </div>
  );
}
