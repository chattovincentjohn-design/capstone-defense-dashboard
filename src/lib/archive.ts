import { sortedManuscriptParts } from "./admin";
import type { CapstoneProject, DefenseSession, PanelComment, User } from "./types";

/** What the archive answers about a paper (see src/app/api/archive/route.ts). */
export interface ArchiveStatus {
  configured: boolean;
  archived?: boolean;
  url?: string;
  hasManuscript?: boolean;
  /** Why the paper can't be sent yet, in words for the Program Chair. */
  blocked?: string | null;
  /** Worth checking first, but not a reason to stop. */
  warning?: string | null;
  error?: string;
}

export const ARCHIVE_CATEGORIES = [
  { value: "WEB_MOBILE", label: "Web / Mobile system" },
  { value: "IOT_HARDWARE", label: "IoT / Hardware" },
  { value: "DATA_AI", label: "Data / AI" },
  { value: "OTHER", label: "Other" },
] as const;

/** Only a passed, locked final defense with every mandatory revision resolved goes to the archive. */
export function archiveBlocker(session: Pick<DefenseSession, "stage" | "is_locked" | "verdict">, comments: Pick<PanelComment, "severity" | "is_resolved">[]): string | null {
  if (session.stage !== "final") return "Only a final defense can be sent to the archive.";
  if (!session.is_locked || !session.verdict) return "Finalize and lock the defense first.";
  if (session.verdict === "re_defense") return "The group must pass a re-defense first.";
  const open = comments.filter((c) => c.severity === "mandatory" && !c.is_resolved).length;
  if (open) return `${open} mandatory revision${open === 1 ? " is" : "s are"} not resolved yet.`;
  return null;
}

/** Storage paths of the manuscript in reading order. Empty when it is only a web link or was never uploaded. */
export function manuscriptPaths(p: Pick<CapstoneProject, "manuscript_url" | "manuscript_chapters">): string[] {
  const parts = sortedManuscriptParts(p.manuscript_chapters);
  if (parts.length) return parts[0][0] === "full" ? [parts[0][1]] : parts.map(([, path]) => path);
  return p.manuscript_url?.startsWith("storage:") ? [p.manuscript_url.slice("storage:".length)] : [];
}

export function archiveWarning(
  p: Pick<CapstoneProject, "manuscript_url" | "manuscript_chapters" | "manuscript_updated_at">,
  session: Pick<DefenseSession, "locked_at">,
  hadRevisions: boolean,
): string | null {
  if (!manuscriptPaths(p).length) return "No manuscript PDF is stored in CDEMS. Only the title, abstract and names will be archived.";
  if (hadRevisions && (!p.manuscript_updated_at || (session.locked_at && p.manuscript_updated_at < session.locked_at))) {
    return "The manuscript has not been replaced since the defense. Ask the group to upload the revised copy first, or the old one will be archived.";
  }
  return null;
}

export const parseKeywords = (s: string) => [...new Set(s.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean))].slice(0, 10);

/** The record sent to the archive. */
export function archivePayload(o: {
  project: CapstoneProject;
  session: Pick<DefenseSession, "locked_at">;
  members: { student_name: string }[];
  adviser: Pick<User, "full_name" | "email"> | null;
  keywords: string;
  category: string;
  sentBy: string;
  manuscriptUrls: string[];
}) {
  return {
    ref: o.project.id,
    title: o.project.title,
    abstract: o.project.abstract ?? "",
    keywords: parseKeywords(o.keywords),
    category: ARCHIVE_CATEGORIES.some((c) => c.value === o.category) ? o.category : "OTHER",
    adviserName: o.adviser?.full_name ?? null,
    adviserEmail: o.adviser?.email ?? null,
    academicYear: o.project.academic_year,
    dateCompleted: o.session.locked_at,
    authors: o.members.map((m) => m.student_name),
    sentBy: o.sentBy,
    manuscriptUrls: o.manuscriptUrls,
  };
}
