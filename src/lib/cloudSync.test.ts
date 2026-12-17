import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { db, clearAllData, saveHabit } from "./db";
import { initCloudSync, stopCloudSync, getCloudState, signIn, syncNow } from "./cloudSync";
import { fakeServer } from "../test/fakeSupabase";

const habit = { id: "h1", name: "Gym", icon: "x", goalDays: 7, sort: 1, isActive: true, createdAt: "2026-08-01T00:00:00.000Z" };
let server: ReturnType<typeof fakeServer>;

beforeEach(async () => {
  await clearAllData();
  localStorage.clear();
  server = fakeServer();
  await initCloudSync(server.client() as any);
});
afterEach(() => {
  stopCloudSync();
  vi.restoreAllMocks();
});

const settled = () => vi.waitFor(() => expect(getCloudState().lastSynced).toBeTruthy());

describe("cloud sync controller", () => {
  it("login ke bina kuch nahi jata", async () => {
    await saveHabit(habit);
    expect(await syncNow()).toBe(false);
    expect(server.calls).toBe(0);
  });

  it("login par local data cloud me, last synced set, pending 0, pre-merge copy", async () => {
    await saveHabit(habit);
    expect(await signIn("a@example.test", "nakli-pass", true)).toBeNull();
    await settled();
    expect(server.rows("habit_habits")).toHaveLength(1);
    expect(getCloudState()).toMatchObject({ email: "a@example.test", status: "idle", error: null, pending: 0 });
    expect(localStorage.getItem("habit_sync_pre_merge_backup")).toContain("Gym");
  });

  it("fail hone par error dikhta hai, badlav pending rehte hain, outbox saaf nahi hota", async () => {
    await signIn("a@example.test", "nakli-pass", true);
    await settled();
    await saveHabit(habit);
    server.offline = true;
    expect(await syncNow()).toBe(false);
    expect(getCloudState().status).toBe("error");
    expect(getCloudState().error).toMatch(/fetch/);
    expect(getCloudState().pending).toBeGreaterThan(0);
    expect(await db.outbox.count()).toBeGreaterThan(0);
  });

  it("backoff ke baad khud dobara koshish karta hai", async () => {
    await signIn("a@example.test", "nakli-pass", true);
    await settled();
    await saveHabit(habit);
    server.offline = true;
    await syncNow();
    server.offline = false;
    await vi.waitFor(() => expect(server.rows("habit_habits")).toHaveLength(1), { timeout: 8000 });
  }, 10000);

  it("Clear all data logout karta hai; cloud data jaisa ka taisa", async () => {
    await saveHabit(habit);
    await signIn("a@example.test", "nakli-pass", true);
    await settled();
    await clearAllData();
    await vi.waitFor(() => expect(getCloudState().email).toBeNull());
    expect(await syncNow()).toBe(false);
    expect(server.rows("habit_habits")[0].deleted).toBe(false);
    expect(await db.habits.count()).toBe(0);
  });

  it("galat password ka message", async () => {
    expect(await signIn("nobody@example.test", "galat-pass")).toMatch(/Invalid login/);
  });
});
