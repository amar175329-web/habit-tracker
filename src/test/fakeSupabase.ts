// Nakli Supabase: habit_* tables memory me, SQL proposal wale trigger/RLS/constraint jaisa bartaav.
const SECRET = ["turso_token", "turso_url", "turso_verified", "dailyos:token", "dailyos:authed"];

export interface Row {
  user_id: string; key: string; data: any; updated_at: string; deleted: boolean; server_updated_at: string;
}

export function fakeServer() {
  const tables = new Map<string, Map<string, Row>>();
  const users = new Map<string, { id: string; password: string }>();
  let tick = 0;
  const server = {
    offline: false,
    calls: 0,
    rows: (t: string): Row[] => [...(tables.get(t)?.values() ?? [])],
    all: (): Row[] => [...tables.values()].flatMap((m) => [...m.values()]),
    client() {
      let session: { user: { id: string; email: string } } | null = null;
      const listeners = new Set<(e: string, s: typeof session) => void>();
      const emit = (e: string) => listeners.forEach((l) => l(e, session));
      const net = () => ({ message: "TypeError: Failed to fetch" });

      const from = (name: string) => {
        const table = tables.get(name) ?? tables.set(name, new Map()).get(name)!;
        let upserts: any[] | null = null;
        let after = "", keys: string[] | null = null, limit = 1000;
        const run = async () => {
          server.calls++;
          if (server.offline) return { data: null, error: net() };
          const uid = session?.user.id;
          if (!uid) return { data: null, error: { message: "permission denied", code: "42501" } };
          if (upserts) {
            const bad = upserts.some((r) => r.user_id !== uid || (name === "habit_prefs" && SECRET.includes(r.key)));
            if (bad) return { data: null, error: { message: "violates policy or check", code: "23514" } };
            const accepted: { key: string }[] = [];
            for (const r of upserts) {
              const id = `${r.user_id}|${r.key}`;
              const old = table.get(id);
              if (old && Date.parse(r.updated_at) < Date.parse(old.updated_at)) continue; // trigger
              const stamp = new Date(Date.UTC(2030, 0, 1) + ++tick * 1000).toISOString();
              table.set(id, { ...JSON.parse(JSON.stringify(r)), server_updated_at: stamp });
              accepted.push({ key: r.key });
            }
            return { data: accepted, error: null };
          }
          const data = [...table.values()]
            .filter((r) => r.user_id === uid && r.server_updated_at > after && (!keys || keys.includes(r.key)))
            .sort((a, b) => a.server_updated_at.localeCompare(b.server_updated_at))
            .slice(0, limit);
          return { data: JSON.parse(JSON.stringify(data)), error: null };
        };
        const q: any = {
          upsert: (rows: any[]) => ((upserts = rows), q),
          select: () => q,
          gt: (_c: string, v: string) => ((after = v), q),
          in: (_c: string, v: string[]) => ((keys = v), q),
          order: () => q,
          limit: (n: number) => ((limit = n), q),
          then: (ok: any, no: any) => run().then(ok, no),
        };
        return q;
      };

      return {
        from,
        auth: {
          getSession: async () => ({ data: { session }, error: null }),
          onAuthStateChange: (cb: any) => {
            listeners.add(cb);
            return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
          },
          signUp: async ({ email, password }: any) => {
            if (users.has(email)) return { data: { session: null }, error: { message: "User already registered" } };
            const id = `uid-${users.size + 1}`;
            users.set(email, { id, password });
            session = { user: { id, email } };
            emit("SIGNED_IN");
            return { data: { session }, error: null };
          },
          signInWithPassword: async ({ email, password }: any) => {
            const u = users.get(email);
            if (server.offline) return { data: { session: null }, error: net() };
            if (!u || u.password !== password) return { data: { session: null }, error: { message: "Invalid login credentials" } };
            session = { user: { id: u.id, email } };
            emit("SIGNED_IN");
            return { data: { session }, error: null };
          },
          signOut: async () => {
            session = null;
            emit("SIGNED_OUT");
            return { error: null };
          },
        },
      };
    },
  };
  return server;
}
