/** Color themes. Each person's choice is saved in their own browser. */
export const THEMES = [
  { id: "maroon", label: "Maroon (default)", bar: "#7a1f2b" },
  { id: "green", label: "Green", bar: "#1e5b3a" },
  { id: "blue", label: "Blue", bar: "#1f3f73" },
  { id: "dark", label: "Dark", bar: "#4a141c" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_KEY = "cdems-theme";
export const DEFAULT_THEME: ThemeId = "maroon";

export const isThemeId = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

export function readTheme(): ThemeId {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return isThemeId(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(id: ThemeId) {
  const root = document.documentElement;
  if (id === DEFAULT_THEME) delete root.dataset.theme; else root.dataset.theme = id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEMES.find((t) => t.id === id)!.bar);
  try { localStorage.setItem(THEME_KEY, id); } catch { /* private mode: theme lasts for this visit only */ }
}

/** Runs before the page paints, so a saved theme never flashes the default colors first. */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t&&t!=="${DEFAULT_THEME}"&&${JSON.stringify(THEMES.map((t) => t.id))}.indexOf(t)>-1)document.documentElement.dataset.theme=t}catch(e){}`;

/**
 * After a new version is deployed, a page left open may ask for files that no longer exist
 * ("Loading chunk … failed"). Reload once to pick up the new version instead of showing an error.
 */
export const CHUNK_RELOAD_SCRIPT = `(function(){function bad(m){return /Loading chunk|ChunkLoadError|Loading CSS chunk|dynamically imported module/i.test(m||"")}function go(){try{var k="cdems-chunk-reload",t=+sessionStorage.getItem(k)||0;if(Date.now()-t<30000)return;sessionStorage.setItem(k,String(Date.now()))}catch(e){}location.reload()}addEventListener("error",function(e){if(bad(e.message)||bad(e.error&&e.error.name))go()});addEventListener("unhandledrejection",function(e){var r=e.reason;if(r&&(bad(r.name)||bad(r.message)))go()})})();`;

export const isChunkError = (e: unknown) =>
  /Loading chunk|ChunkLoadError|Loading CSS chunk|dynamically imported module/i.test(
    `${(e as { name?: string })?.name ?? ""} ${(e as { message?: string })?.message ?? ""}`);
