/**
 * Client-side mirror of the RLS policies. The UI uses these to decide what to
 * render; the database enforces the same rules authoritatively.
 */
import type { PanelAssignment, SessionBundle, User } from "./types";

export interface Viewer {
  user: User;
  assignment: PanelAssignment | null;
  isChair: boolean;
  isPanelist: boolean;
  isSecretary: boolean;
  isAdmin: boolean;
  isAdviser: boolean;
  isStudent: boolean;
}

export function resolveViewer(user: User, bundle: SessionBundle): Viewer {
  const assignment = bundle.assignments.find((a) => a.faculty_id === user.id) ?? null;
  return {
    user,
    assignment,
    isChair: assignment?.panel_role === "chair",
    isPanelist: !!assignment,
    isSecretary: bundle.session.secretary_id === user.id,
    isAdmin: user.role === "admin" || user.role === "superadmin",
    isAdviser: bundle.project.adviser_id === user.id,
    isStudent: bundle.members.some((m) => m.user_id === user.id),
  };
}

export const allSubmitted = (b: SessionBundle) =>
  b.assignments.length > 0 && b.assignments.every((a) => a.has_submitted);

/** policy scores_read */
export function canSeeScoresOf(v: Viewer, target: PanelAssignment, b: SessionBundle) {
  if (v.assignment?.id === target.id) return true;
  if (b.session.is_locked && canViewSession(v)) return true;
  if ((v.isChair || v.isAdmin) && allSubmitted(b)) return true;
  if (v.isPanelist && v.assignment?.has_submitted && target.has_submitted) return true;
  return false;
}

export const canViewSession = (v: Viewer) =>
  v.isAdmin || v.isPanelist || v.isSecretary || v.isAdviser || v.isStudent;

export const isStarted = (b: SessionBundle) => !!b.session.started_at || b.session.is_locked;

/** The Program Chair has paused (suspended) this defense. */
export const isPaused = (b: SessionBundle) => !!b.session.paused_at && !b.session.is_locked;

export const canScore = (v: Viewer, b: SessionBundle) =>
  !!v.assignment && !v.assignment.has_submitted && !b.session.is_locked && isStarted(b) && !isPaused(b);

/** start_defense() RPC: the Defense Chair or a Program Chair opens rating. */
export const canStartDefense = (v: Viewer, b: SessionBundle) =>
  (v.isChair || v.isAdmin) && !b.session.is_locked && !b.session.started_at && !isPaused(b);

/** Adviser comments: the adviser, Program Chair, panel and secretary; everyone on the defense once locked. */
export const canSeeAdviserComments = (v: Viewer, b: SessionBundle) =>
  v.isAdmin || v.isAdviser || v.isPanelist || v.isSecretary || (b.session.is_locked && canViewSession(v));
export const canAddAdviserComment = (v: Viewer, b: SessionBundle) => v.isAdviser && !b.session.is_locked;

export const canComment = (v: Viewer, b: SessionBundle) => !!v.assignment && !b.session.is_locked;

export const canEditMinutes = (v: Viewer, b: SessionBundle) =>
  v.isSecretary && !b.session.is_locked && !b.minutes.chair_approved_at;

/** policy minutes_read */
export const canReadMinutes = (v: Viewer, b: SessionBundle) =>
  v.isAdmin || v.isSecretary || v.isPanelist || (b.session.is_locked && canViewSession(v));

export const canOpenDeliberation = (v: Viewer, b: SessionBundle) =>
  ((v.isChair || v.isAdmin) && allSubmitted(b)) || (b.session.is_locked && canViewSession(v));

/** finalize_defense(): the Defense Chair, or the Program Chair on the chair's behalf. */
export const canFinalize = (v: Viewer, b: SessionBundle) => (v.isChair || v.isAdmin) && allSubmitted(b) && !b.session.is_locked && !isPaused(b);
/** Program Chair: pause or resume a defense that is not finalized. */
export const canPauseDefense = (v: Viewer, b: SessionBundle) => v.isAdmin && !b.session.is_locked;
/** The Program Chair finalizing for a Defense Chair (not on the panel as chair). */
export const finalizesOnBehalf = (v: Viewer) => v.isAdmin && !v.isChair;

/** resolve_revision() RPC */
export const canResolveRevisions = (v: Viewer, b: SessionBundle) =>
  b.session.is_locked && (v.isAdmin || v.isAdviser || v.isStudent || v.isChair);

/** policy comments_read */
export const canSeeCommentsOf = (v: Viewer, target: PanelAssignment, b: SessionBundle) =>
  v.assignment?.id === target.id || v.isAdmin || v.isChair || v.isSecretary || (b.session.is_locked && canViewSession(v));
