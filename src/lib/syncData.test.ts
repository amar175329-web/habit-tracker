import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import Dexie from "dexie";
import {
  db, DailyOSDatabase, exportAllData, importAllData, clearAllData, saveHabit, deleteHabit,
  type Habit,
} from "./db";

// Purani (v1.5.3) backup file jaisa: habits/edit_passes/settings me updatedAt nahi, token andar.
const OLD_BACKUP = {
  version: 1,
  exportedAt: "2026-09-01T00:00:00.000Z",
  habits: [
    { id: "h1", name: "Gym", icon: "dumbbell", goalDays: 5, sort: 1, isActive: true, createdAt: "2026-08-01T00:00:00.000Z" },
    { id: "h2", name: "Read", icon: "book", goalDays: 7, sort: 2, isActive: false, createdAt: "2026-08-02T00:00:00.000Z", archivedAt: "2026-08-20" },
  ],
  deletedHabitIds: ["h2", "gone"],
  habit_logs: [{ id: "h1_2026-08-03", habitId: "h1", date: "2026-08-03", state: 2, updatedAt: "2026-08-03T10:00:00.000Z" }],
  sleep_logs: [{ date: "2026-08-03", bedAt: "23:00", wakeAt: "06:00", durationMin: 420, updatedAt: "2026-08-03T06:00:00.000Z" }],
  mood_logs: [{ date: "2026-08-03", score: 4, emotions: ["Calm"], updatedAt: "2026-08-03T21:00:00.000Z", changeCount: 1 }],
  reflections: [{ date: "2026-08-03", content: "nakli note", updatedAt: "2026-08-03T22:00:00.000Z" }],
  settings: [
    { key: "auto_backup_enabled", value: "false" },
    { key: "turso_token", value: "FAKE-TOKEN" },
    { key: "turso_url", value: "libsql://fake.example" },
  ],
  edit_passes: [{ id: "2026-08-03_2026-08-03", week_start: "2026-08-03", date: "2026-08-03", used_at: "2026-08-04T00:00:00.000Z" }],
  streak_freezes: [{ id: "2026-08", month: "2026-08", available: 1, usedDates: ["2026-08-05"], updatedAt: "2026-08-05T00:00:00.000Z" }],
};

const meta = (id: string) => db.table("sync_meta").get(id);
const habit = (id: string, name = id): Habit => ({ id, name, icon: "x", goalDays: 7, sort: 1, isActive: true, createdAt: "2026-08-01T00:00:00.000Z" });

beforeEach(async () => {
  await clearAllData();
  localStorage.clear();
});

describe("step 1: export me sab keys", () => {
  it("sync wali localStorage keys export hoti hain aur import par wapas aati hain", async () => {
    const prefs = {
      dailyos_custom_emotions_v1: '[{"name":"Masti2"}]',
      habbitrack_reminder_settings: '{"masterEnabled":true}',
      habbitrack_shown_milestones: '{"h1":[7]}',
      habbitrack_last_celebration_dates: '{"h1_7":"2026-08-07"}',
      dailyos_habit_full_widths: '["h1"]',
      dailyos_theme: "light",
      theme: "light",
    };
    Object.entries(prefs).forEach(([k, v]) => localStorage.setItem(k, v));
    localStorage.setItem("dailyos:token", "FAKE-LOGIN");
    const out = await exportAllData();
    expect(out.prefs).toEqual(prefs);
    localStorage.clear();
    await importAllData(out);
    expect(localStorage.getItem("habbitrack_reminder_settings")).toBe(prefs.habbitrack_reminder_settings);
    expect(localStorage.getItem("dailyos_custom_emotions_v1")).toBe(prefs.dailyos_custom_emotions_v1);
  });

  it("step 6: token/url na export me, na purani file se andar", async () => {
    await importAllData({ ...OLD_BACKUP, prefs: { "dailyos:token": "FAKE-LOGIN" } } as any);
    expect(await db.settings.get("turso_token")).toBeUndefined();
    expect(localStorage.getItem("dailyos:token")).toBeNull();
    await db.settings.put({ key: "turso_url", value: "libsql://fake.example" });
    await db.settings.put({ key: "turso_token", value: "FAKE-TOKEN" });
    const json = JSON.stringify(await exportAllData());
    expect(json).not.toMatch(/FAKE-TOKEN|FAKE-LOGIN|fake\.example/);
  });
});

describe("step 2: updatedAt aur tombstone", () => {
  it("har write par updatedAt, direct Dexie update par bhi", async () => {
    await saveHabit(habit("a"));
    const first = (await db.habits.get("a"))!.updatedAt!;
    expect(first).toBeTruthy();
    await db.habits.update("a", { why: "kyunki" });
    const second = (await db.habits.get("a"))!.updatedAt!;
    expect(second > first).toBe(true);
    expect(await meta("habits|a")).toMatchObject({ dirty: 1, deleted: false, updatedAt: second });
  });

  it("delete ka tombstone banta hai (purge, logs samet)", async () => {
    await saveHabit(habit("a"));
    await db.habit_logs.put({ id: "a_2026-08-03", habitId: "a", date: "2026-08-03", state: 2, updatedAt: "2026-08-03T00:00:00.000Z" });
    await deleteHabit("a", true);
    expect(await meta("habits|a")).toMatchObject({ deleted: true, dirty: 1 });
    expect(await meta("habit_logs|a_2026-08-03")).toMatchObject({ deleted: true, dirty: 1 });
  });

  it("backup restore karna naya badlav hai; jo same hai uska waqt nahi badalta", async () => {
    await saveHabit(habit("a"));
    await saveHabit(habit("b"));
    const file = await exportAllData();
    await new Promise((r) => setTimeout(r, 5));
    await deleteHabit("a"); // archive
    const archived = (await db.habits.get("a"))!.updatedAt!;
    const same = (await db.habits.get("b"))!.updatedAt!;
    await importAllData(file);
    const restored = (await db.habits.get("a"))!;
    expect(restored.isActive).toBe(true);
    expect(restored.updatedAt! > archived).toBe(true);
    expect((await db.habits.get("b"))!.updatedAt).toBe(same);
  });

  it("Clear all data sirf is device ka: koi tombstone nahi", async () => {
    await saveHabit(habit("a"));
    await clearAllData();
    expect(await db.table("sync_meta").count()).toBe(0);
  });

  it("purane backup file wala v2 database v3 me bina data khoye jata hai", async () => {
    const name = "mig_old_backup";
    const old = new Dexie(name);
    old.version(1).stores({
      habits: "id, sort, isActive, createdAt", habit_logs: "id, habitId, date, [habitId+date], updatedAt",
      sleep_logs: "date, durationMin, updatedAt", mood_logs: "date, score, updatedAt",
      reflections: "date, updatedAt", settings: "key", outbox: "++id, table, op, ts",
    });
    old.version(2).stores({ edit_passes: "id, week_start, date, used_at", streak_freezes: "id, month, updatedAt" });
    await old.open();
    const stores = ["habits", "habit_logs", "sleep_logs", "mood_logs", "reflections", "settings", "edit_passes", "streak_freezes"] as const;
    for (const s of stores) await old.table(s).bulkAdd((OLD_BACKUP as any)[s]);
    old.close();
    localStorage.setItem("dailyos_deleted_habits_v1", JSON.stringify(OLD_BACKUP.deletedHabitIds));

    const next = new DailyOSDatabase(name);
    await next.open();
    for (const s of stores) {
      const rows = await next.table(s).toArray();
      expect(rows.length).toBe((OLD_BACKUP as any)[s].length);
      for (const r of (OLD_BACKUP as any)[s]) expect(rows).toContainEqual(expect.objectContaining(r));
    }
    expect((await next.habits.get("h1"))!.updatedAt).toBe("2026-08-01T00:00:00.000Z");
    expect((await next.habits.get("h2"))!.updatedAt).toContain("2026-08-20");
    expect((await next.edit_passes.toArray())[0].updatedAt).toBe("2026-08-04T00:00:00.000Z");
    const metas = next.table("sync_meta");
    expect(await metas.get("habit_logs|h1_2026-08-03")).toMatchObject({ dirty: 1, updatedAt: "2026-08-03T10:00:00.000Z" });
    // purana delete-mark (row nahi): sabse purana tombstone, doosre device ka zinda data na mite
    expect(await metas.get("habits|gone")).toMatchObject({ deleted: true, updatedAt: "1970-01-01T00:00:00.000Z" });
    const backup = (await metas.get("_backup|pre_v3")).value;
    expect(backup).toContain("nakli note");
    expect(backup).not.toContain("FAKE-TOKEN");
    next.close();
  });
});
