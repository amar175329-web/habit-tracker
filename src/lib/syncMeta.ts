// Sync ka hisaab: har record ka updatedAt aur delete ka tombstone IndexedDB me.
// Dexie middleware har write pakadta hai, isliye app ke purane mutation code ko badalna nahi padta.
import Dexie, { type DBCore, type DBCoreTable } from "dexie";

/** IndexedDB store -> cloud table */
export const REMOTE_TABLES = {
  habits: "habit_habits",
  habit_logs: "habit_logs",
  sleep_logs: "habit_sleep_logs",
  mood_logs: "habit_mood_logs",
  reflections: "habit_reflections",
  edit_passes: "habit_edit_passes",
  streak_freezes: "habit_streak_freezes",
  prefs: "habit_prefs",
} as const;

export const RECORD_STORES = [
  "habits", "habit_logs", "sleep_logs", "mood_logs", "reflections", "edit_passes", "streak_freezes",
] as const;
export type RecordStore = (typeof RECORD_STORES)[number];

/** settings store ki sirf ye keys sync hoti hain */
export const SYNC_SETTINGS = ["auto_backup_enabled"];
/** localStorage ki sirf ye keys sync/export hoti hain (allowlist: token kabhi nahi) */
export const PREF_KEYS = [
  "dailyos_custom_emotions_v1",
  "habbitrack_reminder_settings",
  "habbitrack_shown_milestones",
  "habbitrack_last_celebration_dates",
  "dailyos_habit_full_widths",
  "dailyos_theme",
  "theme",
];
export const SECRET_KEYS = ["turso_token", "turso_url", "turso_verified", "dailyos:token", "dailyos:authed"];
export const EPOCH = "1970-01-01T00:00:00.000Z";

export interface SyncMeta {
  id: string; // `${table}|${key}`
  table: string;
  key: string;
  updatedAt: string;
  deleted: boolean;
  dirty: 0 | 1;
  value?: string; // sirf prefs (localStorage) aur cursor
}

export const metaRow = (table: string, key: string, updatedAt: string, deleted = false, dirty: 0 | 1 = 1): SyncMeta => ({
  id: `${table}|${key}`, table, key, updatedAt, deleted, dirty,
});

/** abhi ka waqt, par pichhle version se hamesha aage (ghadi peechhe ho to bhi naya edit jeete) */
export function nextStamp(prev?: string): string {
  const floor = prev ? Date.parse(prev) + 1 : 0;
  return new Date(Math.max(Date.now(), floor || 0)).toISOString();
}

const quietTransactions = new WeakSet<object>();

/** user ke likhe badlav ke baad (sync ko jagane ke liye) */
export const localWriteListeners = new Set<() => void>();
const wrote = () => localWriteListeners.forEach((l) => l());

/** Is transaction ke writes na stamp honge na outbox/tombstone me jayenge (sync apply, import, clear). */
export function quietly<T>(db: Dexie, tables: string[], fn: () => Promise<T>): Promise<T> {
  return db.transaction("rw", [...new Set([...tables, "sync_meta"])], async () => {
    quietTransactions.add((Dexie.currentTransaction as any).idbtrans);
    return fn();
  });
}

const tracked = (store: string) => store === "settings" || (RECORD_STORES as readonly string[]).includes(store);

export function installSyncTracking(db: Dexie): void {
  db.use({
    stack: "dbcore",
    name: "habitSyncTracking",
    create(down: DBCore): DBCore {
      return {
        ...down,
        transaction(stores, mode, options) {
          const all = mode === "readwrite" && stores.some(tracked) && !stores.includes("sync_meta")
            ? [...stores, "sync_meta"]
            : stores;
          return down.transaction(all, mode, options);
        },
        table(name) {
          const inner = down.table(name);
          return tracked(name) ? trackedTable(down, name, inner) : inner;
        },
      };
    },
  });
}

function trackedTable(down: DBCore, store: string, inner: DBCoreTable): DBCoreTable {
  const pk = inner.schema.primaryKey;
  const inScope = (key: string) => store !== "settings" || SYNC_SETTINGS.includes(key);
  const metaTable = store === "settings" ? "prefs" : store;

  return {
    ...inner,
    async mutate(req) {
      const trans: any = req.trans;
      if (trans.mode === "versionchange" || quietTransactions.has(trans)) return inner.mutate(req);

      const meta = down.table("sync_meta");
      const read = (keys: string[]): Promise<(SyncMeta | undefined)[]> =>
        meta.getMany({ trans, keys: keys.map((k) => `${metaTable}|${k}`) });
      const write = async (rows: SyncMeta[]) => {
        if (rows.length) await meta.mutate({ type: "put", trans, values: rows });
      };

      if (req.type === "add" || req.type === "put") {
        const keys = req.values.map((v) => String(pk.extractKey!(v)));
        const prev = await read(keys);
        const values = req.values.map((v, i) => ({ ...v, updatedAt: nextStamp(prev[i]?.updatedAt) }));
        const res = await inner.mutate({ ...req, values });
        await write(
          values.flatMap((v, i) => (res.failures[i] || !inScope(keys[i]) ? [] : [metaRow(metaTable, keys[i], v.updatedAt)]))
        );
        wrote();
        return res;
      }

      // delete / deleteRange: pehle dekho kya sach me mit raha hai
      let keys: string[];
      if (req.type === "delete") {
        const rows = await inner.getMany({ trans, keys: req.keys });
        keys = req.keys.filter((_, i) => rows[i] !== undefined).map(String);
      } else {
        const found = await inner.query({ trans, values: false, query: { index: pk, range: req.range } });
        keys = found.result.map(String);
      }
      const res = await inner.mutate(req);
      const wanted = keys.filter(inScope);
      const prev = await read(wanted);
      await write(wanted.map((k, i) => metaRow(metaTable, k, nextStamp(prev[i]?.updatedAt), true)));
      wrote();
      return res;
    },
  };
}
