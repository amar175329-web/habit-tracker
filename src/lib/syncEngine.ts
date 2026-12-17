// Sync: pull (server_updated_at cursor se) -> merge (updatedAt, last-writer-wins) -> push (dirty rows).
import type { SupabaseClient } from "@supabase/supabase-js";
import { clearHabitDeletedMark, markHabitDeleted, type DailyOSDatabase } from "./db";
import {
  quietly, metaRow, nextStamp, EPOCH, RECORD_STORES, REMOTE_TABLES, PREF_KEYS, SECRET_KEYS, SYNC_SETTINGS,
  type SyncMeta,
} from "./syncMeta";

export type PrefStorage = Pick<Storage, "getItem" | "setItem">;
type Store = keyof typeof REMOTE_TABLES;

interface RemoteRow {
  key: string;
  data: any;
  updated_at: string;
  deleted: boolean;
  server_updated_at: string;
}

const PAGE = 500;
const OVERLAP_MS = 60_000; // commit der se dikhe to bhi na chhute
const COLUMNS = "key,data,updated_at,deleted,server_updated_at";
/** pehli baar jodte waqt in keys ki dono taraf ki list milayi jati hai */
const MERGEABLE = [
  "dailyos_custom_emotions_v1",
  "habbitrack_shown_milestones",
  "habbitrack_last_celebration_dates",
  "dailyos_habit_full_widths",
];
const STORES: Store[] = [...RECORD_STORES, "prefs"];

const state = async (db: DailyOSDatabase, key: string) => (await db.sync_meta.get(`_state|${key}`))?.value;
export const setState = (db: DailyOSDatabase, key: string, value: string) =>
  db.sync_meta.put({ ...metaRow("_state", key, EPOCH, false, 0), value });

function fail(table: string, error: { message: string; code?: string }): never {
  throw Object.assign(new Error(`${table}: ${error.message}`), { code: error.code });
}

export function union(a: any, b: any): any {
  if (Array.isArray(a) && Array.isArray(b)) {
    const seen = new Map([...a, ...b].map((v) => [JSON.stringify(v), v]));
    return [...seen.values()];
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const out: any = { ...a };
    for (const k of Object.keys(b)) out[k] = k in a ? union(a[k], b[k]) : b[k];
    return out;
  }
  return b ?? a;
}

function mergeJson(cloud: string, local: string): string {
  try {
    return JSON.stringify(union(JSON.parse(cloud), JSON.parse(local)));
  } catch {
    return cloud;
  }
}

/** localStorage ke badlav pakdo (Dexie middleware unhe nahi dekh sakta) */
export async function scanPrefs(db: DailyOSDatabase, storage: PrefStorage = localStorage): Promise<void> {
  await db.transaction("rw", db.sync_meta, async () => {
    const merged = !!(await state(db, "merged"));
    for (const key of PREF_KEYS) {
      const m = await db.sync_meta.get(`prefs|${key}`);
      const value = storage.getItem(key);
      if (value === null || m?.value === value) continue;
      // merge se pehle EPOCH: cloud me value ho to wahi jeete
      const stamp = merged ? nextStamp(m?.updatedAt) : m?.updatedAt ?? EPOCH;
      await db.sync_meta.put({ ...metaRow("prefs", key, stamp), value });
    }
  });
}

async function apply(
  db: DailyOSDatabase, store: Store, rows: RemoteRow[], userId: string, merged: boolean, storage: PrefStorage
): Promise<number> {
  if (!rows.length) return 0;
  let changed = 0;
  const local = store === "prefs" ? "settings" : store;
  await quietly(db, [local], async () => {
    // beech me "Clear all data" ya logout ho gaya to kuch mat likho
    if ((await state(db, "link")) !== userId) throw new Error("Sync stopped: this device was unlinked");
    const table = db.table(local);
    const pk = table.schema.primKey.keyPath as string;

    for (const row of rows) {
      const { key, deleted } = row;
      const remoteAt = new Date(row.updated_at).toISOString();
      const m = await db.sync_meta.get(`${store}|${key}`);
      const diff = m ? Date.parse(m.updatedAt) - Date.parse(remoteAt) : -1;
      if (diff > 0) {
        if (!m!.dirty) await db.sync_meta.put({ ...m!, dirty: 1 });
        continue;
      }
      if (diff === 0 && merged) {
        if (m!.dirty) await db.sync_meta.put({ ...m!, dirty: 0 });
        continue;
      }

      if (store === "prefs") {
        const value = row.data?.value;
        if (deleted || typeof value !== "string") continue;
        if (SYNC_SETTINGS.includes(key)) {
          await db.settings.put({ key, value, updatedAt: remoteAt });
          await db.sync_meta.put(metaRow("prefs", key, remoteAt, false, 0));
        } else if (PREF_KEYS.includes(key)) {
          const mine = storage.getItem(key);
          const next = !merged && mine !== null && MERGEABLE.includes(key) ? mergeJson(value, mine) : value;
          storage.setItem(key, next);
          const both = next !== value;
          await db.sync_meta.put({ ...metaRow("prefs", key, both ? nextStamp(remoteAt) : remoteAt, false, both ? 1 : 0), value: next });
        } else continue;
        changed++;
        continue;
      }

      const mine = await table.get(key);
      if (deleted) {
        if (!merged && mine) {
          // pehli baar jodte waqt kuch delete nahi: local record cloud par wapas jayega
          const stamp = nextStamp(remoteAt);
          await table.put({ ...mine, updatedAt: stamp });
          await db.sync_meta.put(metaRow(store, key, stamp));
          continue;
        }
        if (mine) await table.delete(key);
        if (store === "habits") markHabitDeleted(key);
      } else {
        if (!row.data || row.data[pk] !== key) continue; // kharab row
        await table.put({ ...row.data, updatedAt: remoteAt });
        if (store === "habits") clearHabitDeletedMark(key);
      }
      await db.sync_meta.put(metaRow(store, key, remoteAt, deleted, 0));
      changed++;
    }
  });
  return changed;
}

async function pull(
  db: DailyOSDatabase, client: SupabaseClient, store: Store, userId: string, merged: boolean, storage: PrefStorage
): Promise<number> {
  const remote = REMOTE_TABLES[store];
  const cursor = await state(db, `cursor:${store}`);
  let after = new Date(cursor ? Date.parse(cursor) - OVERLAP_MS : 0).toISOString();
  let last = cursor;
  let changed = 0;
  for (;;) {
    const { data, error } = await client
      .from(remote).select(COLUMNS)
      .gt("server_updated_at", after)
      .order("server_updated_at", { ascending: true })
      .limit(PAGE);
    if (error) fail(remote, error);
    const rows = (data ?? []) as unknown as RemoteRow[];
    changed += await apply(db, store, rows, userId, merged, storage);
    if (rows.length) last = after = rows[rows.length - 1].server_updated_at;
    if (rows.length < PAGE) break;
  }
  if (last) await setState(db, `cursor:${store}`, last);
  return changed;
}

/** dirty meta -> cloud row; jiska record hi nahi bacha uska meta hata do */
async function outgoing(db: DailyOSDatabase, m: SyncMeta, userId: string) {
  if (SECRET_KEYS.includes(m.key)) return null;
  let data: any = {};
  if (!m.deleted) {
    if (m.table === "prefs") {
      const value = SYNC_SETTINGS.includes(m.key) ? (await db.settings.get(m.key))?.value : m.value;
      data = value === undefined ? undefined : { value };
    } else {
      data = await db.table(m.table).get(m.key);
    }
    if (data === undefined) {
      await db.sync_meta.delete(m.id);
      return null;
    }
  }
  return { user_id: userId, key: m.key, data, updated_at: m.updatedAt, deleted: m.deleted };
}

async function push(
  db: DailyOSDatabase, client: SupabaseClient, store: Store, userId: string, storage: PrefStorage
): Promise<{ pushed: number; changed: number }> {
  const remote = REMOTE_TABLES[store];
  const dirty = await db.sync_meta.where("dirty").equals(1).filter((m) => m.table === store).toArray();
  let pushed = 0;
  let changed = 0;
  for (let i = 0; i < dirty.length; i += 200) {
    const rows: NonNullable<Awaited<ReturnType<typeof outgoing>>>[] = [];
    for (const m of dirty.slice(i, i + 200)) {
      const row = await outgoing(db, m, userId);
      if (row) rows.push(row);
    }
    if (!rows.length) continue;
    const { data, error } = await client.from(remote).upsert(rows, { onConflict: "user_id,key" }).select("key");
    if (error) fail(remote, error);
    const accepted = new Set((data ?? []).map((r: any) => r.key));
    await db.transaction("rw", db.sync_meta, async () => {
      for (const row of rows) {
        if (!accepted.has(row.key)) continue;
        const m = await db.sync_meta.get(`${store}|${row.key}`);
        // bhejte waqt phir edit hua ho to dirty hi rehne do
        if (m && m.updatedAt === row.updated_at) await db.sync_meta.put({ ...m, dirty: 0 });
      }
    });
    pushed += accepted.size;

    // server ne purana samajh kar chhoda: uski nayi value le lo
    const stale = rows.filter((r) => !accepted.has(r.key)).map((r) => r.key);
    if (stale.length) {
      const got = await client.from(remote).select(COLUMNS).in("key", stale);
      if (got.error) fail(remote, got.error);
      changed += await apply(db, store, (got.data ?? []) as unknown as RemoteRow[], userId, true, storage);
    }
  }
  return { pushed, changed };
}

export async function syncOnce(
  db: DailyOSDatabase, client: SupabaseClient, userId: string, storage: PrefStorage = localStorage
): Promise<{ pulled: number; pushed: number }> {
  const started = Date.now();
  await db.transaction("rw", db.sync_meta, async () => {
    const link = await state(db, "link");
    if (link && link !== userId) {
      throw new Error("This device's data belongs to another account. Export a backup, then Clear all data before using this one.");
    }
    if (!link) {
      // login se pehle ke delete cloud par lagu nahi honge
      await db.sync_meta.filter((m) => m.deleted || m.table === "_state").delete();
      await setState(db, "link", userId);
    }
  });
  const merged = !!(await state(db, "merged"));
  await scanPrefs(db, storage);

  let pulled = 0;
  let pushed = 0;
  for (const store of STORES) pulled += await pull(db, client, store, userId, merged, storage);
  for (const store of STORES) {
    const r = await push(db, client, store, userId, storage);
    pushed += r.pushed;
    pulled += r.changed;
  }
  if (!merged) await setState(db, "merged", "1");
  await db.outbox.where("ts").belowOrEqual(started).delete();
  return { pulled, pushed };
}
