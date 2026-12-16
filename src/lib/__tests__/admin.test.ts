import { describe, expect, it } from "vitest";
import { consolidate } from "../grading";
import { resolveViewer } from "../permissions";
import {
  accountChangeProblem, commentFileProblem, suggestFreeSlots, scheduleConflicts, chapterRange, manuscriptPartLabel, missingChapters, missingParts, sortedManuscriptParts, REQUIRED_CHAPTERS, endorsementCleared, endorsementFileProblem, accountDeleteProblem, defenseRequestChecklist, defenseRequestReady, manuscriptFileProblem, accountProblems, emailChangeProblem, facultySignupProblems, cleanRegistration, codeMatches, generateRegistrationCode, membersToText, registrationProblems, assignableRoles, canManageAccount, assignmentHasScores, gradeVisibleMembers, groupScoringStarted, memberProblems, parseMembers, generateTempPassword, isRubricSyncable, sessionHasScores,
  activeRubric, blendProblems, deleteScheduledSession, fromManilaInput, gradesCsv, rubricProblems, saveStageRubric,
  scheduleSession, toManilaInput, updateScheduledSession, validateSchedule, type ScheduleDraft,
} from "../admin";
import { seedBundles, seedGrading, seedRubric, USERS } from "../mock-data";
import type { State } from "../store";

function state(): State {
  const bundles = seedBundles();
  return {
    bundles: Object.fromEntries(bundles.map((b) => [b.session.id, b])),
    order: bundles.map((b) => b.session.id),
    rubric: seedRubric(),
    grading: seedGrading(),
    accounts: USERS.map((u) => ({ ...u, is_active: true, created_at: null, last_sign_in_at: null })),
    registrations: [],
    registrationSettings: { is_open: true, access_code: "SCS-2026" },
    facultySignupSettings: { is_open: true, access_code: "FAC-2026" },
    groupSignupSettings: { is_open: true, access_code: "GRP-2026" },
    defenseRequests: [],
    reminders: [],
    currentUserId: "u-admin",
    hydrated: true,
  };
}

const draft = (over: Partial<ScheduleDraft> = {}): ScheduleDraft => ({
  projectId: "new",
  newProject: {
    title: "Barangay Health Records", group_label: "Group 9", adviser_id: "u-reyes", academic_year: "2026-2027",
    manuscript_url: "", demo_url: "", abstract: "", members: [{ student_name: "Ana Cruz", student_number: "2022-1" }],
  },
  stage: "title",
  scheduledAt: "2026-12-01T01:00:00.000Z",
  room: "Room 301",
  secretaryId: "u-sec",
  chairId: "u-ramos",
  memberIds: ["u-diaz", "u-gomez"],
  ...over,
});

const errors = (s: State, d: ScheduleDraft) =>
  validateSchedule(d, s, USERS, new Date("2026-11-23")).filter((i) => i.level === "error").map((i) => i.message);

describe("time helpers", () => {
  it("round-trips Manila wall-clock time", () => {
    expect(fromManilaInput("2026-11-23T09:00")).toBe("2026-11-23T01:00:00.000Z");
    expect(toManilaInput("2026-11-23T01:00:00.000Z")).toBe("2026-11-23T09:00");
  });
});

describe("validateSchedule", () => {
  it("accepts a valid new defense", () => {
    expect(errors(state(), draft())).toEqual([]);
  });
  it("blocks adviser on panel, chair duplicated, secretary on panel", () => {
    const e = errors(state(), draft({ memberIds: ["u-reyes", "u-ramos"], secretaryId: "u-diaz", chairId: "u-ramos" }));
    expect(e.some((m) => m.includes("project adviser"))).toBe(true);
    expect(e.some((m) => m.includes("Chair cannot also"))).toBe(true);
    // secretary not on panel here; now put the secretary on the panel
    expect(errors(state(), draft({ secretaryId: "u-gomez" })).some((m) => m.includes("Secretary"))).toBe(true);
  });
  it("blocks a second open defense for the same project and stage", () => {
    expect(errors(state(), draft({ projectId: "p-g4", stage: "final", newProject: undefined })).join()).toMatch(/already has an open/);
  });
  it("lets a defense be scheduled without a room (warning only)", () => {
    const all = validateSchedule(draft({ room: "  " }), state(), USERS, new Date("2026-11-23"));
    expect(all.some((i) => i.level === "error")).toBe(false);
    expect(all.some((i) => i.level === "warning" && i.message.includes("No room yet"))).toBe(true);
  });
  it("warns (does not block) on panel double-booking", () => {
    const w = validateSchedule(draft({ scheduledAt: "2026-11-23T01:30:00.000Z" }), state(), USERS, new Date("2026-11-01"));
    expect(w.some((i) => i.level === "warning" && i.message.includes("also booked"))).toBe(true);
    expect(w.some((i) => i.level === "error" && i.message.includes("also booked"))).toBe(false);
  });
  it("suggests free weekday times that avoid the panel's other defenses", () => {
    const s = state(); // Ramos/Diaz/Gomez booked Mon Nov 23 09:00 and 13:30 PHT
    const slots = suggestFreeSlots({ chairId: "u-ramos", memberIds: ["u-diaz"], secretaryId: "u-sec", room: "" }, s,
      { from: new Date("2026-11-22T04:00:00Z"), count: 20 });
    const firstDay = slots.filter((t) => t.startsWith("2026-11-23"));
    // 09:00 PHT is taken; 11:00 (03:00Z) is free; 13:30 (05:30Z) is taken; nothing before 09:00
    expect(firstDay).toContain("2026-11-23T03:00:00.000Z");
    expect(firstDay).not.toContain("2026-11-23T01:00:00.000Z");
    expect(firstDay).not.toContain("2026-11-23T05:30:00.000Z");
    expect(slots.every((t) => { const h = new Date(new Date(t).getTime() + 8 * 3600_000).getUTCHours(); return h >= 9 && h <= 16; })).toBe(true);
    expect(slots.every((t) => ![0, 6].includes(new Date(new Date(t).getTime() + 8 * 3600_000).getUTCDay()))).toBe(true);
  });
  it("lists schedule conflicts for the calendar", () => {
    const s = state();
    const b = s.bundles["sess-g7-proposal"];
    s.bundles["sess-g7-proposal"] = { ...b, session: { ...b.session, scheduled_at: s.bundles["sess-g4-final"].session.scheduled_at } };
    const c = scheduleConflicts(Object.values(s.bundles), USERS);
    expect(c.get("sess-g7-proposal")!.join(" ")).toMatch(/also at Group 4/);
    expect(scheduleConflicts(Object.values(state().bundles), USERS).size).toBe(0);
  });
  it("prevents removing a panelist who already scored", () => {
    const s = state();
    const e = errors(s, draft({ sessionId: "sess-g4-final", projectId: "p-g4", newProject: undefined, stage: "final", memberIds: ["u-diaz"] }));
    expect(e.some((m) => m.includes("already entered scores"))).toBe(true);
  });
});

describe("scheduleSession / update / delete", () => {
  it("creates a session with a rubric snapshot and attendance", () => {
    const { state: s, sessionId } = scheduleSession(state(), draft(), USERS);
    const b = s.bundles[sessionId];
    expect(b.criteria.map((c) => c.id).sort()).toEqual(activeRubric(s.rubric, "title").map((c) => c.id).sort());
    expect(b.assignments.find((a) => a.panel_role === "chair")?.faculty_id).toBe("u-ramos");
    expect(b.minutes.attendance_json).toHaveLength(5); // 3 panel + adviser + 1 proponent
    expect(s.order.at(-1)).toBe(sessionId);
  });
  it("re-snapshots on stage change and preserves unchanged seats", () => {
    const { state: s, sessionId } = scheduleSession(state(), draft(), USERS);
    const before = s.bundles[sessionId].assignments.find((a) => a.faculty_id === "u-diaz")!.id;
    const projectId = s.bundles[sessionId].project.id;
    const s2 = updateScheduledSession(s, draft({ sessionId, projectId, newProject: undefined, stage: "proposal" }), USERS);
    expect(s2.bundles[sessionId].criteria.every((c) => c.stage === "proposal")).toBe(true);
    expect(s2.bundles[sessionId].assignments.find((a) => a.faculty_id === "u-diaz")!.id).toBe(before);
  });
  it("refuses to delete a scored session", () => {
    expect(() => deleteScheduledSession(state(), "sess-g4-final")).toThrow(/recorded scores/);
    expect(deleteScheduledSession(state(), "sess-g7-proposal").order).not.toContain("sess-g7-proposal");
  });
});

describe("saveStageRubric", () => {
  it("rejects weights that do not total 100", () => {
    const s = state();
    const drafts = activeRubric(s.rubric, "final").map((c) => (c.id === "c-f-g1" ? { ...c, weight_percentage: 11.67 } : c));
    expect(rubricProblems(drafts)[0]).toMatch(/105%/);
    expect(() => saveStageRubric(s, "final", drafts)).toThrow();
  });

  it("versions in-use criteria and leaves scored sessions frozen", () => {
    const s = state();
    const drafts = activeRubric(s.rubric, "final").map((c) =>
      c.id === "c-f-g1" ? { ...c, weight_percentage: 11.67 } : c.id === "c-f-g4" ? { ...c, weight_percentage: 1.67 } : c);
    const { state: s2, report } = saveStageRubric(s, "final", drafts);
    expect(report.versioned).toBe(2);
    expect(report.frozen).toEqual(["sess-g4-final"]);
    expect(s2.rubric.find((c) => c.id === "c-f-g1")!.is_active).toBe(false);
    expect(s2.bundles["sess-g4-final"].criteria.find((c) => c.id === "c-f-g1")!.weight_percentage).toBe(6.67);
    expect(activeRubric(s2.rubric, "final").find((c) => c.criterion_name === "Clarity of defined requirements")!.weight_percentage).toBe(6.67);
    expect(activeRubric(s2.rubric, "final").find((c) => c.criterion_name.startsWith("Correctness of the statement"))!.weight_percentage).toBe(11.67);
  });

  it("syncs unscored sessions and supports add/remove", () => {
    const s = state();
    const drafts = activeRubric(s.rubric, "proposal")
      .filter((c) => c.id !== "c-p-g15")
      .map((c) => (c.id === "c-p-g1" ? { ...c, weight_percentage: 3.34 } : c));
    drafts.push({ id: "new-1", stage: "proposal", scope: "group", criterion_name: "Ethics & Data Privacy", description: "", weight_percentage: 9.99, max_score: 5, sort_order: 16 });
    const { state: s2, report } = saveStageRubric(s, "proposal", drafts);
    // Group 7 is unscored, so its criteria are edited in place (no needless versions)
    expect(report).toMatchObject({ added: 1, retired: 1, updated: 1, versioned: 0, synced: ["sess-g7-proposal"] });
    const names = s2.bundles["sess-g7-proposal"].criteria.map((c) => c.criterion_name);
    expect(names).toContain("Ethics & Data Privacy");
    expect(names).not.toContain("Ability to discuss/revise program modules as required by the panel members");
  });
});

describe("gradesCsv", () => {
  it("exports only locked sessions, one row per student", () => {
    const s = state();
    expect(gradesCsv(Object.values(s.bundles), USERS).split("\r\n")).toHaveLength(1);
    const b = s.bundles["sess-g4-final"];
    b.session = { ...b.session, is_locked: true, verdict: "passed", locked_at: "2026-11-23T03:00:00Z" };
    const lines = gradesCsv([b], USERS).split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain("IoT-Based Smart Agriculture System");
  });
});

describe("per-stage grade blend", () => {
  it("validates shares", () => {
    expect(blendProblems({ groupWeight: 70, individualWeight: 30 })).toEqual([]);
    expect(blendProblems({ groupWeight: 70, individualWeight: 40 })[0]).toMatch(/110%/);
    expect(blendProblems({ groupWeight: NaN, individualWeight: 40 })).toHaveLength(1);
    expect(blendProblems({ groupWeight: 100, individualWeight: 0 })).toEqual([]);
  });

  it("applies a new blend to unscored sessions only", () => {
    const s = state();
    const { state: s2, report } = saveStageRubric(s, "final", activeRubric(s.rubric, "final"), { groupWeight: 70, individualWeight: 30 });
    expect(report.blendChanged).toBe(true);
    expect(s2.grading.final).toEqual({ groupWeight: 70, individualWeight: 30 });
    // Group 4 is scored → keeps 30/70, so its grades do not move
    expect(s2.bundles["sess-g4-final"].session).toMatchObject({ group_weight: 30, individual_weight: 70 });
    expect(consolidate(s2.bundles["sess-g4-final"]).overallPercent).toBe(consolidate(s.bundles["sess-g4-final"]).overallPercent);

    const { state: s3 } = saveStageRubric(s, "proposal", activeRubric(s.rubric, "proposal"), { groupWeight: 50, individualWeight: 50 });
    expect(s3.bundles["sess-g7-proposal"].session).toMatchObject({ group_weight: 50, individual_weight: 50 });
  });

  it("rejects an invalid blend on save", () => {
    const s = state();
    expect(() => saveStageRubric(s, "final", activeRubric(s.rubric, "final"), { groupWeight: 80, individualWeight: 30 })).toThrow(/110%/);
  });

  it("stamps the stage blend on new sessions and on stage change", () => {
    const s = { ...state(), grading: { ...seedGrading(), title: { groupWeight: 80, individualWeight: 20 }, proposal: { groupWeight: 50, individualWeight: 50 } } };
    const { state: s2, sessionId } = scheduleSession(s, draft(), USERS);
    expect(s2.bundles[sessionId].session).toMatchObject({ group_weight: 80, individual_weight: 20 });
    const projectId = s2.bundles[sessionId].project.id;
    const s3 = updateScheduledSession(s2, draft({ sessionId, projectId, newProject: undefined, stage: "proposal" }), USERS);
    expect(s3.bundles[sessionId].session).toMatchObject({ group_weight: 50, individual_weight: 50 });
  });

  it("blocks scheduling when the stage blend is invalid", () => {
    const s = { ...state(), grading: { ...seedGrading(), title: { groupWeight: 90, individualWeight: 20 } } };
    expect(errors(s, draft()).join()).toMatch(/grade blend is not ready/);
  });
});

describe("accounts", () => {
  const existing = USERS.map((u) => ({ ...u, is_active: true, created_at: null, last_sign_in_at: null }));
  it("validates name, email format and duplicates (case-insensitive)", () => {
    expect(accountProblems({ email: "new@school.edu", full_name: "Prof. New", role: "panelist", department: "" }, existing)).toEqual([]);
    expect(accountProblems({ email: "not-an-email", full_name: "", role: "panelist", department: "" }, existing))
      .toEqual(["Full name is required.", "Enter a valid email address."]);
    expect(accountProblems({ email: "  MDIAZ@demo.edu ", full_name: "X", role: "panelist", department: "" }, existing)[0]).toMatch(/already exists/);
  });
  it("generates strong temporary passwords without look-alike characters", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const pw = generateTempPassword();
      expect(pw).toMatch(/^[a-km-np-zA-HJ-NP-Z2-9]{4}-[a-km-np-zA-HJ-NP-Z2-9]{4}-[a-km-np-zA-HJ-NP-Z2-9]{4}$/);
      seen.add(pw);
    }
    expect(seen.size).toBe(200);
  });
  it("stops coordinators from disabling or demoting themselves", () => {
    const admin = existing.find((a) => a.id === "u-admin")!;
    expect(accountChangeProblem(admin, admin, { active: false })).toMatch(/disable your own/);
    expect(accountChangeProblem(admin, admin, { role: "panelist" })).toMatch(/own administrator role/);
    expect(accountChangeProblem(admin, admin, { role: "admin" })).toBeNull();
    const diaz = existing.find((a) => a.id === "u-diaz")!;
    expect(accountChangeProblem(admin, diaz, { active: false })).toBeNull();
    expect(accountChangeProblem(admin, diaz, { role: "chair" })).toBeNull();
  });

  it("only the Super Admin manages Program Chairs", () => {
    const admin = existing.find((a) => a.id === "u-admin")!;
    const sup = existing.find((a) => a.id === "u-super")!;
    const diaz = existing.find((a) => a.id === "u-diaz")!;
    expect(sup.role).toBe("superadmin");
    expect(accountChangeProblem(admin, diaz, { role: "admin" })).toMatch(/Only the Super Admin/);
    expect(accountChangeProblem(admin, sup, { active: false })).toMatch(/Only the Super Admin/);
    expect(accountChangeProblem(sup, admin, { role: "panelist" })).toBeNull();
    expect(accountChangeProblem(sup, diaz, { role: "admin" })).toBeNull();
    expect(accountChangeProblem(sup, sup, { role: "admin" })).toMatch(/own administrator role/);
    expect(assignableRoles(admin)).not.toContain("admin");
    expect(assignableRoles(admin)).not.toContain("superadmin");
    expect(assignableRoles(sup)).toContain("admin");
    expect(canManageAccount(admin, sup)).toBe(false);
    expect(canManageAccount(admin, diaz)).toBe(true);
  });
});

describe("scoring status under blind grading (Program Chair view)", () => {
  // What the Program Chair receives in live mode for Group 4: scores hidden by RLS,
  // but the per-seat "has scored" flags from panel_scoring_status().
  const coordinatorView = () => {
    const s = state();
    const b = s.bundles["sess-g4-final"];
    s.bundles["sess-g4-final"] = { ...b, scores: [], scored_assignment_ids: ["pa-1-ramos", "pa-2-diaz", "pa-3-gomez"] };
    return s;
  };

  it("blocks replacing the chair who has scored, though no scores are visible", () => {
    const s = coordinatorView();
    const e = errors(s, draft({
      sessionId: "sess-g4-final", projectId: "p-g4", newProject: undefined, stage: "final",
      chairId: "u-admin", memberIds: ["u-diaz", "u-gomez"],
    }));
    expect(e.some((m) => m.includes("Dr. Antonio C. Ramos has already entered scores"))).toBe(true);
  });

  it("still allows adding an extra member", () => {
    const s = coordinatorView();
    const e = errors(s, draft({
      sessionId: "sess-g4-final", projectId: "p-g4", newProject: undefined, stage: "final",
      chairId: "u-ramos", memberIds: ["u-diaz", "u-gomez", "u-admin"],
    }));
    expect(e).toEqual([]);
  });

  it("treats the session as started for rubric sync, stage changes and deletion", () => {
    const s = coordinatorView();
    expect(isRubricSyncable(s.bundles["sess-g4-final"])).toBe(false);
    expect(() => deleteScheduledSession(s, "sess-g4-final")).toThrow(/recorded scores/);
    const e = errors(s, draft({ sessionId: "sess-g4-final", projectId: "p-g4", newProject: undefined, stage: "proposal", chairId: "u-ramos", memberIds: ["u-diaz", "u-gomez"] }));
    expect(e.some((m) => m.includes("Stage cannot change"))).toBe(true);
  });

  it("reports seat status from flags or visible scores", () => {
    const b = coordinatorView().bundles["sess-g4-final"];
    expect(assignmentHasScores(b, "pa-3-gomez")).toBe(true);
    expect(assignmentHasScores({ scores: [], scored_assignment_ids: [] }, "pa-3-gomez")).toBe(false);
    expect(sessionHasScores(state().bundles["sess-g7-proposal"])).toBe(false);
  });
});

describe("groups & student privacy", () => {
  it("parses optional emails in member lines", () => {
    expect(parseMembers("Ana Cruz, 2022-1, ACruz@School.edu\nBen Ramos; 2022-2")).toEqual([
      { student_name: "Ana Cruz", student_number: "2022-1", email: "acruz@school.edu" },
      { student_name: "Ben Ramos", student_number: "2022-2", email: "" },
    ]);
  });

  it("validates members", () => {
    const ms = state().bundles["sess-g4-final"].members;
    expect(memberProblems({ student_name: "New", student_number: "2022-9", email: "" }, ms)).toEqual([]);
    expect(memberProblems({ student_name: "", student_number: "2022-00417", email: "x" }, ms))
      .toEqual(["Student name is required.", "Another member already has this student number.", "Enter a valid email address."]);
    expect(memberProblems({ student_name: "Andrea Lim", student_number: "2022-00417", email: "" }, ms, "m-g4-1")).toEqual([]);
  });

  it("locks membership once any defense of the group has scores", () => {
    const s = state();
    expect(groupScoringStarted(Object.values(s.bundles), "p-g4")).toBe(true);
    expect(groupScoringStarted(Object.values(s.bundles), "p-g7")).toBe(false);
  });

  it("the group's account sees every member's grade, like staff", () => {
    const b = state().bundles["sess-g4-final"];
    const andrea = resolveViewer(USERS.find((u) => u.id === "u-stud")!, b);
    expect(gradeVisibleMembers(andrea, b)).toHaveLength(3);
    const adviser = resolveViewer(USERS.find((u) => u.id === "u-reyes")!, b);
    expect(gradeVisibleMembers(adviser, b)).toHaveLength(3);
  });
});

describe("group self-registration", () => {
  const good = {
    group_label: "Group 9", title: "Barangay Health Records System", academic_year: "2026-2027",
    adviser_id: "u-reyes", adviser_name: "", manuscript_url: "https://drive.google.com/x", demo_url: "", abstract: "",
    contact_email: "", authorized_index: 0, password: "groupsecret", endorsement_path: "incoming/x.pdf",
    proposed_chair_id: "u-ramos" as string | null, proposed_member_ids: ["u-diaz", "u-gomez"], proposed_secretary_id: "u-sec" as string | null,
    members: [
      { student_name: "Ana Cruz", student_number: "2022-00811", email: "acruz@jhcsc.edu.ph" },
      { student_name: "Ben Ramos", student_number: "2022-00812", email: "bramos@jhcsc.edu.ph" },
    ],
  };
  it("accepts a complete registration", () => {
    expect(registrationProblems(good)).toEqual([]);
  });
  it("flags missing and malformed fields", () => {
    const p = registrationProblems({ ...good, title: " ", academic_year: "2026-2028", adviser_id: null, password: "short", authorized_index: 5,
      manuscript_url: "drive.google.com", members: [{ student_name: "", student_number: "", email: "nope" }] });
    expect(p.join(" ")).toMatch(/title/);
    expect(p.join(" ")).toMatch(/consecutive/);
    expect(p.join(" ")).toMatch(/adviser/);
    expect(p.join(" ")).toMatch(/at least 8 characters/);
    expect(p.join(" ")).toMatch(/sign in for the group/);
    expect(p.join(" ")).toMatch(/https/);
    expect(p.join(" ")).toMatch(/Member 1: full name/);
    expect(p.join(" ")).toMatch(/student number is required/);
  });
  it("rejects duplicate members and empty groups", () => {
    expect(registrationProblems({ ...good, members: [good.members[0], { ...good.members[1], student_number: "2022-00811" }] }).join(" "))
      .toMatch(/listed twice/);
    expect(registrationProblems({ ...good, members: [] })).toContain("Add at least one member.");
  });
  it("requires a listed adviser (they verify the endorsement)", () => {
    expect(registrationProblems({ ...good, adviser_id: null, adviser_name: "Dr. New Adviser" }).join(" ")).toMatch(/adviser from the list/);
  });
  it("requires a proposed panel and secretary, keeping the adviser off the panel", () => {
    expect(registrationProblems({ ...good, proposed_chair_id: null }).join(" ")).toMatch(/proposed Defense Chair/);
    expect(registrationProblems({ ...good, proposed_member_ids: ["u-diaz"] }).join(" ")).toMatch(/at least two/);
    expect(registrationProblems({ ...good, proposed_member_ids: ["u-diaz", "u-reyes"] }).join(" ")).toMatch(/adviser cannot sit/);
    expect(registrationProblems({ ...good, proposed_secretary_id: null }).join(" ")).toMatch(/Defense Secretary/);
    expect(registrationProblems({ ...good, proposed_secretary_id: "u-diaz" }).join(" ")).toMatch(/cannot sit on the panel/);
  });
  it("checks the endorsement file", () => {
    expect(endorsementFileProblem(null)).toMatch(/Upload/);
    expect(endorsementFileProblem({ name: "endorsement.pdf", type: "application/pdf", size: 200_000 })).toBeNull();
    expect(endorsementFileProblem({ name: "scan.JPG", type: "image/jpeg", size: 2_000_000 })).toBeNull();
    expect(endorsementFileProblem({ name: "scan.png", type: "image/png", size: 1000 })).toBeNull();
    expect(endorsementFileProblem({ name: "letter.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1000 })).toMatch(/PDF, JPG or PNG/);
    expect(endorsementFileProblem({ name: "big.pdf", type: "application/pdf", size: 11 * 1024 * 1024 })).toMatch(/larger than 10 MB/);
    expect(endorsementFileProblem({ name: "empty.pdf", type: "application/pdf", size: 0 })).toMatch(/empty/);
  });
  it("lets the Program Chair schedule only verified (or older) registrations", () => {
    expect(endorsementCleared({ endorsement_status: "verified" })).toBe(true);
    expect(endorsementCleared({ endorsement_status: "none" })).toBe(true);
    expect(endorsementCleared({ endorsement_status: "pending" })).toBe(false);
    expect(endorsementCleared({ endorsement_status: "returned" })).toBe(false);
  });
  it("cleans input and formats members for the schedule form", () => {
    const c = cleanRegistration({ ...good, title: "  Title  ", adviser_name: "ignored" });
    expect(c.title).toBe("Title");
    expect(c.contact_email).toBe("acruz@jhcsc.edu.ph"); // the authorized member
    expect(c.adviser_name).toBe("");
    expect(membersToText(c.members)).toBe("Ana Cruz, 2022-00811, acruz@jhcsc.edu.ph\nBen Ramos, 2022-00812, bramos@jhcsc.edu.ph");
    expect(parseMembers(membersToText(c.members))).toEqual(c.members);
  });
  it("reads proponent lines with a comma in the name or no email", () => {
    expect(parseMembers("Cruz, Ana M., 2024-44001")).toEqual([{ student_name: "Cruz, Ana M.", student_number: "2024-44001", email: "" }]);
    expect(parseMembers("Ben Ramos, 2024-44002, BRamos@jhcsc.edu.ph")).toEqual([{ student_name: "Ben Ramos", student_number: "2024-44002", email: "bramos@jhcsc.edu.ph" }]);
    expect(parseMembers("Lim, Cara\t2024-44003\tcara@x.com")[0]).toMatchObject({ student_name: "Lim, Cara", student_number: "2024-44003" });
  });
  it("matches codes regardless of case and spaces", () => {
    expect(codeMatches(" scs-2026 ", "SCS-2026")).toBe(true);
    expect(codeMatches("SCS-2025", "SCS-2026")).toBe(false);
    expect(codeMatches("", "")).toBe(false);
  });
  it("generates readable, unique registration codes", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generateRegistrationCode();
      expect(c).toMatch(/^SCS-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      seen.add(c);
    }
    expect(seen.size).toBe(200);
  });
});

describe("changing a sign-in email", () => {
  const accounts = [{ id: "a", email: "one@jhcsc.edu.ph" }, { id: "b", email: "two@jhcsc.edu.ph" }];
  it("accepts a new unique email and the same email in another case", () => {
    expect(emailChangeProblem("  New@JHCSC.edu.ph ", "a", accounts)).toBeNull();
    expect(emailChangeProblem("ONE@jhcsc.edu.ph", "a", accounts)).toBeNull();
  });
  it("rejects invalid and taken emails", () => {
    expect(emailChangeProblem("not-an-email", "a", accounts)).toMatch(/valid email/);
    expect(emailChangeProblem("Two@jhcsc.edu.ph", "a", accounts)).toMatch(/already uses/);
  });
});

describe("faculty self sign-up", () => {
  const ok = { full_name: "Prof. Juan P. Santos", email: "jsantos@jhcsc.edu.ph", password: "longenough", role: "panelist" as const, department: "" };
  it("accepts a complete sign-up", () => {
    expect(facultySignupProblems(ok, "longenough")).toEqual([]);
  });
  it("rejects short or mismatched passwords and bad details", () => {
    expect(facultySignupProblems({ ...ok, password: "short" }, "short").join(" ")).toMatch(/at least 8/);
    expect(facultySignupProblems(ok, "different").join(" ")).toMatch(/do not match/);
    expect(facultySignupProblems({ ...ok, email: "x" }, "longenough").join(" ")).toMatch(/valid email/);
    expect(facultySignupProblems({ ...ok, full_name: "J" }, "longenough").join(" ")).toMatch(/full name/);
  });
  it("never allows Program Chair or Super Admin", () => {
    expect(facultySignupProblems({ ...ok, role: "admin" }, "longenough")).toContain("Choose your role.");
    expect(facultySignupProblems({ ...ok, role: "superadmin" }, "longenough")).toContain("Choose your role.");
  });
});

describe("deleting an account", () => {
  const bundles = Object.values(state().bundles);
  it("refuses people on defense records", () => {
    const panelist = bundles[0].assignments[0].faculty_id;
    expect(accountDeleteProblem(panelist, bundles)).toMatch(/Disable the account instead/);
    expect(accountDeleteProblem(bundles[0].project.adviser_id!, bundles)).toMatch(/defense records/);
  });
  it("allows people with no records", () => {
    expect(accountDeleteProblem("someone-new", bundles)).toBeNull();
  });
});

describe("defense requests", () => {
  const base = {
    project_id: "p", stage: "final" as const, preferred_at: null, chair_id: "c", member_ids: ["m1", "m2"],
    manuscript_path: "p/ch1.pdf", abstract: "x".repeat(60), note: "",
    chapter_paths: { prelim: "p/pre.pdf", appendix: "p/app.pdf", "1": "p/ch1.pdf", "2": "p/ch2.pdf", "3": "p/ch3.pdf", "4": "p/ch4.pdf", "5": "p/ch5.pdf" } as Record<string, string>,
  };
  it("is ready only when the chapters, abstract and panel are all there", () => {
    expect(defenseRequestReady(base, "adv")).toBe(true);
    expect(defenseRequestReady({ ...base, chapter_paths: { ...base.chapter_paths, appendix: "" } }, "adv")).toBe(false);
    expect(defenseRequestReady({ ...base, chapter_paths: { "1": "p/ch1.pdf" } }, "adv")).toBe(false);
    expect(defenseRequestReady({ ...base, abstract: "too short" }, "adv")).toBe(false);
    expect(defenseRequestReady({ ...base, chair_id: "" }, "adv")).toBe(false);
    expect(defenseRequestReady({ ...base, member_ids: ["m1"] }, "adv")).toBe(false);
    expect(defenseRequestReady({ ...base, member_ids: ["m1", "adv"] }, "adv")).toBe(false);
  });
  it("lists what is missing", () => {
    const missing = defenseRequestChecklist({ ...base, chapter_paths: { "1": "p/ch1.pdf", "3": "p/ch3.pdf" }, abstract: "" }, null).filter((c) => !c.ok).map((c) => c.label);
    expect(missing.join(" ")).toMatch(/Chapters 1–5 and Appendices .*missing: Preliminaries, Ch\. 2, Ch\. 4, Ch\. 5, Appendices/);
    expect(missing.join(" ")).toMatch(/Abstract/);
  });
  it("requires chapters by stage: title 1, proposal 1–3, final 1–5", () => {
    expect(REQUIRED_CHAPTERS).toEqual({ title: [1], proposal: [1, 2, 3], final: [1, 2, 3, 4, 5] });
    expect(missingChapters({ stage: "title", chapter_paths: { "1": "x.pdf" } })).toEqual([]);
    expect(missingChapters({ stage: "proposal", chapter_paths: { "1": "x.pdf" } })).toEqual([2, 3]);
    expect(chapterRange("proposal")).toBe("Chapters 1–3");
    expect(chapterRange("title")).toBe("Chapter 1");
    expect(missingChapters({ stage: "final", chapter_paths: { full: "p/all.pdf" } })).toEqual([]);
    expect(manuscriptPartLabel("full")).toBe("Full manuscript");
    expect(sortedManuscriptParts({ "2": "b", full: "f", "1": "a" }).map(([k]) => k)).toEqual(["full", "1", "2"]);
    expect(missingParts({ stage: "title", chapter_paths: { "1": "x.pdf" } })).toEqual(["prelim", "appendix"]);
    expect(missingParts({ stage: "proposal", chapter_paths: { prelim: "p.pdf", "1": "x.pdf", appendix: "a.pdf" } })).toEqual(["2", "3"]);
    expect(missingParts({ stage: "final", chapter_paths: { full: "all.pdf" } })).toEqual([]);
    expect(manuscriptPartLabel("prelim")).toBe("Preliminaries");
    expect(manuscriptPartLabel("appendix")).toBe("Appendices");
    expect(sortedManuscriptParts({ appendix: "z", "2": "b", prelim: "p", "1": "a" }).map(([k]) => k)).toEqual(["prelim", "1", "2", "appendix"]);
  });
  it("accepts PDF and Word files as comment attachments", () => {
    expect(commentFileProblem({ name: "marked.pdf", type: "application/pdf", size: 1000 })).toBeNull();
    expect(commentFileProblem({ name: "notes.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1000 })).toBeNull();
    expect(commentFileProblem({ name: "old.doc", type: "application/msword", size: 1000 })).toBeNull();
    expect(commentFileProblem({ name: "photo.jpg", type: "image/jpeg", size: 1000 })).toMatch(/PDF or Word/);
    expect(commentFileProblem({ name: "huge.pdf", type: "application/pdf", size: 26 * 1024 * 1024 })).toMatch(/larger than 25 MB/);
  });
  it("accepts only reasonable PDFs", () => {
    expect(manuscriptFileProblem({ name: "ms.pdf", type: "application/pdf", size: 1000 })).toBeNull();
    expect(manuscriptFileProblem({ name: "ms.docx", type: "application/msword", size: 1000 })).toMatch(/PDF/);
    expect(manuscriptFileProblem({ name: "big.pdf", type: "application/pdf", size: 30 * 1024 * 1024 })).toMatch(/larger/);
    expect(manuscriptFileProblem({ name: "e.pdf", type: "application/pdf", size: 0 })).toMatch(/empty/);
  });
});

describe("starting a defense", () => {
  it("blocks ratings until the Chair or Program Chair starts the defense", async () => {
    const { applyScore } = await import("../store");
    const { canScore, canStartDefense } = await import("../permissions");
    const b = state().bundles["sess-g7-proposal"];
    expect(b.session.started_at ?? null).toBeNull();
    const a = b.assignments[0];
    const panelist = resolveViewer(USERS.find((u) => u.id === a.faculty_id)!, b);
    expect(canScore(panelist, b)).toBe(false);
    expect(applyScore(b, a.id, b.criteria[0].id, null, 4)).toBe(b);   // ignored
    const chair = b.assignments.find((x) => x.panel_role === "chair")!;
    expect(canStartDefense(resolveViewer(USERS.find((u) => u.id === chair.faculty_id)!, b), b)).toBe(true);
    expect(canStartDefense(resolveViewer(USERS.find((u) => u.id === "u-admin")!, b), b)).toBe(true);
    const member = b.assignments.find((x) => x.panel_role === "member")!;
    expect(canStartDefense(resolveViewer(USERS.find((u) => u.id === member.faculty_id)!, b), b)).toBe(false);
    const started = { ...b, session: { ...b.session, started_at: new Date().toISOString() } };
    expect(canScore(resolveViewer(USERS.find((u) => u.id === a.faculty_id)!, started), started)).toBe(true);
  });
});

describe("voice input", () => {
  it("adds dictated phrases with spacing and sentence capitals", async () => {
    const { appendDictation } = await import("../dictation");
    expect(appendDictation("", "update chapter four")).toBe("Update chapter four");
    expect(appendDictation("Update chapter four", "and the figures")).toBe("Update chapter four and the figures");
    expect(appendDictation("Fix the schema.", "add an index")).toBe("Fix the schema. Add an index");
    expect(appendDictation("Keep this ", "   ")).toBe("Keep this ");
  });
});

describe("shared defense timer", () => {
  it("counts down, pauses, moves to the next part and goes into overtime", async () => {
    const { applyTimerAction, remainingSeconds, defaultTimer } = await import("../timer");
    const t0 = 1_000_000_000_000;
    let t = applyTimerAction(null, "start", t0);
    expect(remainingSeconds(t, t0)).toBe(20 * 60);
    expect(remainingSeconds(t, t0 + 90_000)).toBe(20 * 60 - 90);
    t = applyTimerAction(t, "pause", t0 + 90_000);
    expect(t.running).toBe(false);
    expect(remainingSeconds(t, t0 + 999_999)).toBe(20 * 60 - 90);       // frozen while paused
    t = applyTimerAction(t, "start", t0 + 200_000);
    expect(remainingSeconds(t, t0 + 200_000 + 30_000)).toBe(20 * 60 - 120);
    expect(remainingSeconds(t, t0 + 200_000 + 20 * 60_000)).toBeLessThan(0); // overtime
    t = applyTimerAction(t, "next", t0 + 300_000);
    expect(t.phase).toBe(1);
    expect(remainingSeconds(t, t0 + 999_999)).toBe(20 * 60);
    t = applyTimerAction(applyTimerAction(t, "next"), "next");
    expect(t.phase).toBe(0);                                            // wraps around
    expect(defaultTimer().phases.map((p) => p.minutes)).toEqual([20, 20, 15]);
  });
  it("lets the Chair change the parts, within limits", async () => {
    const { applyTimerAction, timerPhaseProblems } = await import("../timer");
    const t = applyTimerAction(null, "configure", 0, [{ label: " Presentation ", minutes: 10 }, { label: "Q&A", minutes: 15 }]);
    expect(t.phases).toEqual([{ label: "Presentation", minutes: 10 }, { label: "Q&A", minutes: 15 }]);
    expect(timerPhaseProblems([])).toContain("Set 1 to 6 parts.");
    expect(timerPhaseProblems([{ label: "", minutes: 0 }]).length).toBe(2);
    expect(() => applyTimerAction(null, "configure", 0, [{ label: "X", minutes: 500 }])).toThrow(/1 to 180/);
  });
});

import { applyTimerAction as timerAct, defaultTimer as freshTimer } from "../timer";
describe("timer stop", () => {
  it("stop ends the countdown and goes back to the first part; start clears it", () => {
    const running = timerAct(timerAct(freshTimer(), "next", 0), "start", 1000);
    const stopped = timerAct(running, "stop", 5000);
    expect(stopped).toMatchObject({ running: false, started_at: null, phase: 0, elapsed: 0, stopped: true });
    expect(timerAct(stopped, "start", 6000)).toMatchObject({ running: true, stopped: false });
  });
});

import { canFinalize as mayFinalize, canOpenDeliberation as mayDeliberate, finalizesOnBehalf as onBehalf } from "../permissions";
describe("Program Chair can finalize for the Defense Chair", () => {
  it("only once every panelist has submitted, and marks it as on behalf", () => {
    const b0 = state().bundles["sess-g4-final"];
    const open = { ...b0, session: { ...b0.session, is_locked: false } };
    const admin = resolveViewer(USERS.find((u) => u.id === "u-admin")!, open);
    const done = { ...open, assignments: open.assignments.map((a) => ({ ...a, has_submitted: true })) };
    const notDone = { ...open, assignments: open.assignments.map((a, i) => ({ ...a, has_submitted: i > 0 })) };
    expect(mayFinalize(admin, done)).toBe(true);
    expect(mayDeliberate(admin, done)).toBe(true);
    expect(mayFinalize(admin, notDone)).toBe(false);
    expect(onBehalf(admin)).toBe(!admin.isChair);
    const student = resolveViewer(USERS.find((u) => u.id === "u-stud")!, done);
    expect(mayFinalize(student, done)).toBe(false);
  });
});

import { applyScore as scoreInto } from "../store";
import { canPauseDefense as mayPause, canScore as mayScore, canStartDefense as mayStart, isPaused as pausedNow } from "../permissions";
describe("pausing a defense", () => {
  it("blocks starting, scoring and finalizing until resumed; only the Program Chair can pause", () => {
    const b0 = state().bundles["sess-g4-final"];
    const open = { ...b0, session: { ...b0.session, is_locked: false, verdict: null, started_at: null } };
    const paused = { ...open, session: { ...open.session, paused_at: "2026-12-09T01:00:00Z", pause_reason: "Panel member ill" } };
    const admin = resolveViewer(USERS.find((u) => u.id === "u-admin")!, paused);
    expect(pausedNow(paused)).toBe(true);
    expect(mayPause(admin, paused)).toBe(true);
    expect(mayStart(admin, paused)).toBe(false);
    expect(mayStart(admin, open)).toBe(true);
    const done = { ...paused, session: { ...paused.session, started_at: "2026-12-09T00:00:00Z" }, assignments: paused.assignments.map((a) => ({ ...a, has_submitted: true })) };
    expect(mayFinalize(admin, done)).toBe(false);
    const startedPaused = { ...paused, session: { ...paused.session, started_at: "2026-12-09T00:00:00Z" }, scores: [] };
    const a = startedPaused.assignments[0];
    const panelist = resolveViewer(USERS.find((u) => u.id === a.faculty_id)!, startedPaused);
    expect(mayScore(panelist, startedPaused)).toBe(false);
    expect(mayPause(panelist, startedPaused)).toBe(panelist.isAdmin);
    const crit = startedPaused.criteria.find((c) => c.scope === "group")!;
    expect(scoreInto(startedPaused, a.id, crit.id, null, 3).scores).toHaveLength(0);
    const resumed = { ...startedPaused, session: { ...startedPaused.session, paused_at: null } };
    expect(scoreInto(resumed, a.id, crit.id, null, 3).scores).toHaveLength(1);
  });
});

import { cleanEmail as tidyEmail } from "../utils";
import { accountProblems as acctProblems } from "../admin";
describe("emails pasted with invisible characters", () => {
  it("strips the hidden left-to-right mark, zero-width spaces and spaces, and lowercases", () => {
    expect(tidyEmail("‎oclatchchen@gmail.com")).toBe("oclatchchen@gmail.com");
    expect(tidyEmail(" Some.One​@Gmail.COM ﻿")).toBe("some.one@gmail.com");
    expect(acctProblems({ full_name: "X", email: "‎a@b.co", role: "panelist", department: "" }, [{ email: "a@b.co" }]))
      .toContain("An account with this email already exists.");
  });
});
