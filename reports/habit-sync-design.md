# Web aur phone data sync: design note (sirf design, code nahi)

## Aaj ki halat
- Web aur phone, dono ka data apne-apne IndexedDB (`habittracker_db`) me hai. Aapas me kuch nahi jata. Abhi ek se doosre me le jane ka tarika: Data & Backup se Export, fir Import.
- "Sync now" (`src/pages/DataBackup.tsx`, `handleSyncNow`) kuch upload **nahi** karta: `outbox` saaf karke "Sync Successful" dikhata hai.
- `outbox` adhoora hai (har write usme nahi jata), isliye sync us par mat banao.
- `Habit` me `updatedAt` nahi hai, aur delete ka record sirf localStorage ki deleted-ids me hai.

## Sujhav: owner-only do-tarfa sync (Supabase)
App khulte waqt aur har badlav ke kuch second baad: pehle pull, fir merge, fir push.

Ek table kaafi hai:
`habit_sync_rows (user_id, kind, key, data jsonb, client_updated_at, deleted bool, server_updated_at)`, PK `(user_id, kind, key)`.
`kind` = habit | habit_log | sleep | mood | reflection. `server_updated_at` database trigger se bhare; pull "is time ke baad wale" rows ka.

### Takrav ke niyam
- Har row me jiska `client_updated_at` naya, wo jeete. Server purane update ko reject kare (trigger), sirf client par bharosa nahi.
- Delete = `deleted=true` wali row (tombstone), row mitani nahi, warna doosra device use wapas le aayega.
- Pehli baar jodne par dono taraf ka data merge ho; kisi taraf ko overwrite mat karo. Pehle dono par Export lo.
- Same naam ke do habits alag id se bane hon to dono dikhenge; haath se ek hatana padega.
- `Clear all data` sirf is device ka. Cloud mitane ka alag button, confirm ke saath.

### App me pehle chahiye
- `Habit.updatedAt` (Dexie version bump).
- Tombstone IndexedDB me, localStorage me nahi.
- Har write ek hi jagah se `dirty` mark ho.

## Suraksha
- RLS on; policy: `auth.uid() = user_id` aur sirf owner ka account. Signup band. Login email OTP code se (APK me deep link nahi chahiye).
- App me sirf anon key. service_role key app, repo ya browser me kabhi nahi.
- Koi bhi server endpoint bina login ke data padhe ya badle nahi.
- Sleep, mood, reflections private hain: default sync **band**, har ek ka alag opt-in. `settings` table kabhi sync nahi.

## Kaam
| Kaam | Kahan |
|---|---|
| SQL (sirf `reports/*.proposal.sql`), RLS, RLS test | Supabase |
| Dexie badlav, merge logic + tests | `src/lib/` |
| Login screen, "last synced" | `src/` |
| Naya APK build aur phone update | owner |

Anuman: code + tests agent ke liye 2-3 ghante; Supabase setup aur phone test owner ke haath.

## Risk
- Device ki ghadi galat ho to "naya jeete" galat faisla kar sakta hai.
- Naya APK alag signing key se bana to purana uninstall karna padega: pehle Export.
- `VITE_` env public hote hain: sirf URL aur anon key.

## Owner tay kare
1. Kaunsa Supabase project?
2. Sirf habits, ya sleep/mood/reflections bhi?

## Baad me (optional)
Jarvis usi table ko sirf-padhne wale raste se padh sakta hai (service_role se bachna).
