"use client";
/**
 * App data store with two interchangeable backends behind one interface:
 *  - Demo (no env vars): in-browser state persisted to localStorage, synced across
 *    tabs via the `storage` event, with a role switcher to impersonate the cast.
 *  - Supabase (NEXT_PUBLIC_SUPABASE_* set): see lib/supabase/store.tsx.
 * Screens only use `useStore()` / `useDefenseSession()` and the async `ops`.
 */
import * as React from "react";
import {
  accountChangeProblem, accountDeleteProblem, accountProblems, ADVISER_ROLES, FULL_MANUSCRIPT, REQUIRED_CHAPTERS, commentFileProblem, endorsementCleared, endorsementFileProblem, emailChangeProblem, assignableRoles, canManageAccount, cleanRegistration, codeMatches, deleteScheduledSession, facultySignupProblems, generateTempPassword, groupAccountHolder, MIN_PASSWORD, defenseRequestChecklist, isAdminRole, manuscriptFileProblem, groupScoringStarted, memberProblems, registrationProblems, saveStageRubric,
  scheduleSession, updateScheduledSession, type RubricSaveReport, type ScheduleDraft,
} from "./admin";
import { seedBundles, seedGrading, seedRubric, USERS } from "./mock-data";
import { resolveViewer, type Viewer } from "./permissions";
import { signEvaluation, signFinalization } from "./signature";
import type {
  AccessSettings, Account, AccountInput, EndorsementStatus, GroupRegistrationView, RegistrationEvent, DefenseMinutes, FacultySignupInput, GroupAccountActivation, GroupSignupInput, GroupSignupMatch, DefenseRequest, DefenseRequestInput, DefenseStage, GroupRegistration, MemberInput, ProjectMember, PanelComment, RegistrationFormInfo,
  RatingReminder, RegistrationInput, RegistrationSettings, RegistrationStatus, RubricCriterion, SessionBundle, StageBlend, User, Verdict,
} from "./types";
import { applyTimerAction, type TimerAction, type TimerPhase } from "./timer";
import { uid } from "./utils";

const STORAGE_KEY = "cdms-demo-state-v3";

export interface State {
  bundles: Record<string, SessionBundle>;
  /** Rubric templates edited by the Program Chair (sessions hold frozen snapshots). */
  rubric: RubricCriterion[];
  /** Group/individual final-grade blend per stage (sessions hold frozen copies). */
  grading: Record<DefenseStage, StageBlend>;
  order: string[];
  /** Demo only: the editable cast. Live mode loads accounts on demand from the database. */
  accounts: Account[];
  /** Demo only: group self-registrations and their settings (live mode loads these on demand). */
  registrations: DemoRegistration[];
  registrationSettings: RegistrationSettings;
  facultySignupSettings: AccessSettings;
  groupSignupSettings: AccessSettings;
  /** Demo only: defense requests (live mode loads these on demand). */
  defenseRequests: DefenseRequest[];
  /** Demo only: "complete your ratings" reminders. */
  reminders: RatingReminder[];
  currentUserId: string;
  hydrated: boolean;
}

/** Demo keeps the history and the group password with the registration, in this browser only. */
export type DemoRegistration = GroupRegistration & { demo_password?: string; demo_events?: RegistrationEvent[] };

export type AccountPatch = Partial<Pick<Account, "full_name" | "role" | "department">>;

/** Outcome of creating sign-in accounts for a group, per student. */
export interface MemberAccountResult {
  memberId: string;
  name: string;
  email: string;
  tempPassword: string | null;   // null when an existing student account was linked
  linkedExisting: boolean;
  error?: string;
}

export type NewAdviserComment = { comment_text: string; attachment_path: string | null; attachment_name: string | null };
export type NewComment = Pick<PanelComment, "panel_assignment_id" | "category" | "severity" | "comment_text" | "attachment_path" | "attachment_name">;

/** Every write the UI can make. Workspace ops report failures via `error`; admin ops throw. */
export interface StoreOps {
  setScore(sessionId: string, assignmentId: string, criterionId: string, studentId: string | null, score: number): void;
  submitEvaluation(sessionId: string, assignmentId: string): Promise<void>;
  finalize(sessionId: string, verdict: Verdict): Promise<void>;
  /** Defense Chair or Program Chair: allow the panel to start entering ratings. */
  startDefense(sessionId: string): Promise<void>;
  /** Program Chair: pause (suspend) or resume a defense that is not yet finalized. Throws on failure. */
  setDefensePaused(sessionId: string, paused: boolean, reason?: string): Promise<void>;
  /** Defense Chair (or Program Chair): control the shared timer, or change its parts. */
  timerAction(sessionId: string, action: TimerAction, phases?: TimerPhase[]): Promise<void>;
  addComment(sessionId: string, c: NewComment): Promise<void>;
  /** Panel member: upload a PDF/Word file to attach to a comment; returns its storage path. */
  uploadCommentFile(sessionId: string, file: File): Promise<string>;
  /** A short-lived link to a comment's attached file. */
  commentFileLink(path: string): Promise<string>;
  deleteComment(sessionId: string, commentId: string): Promise<void>;
  /** The group's adviser comments on the defense (optionally with a file). */
  addAdviserComment(sessionId: string, c: NewAdviserComment): Promise<void>;
  deleteAdviserComment(sessionId: string, commentId: string): Promise<void>;
  resolveRevision(sessionId: string, commentId: string, resolved: boolean, note: string, reference: string): Promise<void>;
  updateMinutes(sessionId: string, fn: (m: DefenseMinutes) => DefenseMinutes): void;
  schedule(draft: ScheduleDraft): Promise<string>;
  updateSchedule(draft: ScheduleDraft): Promise<string>;
  deleteSession(sessionId: string): Promise<string>;
  saveRubric(stage: DefenseStage, drafts: RubricCriterion[], blend: StageBlend): Promise<RubricSaveReport>;
  listAccounts(): Promise<Account[]>;
  createAccount(input: AccountInput): Promise<{ account: Account; tempPassword: string }>;
  updateAccount(id: string, patch: AccountPatch): Promise<void>;
  /** Changes the sign-in email (login record, profile and any linked group member). */
  changeEmail(id: string, email: string): Promise<void>;
  resetPassword(id: string): Promise<string>;
  setAccountActive(id: string, active: boolean): Promise<void>;
  /** Permanently removes an account that is not on any defense record. */
  deleteAccount(id: string): Promise<void>;
  addMember(projectId: string, input: MemberInput): Promise<void>;
  updateMember(memberId: string, input: MemberInput): Promise<void>;
  removeMember(memberId: string): Promise<void>;
  createMemberAccounts(projectId: string): Promise<MemberAccountResult[]>;
  /** Creates the group's single sign-in account for one chosen member (temporary password). */
  createGroupAccount(memberId: string): Promise<MemberAccountResult>;
  /** After scheduling from a registration: creates the authorized member's account with the password the group chose. */
  activateGroupAccount(registrationId: string): Promise<GroupAccountActivation>;
  /** Public (signed-out) group registration. */
  registrationInfo(code: string): Promise<RegistrationFormInfo>;
  submitRegistration(code: string, input: RegistrationInput): Promise<void>;
  /** Program Chair review of registrations. */
  listRegistrations(): Promise<GroupRegistration[]>;
  getRegistrationSettings(): Promise<RegistrationSettings>;
  saveRegistrationSettings(settings: RegistrationSettings): Promise<void>;
  setRegistrationStatus(id: string, status: RegistrationStatus): Promise<void>;
  deleteRegistration(id: string): Promise<void>;
  /** Public registration page: upload the manuscript PDF; returns "storage:registrations/…". */
  uploadRegistrationManuscript(file: File): Promise<string>;
  /** Public registration page: upload the endorsement (PDF/JPG/PNG); returns its storage path. */
  uploadEndorsement(file: File): Promise<string>;
  /** A viewable link for a stored endorsement (Program Chair or the named adviser only). */
  endorsementLink(path: string): Promise<string>;
  /** Registrations that name the signed-in user as adviser. */
  listMyAdviseeRegistrations(): Promise<GroupRegistration[]>;
  /** The named adviser verifies or returns a group's endorsement (returning needs a comment). */
  reviewEndorsement(id: string, verified: boolean, note: string): Promise<void>;
  /** A registration's history with every reviewer's comment (Program Chair or its adviser). */
  listRegistrationEvents(id: string): Promise<RegistrationEvent[]>;
  /** Program Chair: ask for a new endorsement, reject, reopen or comment — always with a comment. */
  coordinatorRegistrationAction(id: string, action: "returned" | "rejected" | "reopened" | "comment" | "verified", message: string): Promise<void>;
  /** Public: the group checks its registration with the authorized member's email and group password. */
  groupRegistrationStatus(email: string, password: string): Promise<GroupRegistrationView>;
  /** Public: the group uploads a corrected endorsement after it was returned. */
  resubmitEndorsement(email: string, password: string, file: File, message: string): Promise<void>;
  /** Public (signed-out) faculty sign-up; signs the new account in. */
  facultySignupInfo(code: string): Promise<{ open: boolean; valid: boolean }>;
  facultySignup(code: string, input: FacultySignupInput): Promise<void>;
  getFacultySignupSettings(): Promise<AccessSettings>;
  saveFacultySignupSettings(settings: AccessSettings): Promise<void>;
  /** Public (signed-out) group account sign-up; signs the new account in. */
  groupSignupInfo(code: string): Promise<{ open: boolean; valid: boolean }>;
  groupSignupLookup(code: string, email: string, studentNumber: string): Promise<GroupSignupMatch>;
  groupSignup(code: string, input: GroupSignupInput): Promise<void>;
  getGroupSignupSettings(): Promise<AccessSettings>;
  saveGroupSignupSettings(settings: AccessSettings): Promise<void>;
  /** Group account: upload the manuscript PDF; returns its storage path. */
  uploadManuscript(projectId: string, file: File): Promise<string>;
  /** A viewable link for a stored manuscript path (or a plain URL). */
  manuscriptLink(pathOrUrl: string): Promise<string>;
  submitDefenseRequest(input: DefenseRequestInput): Promise<void>;
  /**
   * Group account: replace parts of the uploaded manuscript (part key → new PDF path).
   * Updates the pending request if there is one, otherwise the manuscript the panel reads.
   */
  updateManuscript(projectId: string, parts: Record<string, string>): Promise<"request" | "project">;
  listDefenseRequests(): Promise<DefenseRequest[]>;
  cancelDefenseRequest(id: string): Promise<void>;
  rejectDefenseRequest(id: string): Promise<void>;
  /** After scheduling: marks the request done and makes its manuscript and abstract the project's. */
  completeDefenseRequest(id: string): Promise<void>;
  /** Defense Chair / Program Chair: remind every other panel member who has not submitted. Returns how many. */
  remindPanel(sessionId: string, message: string): Promise<number>;
  /** The signed-in member's unread reminders. */
  listMyReminders(): Promise<RatingReminder[]>;
  dismissReminder(id: string): Promise<void>;
}

export interface StoreCtx {
  mode: "demo" | "supabase";
  state: State;
  users: User[];
  currentUser: User;
  ops: StoreOps;
  /** Last failed write, shown as a toast. */
  error: string | null;
  /** Changes whenever reminders may have changed (live push). */
  reminderVersion: number;
  clearError: () => void;
  /** Demo only. */
  setUser: (id: string) => void;
  reset: () => void;
  /** Supabase only. */
  signOut: () => Promise<void>;
}

export const StoreContext = React.createContext<StoreCtx | null>(null);

// ---------------------------------------------------------------------------
// Shared pure transforms (used by both backends for optimistic updates)
// ---------------------------------------------------------------------------
export function applyScore(b: SessionBundle, assignmentId: string, criterionId: string, studentId: string | null, score: number): SessionBundle {
  const a = b.assignments.find((x) => x.id === assignmentId);
  if (!a || a.has_submitted || b.session.is_locked || !b.session.started_at || b.session.paused_at) return b;
  const idx = b.scores.findIndex((s) => s.panel_assignment_id === assignmentId && s.criterion_id === criterionId && s.student_id === studentId);
  const scores = [...b.scores];
  if (idx >= 0) scores[idx] = { ...scores[idx], score };
  else scores.push({ id: uid("s"), session_id: b.session.id, panel_assignment_id: assignmentId, criterion_id: criterionId, student_id: studentId, score });
  return { ...b, scores };
}

export function applyMinutes(b: SessionBundle, fn: (m: DefenseMinutes) => DefenseMinutes): SessionBundle {
  return b.session.is_locked || b.minutes.chair_approved_at ? b : { ...b, minutes: fn(b.minutes) };
}

// ---------------------------------------------------------------------------
// Demo backend
// ---------------------------------------------------------------------------
type Action =
  | { type: "replace"; state: Omit<State, "hydrated"> }
  | { type: "setUser"; userId: string }
  | { type: "patchState"; fn: (s: State) => State }
  | { type: "patchBundle"; sessionId: string; fn: (b: SessionBundle) => SessionBundle };

function initial(): State {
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
    currentUserId: "u-ramos",
    hydrated: false,
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "replace":
      return { ...action.state, hydrated: true };
    case "setUser":
      return { ...state, currentUserId: action.userId };
    case "patchState":
      return action.fn(state);
    case "patchBundle": {
      const b = state.bundles[action.sessionId];
      if (!b) return state;
      return { ...state, bundles: { ...state.bundles, [action.sessionId]: action.fn(b) } };
    }
  }
}

async function backfillSignatures(s: State): Promise<State> {
  const bundles = { ...s.bundles };
  for (const [id, b] of Object.entries(bundles)) {
    const assignments = await Promise.all(
      b.assignments.map(async (a) =>
        a.has_submitted && !a.signature_hash && a.submitted_at
          ? { ...a, signature_hash: await signEvaluation(a.faculty_id, a.submitted_at, b.scores.filter((x) => x.panel_assignment_id === a.id)) }
          : a,
      ),
    );
    bundles[id] = { ...b, assignments };
  }
  return { ...s, bundles };
}

/** Demo: uploaded manuscripts and endorsements live only in this browser tab. */
const demoFiles = new Map<string, string>();

/** Demo mirror of private.registration_for_group(). */
function demoGroupRegistration(s: State, email: string, password: string): DemoRegistration {
  const e = email.trim().toLowerCase();
  const r = [...s.registrations].sort((a, b) => b.created_at.localeCompare(a.created_at))
    .find((x) => x.contact_email === e && x.demo_password && x.demo_password === password);
  if (!r) throw new Error("No registration matches that email and group password. Use the authorized member's email and the password your group set when registering.");
  return r;
}

/** Registrations saved before endorsements existed. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const withEndorsementDefaults = ({ demo_password, demo_events, ...r }: DemoRegistration): GroupRegistration => ({
  ...r, endorsement_path: r.endorsement_path ?? "", endorsement_status: r.endorsement_status ?? "none",
  endorsement_note: r.endorsement_note ?? "", endorsement_reviewed_at: r.endorsement_reviewed_at ?? null,
});

/** Demo mirror of private.group_signup_member(): finds the caller's group or explains why not. */
function demoGroupSignupMember(s: State, code: string, email: string, studentNumber: string) {
  const g = s.groupSignupSettings;
  if (!g.is_open || !g.access_code) throw new Error("Group account sign-up is closed.");
  if (!codeMatches(code, g.access_code)) throw new Error("The group sign-up code is incorrect.");
  const e = email.trim().toLowerCase();
  const n = studentNumber.trim().toLowerCase();
  for (const bundle of Object.values(s.bundles)) {
    const member = bundle.members.find((m) => (m.email ?? "").toLowerCase() === e && m.student_number.trim().toLowerCase() === n);
    if (!member) continue;
    const holder = groupAccountHolder(bundle.members);
    if (holder) throw new Error(`Your group already has its account (held by ${holder.student_name}). Use that account, or ask the Program Chair.`);
    return { bundle, member };
  }
  throw new Error("No group member matches that email and student number. Check them with your Program Chair.");
}

function mapMembers(s: State, projectId: string, fn: (ms: ProjectMember[]) => ProjectMember[]): State {
  const bundles = Object.fromEntries(Object.entries(s.bundles).map(([id, b]) =>
    [id, b.project.id === projectId ? { ...b, members: fn(b.members) } : b]));
  return { ...s, bundles };
}

export function DemoStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, undefined, initial);
  const [error, setError] = React.useState<string | null>(null);
  const stateRef = React.useRef(state);
  stateRef.current = state;

  React.useEffect(() => {
    let base: State = initial();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) base = { ...initial(), ...JSON.parse(raw), hydrated: false }; // older saves lack newer keys
    } catch { /* storage unavailable → seed */ }
    backfillSignatures(base).then((s) => dispatch({ type: "replace", state: s }));
  }, []);

  React.useEffect(() => {
    if (!state.hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        bundles: state.bundles, order: state.order, rubric: state.rubric, grading: state.grading,
        accounts: state.accounts, registrations: state.registrations, registrationSettings: state.registrationSettings,
        facultySignupSettings: state.facultySignupSettings, groupSignupSettings: state.groupSignupSettings,
        defenseRequests: state.defenseRequests, reminders: state.reminders,
        currentUserId: state.currentUserId,
      }));
    } catch { /* ignore */ }
  }, [state]);

  React.useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const incoming = JSON.parse(e.newValue);
        dispatch({ type: "replace", state: { ...initial(), ...incoming, currentUserId: stateRef.current.currentUserId } });
      } catch { /* ignore */ }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const ops = React.useMemo<StoreOps>(() => {
    const patch = (sessionId: string, fn: (b: SessionBundle) => SessionBundle) => dispatch({ type: "patchBundle", sessionId, fn });
    const replaceAll = (next: State) => dispatch({ type: "patchState", fn: () => next });
    return {
      setScore: (sessionId, assignmentId, criterionId, studentId, score) =>
        patch(sessionId, (b) => applyScore(b, assignmentId, criterionId, studentId, score)),
      async submitEvaluation(sessionId, assignmentId) {
        const b = stateRef.current.bundles[sessionId];
        const a = b?.assignments.find((x) => x.id === assignmentId);
        if (!a || a.has_submitted || b.session.paused_at) return;
        const ts = new Date().toISOString();
        const hash = await signEvaluation(a.faculty_id, ts, b.scores.filter((s) => s.panel_assignment_id === assignmentId));
        patch(sessionId, (bb) => ({
          ...bb,
          assignments: bb.assignments.map((x) => (x.id === assignmentId ? { ...x, has_submitted: true, submitted_at: ts, signature_hash: hash } : x)),
        }));
      },
      async timerAction(sessionId, action, phases) {
        const b = stateRef.current.bundles[sessionId];
        if (!b || (b.session.is_locked && action !== "stop") || (b.session.paused_at && action === "start")) return;
        const timer = applyTimerAction(b.session.timer, action, Date.now(), phases);
        patch(sessionId, (bb) => ({ ...bb, session: { ...bb.session, timer } }));
      },
      async startDefense(sessionId) {
        const s = stateRef.current;
        const b = s.bundles[sessionId];
        if (!b || b.session.is_locked || b.session.started_at || b.session.paused_at) return;
        patch(sessionId, (bb) => ({ ...bb, session: { ...bb.session, started_at: new Date().toISOString(), started_by: s.currentUserId } }));
      },
      async setDefensePaused(sessionId, paused, reason) {
        const s = stateRef.current;
        const b = s.bundles[sessionId];
        const me = s.accounts.find((a) => a.id === s.currentUserId);
        if (!b) throw new Error("Defense not found.");
        if (!me || !isAdminRole(me.role)) throw new Error("Only the Program Chair can pause or resume a defense.");
        if (b.session.is_locked) throw new Error("This defense is already finalized and locked.");
        patch(sessionId, (bb) => ({
          ...bb,
          session: paused
            ? { ...bb.session, timer: bb.session.timer?.running ? applyTimerAction(bb.session.timer, "pause", Date.now()) : bb.session.timer,
                paused_at: bb.session.paused_at ?? new Date().toISOString(), paused_by: me.id, pause_reason: reason?.trim().slice(0, 300) || null }
            : { ...bb.session, paused_at: null, paused_by: null, pause_reason: null },
        }));
      },
      async finalize(sessionId, verdict) {
        const b = stateRef.current.bundles[sessionId];
        const chair = b?.assignments.find((a) => a.panel_role === "chair");
        if (!chair || b.session.is_locked || b.session.paused_at || !b.assignments.every((a) => a.has_submitted)) return;
        const me = stateRef.current.accounts.find((a) => a.id === stateRef.current.currentUserId);
        const finalizer = me && me.id !== chair.faculty_id && isAdminRole(me.role) ? me.id : chair.faculty_id;
        const ts = new Date().toISOString();
        const hashes = [...b.assignments].sort((x, y) => x.id.localeCompare(y.id)).map((a) => a.signature_hash ?? "");
        const hash = await signFinalization(finalizer, ts, verdict, hashes);
        patch(sessionId, (bb) => ({
          ...bb,
          session: { ...bb.session, verdict, is_locked: true, locked_at: ts, chair_signature_hash: hash, finalized_by: finalizer },
          minutes: { ...bb.minutes, chair_approved_at: ts, ended_at: bb.minutes.ended_at ?? ts },
        }));
      },
      async addComment(sessionId, c) {
        patch(sessionId, (b) => b.session.is_locked ? b : ({
          ...b,
          comments: [...b.comments, {
            ...c, id: uid("cm"), session_id: sessionId, is_resolved: false, resolution_note: null,
            resolution_reference: null, resolved_at: null, created_at: new Date().toISOString(),
          }],
        }));
      },
      async uploadCommentFile(sessionId, file) {
        const problem = commentFileProblem(file);
        if (problem) throw new Error(problem);
        const path = `${sessionId}/${uid("f")}-${file.name}`;
        demoFiles.set(path, URL.createObjectURL(file)); // demo: this browser tab only
        return path;
      },
      async commentFileLink(path) {
        const url = demoFiles.get(path);
        if (!url) throw new Error("Demo mode keeps attached files only in the browser tab that uploaded them.");
        return url;
      },
      async addAdviserComment(sessionId, c) {
        const s = stateRef.current;
        patch(sessionId, (b) => b.session.is_locked || b.project.adviser_id !== s.currentUserId ? b : ({
          ...b,
          adviser_comments: [...(b.adviser_comments ?? []), {
            ...c, comment_text: c.comment_text.trim(), id: uid("ac"), session_id: sessionId, adviser_id: s.currentUserId, created_at: new Date().toISOString(),
          }],
        }));
      },
      async deleteAdviserComment(sessionId, commentId) {
        const s = stateRef.current;
        patch(sessionId, (b) => b.session.is_locked ? b : ({
          ...b, adviser_comments: (b.adviser_comments ?? []).filter((c) => !(c.id === commentId && c.adviser_id === s.currentUserId)),
        }));
      },
      async deleteComment(sessionId, commentId) {
        patch(sessionId, (b) => b.session.is_locked ? b : ({ ...b, comments: b.comments.filter((c) => c.id !== commentId) }));
      },
      async resolveRevision(sessionId, commentId, resolved, note, reference) {
        patch(sessionId, (b) => ({
          ...b,
          comments: b.comments.map((c) => c.id === commentId ? {
            ...c, is_resolved: resolved, resolution_note: note || null, resolution_reference: reference || null,
            resolved_at: resolved ? new Date().toISOString() : null,
          } : c),
        }));
      },
      updateMinutes: (sessionId, fn) => patch(sessionId, (b) => applyMinutes(b, fn)),
      async schedule(draft) {
        replaceAll(scheduleSession(stateRef.current, draft, stateRef.current.accounts).state);
        return "Defense scheduled. The panel can now open it from their dashboard.";
      },
      async updateSchedule(draft) {
        replaceAll(updateScheduledSession(stateRef.current, draft, stateRef.current.accounts));
        return "Session updated.";
      },
      async deleteSession(sessionId) {
        replaceAll(deleteScheduledSession(stateRef.current, sessionId));
        return "Session removed from the schedule.";
      },
      async saveRubric(stage, drafts, blend) {
        const { state: next, report } = saveStageRubric(stateRef.current, stage, drafts, blend);
        replaceAll(next);
        return report;
      },

      // Demo accounts have no real passwords; the flow mirrors the live one.
      async listAccounts() {
        return [...stateRef.current.accounts].sort((a, b) => a.full_name.localeCompare(b.full_name));
      },
      async createAccount(input) {
        const s = stateRef.current;
        const problems = accountProblems(input, s.accounts);
        if (problems.length) throw new Error(problems.join(" "));
        const actor = s.accounts.find((a) => a.id === s.currentUserId);
        if (!actor || !assignableRoles(actor).includes(input.role)) throw new Error("Only the Super Admin can create Program Chair accounts.");
        const account: Account = {
          id: uid("u"), email: input.email.trim().toLowerCase(), full_name: input.full_name.trim(), role: input.role,
          department: input.department.trim() || null, is_active: true, created_at: new Date().toISOString(), last_sign_in_at: null,
        };
        replaceAll({ ...s, accounts: [...s.accounts, account] });
        return { account, tempPassword: generateTempPassword() };
      },
      async updateAccount(id, patch) {
        const s = stateRef.current;
        const target = s.accounts.find((a) => a.id === id);
        if (!target) throw new Error("Account not found.");
        const actor = s.accounts.find((a) => a.id === s.currentUserId)!;
        if (!canManageAccount(actor, target)) throw new Error("Only the Super Admin can manage Program Chair accounts.");
        const problem = accountChangeProblem(actor, target, { role: patch.role });
        if (problem) throw new Error(problem);
        const bundles = patch.full_name
          ? Object.fromEntries(Object.entries(s.bundles).map(([k, b]) =>
              [k, { ...b, members: b.members.map((m) => (m.user_id === id ? { ...m, student_name: patch.full_name! } : m)) }]))
          : s.bundles;
        replaceAll({ ...s, bundles, accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
      },
      async changeEmail(id, email) {
        const s = stateRef.current;
        const target = s.accounts.find((a) => a.id === id);
        if (!target) throw new Error("Account not found.");
        const actor = s.accounts.find((a) => a.id === s.currentUserId)!;
        if (!canManageAccount(actor, target)) throw new Error("Only the Super Admin can manage Program Chair accounts.");
        const problem = emailChangeProblem(email, id, s.accounts);
        if (problem) throw new Error(problem);
        const e = email.trim().toLowerCase();
        const bundles = Object.fromEntries(Object.entries(s.bundles).map(([k, b]) =>
          [k, { ...b, members: b.members.map((m) => (m.user_id === id ? { ...m, email: e } : m)) }]));
        replaceAll({ ...s, bundles, accounts: s.accounts.map((a) => (a.id === id ? { ...a, email: e } : a)) });
      },
      async deleteAccount(id) {
        const s = stateRef.current;
        const target = s.accounts.find((a) => a.id === id);
        if (!target) throw new Error("Account not found.");
        if (id === s.currentUserId) throw new Error("You cannot delete your own account.");
        const actor = s.accounts.find((a) => a.id === s.currentUserId)!;
        if (!canManageAccount(actor, target)) throw new Error("Only the Super Admin can manage Program Chair accounts.");
        const problem = accountDeleteProblem(id, Object.values(s.bundles));
        if (problem) throw new Error(problem);
        const bundles = Object.fromEntries(Object.entries(s.bundles).map(([k, b]) =>
          [k, { ...b, members: b.members.map((m) => (m.user_id === id ? { ...m, user_id: null } : m)) }]));
        replaceAll({ ...s, bundles, accounts: s.accounts.filter((a) => a.id !== id) });
      },
      async resetPassword(id) {
        const s = stateRef.current;
        const target = s.accounts.find((a) => a.id === id);
        if (!target) throw new Error("Account not found.");
        const actor = s.accounts.find((a) => a.id === s.currentUserId)!;
        if (!canManageAccount(actor, target)) throw new Error("Only the Super Admin can manage Program Chair accounts.");
        return generateTempPassword();
      },
      async setAccountActive(id, active) {
        const s = stateRef.current;
        const target = s.accounts.find((a) => a.id === id);
        if (!target) throw new Error("Account not found.");
        const problem = accountChangeProblem(s.accounts.find((a) => a.id === s.currentUserId)!, target, { active });
        if (problem) throw new Error(problem);
        replaceAll({ ...s, accounts: s.accounts.map((a) => (a.id === id ? { ...a, is_active: active } : a)) });
      },

      // Members live on every bundle of the project (demo keeps a copy per session).
      async addMember(projectId, input) {
        const s = stateRef.current;
        const bundles = Object.values(s.bundles).filter((b) => b.project.id === projectId);
        if (!bundles.length) throw new Error("Group not found.");
        if (groupScoringStarted(bundles, projectId)) throw new Error("Group membership is locked once scoring has started.");
        const problems = memberProblems(input, bundles[0].members);
        if (problems.length) throw new Error(problems.join(" "));
        const member: ProjectMember = {
          id: uid("m"), project_id: projectId, student_name: input.student_name.trim(),
          student_number: input.student_number.trim(), email: input.email.trim().toLowerCase() || null,
        };
        replaceAll(mapMembers(s, projectId, (ms) => [...ms, member]));
      },
      async updateMember(memberId, input) {
        const s = stateRef.current;
        const b = Object.values(s.bundles).find((x) => x.members.some((m) => m.id === memberId));
        if (!b) throw new Error("Member not found.");
        const problems = memberProblems(input, b.members, memberId);
        if (problems.length) throw new Error(problems.join(" "));
        replaceAll(mapMembers(s, b.project.id, (ms) => ms.map((m) => (m.id === memberId ? {
          ...m, student_name: input.student_name.trim(), student_number: input.student_number.trim(),
          email: input.email.trim().toLowerCase() || null,
        } : m))));
      },
      async removeMember(memberId) {
        const s = stateRef.current;
        const b = Object.values(s.bundles).find((x) => x.members.some((m) => m.id === memberId));
        if (!b) throw new Error("Member not found.");
        if (groupScoringStarted(Object.values(s.bundles), b.project.id)) throw new Error("Group membership is locked once scoring has started.");
        replaceAll(mapMembers(s, b.project.id, (ms) => ms.filter((m) => m.id !== memberId)));
      },
      async createGroupAccount(memberId) {
        let s = stateRef.current;
        const b = Object.values(s.bundles).find((x) => x.members.some((m) => m.id === memberId));
        if (!b) throw new Error("Member not found.");
        const m = b.members.find((x) => x.id === memberId)!;
        const holder = groupAccountHolder(b.members);
        if (holder) throw new Error(`This group already has its account (${holder.student_name}). Delete that account first to choose another member.`);
        if (!m.email) throw new Error(`Add an email for ${m.student_name} first.`);
        const email = m.email.toLowerCase();
        const existing = s.accounts.find((a) => a.email.toLowerCase() === email);
        if (existing && existing.role !== "student") throw new Error(`${email} belongs to a faculty account.`);
        const account: Account = existing ?? {
          id: uid("u"), email, full_name: m.student_name, role: "student", department: b.project.group_label,
          is_active: true, created_at: new Date().toISOString(), last_sign_in_at: null,
        };
        s = { ...mapMembers(s, b.project.id, (ms) => ms.map((x) => (x.id === m.id ? { ...x, user_id: account.id } : x))),
              accounts: existing ? s.accounts : [...s.accounts, account] };
        replaceAll(s);
        return { memberId: m.id, name: m.student_name, email, tempPassword: existing ? null : generateTempPassword(), linkedExisting: !!existing };
      },
      async activateGroupAccount(registrationId) {
        let s = stateRef.current;
        const r = s.registrations.find((x) => x.id === registrationId);
        if (!r) throw new Error("Registration not found.");
        const chosen = r.members[r.authorized_index] ?? r.members[0];
        const email = chosen.email.toLowerCase();
        const b = Object.values(s.bundles).find((x) => x.project.title === r.title && x.project.group_label === r.group_label
          && x.members.some((m) => (m.email ?? "").toLowerCase() === email));
        if (!b) return { status: "not_found", name: chosen.student_name, email };
        const holder = groupAccountHolder(b.members);
        if (holder) return { status: "exists", name: holder.student_name, email };
        const m = b.members.find((x) => (x.email ?? "").toLowerCase() === email)!;
        const existing = s.accounts.find((a) => a.email.toLowerCase() === email);
        if (existing && existing.role !== "student") throw new Error(`${email} belongs to a faculty account.`);
        const account: Account = existing ?? {
          id: uid("u"), email, full_name: m.student_name, role: "student", department: r.group_label,
          is_active: true, created_at: new Date().toISOString(), last_sign_in_at: null,
        };
        s = { ...mapMembers(s, b.project.id, (ms) => ms.map((x) => (x.id === m.id ? { ...x, user_id: account.id } : x))),
              accounts: existing ? s.accounts : [...s.accounts, account] };
        replaceAll(s);
        return { status: existing ? "linked" : "created", name: m.student_name, email };
      },
      async createMemberAccounts(projectId) {
        let s = stateRef.current;
        const b = Object.values(s.bundles).find((x) => x.project.id === projectId);
        if (!b) throw new Error("Group not found.");
        const results: MemberAccountResult[] = [];
        for (const m of b.members.filter((x) => !x.user_id && x.email)) {
          const email = m.email!.toLowerCase();
          const existing = s.accounts.find((a) => a.email.toLowerCase() === email);
          if (existing && existing.role !== "student") {
            results.push({ memberId: m.id, name: m.student_name, email, tempPassword: null, linkedExisting: false, error: `${email} belongs to a faculty account` });
            continue;
          }
          const account: Account = existing ?? {
            id: uid("u"), email, full_name: m.student_name, role: "student", department: b.project.group_label,
            is_active: true, created_at: new Date().toISOString(), last_sign_in_at: null,
          };
          s = { ...mapMembers(s, projectId, (ms) => ms.map((x) => (x.id === m.id ? { ...x, user_id: account.id } : x))),
                accounts: existing ? s.accounts : [...s.accounts, account] };
          results.push({ memberId: m.id, name: m.student_name, email, tempPassword: existing ? null : generateTempPassword(), linkedExisting: !!existing });
        }
        replaceAll(s);
        return results;
      },

      // ---- Group self-registration (mirrors the database RPCs) ----------------
      async registrationInfo(code) {
        const s = stateRef.current;
        const open = s.registrationSettings.is_open && !!s.registrationSettings.access_code;
        const valid = open && codeMatches(code, s.registrationSettings.access_code);
        const advisers = valid ? s.accounts.filter((a) => a.is_active && ADVISER_ROLES.includes(a.role))
          .map((a) => ({ id: a.id, full_name: a.full_name })).sort((a, b) => a.full_name.localeCompare(b.full_name)) : [];
        const secretaries = valid ? s.accounts.filter((a) => a.is_active && ["secretary", "admin", "superadmin"].includes(a.role))
          .map((a) => ({ id: a.id, full_name: a.full_name })).sort((a, b) => a.full_name.localeCompare(b.full_name)) : [];
        return { open, valid, advisers, secretaries };
      },
      async submitRegistration(code, input) {
        const s = stateRef.current;
        if (!s.registrationSettings.is_open || !s.registrationSettings.access_code) throw new Error("Group registration is closed.");
        if (!codeMatches(code, s.registrationSettings.access_code)) throw new Error("The registration code is incorrect.");
        if (!input.adviser_id || !s.accounts.some((a) => a.id === input.adviser_id && a.is_active && ADVISER_ROLES.includes(a.role))) throw new Error("Choose your capstone adviser from the list. They verify your endorsement in CDEMS.");
        if (!input.endorsement_path || !demoFiles.has(input.endorsement_path)) throw new Error("Upload a digital or scanned copy of your endorsement before submitting.");
        const problems = registrationProblems(input);
        if (problems.length) throw new Error(problems.join(" "));
        const { password, ...clean } = cleanRegistration(input);
        const now = new Date().toISOString();
        const reg: DemoRegistration = {
          ...clean, id: uid("reg"), status: "pending", created_at: now,
          endorsement_status: "pending", endorsement_note: "", endorsement_reviewed_at: null,
          demo_password: password, // demo only: kept in this browser so /register/status can be tried
          demo_events: [{ action: "submitted", author_role: "group", author_name: "", message: "", created_at: now }],
        };
        replaceAll({ ...s, registrations: [reg, ...s.registrations] });
      },
      async listRegistrations() {
        return [...stateRef.current.registrations].map(withEndorsementDefaults).sort((a, b) => b.created_at.localeCompare(a.created_at));
      },
      async listRegistrationEvents(id) {
        const r = stateRef.current.registrations.find((x) => x.id === id);
        return r?.demo_events ?? (r ? [{ action: "submitted", author_role: "group", author_name: "", message: "", created_at: r.created_at }] : []);
      },
      async coordinatorRegistrationAction(id, action, message) {
        const s = stateRef.current;
        const me = s.accounts.find((a) => a.id === s.currentUserId);
        if (!me || !isAdminRole(me.role)) throw new Error("Only the Program Chair can do this.");
        const r = s.registrations.find((x) => x.id === id);
        if (!r) throw new Error("Registration not found.");
        const msg = message.trim();
        if (msg.length < 5) throw new Error("Write a comment (at least 5 characters) first.");
        let next: DemoRegistration = { ...r };
        if (action === "verified") {
          if (me.role !== "superadmin") throw new Error("Only the Super Admin can verify an endorsement on the adviser's behalf.");
          if (r.status !== "pending") throw new Error("Only pending registrations can be verified.");
          if (!r.endorsement_path) throw new Error("This registration has no endorsement to verify.");
          next = { ...next, endorsement_status: "verified", endorsement_note: msg.slice(0, 1000), endorsement_reviewed_at: new Date().toISOString(),
            demo_events: [...(r.demo_events ?? []), { action, author_role: "superadmin", author_name: me.full_name, message: msg, created_at: new Date().toISOString() }] };
          replaceAll({ ...s, registrations: s.registrations.map((x) => (x.id === id ? next : x)) });
          return;
        }
        if (action === "returned") {
          if (r.status !== "pending") throw new Error("Only pending registrations can be asked for a new endorsement.");
          next = { ...next, endorsement_status: "returned", endorsement_note: msg.slice(0, 1000), endorsement_reviewed_at: new Date().toISOString() };
        } else if (action === "rejected") {
          if (r.status !== "pending") throw new Error("Only pending registrations can be rejected.");
          next = { ...next, status: "rejected" };
        } else if (action === "reopened") {
          if (r.status === "pending") throw new Error("This registration is already pending.");
          next = { ...next, status: "pending" };
        }
        next.demo_events = [...(r.demo_events ?? []), { action, author_role: "coordinator", author_name: me.full_name, message: msg, created_at: new Date().toISOString() }];
        replaceAll({ ...s, registrations: s.registrations.map((x) => (x.id === id ? next : x)) });
      },
      async groupRegistrationStatus(email, password) {
        const r = demoGroupRegistration(stateRef.current, email, password);
        const adviser = stateRef.current.accounts.find((a) => a.id === r.adviser_id)?.full_name ?? r.adviser_name;
        return {
          id: r.id, group_label: r.group_label, title: r.title, academic_year: r.academic_year, adviser_name: adviser,
          members: r.members, status: r.status, endorsement_status: r.endorsement_status ?? "none", endorsement_note: r.endorsement_note ?? "",
          created_at: r.created_at, events: r.demo_events ?? [],
        };
      },
      async resubmitEndorsement(email, password, file, message) {
        const s = stateRef.current;
        const r = demoGroupRegistration(s, email, password);
        if (r.status !== "pending" || r.endorsement_status !== "returned") throw new Error("Your endorsement was not returned, so there is nothing to resubmit.");
        const problem = endorsementFileProblem(file);
        if (problem) throw new Error(problem);
        const path = `incoming/${uid("e")}-${file.name}`;
        demoFiles.set(path, URL.createObjectURL(file));
        const who = r.members[r.authorized_index]?.student_name ?? "";
        replaceAll({ ...s, registrations: s.registrations.map((x) => (x.id === r.id ? {
          ...x, endorsement_path: path, endorsement_status: "pending", endorsement_note: "", endorsement_reviewed_at: null,
          demo_events: [...(x.demo_events ?? []), { action: "resubmitted", author_role: "group", author_name: who, message: message.trim().slice(0, 1000), created_at: new Date().toISOString() }],
        } : x)) });
      },
      async uploadRegistrationManuscript(file) {
        const s = stateRef.current;
        if (!s.registrationSettings.is_open || !s.registrationSettings.access_code) throw new Error("Group registration is closed.");
        const problem = manuscriptFileProblem(file);
        if (problem) throw new Error(problem);
        const path = `registrations/${uid("m")}-${file.name}`;
        demoFiles.set(path, URL.createObjectURL(file)); // demo: this browser tab only
        return `storage:${path}`;
      },
      async uploadEndorsement(file) {
        const s = stateRef.current;
        if (!s.registrationSettings.is_open || !s.registrationSettings.access_code) throw new Error("Group registration is closed.");
        const problem = endorsementFileProblem(file);
        if (problem) throw new Error(problem);
        // Demo: keep the file in this browser tab only
        const path = `incoming/${uid("e")}-${file.name}`;
        demoFiles.set(path, URL.createObjectURL(file));
        return path;
      },
      async endorsementLink(path) {
        const url = demoFiles.get(path);
        if (!url) throw new Error("Demo mode keeps uploaded files only in the browser tab that uploaded them.");
        return url;
      },
      async listMyAdviseeRegistrations() {
        const s = stateRef.current;
        return s.registrations.map(withEndorsementDefaults).filter((r) => r.adviser_id === s.currentUserId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
      },
      async reviewEndorsement(id, verified, note) {
        const s = stateRef.current;
        const r = s.registrations.find((x) => x.id === id);
        if (!r) throw new Error("Registration not found.");
        if (r.adviser_id !== s.currentUserId) throw new Error("Only the group's capstone adviser can verify this endorsement.");
        if (!r.endorsement_path) throw new Error("This registration has no endorsement to verify.");
        if (r.status !== "pending") throw new Error(`This registration is already ${r.status}.`);
        if (!verified && note.trim().length < 5) throw new Error("Write a comment telling the group what to fix before returning the endorsement.");
        const status: EndorsementStatus = verified ? "verified" : "returned";
        const me = s.accounts.find((a) => a.id === s.currentUserId)?.full_name ?? "";
        replaceAll({ ...s, registrations: s.registrations.map((x) => (x.id === id
          ? { ...x, endorsement_status: status, endorsement_note: note.trim().slice(0, 1000), endorsement_reviewed_at: new Date().toISOString(),
              demo_events: [...(x.demo_events ?? []), { action: status, author_role: "adviser" as const, author_name: me, message: note.trim().slice(0, 1000), created_at: new Date().toISOString() }] } : x)) });
      },
      async getRegistrationSettings() {
        return stateRef.current.registrationSettings;
      },
      async saveRegistrationSettings(settings) {
        if (settings.is_open && settings.access_code.trim().length < 4) throw new Error("Set a registration code of at least 4 characters before opening registration.");
        replaceAll({ ...stateRef.current, registrationSettings: { is_open: settings.is_open, access_code: settings.access_code.trim() } });
      },
      async setRegistrationStatus(id, status) {
        const s = stateRef.current;
        const r = s.registrations.find((x) => x.id === id);
        if (r && status === "scheduled" && r.status !== "scheduled" && !endorsementCleared(withEndorsementDefaults(r))) {
          throw new Error("The adviser has not verified this group's endorsement yet.");
        }
        const me = s.accounts.find((a) => a.id === s.currentUserId)?.full_name ?? "";
        replaceAll({ ...s, registrations: s.registrations.map((x) => (x.id === id ? {
          ...x, status,
          demo_events: status === "scheduled" && x.status !== "scheduled"
            ? [...(x.demo_events ?? []), { action: "scheduled" as const, author_role: "coordinator" as const, author_name: me, message: "", created_at: new Date().toISOString() }]
            : x.demo_events,
        } : x)) });
      },
      async deleteRegistration(id) {
        const s = stateRef.current;
        replaceAll({ ...s, registrations: s.registrations.filter((r) => r.id !== id) });
      },

      // ---- Faculty self sign-up (mirrors the database RPCs) -------------------
      async facultySignupInfo(code) {
        const f = stateRef.current.facultySignupSettings;
        const open = f.is_open && !!f.access_code;
        return { open, valid: open && codeMatches(code, f.access_code) };
      },
      async facultySignup(code, input) {
        const s = stateRef.current;
        const f = s.facultySignupSettings;
        if (!f.is_open || !f.access_code) throw new Error("Faculty sign-up is closed.");
        if (!codeMatches(code, f.access_code)) throw new Error("The faculty sign-up code is incorrect.");
        const problems = facultySignupProblems(input, input.password);
        if (problems.length) throw new Error(problems.join(" "));
        const email = input.email.trim().toLowerCase();
        if (s.accounts.some((a) => a.email.toLowerCase() === email)) {
          throw new Error('An account with this email already exists. Use "Forgot password" on the sign-in page.');
        }
        const account: Account = {
          id: uid("u"), email, full_name: input.full_name.trim(), role: input.role, department: input.department.trim() || null,
          is_active: true, created_at: new Date().toISOString(), last_sign_in_at: null,
        };
        replaceAll({ ...s, accounts: [...s.accounts, account], currentUserId: account.id });
      },
      // ---- Group account self sign-up (mirrors the database RPCs) -------------
      async groupSignupInfo(code) {
        const g = stateRef.current.groupSignupSettings;
        const open = g.is_open && !!g.access_code;
        return { open, valid: open && codeMatches(code, g.access_code) };
      },
      async groupSignupLookup(code, email, studentNumber) {
        const { bundle, member } = demoGroupSignupMember(stateRef.current, code, email, studentNumber);
        return { student_name: member.student_name, group_label: bundle.project.group_label, title: bundle.project.title };
      },
      async groupSignup(code, input) {
        const s = stateRef.current;
        const { bundle, member } = demoGroupSignupMember(s, code, input.email, input.student_number);
        if (input.password.length < MIN_PASSWORD || input.password.length > 72) throw new Error("Password must be 8 to 72 characters.");
        const email = input.email.trim().toLowerCase();
        if (s.accounts.some((a) => a.email.toLowerCase() === email)) throw new Error('An account with this email already exists. Sign in instead, or use "Forgot password".');
        const account: Account = {
          id: uid("u"), email, full_name: member.student_name, role: "student", department: bundle.project.group_label,
          is_active: true, created_at: new Date().toISOString(), last_sign_in_at: null,
        };
        replaceAll({
          ...mapMembers(s, bundle.project.id, (ms) => ms.map((x) => (x.id === member.id ? { ...x, user_id: account.id } : x))),
          accounts: [...s.accounts, account], currentUserId: account.id,
        });
      },
      // ---- Defense requests (mirrors submit_defense_request() etc.) ------------
      async uploadManuscript(projectId, file) {
        const problem = manuscriptFileProblem(file);
        if (problem) throw new Error(problem);
        // Demo: keep the file in this browser tab only
        demoFiles.set(`${projectId}/${file.name}`, URL.createObjectURL(file));
        return `${projectId}/${file.name}`;
      },
      async manuscriptLink(pathOrUrl) {
        const p = pathOrUrl.replace(/^storage:/, "");
        return demoFiles.get(p) ?? pathOrUrl;
      },
      async submitDefenseRequest(input) {
        const s = stateRef.current;
        const b = Object.values(s.bundles).find((x) => x.project.id === input.project_id);
        if (!b || !b.members.some((m) => m.user_id === s.currentUserId)) throw new Error("Only your group's account can request its defense.");
        if (s.defenseRequests.some((r) => r.project_id === input.project_id && r.status === "pending")) {
          throw new Error("Your group already has a pending request. Wait for the Program Chair, or cancel it first.");
        }
        const missing = defenseRequestChecklist(input, b.project.adviser_id).filter((c) => !c.ok);
        if (missing.length) throw new Error(`Not ready: ${missing.map((c) => c.label).join("; ")}.`);
        const chapter_paths = input.chapter_paths.full ? { full: input.chapter_paths.full }
          : Object.fromEntries([...REQUIRED_CHAPTERS[input.stage].map(String), "prelim", "appendix"]
              .filter((k) => input.chapter_paths[k]).map((k) => [k, input.chapter_paths[k]]));
        const req: DefenseRequest = { ...input, chapter_paths, manuscript_path: chapter_paths.full ?? chapter_paths["1"], abstract: input.abstract.trim(), id: uid("req"), requested_by: s.currentUserId, status: "pending", created_at: new Date().toISOString() };
        replaceAll({ ...s, defenseRequests: [req, ...s.defenseRequests] });
      },
      async updateManuscript(projectId, parts) {
        const s = stateRef.current;
        const me = s.accounts.find((a) => a.id === s.currentUserId);
        const b = Object.values(s.bundles).find((x) => x.project.id === projectId);
        if (!b || !(b.members.some((m) => m.user_id === s.currentUserId) || (me && isAdminRole(me.role)))) {
          throw new Error("Only your group's account can update its manuscript.");
        }
        const keys = Object.keys(parts);
        if (!keys.length) throw new Error("Choose a PDF to upload.");
        const now = new Date().toISOString();
        const pending = s.defenseRequests.find((r) => r.project_id === projectId && r.status === "pending");
        const current = pending ? pending.chapter_paths ?? {} : b.project.manuscript_chapters ?? {};
        if (parts.full && keys.length > 1) throw new Error("Upload either the whole manuscript or its parts, not both.");
        const allowed = current.full ? [FULL_MANUSCRIPT]
          : pending ? ["prelim", "appendix", ...REQUIRED_CHAPTERS[pending.stage].map(String)]
          : ["prelim", "1", "2", "3", "4", "5", "appendix", ...(Object.keys(current).length ? [] : [FULL_MANUSCRIPT])];
        if (keys.some((k) => !allowed.includes(k))) throw new Error("This part of the manuscript cannot be replaced here.");
        const next = { ...current, ...parts };
        const first = next.full ?? next["1"];
        if (pending) {
          replaceAll({ ...s, defenseRequests: s.defenseRequests.map((r) => (r.id === pending.id
            ? { ...r, chapter_paths: next, manuscript_path: first ?? r.manuscript_path, manuscript_updated_at: now } : r)) });
          return "request";
        }
        const bundles = Object.fromEntries(Object.entries(s.bundles).map(([k, x]) => [k, x.project.id === projectId
          ? { ...x, project: { ...x.project, manuscript_chapters: next, manuscript_url: first ? `storage:${first}` : x.project.manuscript_url, manuscript_updated_at: now } } : x]));
        replaceAll({ ...s, bundles });
        return "project";
      },
      async listDefenseRequests() {
        const s = stateRef.current;
        const me = s.accounts.find((a) => a.id === s.currentUserId);
        const mine = (r: DefenseRequest) => Object.values(s.bundles).some((b) => b.project.id === r.project_id && b.members.some((m) => m.user_id === s.currentUserId));
        return s.defenseRequests.filter((r) => (me && isAdminRole(me.role)) || mine(r));
      },
      async cancelDefenseRequest(id) {
        const s = stateRef.current;
        replaceAll({ ...s, defenseRequests: s.defenseRequests.map((r) => (r.id === id && r.status === "pending" ? { ...r, status: "cancelled" } : r)) });
      },
      async rejectDefenseRequest(id) {
        const s = stateRef.current;
        replaceAll({ ...s, defenseRequests: s.defenseRequests.map((r) => (r.id === id ? { ...r, status: "rejected" } : r)) });
      },
      async completeDefenseRequest(id) {
        const s = stateRef.current;
        const r = s.defenseRequests.find((x) => x.id === id);
        if (!r) throw new Error("Request not found.");
        const bundles = Object.fromEntries(Object.entries(s.bundles).map(([k, b]) =>
          [k, b.project.id === r.project_id ? { ...b, project: { ...b.project, manuscript_url: `storage:${r.manuscript_path}`, abstract: r.abstract, manuscript_chapters: r.chapter_paths ?? null } } : b]));
        replaceAll({ ...s, bundles, defenseRequests: s.defenseRequests.map((x) => (x.id === id ? { ...x, status: "scheduled" } : x)) });
      },
      async remindPanel(sessionId, message) {
        const s = stateRef.current;
        const b = s.bundles[sessionId];
        const me = s.accounts.find((a) => a.id === s.currentUserId);
        if (!b || !me) throw new Error("Defense not found.");
        const isChair = b.assignments.some((a) => a.faculty_id === me.id && a.panel_role === "chair");
        if (!isChair && !isAdminRole(me.role)) throw new Error("Only the Defense Chair or the Program Chair can notify the panel.");
        if (b.session.is_locked) throw new Error("This defense is already locked.");
        const now = new Date().toISOString();
        const fresh = b.assignments.filter((a) => !a.has_submitted && a.faculty_id !== me.id).map<RatingReminder>((a) => ({
          id: uid("rem"), session_id: sessionId, faculty_id: a.faculty_id, sent_by: me.id, sent_by_name: me.full_name,
          message: message.trim().slice(0, 500), created_at: now, seen_at: null,
        }));
        if (!fresh.length) throw new Error("Everyone else on the panel has already submitted.");
        const old = (s.reminders ?? []).map((r) => (r.session_id === sessionId && !r.seen_at ? { ...r, seen_at: now } : r));
        replaceAll({ ...s, reminders: [...old, ...fresh] });
        return fresh.length;
      },
      async listMyReminders() {
        const s = stateRef.current;
        return (s.reminders ?? []).filter((r) => r.faculty_id === s.currentUserId && !r.seen_at
          && !s.bundles[r.session_id]?.assignments.find((a) => a.faculty_id === r.faculty_id)?.has_submitted);
      },
      async dismissReminder(id) {
        const s = stateRef.current;
        replaceAll({ ...s, reminders: (s.reminders ?? []).map((r) => (r.id === id ? { ...r, seen_at: new Date().toISOString() } : r)) });
      },
      async getGroupSignupSettings() {
        return stateRef.current.groupSignupSettings;
      },
      async saveGroupSignupSettings(settings) {
        if (settings.is_open && settings.access_code.trim().length < 4) throw new Error("Set a sign-up code of at least 4 characters before opening sign-up.");
        replaceAll({ ...stateRef.current, groupSignupSettings: { is_open: settings.is_open, access_code: settings.access_code.trim() } });
      },
      async getFacultySignupSettings() {
        return stateRef.current.facultySignupSettings;
      },
      async saveFacultySignupSettings(settings) {
        if (settings.is_open && settings.access_code.trim().length < 4) throw new Error("Set a sign-up code of at least 4 characters before opening sign-up.");
        replaceAll({ ...stateRef.current, facultySignupSettings: { is_open: settings.is_open, access_code: settings.access_code.trim() } });
      },
    };
  }, []);

  const value = React.useMemo<StoreCtx>(() => ({
    mode: "demo",
    state,
    users: state.accounts,
    currentUser: state.accounts.find((u) => u.id === state.currentUserId) ?? state.accounts[0] ?? USERS[0],
    ops,
    error,
    reminderVersion: (state.reminders ?? []).length + state.currentUserId.length * 1000 + (state.reminders ?? []).filter((r) => r.seen_at).length * 7,
    clearError: () => setError(null),
    setUser: (userId) => dispatch({ type: "setUser", userId }),
    reset: () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      backfillSignatures(initial()).then((s) => dispatch({ type: "replace", state: { ...s, currentUserId: stateRef.current.currentUserId } }));
    },
    signOut: async () => {},
  }), [state, ops, error]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = React.useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside a store provider");
  return ctx;
}

/** Session-scoped data + mutations for the workspace and print views. */
export function useDefenseSession(sessionId: string) {
  const { state, ops, currentUser, users } = useStore();
  const bundle = state.bundles[sessionId];
  const viewer: Viewer | null = bundle ? resolveViewer(currentUser, bundle) : null;
  const userById = React.useCallback((id: string | null | undefined) => users.find((u) => u.id === id), [users]);

  const actions = React.useMemo(() => ({
    setScore: (assignmentId: string, criterionId: string, studentId: string | null, score: number) =>
      ops.setScore(sessionId, assignmentId, criterionId, studentId, score),
    submitEvaluation: (assignmentId: string) => ops.submitEvaluation(sessionId, assignmentId),
    finalize: (verdict: Verdict) => ops.finalize(sessionId, verdict),
    startDefense: () => ops.startDefense(sessionId),
    timerAction: (action: TimerAction, phases?: TimerPhase[]) => ops.timerAction(sessionId, action, phases),
    addComment: (c: NewComment) => { void ops.addComment(sessionId, c); },
    deleteComment: (commentId: string) => { void ops.deleteComment(sessionId, commentId); },
    addAdviserComment: (c: NewAdviserComment) => ops.addAdviserComment(sessionId, c),
    deleteAdviserComment: (commentId: string) => { void ops.deleteAdviserComment(sessionId, commentId); },
    resolveRevision: (commentId: string, resolved: boolean, note: string, reference: string) => {
      void ops.resolveRevision(sessionId, commentId, resolved, note, reference);
    },
    updateMinutes: (fn: (m: DefenseMinutes) => DefenseMinutes) => ops.updateMinutes(sessionId, fn),
  }), [ops, sessionId]);

  return { bundle, viewer, actions, userById, hydrated: state.hydrated, order: state.order };
}
