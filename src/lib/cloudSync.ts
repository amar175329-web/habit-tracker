// Sync kab chale: app khulte, login par, badlav ke baad, online aane par, aur "Sync now" se.
import type { SupabaseClient } from "@supabase/supabase-js";
import { db, exportAllData, notifyDbChange, setCachedHabits, getDeletedHabitIds, subscribeDbChange } from "./db";
import { localWriteListeners } from "./syncMeta";
import { scanPrefs, setState, syncOnce } from "./syncEngine";
import { supabase } from "./supabaseClient";

export interface CloudState {
  configured: boolean;
  email: string | null;
  status: "idle" | "syncing" | "offline" | "error";
  lastSynced: string | null;
  error: string | null;
  pending: number;
}

const BACKOFF_S = [5, 10, 20, 40, 80, 160, 300];
const OFF: CloudState = { configured: false, email: null, status: "idle", lastSynced: null, error: null, pending: 0 };

let client: SupabaseClient | null = null;
let userId: string | null = null;
let current: CloudState = OFF;
let running: Promise<boolean> | null = null;
let again = false;
let failures = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let cleanup: (() => void)[] = [];
const listeners = new Set<() => void>();

export const getCloudState = () => current;
export function subscribeCloud(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
function set(patch: Partial<CloudState>) {
  current = { ...current, ...patch };
  listeners.forEach((l) => l());
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

const pendingCount = () => db.sync_meta.where("dirty").equals(1).count();

export function syncNow(): Promise<boolean> {
  if (running) {
    again = true;
    return running;
  }
  running = run().finally(() => {
    running = null;
    if (again) {
      again = false;
      if (!failures) schedule(1000);
    }
  });
  return running;
}

async function run(): Promise<boolean> {
  const user = userId;
  if (!client || !user) return false;
  await scanPrefs(db); // offline ho tab bhi, taaki waqt badlav ke paas ka rahe
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    set({ status: "offline", error: "You are offline. Changes are saved on this device and will sync later.", pending: await pendingCount() });
    return false;
  }
  if (timer) clearTimeout(timer);
  set({ status: "syncing", error: null });
  try {
    if (!(await db.sync_meta.get("_state|merged"))) await snapshotBeforeMerge();
    const theme = localStorage.getItem("theme");
    const { pulled } = await syncOnce(db, client, user);
    applyNativeTheme(theme);
    if (pulled) await refreshScreens();
    if (userId !== user) return false; // beech me logout / clear
    const lastSynced = new Date().toISOString();
    await setState(db, "lastSynced", lastSynced);
    failures = 0;
    set({ status: "idle", lastSynced, error: null, pending: await pendingCount() });
    return true;
  } catch (e: any) {
    if (userId !== user) return false;
    set({ status: "error", error: e?.message || "Sync failed", pending: await pendingCount().catch(() => 0) });
    schedule(BACKOFF_S[Math.min(failures++, BACKOFF_S.length - 1)] * 1000);
    return false;
  }
}

/** pehle merge se pehle is device ke data ki ek copy, IndexedDB me */
async function snapshotBeforeMerge() {
  if (await db.sync_meta.get("_backup|pre_merge")) return;
  await db.sync_meta.put({
    id: "_backup|pre_merge", table: "_backup", key: "pre_merge",
    updatedAt: new Date().toISOString(), deleted: false, dirty: 0, value: JSON.stringify(await exportAllData()),
  });
}

/** Android app har launch par native theme padhta hai, isliye cloud wali theme wahan bhi likho */
function applyNativeTheme(before: string | null) {
  const theme = localStorage.getItem("theme");
  if (theme && theme !== before) (window as any).AndroidTheme?.setTheme?.(theme === "dark" ? "dark" : "light");
}

async function refreshScreens() {
  const gone = getDeletedHabitIds();
  setCachedHabits((await db.habits.toArray()).filter((h) => !gone.has(h.id)));
  notifyDbChange("change");
}

async function onSession(session: { user: { id: string; email?: string } } | null) {
  const next = session?.user.id ?? null;
  const changed = next !== userId;
  userId = next;
  if (!next) {
    if (timer) clearTimeout(timer);
    failures = 0;
    set({ email: null, status: "idle", error: null, lastSynced: null, pending: 0 });
    return;
  }
  set({ email: session!.user.email ?? "", lastSynced: (await db.sync_meta.get("_state|lastSynced"))?.value ?? null });
  if (changed) void syncNow();
}

export async function initCloudSync(c: SupabaseClient | null = supabase): Promise<void> {
  stopCloudSync();
  client = c;
  if (!client) return;
  set({ configured: true });

  const { data } = client.auth.onAuthStateChange((_event, session) => {
    // supabase ke callback ke andar seedha supabase call na karo (deadlock)
    setTimeout(() => void onSession(session as any), 0);
  });
  const soon = () => userId && !failures && schedule(3000);
  const note = () => void scanPrefs(db).catch(() => {});
  const wake = () => (userId ? void syncNow() : note());
  note();
  const prefsTimer = setInterval(note, 15_000);
  localWriteListeners.add(soon);
  const interval = setInterval(wake, 5 * 60_000); // localStorage wali settings ke liye
  window.addEventListener("online", wake);
  document.addEventListener("visibilitychange", wake);
  const unsubscribeDb = subscribeDbChange((type) => {
    // "Clear all data" sirf is device ka: logout, warna cloud se turant wapas aa jata
    if (type === "clear") void signOut();
  });
  cleanup = [
    () => data.subscription.unsubscribe(),
    () => localWriteListeners.delete(soon),
    () => clearInterval(interval),
    () => clearInterval(prefsTimer),
    () => window.removeEventListener("online", wake),
    () => document.removeEventListener("visibilitychange", wake),
    unsubscribeDb,
  ];
  await onSession((await client.auth.getSession()).data.session as any);
}

export function stopCloudSync() {
  cleanup.forEach((f) => f());
  cleanup = [];
  if (timer) clearTimeout(timer);
  client = null;
  userId = null;
  failures = 0;
  again = false;
  set(OFF);
}

/** null = ho gaya; warna dikhane layak message */
export async function signIn(email: string, password: string, create = false): Promise<string | null> {
  if (!client) return "Cloud sync is not set up in this build.";
  const creds = { email: email.trim(), password };
  const { data, error } = create ? await client.auth.signUp(creds) : await client.auth.signInWithPassword(creds);
  if (error) return error.message;
  if (!data.session) return "Account created. Confirm your email, then log in.";
  await onSession(data.session as any);
  return null;
}

export async function signOut(): Promise<void> {
  if (!client) return;
  await client.auth.signOut({ scope: "local" });
  await onSession(null);
}
