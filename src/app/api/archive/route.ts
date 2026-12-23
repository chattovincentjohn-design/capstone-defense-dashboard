import { NextResponse, type NextRequest } from "next/server";
import { archiveBlocker, archivePayload, archiveWarning, manuscriptPaths, type ArchiveStatus } from "@/lib/archive";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createClient } from "@/lib/supabase/server";
import type { CapstoneProject, DefenseSession, PanelComment, User } from "@/lib/types";

/**
 * Sends a passed capstone to the Capstone Research Archive. Program Chair and Super Admin only.
 * The link secret stays on the server; the browser never talks to the archive directly.
 */
export const maxDuration = 60;

const reply = (body: ArchiveStatus, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

const link = () => {
  const url = process.env.ARCHIVE_URL?.replace(/\/+$/, "");
  const secret = process.env.ARCHIVE_LINK_SECRET;
  return url && secret ? { url, secret } : null;
};

async function archive(path: string, body?: unknown) {
  const l = link()!;
  const res = await fetch(`${l.url}/api/integrations/cdems${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${l.secret}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(body ? 55_000 : 10_000),
  });
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Partial<ArchiveStatus> & { details?: Record<string, string[]> } };
}

async function load(sessionId: string | null) {
  if (!isSupabaseConfigured()) return { fail: reply({ configured: false }) };
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return { fail: reply({ configured: true, error: "Sign in again to continue." }, 401) };
  const { data: me } = await sb.from("users").select("email, role").eq("id", auth.user.id).single<Pick<User, "email" | "role">>();
  if (me?.role !== "admin" && me?.role !== "superadmin") return { fail: reply({ configured: true, error: "Only the Program Chair can send papers to the archive." }, 403) };
  if (!link()) return { fail: reply({ configured: false }) };
  if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) return { fail: reply({ configured: true, error: "Defense not found." }, 404) };

  const { data: session } = await sb.from("defense_sessions").select("*").eq("id", sessionId).maybeSingle<DefenseSession>();
  if (!session) return { fail: reply({ configured: true, error: "Defense not found." }, 404) };
  const [project, members, comments] = await Promise.all([
    sb.from("capstone_projects").select("*").eq("id", session.project_id).single<CapstoneProject>(),
    sb.from("project_members").select("student_name").eq("project_id", session.project_id).order("student_name"),
    sb.from("panel_comments").select("severity, is_resolved").eq("session_id", session.id),
  ]);
  // Never treat a failed read as "no open revisions".
  if (project.error || members.error || comments.error) return { fail: reply({ configured: true, error: "CDEMS could not read this defense. Please try again." }, 500) };
  const notes = comments.data as Pick<PanelComment, "severity" | "is_resolved">[];
  return {
    sb, me, session, project: project.data, members: members.data as { student_name: string }[],
    blocked: archiveBlocker(session, notes),
    warning: archiveWarning(project.data, session, notes.some((c) => c.severity === "mandatory")),
  };
}

const unreachable = () => reply({ configured: true, error: "The archive did not answer. Please try again in a minute." }, 502);

export async function GET(req: NextRequest) {
  const d = await load(req.nextUrl.searchParams.get("session"));
  if (d.fail) return d.fail;
  try {
    const r = await archive(`/projects/${d.project.id}`);
    if (!r.ok) return reply({ configured: true, error: r.data.error ?? "The archive refused the request." }, 502);
    return reply({ configured: true, ...r.data, blocked: d.blocked, warning: d.warning });
  } catch {
    return unreachable();
  }
}

export async function POST(req: NextRequest) {
  // Only this site's own pages may start this.
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host")) return reply({ configured: true, error: "Cross-site request blocked." }, 403);
  const input = (await req.json().catch(() => ({}))) as { session?: string; keywords?: string; category?: string };
  const d = await load(typeof input.session === "string" ? input.session : null);
  if (d.fail) return d.fail;
  if (d.blocked) return reply({ configured: true, error: d.blocked }, 409);

  const adviser = d.project.adviser_id
    ? (await d.sb.from("users").select("full_name, email").eq("id", d.project.adviser_id).maybeSingle<Pick<User, "full_name" | "email">>()).data
    : null;
  const manuscriptUrls: string[] = [];
  for (const path of manuscriptPaths(d.project)) {
    const { data, error } = await d.sb.storage.from("manuscripts").createSignedUrl(path, 300);
    if (error) return reply({ configured: true, error: "CDEMS could not open the stored manuscript. Please try again." }, 500);
    manuscriptUrls.push(data.signedUrl);
  }
  try {
    const r = await archive("/projects", archivePayload({
      project: d.project, session: d.session, members: d.members, adviser, manuscriptUrls, sentBy: d.me.email,
      keywords: String(input.keywords ?? ""), category: String(input.category ?? ""),
    }));
    if (!r.ok) {
      const details = Object.entries(r.data.details ?? {}).map(([k, v]) => `${k}: ${v[0]}`).join(" ");
      return reply({ configured: true, error: [r.data.error ?? "The archive refused the paper.", details].filter(Boolean).join(" ") }, r.status === 409 ? 409 : 502);
    }
    return reply({ configured: true, ...r.data });
  } catch {
    return unreachable();
  }
}
