import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { User } from "@/types/api";

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: User | null;
  setTokens: (access: string, refresh: string) => void;
  setUser: (user: User | null) => void;
  logout: () => void;
}

/**
 * Auth store. Note: in production the refresh token is intended to live in an
 * HttpOnly cookie (see API.md); this in-memory/persisted store is the dev default.
 */
export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      user: null,
      setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
      setUser: (user) => set({ user }),
      logout: () => set({ accessToken: null, refreshToken: null, user: null }),
    }),
    { name: "evidentia-auth" },
  ),
);

/* ── Client-side RBAC helpers ─────────────────────────────────────────────--
 * These gate *what the UI shows* only. Every protected action is independently
 * enforced by the backend (see app/api/deps.py), so a stale token or hand-edited
 * store never grants real access.
 */

/** Full administrative access: the bootstrap superuser or the `admin` role. */
export function isAdmin(user: User | null | undefined): boolean {
  return Boolean(user?.is_superuser || user?.roles?.some((r) => r.name === "admin"));
}

/** Flattened permission set across a user's roles (superuser ⇒ all). */
function permissionsOf(user: User | null | undefined): Set<string> {
  const perms = new Set<string>();
  if (user?.is_superuser) perms.add("*");
  for (const role of user?.roles ?? []) {
    for (const p of role.permissions ?? []) perms.add(p);
  }
  return perms;
}

/** Wildcard-aware check mirroring the backend's `permission_granted`. */
export function hasPermission(user: User | null | undefined, needed: string): boolean {
  const granted = permissionsOf(user);
  if (granted.has("*") || granted.has(needed)) return true;
  const resource = needed.split(":", 1)[0];
  return granted.has(`${resource}:*`);
}

/** Reactive admin flag for gating routes and nav. */
export function useIsAdmin(): boolean {
  return isAdmin(useAuth((s) => s.user));
}
