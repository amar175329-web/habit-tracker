# Habit-Sync: web + phone sync (branch `feat/habit-sync`)

Code head: `3d0660f` (iske upar sirf ye report). Base: `969cb48`. main me merge nahi, deploy nahi, APK nahi, SQL apply nahi. SQL proposal badla nahi.

## Steps
| # | Kaam | Haal |
|---|---|---|
| 1 | Export me sab localStorage keys (custom emotions, reminders, milestones, widths, theme) | DONE |
| 2 | updatedAt + tombstone, last-writer-wins, Dexie v3 (purane backup se migration test), update se pehle copy | DONE |
| 3 | Sync engine: dirty rows push, `server_updated_at` cursor pull, merge, offline, retry/backoff | DONE (nakli Supabase) |
| 4 | Email + password login/signup, pehli baar merge (kuch delete nahi) | DONE. Alag page nahi: Data & Backup me "Cloud Sync" card |
| 5 | "Sync now" asli, "Last synced", saaf error, 390px | DONE (nakli API) |
| 6 | Cloud token export/sync me nahi | DONE |

## Gates
| Gate | Nateeja |
|---|---|
| npm ci (alag copy me, `--ignore-scripts`) | pass |
| typecheck (`tsc -b`) | pass |
| vitest | 35 files, 228/228 |
| `tests/e2e/run-e2e.sh` | 300 pass, **3 fail** (`design-handoff` HTML me text nahi; ye files aur tests is branch me badle nahi) |
| app build | pass (bada chunk warning) |
| RLS (memory wala PGlite, nakli auth) | 74/74 |
| 390px UI, nakli API (`tests/ui/cloud-sync-390.mjs`) | 10/10. 2 purane `AppTheme` page errors "known" maane |
| gitleaks (naye commits) | 0 hit |
| Playwright `e2e/dailyos.spec.ts` | NOT RUN (purane login screen wale) |
| `check`, `check:bundle`, packages/*, worker/jobs | is repo me nahi |

## Raaste me theek kiya
- `purgeLegacyStorage()` har app start par apne banaye emotions mita deta tha.
- Backup file se restore ab naya badlav gina jata hai (warna cloud use palat deta).
- Cloud se juda device startup par mood logs safai / habit auto-dedup nahi karta.

## Owner ke liye (deploy se pehle)
1. `.env.example` main nahi likh paya (`.env.*` par deny rule). Env (`.env.local` / Vercel) me ye do naam daalo: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Na hon to sync band, app pehle jaisa.
2. Deploy se pehle Jarvis ki maujooda tables ki RLS jaancho: app public hai to anon key bundle me dikhegi. Signup band rakhna behtar (to account pehle se banao).
3. SQL apply karo, phir asli project par login + do device se jaanch.
4. Data & Backup me Turso wala "Connect your own cloud" card abhi bhi hai aur kuch backup nahi karta. Hatana ho to bolo.

## Simayein (jaan lo)
- Merge poore record ka hai: ek hi din ka reflection do device par badla to naya wala rahega. Pehli merge se pehle ki copy IndexedDB `sync_meta` me `_backup|pre_merge` hai (wapas laane ka button nahi).
- LWW device ki ghadi par hai.
- Settings (localStorage) ka waqt 15 second ke andar ya app chhupne/khulne par pakda jata hai.
- Doosre device se aayi theme aur reminders agli baar app kholne / reminder reschedule par poori dikhti hain.
- Do device par alag banayi ek naam ki habits dono dikhengi (kuch auto-delete nahi).
- Cloud data mitane ka button nahi. "Clear all data" sirf is device ka + logout.
- Purani `outbox` likhai abhi code me hai (sync use nahi karta, safal sync par saaf hoti hai).

## NOT RUN
Asli Supabase, asli phone, APK build.

Memory updated: yes
