import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AuthContext } from "@/features/auth/auth-context";
import { saveThemePreference } from "@/features/profile/api/profile-api";

type ThemeMode = "light" | "dark" | "auto";
type ResolvedTheme = "light" | "dark";
type ThemeContextType = {
  theme: ResolvedTheme;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const userCacheKey = (userId: string) => `nexora:theme:${userId}`;
const isResolved = (value: unknown): value is ResolvedTheme => value === "light" || value === "dark";
const readStored = (key: string): ThemeMode | null => {
  const value = localStorage.getItem(key);
  return value === "light" || value === "dark" || value === "auto" ? value : null;
};

/**
 * Appearance: the server value (per authenticated user) always wins; localStorage is only a cache so
 * the first paint avoids a flash (last mode used on this device, then the per-user cache once known).
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const auth = useContext(AuthContext);
  const userId = auth?.user?.id ?? null;
  const serverTheme = auth?.user?.tema ?? null;
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => readStored("theme-mode") ?? readStored("theme") ?? "light");
  const [theme, setTheme] = useState<ResolvedTheme>(() => {
    const initial = readStored("theme-mode") ?? readStored("theme") ?? "light";
    return initial === "dark" ? "dark" : "light";
  });
  const syncedFor = useRef<string | null>(null);
  const userRef = useRef(userId);
  userRef.current = userId;

  // Login/restore of a user: adopt the saved server preference before showing protected content.
  useLayoutEffect(() => {
    if (!userId) { syncedFor.current = null; return; }
    if (syncedFor.current === userId) return;
    syncedFor.current = userId;
    if (isResolved(serverTheme)) { localStorage.setItem(userCacheKey(userId), serverTheme); setThemeModeState(serverTheme); return; }
    // No server value yet: promote this user's own cached choice (never another user's), else keep the default.
    const cached = readStored(userCacheKey(userId));
    setThemeModeState(isResolved(cached) ? cached : "light");
    if (isResolved(cached)) void saveThemePreference(cached).catch(() => undefined);
  }, [userId, serverTheme]);

  useEffect(() => {
    localStorage.setItem("theme-mode", themeMode);
    if (themeMode !== "auto") { setTheme(themeMode); return; }
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => setTheme(mediaQuery.matches ? "dark" : "light");
    handleChange();
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [themeMode]);

  useLayoutEffect(() => {
    localStorage.setItem("theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.setAttribute("data-color-scheme", theme);
  }, [theme]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    const id = userRef.current;
    if (!id || mode === "auto") return;
    localStorage.setItem(userCacheKey(id), mode);
    void saveThemePreference(mode).catch(() => undefined); // the local change stays applied if the save fails
  }, []);
  const toggleTheme = () => setThemeMode(theme === "light" ? "dark" : "light");

  return (
    <ThemeContext.Provider value={{ theme, themeMode, setThemeMode, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) throw new Error("useTheme debe usarse dentro de ThemeProvider");
  return context;
};
