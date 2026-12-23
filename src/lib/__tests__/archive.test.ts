import { describe, expect, it } from "vitest";
import { archiveBlocker, archivePayload, archiveWarning, manuscriptPaths, parseKeywords } from "../archive";
import type { CapstoneProject } from "../types";

const locked = { stage: "final", is_locked: true, verdict: "passed_minor_revisions" } as const;
const project = { id: "p", title: "T", abstract: null, academic_year: "2026-2027", manuscript_url: null, manuscript_chapters: null } as CapstoneProject;

describe("sending to the archive", () => {
  it("needs a passed, locked final defense with every mandatory revision resolved", () => {
    const must = (is_resolved: boolean) => ({ severity: "mandatory" as const, is_resolved });
    expect(archiveBlocker(locked, [must(true), { severity: "suggestion", is_resolved: false }])).toBeNull();
    expect(archiveBlocker(locked, [must(false)])).toMatch(/1 mandatory revision is/);
    expect(archiveBlocker({ ...locked, stage: "proposal" }, [])).toMatch(/final/);
    expect(archiveBlocker({ ...locked, is_locked: false }, [])).toMatch(/lock/);
    expect(archiveBlocker({ ...locked, verdict: "re_defense" }, [])).toMatch(/re-defense/);
  });
  it("sends the manuscript parts in reading order", () => {
    expect(manuscriptPaths({ manuscript_url: null, manuscript_chapters: { appendix: "z", "2": "b", prelim: "p", "1": "a" } })).toEqual(["p", "a", "b", "z"]);
    expect(manuscriptPaths({ manuscript_url: "storage:x.pdf", manuscript_chapters: { full: "f" } })).toEqual(["f"]);
    expect(manuscriptPaths({ manuscript_url: "storage:x.pdf", manuscript_chapters: {} })).toEqual(["x.pdf"]);
    expect(manuscriptPaths({ manuscript_url: "https://drive.example/x", manuscript_chapters: null })).toEqual([]);
  });
  it("warns when the archived copy may be the old one", () => {
    const at = { locked_at: "2026-12-10T00:00:00Z" };
    const p = { manuscript_url: "storage:x.pdf", manuscript_chapters: null };
    expect(archiveWarning({ ...p, manuscript_updated_at: "2026-12-01T00:00:00Z" }, at, true)).toMatch(/not been replaced/);
    expect(archiveWarning({ ...p, manuscript_updated_at: "2026-12-12T00:00:00Z" }, at, true)).toBeNull();
    expect(archiveWarning(p, at, false)).toBeNull();
    expect(archiveWarning({ ...p, manuscript_url: null }, at, false)).toMatch(/No manuscript/);
  });
  it("cleans keywords and falls back to a known area", () => {
    expect(parseKeywords("QR Code, attendance,, qr code ")).toEqual(["qr code", "attendance"]);
    const b = archivePayload({ project, session: { locked_at: "2026-12-10" }, members: [{ student_name: "Ana" }], adviser: null, keywords: "a", category: "x", sentBy: "c@s.edu", manuscriptUrls: [] });
    expect(b).toMatchObject({ ref: "p", abstract: "", category: "OTHER", authors: ["Ana"], adviserName: null });
  });
});
