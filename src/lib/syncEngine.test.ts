import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import { DailyOSDatabase, type Habit } from "./db";
import { syncOnce } from "./syncEngine";
import { fakeServer } from "../test/fakeSupabase";

class MemStorage {
  m = new Map<string, string>();
  getItem = (k: string) => this.m.get(k) ?? null;
  setItem = (k: string, v: string) => void this.m.set(k, v);
}

let n = 0;
let server: ReturnType<typeof fakeServer>;

async function device(email = "a@example.test") {
  const db = new DailyOSDatabase(`dev_${++n}`);
  await db.open();
  const client = server.client();
  const res = await client.auth.signUp({ email, password: "nakli-pass" });
  if (res.error) await client.auth.signInWithPassword({ email, password: "nakli-pass" });
  const uid = (await client.auth.getSession()).data.session!.user.id;
  const storage = new MemStorage();
  return { db, storage, uid, sync: () => syncOnce(db, client as any, uid, storage) };
}

const habit = (id: string, name = id): Habit => ({ id, name, icon: "x", goalDays: 7, sort: 1, isActive: true, createdAt: "2026-08-01T00:00:00.000Z" });
const log = (habitId: string, date: string, state = 2) => ({ id: `${habitId}_${date}`, habitId, date, state, updatedAt: "" });
const later = () => new Promise((r) => setTimeout(r, 5));

beforeEach(() => {
  server = fakeServer();
});

describe("sync engine", () => {
  it("ek device ka saara data doosre par pahunchta hai", async () => {
    const a = await device();
    await a.db.habits.put(habit("h1"));
    await a.db.habit_logs.put(log("h1", "2026-08-03"));
    await a.db.sleep_logs.put({ date: "2026-08-03", bedAt: "23:00", wakeAt: "06:00", durationMin: 420, updatedAt: "" });
    await a.db.mood_logs.put({ date: "2026-08-03", score: 4, emotions: ["Calm"], updatedAt: "", changeCount: 1 });
    await a.db.reflections.put({ date: "2026-08-03", content: "nakli", updatedAt: "" });
    await a.db.edit_passes.put({ id: "w_d", week_start: "w", date: "d", used_at: "2026-08-04T00:00:00.000Z" });
    await a.db.streak_freezes.put({ id: "2026-08", month: "2026-08", available: 1, usedDates: [], updatedAt: "" });
    await a.db.settings.put({ key: "auto_backup_enabled", value: "false" });
    a.storage.setItem("habbitrack_reminder_settings", '{"masterEnabled":true}');
    await a.sync();

    const b = await device();
    await b.sync();
    for (const s of ["habits", "habit_logs", "sleep_logs", "mood_logs", "reflections", "edit_passes", "streak_freezes"]) {
      expect(await b.db.table(s).toArray()).toEqual(await a.db.table(s).toArray());
    }
    expect((await b.db.settings.get("auto_backup_enabled"))!.value).toBe("false");
    expect(b.storage.getItem("habbitrack_reminder_settings")).toBe('{"masterEnabled":true}');
    expect(await b.db.table("sync_meta").where("dirty").equals(1).count()).toBe(0);
  });

  it("naya updatedAt jeetta hai, purana edit server par bhi nahi chadhta", async () => {
    const a = await device();
    await a.db.habits.put(habit("h1", "old"));
    await a.sync();
    const b = await device();
    await b.sync();
    await b.db.habits.update("h1", { name: "B-pehle" });
    await later();
    await a.db.habits.update("h1", { name: "A-baad" });
    await a.sync();
    await b.sync();
    expect((await b.db.habits.get("h1"))!.name).toBe("A-baad");
    expect(server.rows("habit_habits")[0].data.name).toBe("A-baad");
  });

  it("delete tombstone ban kar doosre device par jata hai, row server par rehti hai", async () => {
    const a = await device();
    await a.db.habits.put(habit("h1"));
    await a.sync();
    const b = await device();
    await b.sync();
    await a.db.habits.delete("h1");
    await a.sync();
    await b.sync();
    expect(await b.db.habits.get("h1")).toBeUndefined();
    expect(server.rows("habit_habits")[0].deleted).toBe(true);
  });

  it("pehli baar: dono taraf ka data milta hai, kuch delete nahi", async () => {
    const a = await device();
    await a.db.habits.put(habit("cloud"));
    await a.db.habits.put(habit("both"));
    a.storage.setItem("dailyos_custom_emotions_v1", '[{"name":"A"}]');
    a.storage.setItem("habbitrack_shown_milestones", '{"h1":[7]}');
    await a.sync();

    const b = await device();
    await b.db.habits.put(habit("local"));
    // login se pehle isne "cloud" banaya aur mitaya, aur "both" doosre device par mitaya jayega
    await b.db.habits.put(habit("cloud"));
    await b.db.habits.delete("cloud");
    await b.db.habits.put(habit("both"));
    b.storage.setItem("dailyos_custom_emotions_v1", '[{"name":"B"}]');
    b.storage.setItem("habbitrack_shown_milestones", '{"h1":[14],"h2":[7]}');
    await later();
    await a.db.habits.delete("both");
    await a.sync();
    await b.sync();

    expect((await b.db.habits.toArray()).map((h) => h.id).sort()).toEqual(["both", "cloud", "local"]);
    expect(server.rows("habit_habits").filter((r) => !r.deleted).map((r) => r.key).sort()).toEqual(["both", "cloud", "local"]);
    expect(JSON.parse(b.storage.getItem("dailyos_custom_emotions_v1")!)).toEqual([{ name: "A" }, { name: "B" }]);
    expect(JSON.parse(b.storage.getItem("habbitrack_shown_milestones")!)).toEqual({ h1: [7, 14], h2: [7] });
    await a.sync();
    expect(JSON.parse(a.storage.getItem("dailyos_custom_emotions_v1")!)).toEqual([{ name: "A" }, { name: "B" }]);
    expect(await a.db.habits.get("both")).toBeDefined();
  });

  it("merge ke baad pref ka badlav (emotion delete) doosre device par jata hai", async () => {
    const a = await device();
    a.storage.setItem("dailyos_custom_emotions_v1", '[{"name":"A"},{"name":"B"}]');
    await a.sync();
    const b = await device();
    await b.sync();
    a.storage.setItem("dailyos_custom_emotions_v1", '[{"name":"A"}]');
    await a.sync();
    await b.sync();
    expect(b.storage.getItem("dailyos_custom_emotions_v1")).toBe('[{"name":"A"}]');
  });

  it("offline: data dirty rehta hai, baad me chala jata hai", async () => {
    const a = await device();
    await a.sync();
    await a.db.habits.put(habit("h1"));
    server.offline = true;
    await expect(a.sync()).rejects.toThrow(/fetch/);
    expect(await a.db.table("sync_meta").where("dirty").equals(1).count()).toBe(1);
    server.offline = false;
    await a.sync();
    expect(server.rows("habit_habits")).toHaveLength(1);
  });

  it("purani file ka stale import server ko nahi badalta aur device cloud wali value le leta hai", async () => {
    const a = await device();
    await a.db.reflections.put({ date: "2026-08-03", content: "naya", updatedAt: "" });
    await a.sync();
    await a.sync(); // cursor aage
    const { quietly, metaRow } = await import("./syncMeta");
    await quietly(a.db, ["reflections"], async () => {
      await a.db.reflections.put({ date: "2026-08-03", content: "purana", updatedAt: "2020-01-01T00:00:00.000Z" });
      await a.db.sync_meta.put(metaRow("reflections", "2026-08-03", "2020-01-01T00:00:00.000Z"));
    });
    await a.sync();
    expect((await a.db.reflections.get("2026-08-03"))!.content).toBe("naya");
    expect(server.rows("habit_reflections")[0].data.content).toBe("naya");
  });

  it("clear ke baad bacha hua purana cursor naye link par kaam nahi aata", async () => {
    const a = await device();
    await a.db.habits.put(habit("h1"));
    await a.sync();
    const b = await device();
    await b.db.sync_meta.put({ id: "_state|cursor:habits", table: "_state", key: "cursor:habits", updatedAt: "", deleted: false, dirty: 0, value: "2099-01-01T00:00:00.000Z" });
    await b.sync();
    expect(await b.db.habits.get("h1")).toBeDefined();
  });

  it("token/url kabhi cloud me nahi", async () => {
    const a = await device();
    await a.db.settings.put({ key: "turso_token", value: "FAKE-TOKEN" });
    await a.db.settings.put({ key: "turso_url", value: "libsql://fake.example" });
    a.storage.setItem("dailyos:token", "FAKE-LOGIN");
    await a.db.habits.put(habit("h1"));
    await a.sync();
    expect(JSON.stringify(server.all())).not.toMatch(/FAKE-TOKEN|FAKE-LOGIN|fake\.example|turso/);
  });

  it("doosre account se juda device merge nahi karta", async () => {
    const a = await device();
    await a.db.habits.put(habit("h1"));
    await a.sync();
    const other = server.client();
    await other.auth.signUp({ email: "b@example.test", password: "nakli-pass" });
    const uid = (await other.auth.getSession()).data.session!.user.id;
    await expect(syncOnce(a.db, other as any, uid, a.storage)).rejects.toThrow(/another account/i);
    expect(server.rows("habit_habits").every((r) => r.user_id === a.uid)).toBe(true);
  });
});
