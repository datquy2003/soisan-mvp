export type ThemeMode = "light" | "dark";

export const THEME_STORAGE_KEY = "soisan_theme_v1";
export const THEME_CHANGE_EVENT = "soisan:theme-change";

/**
 * Normalizes any raw stored/input value to a valid ThemeMode ("light" or "dark").
 */
export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === "dark" ? "dark" : "light";
}

/**
 * Safely reads persisted theme from Web Storage (returns "light" on SSR or storage failure).
 */
export function readStoredTheme(
  storage?: Pick<Storage, "getItem"> | null
): ThemeMode {
  try {
    const store =
      storage ??
      (typeof window !== "undefined" ? window.localStorage : undefined);
    if (!store) return "light";
    return normalizeThemeMode(store.getItem(THEME_STORAGE_KEY));
  } catch {
    return "light";
  }
}

/**
 * Applies the selected theme to document.documentElement via the ".dark" class and colorScheme.
 */
export function applyThemeToDocument(
  mode: ThemeMode,
  doc?: Pick<Document, "documentElement"> | null
): void {
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : undefined);
  const root = targetDoc?.documentElement;
  if (!root) return;

  if (mode === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
  root.style.colorScheme = mode;
}

/**
 * Persists, applies, and broadcasts a theme change across all mounted components.
 */
export function setAppTheme(mode: ThemeMode): ThemeMode {
  const normalized = normalizeThemeMode(mode);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota/private-mode errors
    }
    applyThemeToDocument(normalized);
    window.dispatchEvent(
      new CustomEvent<ThemeMode>(THEME_CHANGE_EVENT, { detail: normalized })
    );
  }
  return normalized;
}

/**
 * Reads the currently active theme directly from the DOM on the client.
 */
export function getActiveTheme(): ThemeMode {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/**
 * Synchronous inline script injected into <head> before first paint to prevent Light->Dark FOUC.
 */
export function buildThemeInitScript(): string {
  return `(function(){try{var t=localStorage.getItem(${JSON.stringify(
    THEME_STORAGE_KEY
  )});var d=t==="dark";var r=document.documentElement;if(d){r.classList.add("dark");}else{r.classList.remove("dark");}r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
}
