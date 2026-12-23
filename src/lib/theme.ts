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
