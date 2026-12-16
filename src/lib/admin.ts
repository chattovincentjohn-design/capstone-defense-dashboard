/**
 * Program Chair (admin) operations as pure state transforms. These mirror the SQL in
 * migrations/20261124000000_admin_scheduling_rubric.sql:
 *  - scheduling snapshots the active rubric into the session
 *  - criteria in use by any session are copy-on-write (retire + new version)
 *  - template changes re-sync only sessions that nobody has scored yet
 */
import { consolidate, DEFAULT_GRADING_CONFIG } from "./grading";
import type { State } from "./store";
import type {
  Account, AccountInput, CapstoneProject, MemberInput, DefenseMinutes, DefenseStage, PanelAssignment, ProjectMember, RubricCriterion,
  DefenseRequestInput, FacultySignupInput, GroupRegistration, RegistrationInput, RubricScope, SessionBundle, StageBlend, User,
} from "./types";
import { STAGE_LABEL, VERDICT_LABEL } from "./types";
import { uid, cleanEmail } from "./utils";

/** Assumed slot length used for double-booking checks. */
export const DEFENSE_SLOT_MINUTES = 120;
export const FACULTY_ROLES: User["role"][] = ["chair", "panelist", "adviser", "admin", "superadmin"];

/** Program Chair or Super Admin: may run the console. */
export const isAdminRole = (role: User["role"]) => role === "admin" || role === "superadmin";

/** Roles this person may hand out. Only the Super Admin can create Program Chairs or other Super Admins. */
export function assignableRoles(actor: Pick<User, "role">): User["role"][] {
  const all: User["role"][] = ["superadmin", "admin", "chair", "panelist", "secretary", "adviser", "student"];
  return actor.role === "superadmin" ? all : all.filter((r) => !isAdminRole(r));
}

/** May this person reset the password of, disable, or edit this account? */
export function canManageAccount(actor: Pick<User, "id" | "role">, target: Pick<User, "id" | "role">) {
  return actor.role === "superadmin" || actor.id === target.id || !isAdminRole(target.role);
}

// ---------------------------------------------------------------------------
// Time helpers — schedules are entered and shown in campus time (UTC+8, no DST)
// ---------------------------------------------------------------------------
export function toManilaInput(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 8 * 3600_000);
  return d.toISOString().slice(0, 16);
}
export function fromManilaInput(local: string): string {
  return new Date(`${local}:00+08:00`).toISOString();
}

// ---------------------------------------------------------------------------
// Rubric
// ---------------------------------------------------------------------------
export function activeRubric(rubric: RubricCriterion[], stage: DefenseStage) {
  return rubric.filter((c) => c.stage === stage && c.is_active !== false).sort((a, b) => a.sort_order - b.sort_order);
}

export function weightTotals(criteria: RubricCriterion[]) {
  const sum = (scope: RubricScope) => {
    const xs = criteria.filter((c) => c.scope === scope);
    return { total: Math.round(xs.reduce((a, c) => a + Number(c.weight_percentage), 0) * 100) / 100, count: xs.length };
  };
  return { group: sum("group"), individual: sum("individual") };
}

export function rubricProblems(criteria: RubricCriterion[]): string[] {
  const p: string[] = [];
  const t = weightTotals(criteria);
  if (t.group.count === 0) p.push("At least one group criterion is required.");
  if (t.group.count && t.group.total !== 100) p.push(`Group weights total ${t.group.total}%, must be 100%.`);
  if (t.individual.count && t.individual.total !== 100) p.push(`Individual weights total ${t.individual.total}%, must be 100%.`);
  for (const c of criteria) {
    if (!c.criterion_name.trim()) p.push("Every criterion needs a name.");
    if (!(c.weight_percentage > 0 && c.weight_percentage <= 100)) p.push(`"${c.criterion_name || "Untitled"}": weight must be between 0 and 100.`);
    if (!(c.max_score > 0)) p.push(`"${c.criterion_name || "Untitled"}": max score must be positive.`);
  }
  return [...new Set(p)];
}

/** Sessions that would pick up template changes: unlocked and nobody has scored. */
/** Has this seat entered any score? Works even when blind grading hides the scores themselves. */
export const assignmentHasScores = (b: Pick<SessionBundle, "scores" | "scored_assignment_ids">, assignmentId: string) =>
  b.scores.some((s) => s.panel_assignment_id === assignmentId) || (b.scored_assignment_ids ?? []).includes(assignmentId);

/** Has anyone on this panel started scoring? */
export const sessionHasScores = (b: Pick<SessionBundle, "scores" | "scored_assignment_ids">) =>
  b.scores.length > 0 || (b.scored_assignment_ids?.length ?? 0) > 0;

export const isRubricSyncable = (b: SessionBundle) => !b.session.is_locked && !sessionHasScores(b);

/** Frozen = referenced by a session whose grades depend on it (scored or locked). Mirrors criterion_is_frozen() in SQL. */
export const isCriterionInUse = (id: string, bundles: SessionBundle[]) =>
  bundles.some((b) => !isRubricSyncable(b) && b.criteria.some((c) => c.id === id));

const snapshot = (rubric: RubricCriterion[], stage: DefenseStage) =>
  activeRubric(rubric, stage).map((c) => {
    const copy = { ...c };
    delete copy.is_active;
    return copy;
  });

// ---------------------------------------------------------------------------
// Final-grade blend (group vs individual), per stage
// ---------------------------------------------------------------------------
export function blendFor(state: Pick<State, "grading">, stage: DefenseStage): StageBlend {
  return state.grading?.[stage] ?? { groupWeight: DEFAULT_GRADING_CONFIG.groupWeight, individualWeight: DEFAULT_GRADING_CONFIG.individualWeight };
}

export function blendProblems(b: StageBlend): string[] {
  const p: string[] = [];
  const ok = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
  if (!ok(b.groupWeight) || !ok(b.individualWeight)) p.push("Group and individual shares must each be between 0% and 100%.");
  else if (Math.round((b.groupWeight + b.individualWeight) * 100) / 100 !== 100) p.push(`Group + individual shares total ${b.groupWeight + b.individualWeight}%, must be 100%.`);
  if (b.groupWeight === 0 && b.individualWeight === 0) p.push("At least one share must be above 0%.");
  return p;
}

export const sessionUsesBlend = (a: StageBlend, s: SessionBundle["session"]) =>
  a.groupWeight === s.group_weight && a.individualWeight === s.individual_weight;

export interface RubricSaveReport {
  updated: number;
  versioned: number;   // in-use criteria retired and re-created
  added: number;
  retired: number;
  synced: string[];    // session ids that received the new rubric
  frozen: string[];    // session ids that keep their snapshot
  blendChanged: boolean;
}

/**
 * Save the full set of criteria for one stage. Drafts whose id starts with "new-" are inserted.
 * Throws if the resulting rubric is invalid.
 */
export function saveStageRubric(
  state: State, stage: DefenseStage, drafts: RubricCriterion[], blend: StageBlend = blendFor(state, stage),
): { state: State; report: RubricSaveReport } {
  const problems = [...blendProblems(blend), ...rubricProblems(drafts)];
  if (problems.length) throw new Error(problems.join(" "));

  const bundles = Object.values(state.bundles);
  const current = activeRubric(state.rubric, stage);
  const prevBlend = blendFor(state, stage);
  const report: RubricSaveReport = {
    updated: 0, versioned: 0, added: 0, retired: 0, synced: [], frozen: [],
    blendChanged: prevBlend.groupWeight !== blend.groupWeight || prevBlend.individualWeight !== blend.individualWeight,
  };
  let rubric = [...state.rubric];
  // In-place edits of description/sort_order are visible in snapshots too (same row in SQL).
  const cosmetic = new Map<string, Pick<RubricCriterion, "description" | "sort_order">>();

  for (const d of drafts) {
    if (d.id.startsWith("new-")) {
      rubric.push({ ...d, id: uid("c"), stage, is_active: true });
      report.added++;
      continue;
    }
    const old = current.find((c) => c.id === d.id);
    if (!old) continue;
    const core = old.criterion_name !== d.criterion_name || old.weight_percentage !== d.weight_percentage || old.max_score !== d.max_score;
    const meta = old.description !== d.description || old.sort_order !== d.sort_order;
    if (!core && !meta) continue;
    if (core && isCriterionInUse(old.id, bundles)) {
      rubric = rubric.map((c) => (c.id === old.id ? { ...c, is_active: false } : c));
      rubric.push({ ...d, id: uid("c"), stage, scope: old.scope, is_active: true });
      report.versioned++;
    } else {
      rubric = rubric.map((c) => (c.id === old.id ? { ...d, stage, scope: old.scope, is_active: true } : c));
      if (!core) cosmetic.set(old.id, { description: d.description, sort_order: d.sort_order });
      report.updated++;
    }
  }
  for (const old of current) {
    if (drafts.some((d) => d.id === old.id)) continue;
    rubric = isCriterionInUse(old.id, bundles)
      ? rubric.map((c) => (c.id === old.id ? { ...c, is_active: false } : c))
      : rubric.filter((c) => c.id !== old.id);
    report.retired++;
  }

  const nextBundles: Record<string, SessionBundle> = {};
  for (const [id, b] of Object.entries(state.bundles)) {
    if (b.session.stage !== stage) { nextBundles[id] = b; continue; }
    if (isRubricSyncable(b)) {
      nextBundles[id] = {
        ...b,
        session: { ...b.session, group_weight: blend.groupWeight, individual_weight: blend.individualWeight },
        criteria: snapshot(rubric, stage),
      };
      report.synced.push(id);
    } else {
      nextBundles[id] = { ...b, criteria: b.criteria.map((c) => (cosmetic.has(c.id) ? { ...c, ...cosmetic.get(c.id)! } : c)) };
      report.frozen.push(id);
    }
  }
  return { state: { ...state, rubric, grading: { ...state.grading, [stage]: blend }, bundles: nextBundles }, report };
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------
export interface NewProjectInput {
  title: string;
  group_label: string;
  adviser_id: string | null;
  academic_year: string;
  manuscript_url: string;
  demo_url: string;
  abstract: string;
  members: { student_name: string; student_number: string; email?: string }[];
}

export interface ScheduleDraft {
  sessionId?: string;            // set when editing
  projectId: string | "new";
  newProject?: NewProjectInput;
  stage: DefenseStage;
  scheduledAt: string;           // ISO
  room: string;
  secretaryId: string | null;
  chairId: string;
  memberIds: string[];
}

export interface Issue { level: "error" | "warning"; message: string }

export function listProjects(state: State) {
  const map = new Map<string, { project: CapstoneProject; members: ProjectMember[] }>();
  for (const id of state.order) {
    const b = state.bundles[id];
    if (b && !map.has(b.project.id)) map.set(b.project.id, { project: b.project, members: b.members });
  }
  return [...map.values()];
}

/** Parse "Name, 2022-00001" lines. */
/** Parse "Name, Student No.[, email]" lines (comma, semicolon or tab separated). */
/**
 * One proponent per line. Fields may be separated by commas, semicolons or tabs, in any order:
 * the email is the part with "@", the student number is the part made of digits (e.g. 2024-44001),
 * and everything else is the name — so "Cruz, Ana M., 2024-44001" works too.
 */
export function parseMembers(text: string) {
  const isNumber = (x: string) => /^[A-Za-z]{0,4}[-\s]?\d[\d\s-]*$/.test(x) && /\d{3,}/.test(x);
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const parts = l.split(/\s*[,;\t]\s*/).filter(Boolean);
    const email = parts.find((x) => x.includes("@")) ?? "";
    const num = [...parts].reverse().find((x) => x !== email && isNumber(x)) ?? "";
    const name = parts.filter((x) => x !== email && x !== num).join(", ");
    return { student_name: name, student_number: num, email: email.toLowerCase() };
  });
}

const overlaps = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) < DEFENSE_SLOT_MINUTES * 60_000;

/**
 * The next free start times (campus time) for a defense: weekdays, 9:00 AM to 4:00 PM on the half hour,
 * at least a defense slot away from every other open defense (any room, any panel), so a time that is
 * already taken on that date is never offered. Returns ISO times; the session being edited is ignored.
 */
export function suggestFreeSlots(
  draft: Pick<ScheduleDraft, "sessionId" | "chairId" | "memberIds" | "secretaryId" | "room">,
  state: State,
  opts: { from?: Date; count?: number; days?: number } = {},
): string[] {
  const count = opts.count ?? 6;
  // Any time already taken by another open defense is left out, whoever and wherever it is.
  const busy = Object.values(state.bundles).filter((b) => !b.session.is_locked && b.session.id !== draft.sessionId)
    .map((b) => new Date(b.session.scheduled_at).getTime());
  const from = opts.from ?? new Date();
  // Start from tomorrow (campus date), 00:00 PHT expressed in UTC.
  const manilaNow = new Date(from.getTime() + 8 * 3600_000);
  const startDay = Date.UTC(manilaNow.getUTCFullYear(), manilaNow.getUTCMonth(), manilaNow.getUTCDate() + 1) - 8 * 3600_000;
  const out: string[] = [];
  for (let d = 0; d < (opts.days ?? 30) && out.length < count; d++) {
    const day = startDay + d * 86_400_000;
    const weekday = new Date(day + 8 * 3600_000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (let m = 9 * 60; m <= 16 * 60 && out.length < count; m += 30) {
      const t = day + m * 60_000;
      if (busy.every((b) => Math.abs(b - t) >= DEFENSE_SLOT_MINUTES * 60_000)) {
        out.push(new Date(t).toISOString());
        m += DEFENSE_SLOT_MINUTES - 30; // offer distinct slots, one defense length apart
      }
    }
  }
  return out;
}

/**
 * Open defenses that clash with another open defense (same room, panelist or secretary less than a
 * defense slot apart). Returns session id → short reasons, for the calendar and the list.
 */
export function scheduleConflicts(bundles: SessionBundle[], users: Pick<User, "id" | "full_name">[]): Map<string, string[]> {
  const open = bundles.filter((b) => !b.session.is_locked);
  const name = (id: string) => users.find((u) => u.id === id)?.full_name ?? "Someone";
  const out = new Map<string, string[]>();
  for (const a of open) {
    const people = new Set([a.session.secretary_id, ...a.assignments.map((x) => x.faculty_id)].filter((x): x is string => !!x));
    for (const b of open) {
      if (a === b || !overlaps(a.session.scheduled_at, b.session.scheduled_at)) continue;
      const reasons: string[] = [];
      const room = (a.session.room_or_link ?? "").trim().toLowerCase();
      if (room && room === (b.session.room_or_link ?? "").trim().toLowerCase()) reasons.push(`same room as ${b.project.group_label}`);
      const shared = [b.session.secretary_id, ...b.assignments.map((x) => x.faculty_id)].filter((x): x is string => !!x && people.has(x));
      [...new Set(shared)].forEach((id) => reasons.push(`${name(id)} also at ${b.project.group_label}`));
      if (reasons.length) out.set(a.session.id, [...(out.get(a.session.id) ?? []), ...reasons]);
    }
  }
  return out;
}

export function validateSchedule(draft: ScheduleDraft, state: State, users: User[], now = new Date()): Issue[] {
  const issues: Issue[] = [];
  const err = (message: string) => issues.push({ level: "error", message });
  const warn = (message: string) => issues.push({ level: "warning", message });
  const name = (id: string) => users.find((u) => u.id === id)?.full_name ?? id;
  const others = Object.values(state.bundles).filter((b) => b.session.id !== draft.sessionId);
  const editing = draft.sessionId ? state.bundles[draft.sessionId] : undefined;

  // project
  let adviserId: string | null = null;
  let projectId = draft.projectId;
  if (draft.projectId === "new") {
    const p = draft.newProject;
    if (!p?.title.trim()) err("Project title is required.");
    if (!p?.group_label.trim()) err("Group label is required.");
    if (!p?.academic_year.trim()) err("Academic year is required.");
    if (!p || p.members.length === 0) err("Add at least one proponent.");
    const nums = (p?.members ?? []).map((m) => m.student_number);
    if (p?.members.some((m) => !m.student_name || !m.student_number)) err('Each proponent line needs "Name, Student No."');
    const badEmail = p?.members.find((m) => m.email && !EMAIL_RE.test(m.email));
    if (badEmail) err(`"${badEmail.email}" is not a valid email address.`);
    if (new Set(nums).size !== nums.length) err("Duplicate student numbers.");
    adviserId = p?.adviser_id ?? null;
    projectId = "";
  } else {
    const proj = listProjects(state).find((x) => x.project.id === draft.projectId);
    if (!proj) err("Select a project.");
    adviserId = proj?.project.adviser_id ?? null;
  }

  // when
  if (!draft.scheduledAt || Number.isNaN(new Date(draft.scheduledAt).getTime())) err("Date and time are required.");
  else if (new Date(draft.scheduledAt) < now && !editing) warn("Scheduled time is in the past.");
  if (!draft.room.trim()) warn("No room yet. You can add it later with Edit; it shows as \"Room to be announced\" until then.");

  // panel
  if (!draft.chairId) err("Assign a Defense Chair.");
  if (draft.memberIds.length === 0) err("Assign at least one panel member.");
  if (draft.memberIds.includes(draft.chairId)) err("The Chair cannot also be listed as a panel member.");
  if (new Set(draft.memberIds).size !== draft.memberIds.length) err("A panel member is listed twice.");
  const panel = [draft.chairId, ...draft.memberIds].filter(Boolean);
  if (draft.secretaryId && panel.includes(draft.secretaryId)) err("The Secretary cannot sit on the panel.");
  if (adviserId && panel.includes(adviserId)) err(`${name(adviserId)} is the project adviser and cannot evaluate it.`);
  if (panel.length < 3) warn("Panels usually have at least 3 evaluators (Chair + 2 members).");

  // duplicate defense for same project/stage
  if (projectId) {
    const dup = others.find((b) => b.project.id === projectId && b.session.stage === draft.stage);
    if (dup && !dup.session.is_locked) err(`This project already has an open ${STAGE_LABEL[draft.stage]} on the schedule.`);
    else if (dup && dup.session.verdict !== "re_defense") warn(`This project already completed its ${STAGE_LABEL[draft.stage]} (${VERDICT_LABEL[dup.session.verdict!]}).`);
  }

  // Double-booking is only a warning: the Program Chair decides.
  const conflict = warn;

  // conflicts with other sessions
  if (draft.scheduledAt) {
    for (const b of others.filter((o) => !o.session.is_locked && overlaps(o.session.scheduled_at, draft.scheduledAt))) {
      const label = `${b.project.group_label} (${new Date(b.session.scheduled_at).toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Manila" })})`;
      const busy = [...panel, draft.secretaryId].filter((id): id is string =>
        !!id && (b.assignments.some((a) => a.faculty_id === id) || b.session.secretary_id === id));
      busy.forEach((id) => conflict(`${name(id)} is also booked for ${label}.`));
      if (b.session.room_or_link && b.session.room_or_link.trim().toLowerCase() === draft.room.trim().toLowerCase()) {
        conflict(`Room "${draft.room}" is already booked for ${label}.`);
      }
    }
  }

  // rubric
  if (!editing || isRubricSyncable(editing)) {
    const problems = rubricProblems(activeRubric(state.rubric, draft.stage));
    if (problems.length) err(`The ${STAGE_LABEL[draft.stage]} rubric is not ready: ${problems[0]}`);
    const bp = blendProblems(blendFor(state, draft.stage));
    if (bp.length) err(`The ${STAGE_LABEL[draft.stage]} grade blend is not ready: ${bp[0]}`);
  }

  // edits that would discard recorded work
  if (editing) {
    if (editing.session.is_locked) err("Locked sessions cannot be edited.");
    if (draft.stage !== editing.session.stage && sessionHasScores(editing)) err("Stage cannot change after scoring has started.");
    for (const a of editing.assignments) {
      const keptAs = a.faculty_id === draft.chairId ? "chair" : draft.memberIds.includes(a.faculty_id) ? "member" : null;
      if (keptAs !== a.panel_role && assignmentHasScores(editing, a.id)) {
        err(`${name(a.faculty_id)} has already entered scores and must stay on the panel as ${a.panel_role}.`);
      }
    }
  }
  return issues;
}

export function buildAttendance(panel: { id: string; role: string }[], adviserId: string | null, members: ProjectMember[], users: User[]) {
  const n = (id: string) => users.find((u) => u.id === id)?.full_name ?? id;
  return [
    ...panel.map((p) => ({ id: uid("at"), name: n(p.id), role: p.role, present: true })),
    ...(adviserId ? [{ id: uid("at"), name: n(adviserId), role: "Adviser", present: true }] : []),
    ...members.map((m) => ({ id: uid("at"), name: m.student_name, role: "Proponent", present: true })),
  ];
}

function buildAssignments(sessionId: string, chairId: string, memberIds: string[], keep: PanelAssignment[] = []): PanelAssignment[] {
  const want: [string, PanelAssignment["panel_role"]][] = [[chairId, "chair"], ...memberIds.map((m) => [m, "member"] as [string, "member"])];
  return want.map(([faculty_id, panel_role]) =>
    keep.find((a) => a.faculty_id === faculty_id && a.panel_role === panel_role) ??
    { id: uid("pa"), session_id: sessionId, faculty_id, panel_role, has_submitted: false, signature_hash: null, submitted_at: null });
}

export function scheduleSession(state: State, draft: ScheduleDraft, users: User[]): { state: State; sessionId: string } {
  const blocking = validateSchedule(draft, state, users).filter((i) => i.level === "error");
  if (blocking.length) throw new Error(blocking.map((i) => i.message).join(" "));

  let project: CapstoneProject;
  let members: ProjectMember[];
  if (draft.projectId === "new") {
    const p = draft.newProject!;
    const projectId = uid("p");
    project = {
      id: projectId, title: p.title.trim(), group_label: p.group_label.trim(), abstract: p.abstract.trim() || null,
      manuscript_url: p.manuscript_url.trim() || null, demo_url: p.demo_url.trim() || null,
      adviser_id: p.adviser_id, academic_year: p.academic_year.trim(),
    };
    members = p.members.map((m) => ({ id: uid("m"), project_id: projectId, ...m }));
  } else {
    const found = listProjects(state).find((x) => x.project.id === draft.projectId)!;
    project = found.project;
    members = found.members;
  }

  const sessionId = uid("sess");
  const assignments = buildAssignments(sessionId, draft.chairId, draft.memberIds);
  const minutes: DefenseMinutes = {
    id: uid("min"), session_id: sessionId, recorder_id: draft.secretaryId ?? "", started_at: null, ended_at: null,
    attendance_json: buildAttendance(assignments.map((a) => ({ id: a.faculty_id, role: a.panel_role === "chair" ? "Chair" : "Panel Member" })), project.adviser_id, members, users),
    qa_entries_json: [], deliberation_notes: "", chair_approved_at: null,
  };
  const bundle: SessionBundle = {
    session: {
      id: sessionId, project_id: project.id, stage: draft.stage, scheduled_at: draft.scheduledAt,
      group_weight: blendFor(state, draft.stage).groupWeight, individual_weight: blendFor(state, draft.stage).individualWeight,
      room_or_link: draft.room.trim(), secretary_id: draft.secretaryId, verdict: null, is_locked: false,
      locked_at: null, chair_signature_hash: null, started_at: null, started_by: null,
    },
    project, members, assignments, criteria: snapshot(state.rubric, draft.stage), scores: [], comments: [], minutes,
  };
  const bundles = { ...state.bundles, [sessionId]: bundle };
  const order = sortedOrder(bundles);
  return { state: { ...state, bundles, order }, sessionId };
}

export function updateScheduledSession(state: State, draft: ScheduleDraft, users: User[]): State {
  const b = draft.sessionId ? state.bundles[draft.sessionId] : undefined;
  if (!b) throw new Error("Session not found.");
  const blocking = validateSchedule(draft, state, users).filter((i) => i.level === "error");
  if (blocking.length) throw new Error(blocking.map((i) => i.message).join(" "));

  const assignments = buildAssignments(b.session.id, draft.chairId, draft.memberIds, b.assignments);
  const keptIds = new Set(assignments.map((a) => a.id));
  const stageChanged = draft.stage !== b.session.stage;
  const minutes = b.minutes.started_at ? b.minutes : {
    ...b.minutes,
    recorder_id: draft.secretaryId ?? "",
    attendance_json: buildAttendance(assignments.map((a) => ({ id: a.faculty_id, role: a.panel_role === "chair" ? "Chair" : "Panel Member" })), b.project.adviser_id, b.members, users),
  };
  const next: SessionBundle = {
    ...b,
    session: {
      ...b.session, stage: draft.stage, scheduled_at: draft.scheduledAt, room_or_link: draft.room.trim(), secretary_id: draft.secretaryId,
      ...(stageChanged && { group_weight: blendFor(state, draft.stage).groupWeight, individual_weight: blendFor(state, draft.stage).individualWeight }),
    },
    assignments,
    criteria: stageChanged ? snapshot(state.rubric, draft.stage) : b.criteria,
    comments: b.comments.filter((c) => keptIds.has(c.panel_assignment_id)),
    minutes,
  };
  const bundles = { ...state.bundles, [b.session.id]: next };
  return { ...state, bundles, order: sortedOrder(bundles) };
}

export function deleteScheduledSession(state: State, sessionId: string): State {
  const b = state.bundles[sessionId];
  if (!b) return state;
  if (sessionHasScores(b)) throw new Error("Cannot delete a session with recorded scores.");
  const bundles = { ...state.bundles };
  delete bundles[sessionId];
  return { ...state, bundles, order: state.order.filter((id) => id !== sessionId) };
}

function sortedOrder(bundles: Record<string, SessionBundle>) {
  return Object.values(bundles)
    .sort((a, b) => a.session.scheduled_at.localeCompare(b.session.scheduled_at))
    .map((b) => b.session.id);
}

// ---------------------------------------------------------------------------
// Consolidated grade export
// ---------------------------------------------------------------------------
const csvCell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function gradesCsv(bundles: SessionBundle[], users: User[]): string {
  const header = ["Academic Year", "Stage", "Group", "Project Title", "Adviser", "Student No.", "Student Name",
    "Group %", "Individual %", "Final %", "Grade", "Remark", "Verdict", "Locked At (UTC)"];
  const rows: (string | number | null)[][] = [];
  for (const b of bundles.filter((x) => x.session.is_locked)) {
    const c = consolidate(b);
    for (const s of c.students) {
      rows.push([
        b.project.academic_year, STAGE_LABEL[b.session.stage], b.project.group_label, b.project.title,
        users.find((u) => u.id === b.project.adviser_id)?.full_name ?? "",
        s.member.student_number, s.member.student_name, c.groupPercent.toFixed(2), s.individualPercent.toFixed(2),
        s.finalPercent.toFixed(2), s.transmuted.toFixed(2), s.remark,
        b.session.verdict ? VERDICT_LABEL[b.session.verdict] : "", b.session.locked_at,
      ]);
    }
  }
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function accountProblems(input: AccountInput, existing: Pick<Account, "email">[]): string[] {
  const p: string[] = [];
  if (!input.full_name.trim()) p.push("Full name is required.");
  const email = cleanEmail(input.email);
  if (!EMAIL_RE.test(email)) p.push("Enter a valid email address.");
  else if (existing.some((a) => a.email.toLowerCase() === email)) p.push("An account with this email already exists.");
  return p;
}

/** Same shape as private.temp_password() in SQL: xxxx-xxxx-xxxx without look-alike characters. */
export function generateTempPassword(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let out = "";
  bytes.forEach((b, i) => {
    out += alphabet[b % alphabet.length];
    if (i === 3 || i === 7) out += "-";
  });
  return out;
}

/** Problem with a new sign-in email for an existing account, or null. */
export function emailChangeProblem(email: string, accountId: string, accounts: Pick<Account, "id" | "email">[]): string | null {
  const e = cleanEmail(email);
  if (!EMAIL_RE.test(e)) return "Enter a valid email address.";
  if (accounts.some((a) => a.id !== accountId && a.email.toLowerCase() === e)) return "Another account already uses this email.";
  return null;
}

/** Guards shared by both backends (the database enforces the same rules). */
export function accountChangeProblem(
  actor: Pick<User, "id" | "role">, target: Pick<Account, "id" | "role">, change: { role?: Account["role"]; active?: boolean },
): string | null {
  const self = target.id === actor.id;
  if (self && change.active === false) return "You cannot disable your own account.";
  if (change.role && change.role !== target.role) {
    if (self && isAdminRole(target.role)) return "You cannot change your own administrator role.";
    if (actor.role !== "superadmin" && (isAdminRole(change.role) || isAdminRole(target.role)))
      return "Only the Super Admin can give or remove Program Chair access.";
  }
  if (change.active !== undefined && !canManageAccount(actor, target)) return "Only the Super Admin can manage Program Chair accounts.";
  return null;
}

// ---------------------------------------------------------------------------
// Groups & proponents
// ---------------------------------------------------------------------------
/** Has any defense of this group started scoring? Then membership is fixed. */
export function groupScoringStarted(bundles: SessionBundle[], projectId: string) {
  return bundles.some((b) => b.project.id === projectId && sessionHasScores(b));
}

export function memberProblems(input: MemberInput, members: ProjectMember[], editingId?: string): string[] {
  const p: string[] = [];
  const others = members.filter((m) => m.id !== editingId);
  if (!input.student_name.trim()) p.push("Student name is required.");
  if (!input.student_number.trim()) p.push("Student number is required.");
  else if (others.some((m) => m.student_number.trim() === input.student_number.trim())) p.push("Another member already has this student number.");
  const email = cleanEmail(input.email);
  if (email && !EMAIL_RE.test(email)) p.push("Enter a valid email address.");
  else if (email && others.some((m) => (m.email ?? "").toLowerCase() === email)) p.push("Another member already uses this email.");
  return p;
}

/**
 * Proponents whose grades this viewer may see. A student (who isn't also faculty on
 * this defense) sees only their own row; the database enforces the same rule.
 */
export function gradeVisibleMembers(
  viewer: { user: User; isAdmin: boolean; isPanelist: boolean; isSecretary: boolean; isAdviser: boolean; isStudent: boolean },
  bundle: Pick<SessionBundle, "members">,
): ProjectMember[] {
  // One account per group: the group's authorized member sees every member's grade.
  void viewer;
  return bundle.members;
}

// ---------------------------------------------------------------------------
// Group self-registration
// ---------------------------------------------------------------------------
export const ACADEMIC_YEAR_RE = /^\d{4}-\d{4}$/;
export const MAX_GROUP_MEMBERS = 10;
/** Faculty a group may pick as its adviser (same list as the schedule form). */
export const ADVISER_ROLES: User["role"][] = ["adviser", "chair", "panelist", "admin", "superadmin"];
/** Random registration code, e.g. SCS-7KQ4-M2XP (no look-alike characters such as 0/O or 1/I). */
export function generateRegistrationCode(prefix = "SCS"): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `${prefix}-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Registration codes ignore case and surrounding spaces. */
export const codeMatches = (entered: string, code: string) =>
  !!code && entered.trim().toLowerCase() === code.trim().toLowerCase();
const isUrl = (v: string) => /^https?:\/\/\S+$/i.test(v);

/** Problems with a group's registration. The database checks the same rules. */
export function registrationProblems(r: RegistrationInput): string[] {
  const p: string[] = [];
  if (!r.group_label.trim()) p.push("Group name is required.");
  if (!r.title.trim()) p.push("Project title is required.");
  const ay = r.academic_year.trim();
  if (!ACADEMIC_YEAR_RE.test(ay)) p.push("Academic year must look like 2026-2027.");
  else if (Number(ay.slice(5)) !== Number(ay.slice(0, 4)) + 1) p.push("Academic year must be two consecutive years, e.g. 2026-2027.");
  if (!r.adviser_id) p.push("Choose your capstone adviser from the list. They verify your endorsement in CDEMS.");
  const panel = r.proposed_member_ids ?? [];
  if (!r.proposed_chair_id) p.push("Choose your proposed Defense Chair.");
  if (panel.length < 2) p.push("Choose at least two proposed panel members.");
  if (r.proposed_chair_id && panel.includes(r.proposed_chair_id)) p.push("The proposed Chair cannot also be a panel member.");
  if (r.adviser_id && (r.proposed_chair_id === r.adviser_id || panel.includes(r.adviser_id))) p.push("Your adviser cannot sit on your panel.");
  if (!r.proposed_secretary_id) p.push("Choose your proposed Defense Secretary.");
  else if (r.proposed_secretary_id === r.proposed_chair_id || panel.includes(r.proposed_secretary_id)) p.push("The Defense Secretary cannot sit on the panel.");
  if (r.authorized_index < 0 || r.authorized_index >= r.members.length) p.push("Choose which member will sign in for the group.");
  if (r.password.length < 8) p.push("The group account password must be at least 8 characters.");
  else if (r.password.length > 72) p.push("The group account password must be at most 72 characters.");
  if (r.manuscript_url.trim() && !isUrl(r.manuscript_url.trim()) && !r.manuscript_url.startsWith("storage:registrations/"))
    p.push("Manuscript link must start with https://");
  if (r.demo_url.trim() && !isUrl(r.demo_url.trim())) p.push("Demo link must start with https://");
  if (r.members.length === 0) p.push("Add at least one member.");
  if (r.members.length > MAX_GROUP_MEMBERS) p.push(`A group can have at most ${MAX_GROUP_MEMBERS} members.`);
  const nums = new Set<string>();
  const emails = new Set<string>();
  r.members.forEach((m, i) => {
    const who = m.student_name.trim() || `Member ${i + 1}`;
    if (!m.student_name.trim()) p.push(`Member ${i + 1}: full name is required.`);
    if (!m.student_number.trim()) p.push(`${who}: student number is required.`);
    else if (nums.has(m.student_number.trim())) p.push(`${who}: student number is listed twice.`);
    const email = cleanEmail(m.email);
    if (!EMAIL_RE.test(email)) p.push(`${who}: enter a valid email (used to sign in).`);
    else if (emails.has(email)) p.push(`${who}: email is listed twice.`);
    nums.add(m.student_number.trim());
    emails.add(email);
  });
  return p;
}

/** Registration members in the schedule form's "Name, Student No., email" format. */
export const membersToText = (members: MemberInput[]) =>
  members.map((m) => [m.student_name, m.student_number, m.email].map((x) => x.trim()).filter(Boolean).join(", ")).join("\n");

/** Trimmed copy ready to store. */
export function cleanRegistration(r: RegistrationInput): RegistrationInput {
  return {
    group_label: r.group_label.trim(), title: r.title.trim(), academic_year: r.academic_year.trim(),
    adviser_id: r.adviser_id || null, adviser_name: "",
    members: r.members.map((m) => ({ student_name: m.student_name.trim(), student_number: m.student_number.trim(), email: cleanEmail(m.email) })),
    manuscript_url: r.manuscript_url.trim(), demo_url: r.demo_url.trim(), abstract: r.abstract.trim(),
    contact_email: cleanEmail(r.members[r.authorized_index]?.email ?? r.contact_email),
    authorized_index: r.authorized_index,
    password: r.password,
    endorsement_path: r.endorsement_path,
    proposed_chair_id: r.proposed_chair_id || null,
    proposed_member_ids: [...new Set(r.proposed_member_ids ?? [])],
    proposed_secretary_id: r.proposed_secretary_id || null,
  };
}

/** Endorsement letter: a digital or scanned copy (PDF, JPG or PNG). */
export const MAX_ENDORSEMENT_MB = 10;
export const ENDORSEMENT_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export function endorsementFileProblem(file: { name: string; type: string; size: number } | null | undefined): string | null {
  if (!file) return "Upload a digital or scanned copy of your endorsement (PDF, JPG or PNG).";
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!ENDORSEMENT_TYPES[file.type] && !["pdf", "jpg", "jpeg", "png"].includes(ext)) return "The endorsement must be a PDF, JPG or PNG file.";
  if (file.size === 0) return "The endorsement file is empty.";
  if (file.size > MAX_ENDORSEMENT_MB * 1024 * 1024) return `The endorsement is larger than ${MAX_ENDORSEMENT_MB} MB. Scan at a lower resolution or compress it.`;
  return null;
}

/** Whether the Program Chair may schedule a registration (its adviser has verified the endorsement). */
export const endorsementCleared = (r: Pick<GroupRegistration, "endorsement_status">) =>
  r.endorsement_status === "verified" || r.endorsement_status === "none";

// ---------------------------------------------------------------------------
// Faculty self sign-up
// ---------------------------------------------------------------------------
/** Roles faculty may choose for themselves (never Program Chair or Super Admin). */
export const FACULTY_SIGNUP_ROLES: User["role"][] = ["panelist", "chair", "secretary", "adviser"];
export const MIN_PASSWORD = 8;

export function facultySignupProblems(f: FacultySignupInput, confirmPassword: string): string[] {
  const p: string[] = [];
  if (f.full_name.trim().length < 3) p.push("Enter your full name with title, e.g. Prof. Juan P. Santos.");
  if (!EMAIL_RE.test(f.email.trim())) p.push("Enter a valid email address.");
  if (!FACULTY_SIGNUP_ROLES.includes(f.role)) p.push("Choose your role.");
  if (f.password.length < MIN_PASSWORD) p.push(`Password must be at least ${MIN_PASSWORD} characters.`);
  else if (f.password.length > 72) p.push("Password must be at most 72 characters.");
  else if (f.password !== confirmPassword) p.push("The two passwords do not match.");
  return p;
}


/** Why this account cannot be deleted (it appears on defense records), or null. Mirrors admin_delete_account(). */
export function accountDeleteProblem(accountId: string, bundles: SessionBundle[]): string | null {
  const onRecords = bundles.some((b) =>
    b.assignments.some((a) => a.faculty_id === accountId) ||
    b.project.adviser_id === accountId ||
    b.session.secretary_id === accountId ||
    b.minutes.recorder_id === accountId);
  return onRecords
    ? "This person appears on defense records (panel, adviser, secretary or minutes). Disable the account instead so those records stay complete."
    : null;
}

/** The member who holds the group's single sign-in account, if any. */
export const groupAccountHolder = (members: ProjectMember[]) => members.find((m) => !!m.user_id) ?? null;

// ---------------------------------------------------------------------------
// Defense requests
// ---------------------------------------------------------------------------
export const MIN_ABSTRACT = 50;
export const MAX_MANUSCRIPT_MB = 25;

/** Checklist shown to the group; the request can be submitted only when every item is met. Mirrors submit_defense_request(). */
/** Manuscript chapters each defense stage requires (one PDF per chapter). */
export const REQUIRED_CHAPTERS: Record<DefenseStage, number[]> = { title: [1], proposal: [1, 2, 3], final: [1, 2, 3, 4, 5] };
export const CHAPTER_TITLES: Record<number, string> = {
  1: "Introduction",
  2: "Review of Related Literature",
  3: "Methodology",
  4: "Results and Discussion",
  5: "Summary, Conclusions and Recommendations",
};
export const chapterRange = (stage: DefenseStage) => {
  const c = REQUIRED_CHAPTERS[stage];
  return c.length === 1 ? `Chapter ${c[0]}` : `Chapters ${c[0]}–${c[c.length - 1]}`;
};
/** Key used when the whole manuscript (all required chapters) is one PDF. */
export const FULL_MANUSCRIPT = "full";
export const missingChapters = (r: Pick<DefenseRequestInput, "stage" | "chapter_paths">) =>
  r.chapter_paths?.[FULL_MANUSCRIPT] ? [] : REQUIRED_CHAPTERS[r.stage].filter((n) => !r.chapter_paths?.[String(n)]);
/** Optional extra PDFs when a group uploads per chapter: before Chapter 1 and after the last chapter. */
export const PRELIMINARIES = "prelim";
export const APPENDICES = "appendix";
export const EXTRA_PARTS = [
  { key: PRELIMINARIES, title: "Preliminaries", hint: "Title page, approval sheet, acknowledgment, abstract, table of contents, lists" },
  { key: APPENDICES, title: "Appendices", hint: "Letters, instruments, code, user manual, curriculum vitae and other attachments" },
] as const;
/** Button/tab label for a stored manuscript part ("full", "prelim", "1".."5", "appendix"). */
export const manuscriptPartLabel = (key: string) =>
  key === FULL_MANUSCRIPT ? "Full manuscript" : key === PRELIMINARIES ? "Preliminaries" : key === APPENDICES ? "Appendices" : `Ch. ${key}`;
/** Every PDF still missing, as part keys ("prelim", "1".."5", "appendix"). One full PDF covers everything. */
export const missingParts = (r: Pick<DefenseRequestInput, "stage" | "chapter_paths">): string[] =>
  r.chapter_paths?.[FULL_MANUSCRIPT] ? []
    : [PRELIMINARIES, ...REQUIRED_CHAPTERS[r.stage].map(String), APPENDICES].filter((k) => !r.chapter_paths?.[k]);
const partOrder = (key: string) => (key === FULL_MANUSCRIPT ? -2 : key === PRELIMINARIES ? -1 : key === APPENDICES ? 99 : Number(key) || 50);
/** Parts in reading order: full manuscript, preliminaries, chapters 1–5, appendices. */
export const sortedManuscriptParts = (paths: Record<string, string> | null | undefined) =>
  Object.entries(paths ?? {}).sort(([a], [b]) => partOrder(a) - partOrder(b));

export function defenseRequestChecklist(r: DefenseRequestInput, adviserId: string | null) {
  const panel = [r.chair_id, ...r.member_ids].filter(Boolean);
  const missing = missingParts(r);
  const parts = `Preliminaries, ${chapterRange(r.stage)} and Appendices`;
  return [
    {
      label: r.chapter_paths?.[FULL_MANUSCRIPT] ? `Manuscript PDF (${parts}) uploaded`
        : missing.length ? `${parts} uploaded as PDF (missing: ${missing.map(manuscriptPartLabel).join(", ")})` : `${parts} uploaded as PDF`,
      ok: missing.length === 0,
    },
    { label: `Abstract written (at least ${MIN_ABSTRACT} characters)`, ok: r.abstract.trim().length >= MIN_ABSTRACT && r.abstract.length <= 5000 },
    { label: "Defense Chair chosen", ok: !!r.chair_id },
    { label: "At least two panel members chosen", ok: r.member_ids.length >= 2 && !r.member_ids.includes(r.chair_id) },
    { label: "Adviser not on the panel", ok: !adviserId || !panel.includes(adviserId) },
  ];
}
export const defenseRequestReady = (r: DefenseRequestInput, adviserId: string | null) =>
  defenseRequestChecklist(r, adviserId).every((c) => c.ok);

/** Files a panel member may attach to a comment: PDF or Word, up to 25 MB. */
export const COMMENT_FILE_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
export const MAX_COMMENT_FILE_MB = 25;
export function commentFileProblem(file: { name: string; type: string; size: number }): string | null {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!COMMENT_FILE_TYPES[file.type] && !["pdf", "doc", "docx"].includes(ext)) return "Attach a PDF or Word file (.pdf, .doc, .docx).";
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_COMMENT_FILE_MB * 1024 * 1024) return `The file is larger than ${MAX_COMMENT_FILE_MB} MB.`;
  return null;
}

/** Is this file acceptable as a manuscript? Returns a problem or null. */
export function manuscriptFileProblem(file: { name: string; type: string; size: number }): string | null {
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return "The manuscript must be a PDF file.";
  if (file.size > MAX_MANUSCRIPT_MB * 1024 * 1024) return `The PDF is larger than ${MAX_MANUSCRIPT_MB} MB. Compress it and try again.`;
  if (file.size === 0) return "The PDF file is empty.";
  return null;
}
