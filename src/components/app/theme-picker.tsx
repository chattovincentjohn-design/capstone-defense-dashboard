"use client";
import * as React from "react";
import { Palette } from "lucide-react";
import { applyTheme, readTheme, THEMES, type ThemeId } from "@/lib/theme";

/** Small color-theme menu for the top bar. */
export function ThemePicker() {
  const [theme, setTheme] = React.useState<ThemeId | null>(null);
  React.useEffect(() => { const t = readTheme(); setTheme(t); applyTheme(t); }, []);
  return (
    <label className="flex items-center gap-1.5 text-xs" title="Change color theme">
      <Palette className="size-4" aria-hidden />
      <span className="sr-only">Color theme</span>
      <select aria-label="Color theme" className="h-8 rounded-md border px-2 text-xs"
        value={theme ?? "maroon"} onChange={(e) => { const id = e.target.value as ThemeId; setTheme(id); applyTheme(id); }}>
        {THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </label>
  );
}
