# Web aur phone data sync: design note (sirf design, code nahi)

## Owner ke faisle
1. Habit data **Jarvis ke Supabase project** me jayega (naya project nahi, Turso nahi).
2. App ka saara data sync hoga.
3. Abhi sirf design aur SQL proposal (`reports/habit-sync.proposal.sql`, apply **nahi** hua). Sync code nahi.

App me abhi Supabase juda nahi hai; code ke waqt `VITE_SUPABASE_URL` aur `VITE_SUPABASE_ANON_KEY` (Jarvis project wale) habit app ke env me owner daalega. Values repo ya chat me nahi.

## Aaj ki halat
- Web aur phone ka data alag-alag IndexedDB me hai; aapas me kuch nahi jata (sirf Export/Import).
- "Sync now" (`DataBackup.tsx`) kuch upload **nahi** karta, par "Sync Successful" dikhata hai aur `outbox` saaf kar deta hai.

## Poori list: IndexedDB `habittracker_db`
| Store | Key | updatedAt | Export me | Sync |
|---|---|---|---|---|
| habits | id | **nahi** (sirf createdAt) | haan | haan |
| habit_logs | id (`habitId_date`) | haan | haan | haan |
| sleep_logs | date | haan | haan | haan |
| mood_logs | date | haan | haan | haan |
| reflections | date | haan | haan | haan |
| edit_passes | id | **nahi** (used_at) | haan | haan |
| streak_freezes | id (month) | haan | haan | haan |
| settings | key | **nahi** | haan (cloud token chhodkar) | neeche dekho |
| outbox | ++id | ts | nahi | nahi (andar ki queue, adhoori) |

`settings` keys: `auto_backup_enabled` (sync), `last_backup_time` (nahi, device ka), `turso_url`, `turso_token`, `turso_verified` (kabhi nahi).

## Poori list: localStorage
| Key | Kya | Sync |
|---|---|---|
| `dailyos_custom_emotions_v1` | apne banaye emotions | haan |
| `dailyos_deleted_habits_v1` | delete hue habit ids | haan, tombstone ban kar |
| `dailyos_unlocked_dates` | edit pass se khuli tareekhein | haan (edit_passes se) |
| `habbitrack_reminder_settings` | reminders | haan |
| `habbitrack_shown_milestones`, `habbitrack_last_celebration_dates` | celebration dikh chuki | haan |
| `dailyos_habit_full_widths` | tile ki chaudai | haan |
| `dailyos_theme`, `theme` | theme | haan |
| `habbitrack_active_icon_tier`, `habbitrack_last_icon_change_date` | app icon | nahi (device ka) |
| `habbitrack_reminders_prompt_state`, `habbitrack_pwa_hint_dismissed`, `has_seen_delete_tip`, `show_first_delete_tip`, `habbitrack_welcome_back_shown_<date>` | UI hints | nahi |
| `habit_draft_data`, `selected_icon`, `last_saved_habit` | form ka temporary | nahi |
| `dailyos_habits_cache_v1`, `dailyos:c:*` | cache | nahi (dobara banta hai) |
| `habbitrack_device_autobackup`, `habbitrack_autobackup_time` | local backup | nahi |
| `dailyos_cleaned_v2`, `habbitrack_initial_restore_checked_v1` | ek baar wale flag | nahi |
| `dailyos:token`, `dailyos:authed` | purana login | **kabhi nahi** |

Android SharedPreferences (widget data, theme) app data ki copy hai: sync nahi.
Niyam: nayi key ya store bane to is list me "sync / nahi" tay karo.

## Sync ka tarika
App khulte waqt aur badlav ke kuch second baad: pull, merge, push.
Alag `habit_*` tables; Jarvis ki maujooda kisi table ko nahi chhuna. Sab ka ek hi shape: `(user_id, key, data jsonb, updated_at, deleted, server_updated_at)`, PK `(user_id, key)`. `server_updated_at` trigger bharta hai; pull usi se (thoda overlap rakh kar).

| Table | Kya | `key` |
|---|---|---|
| `habit_habits` | habits | id |
| `habit_logs` | habit_logs | `habitId_date` |
| `habit_sleep_logs` | sleep_logs | date |
| `habit_mood_logs` | mood_logs | date |
| `habit_reflections` | reflections | date |
| `habit_edit_passes` | edit_passes | id |
| `habit_streak_freezes` | streak_freezes | month id |
| `habit_prefs` | `auto_backup_enabled` aur "Sync haan" wali localStorage keys | setting/key naam |

### Zaroori niyam
- **Har record me `updatedAt`.** Pehle habits, settings, edit_passes aur sync hone wali localStorage keys me jodo (Dexie version 3). Purane record: `createdAt`/`used_at`, warna migration ka time.
- **Har delete ka tombstone** (`deleted=true`, `updatedAt` ke saath), IndexedDB me. Row mitani nahi. Habit, uske logs, emotion, sab par.
- Naya `updatedAt` jeeta hai; server purane update ko reject kare. Device ki ghadi galat ho to ye galat ho sakta hai.
- Pehli baar jodne par merge; kisi taraf ko overwrite nahi.
- `Clear all data` sirf is device ka; cloud mitane ka alag button.

## Suraksha
- **Har `habit_*` table par RLS.** Sirf Supabase Auth se login wala user apni rows padh/likh sake (`user_id = auth.uid()`); anonymous sign-in bhi bahar.
- **Akeli anon key se kuch nahi khulta:** `anon` role se saare grants hata diye gaye hain.
- Project me naya signup band rakho (ye setting Jarvis par bhi lagti hai; badalne se pehle jaanch lo). Signup khula ho to anjaan user owner ka data nahi padh sakta, par apni rows likh sakta hai.
- App public hogi to Jarvis ka URL aur anon key bundle me dikhenge. Code se pehle jaancho ki Jarvis ki maujooda tables par RLS sirf "logged in hai" par bharosa to nahi karta.
- App me service_role kabhi nahi. Koi server endpoint bina login ke data na chhue.
- Sleep, mood, reflections private hain: sync honge (owner ka faisla), par logs ya kisi AI model ko kabhi nahi. Jarvis in tables ko padhe, ye is design me nahi hai.
- Public PWA (`VITE_LOCAL_ONLY`) me sync band rahe.

## Update se pehle Export backup
1. Purane app se hi, web aur phone dono par: Data & Backup, Export; file khol kar dekho ki hai.
2. Phir update. Naya APK alag signing key se bana to uninstall karna padega aur data jayega.
3. Dexie version 3 migration se pehle app khud bhi ek backup le.

**Kami:** aaj ka Export sirf IndexedDB aur deleted ids leta hai; custom emotions, reminders jaisi localStorage keys nahi. Sync se pehle Export me ye jodni hongi. Purani backup files me cloud token ho sakta hai: unhe share mat karo.

## Kaam ka kram
1. Export me baaki keys. 2. updatedAt + tombstone (tests). 3. SQL proposal apply (owner ki haan ke baad) + asli project par RLS jaanch. 4. Login + merge + "last synced". 5. APK build (owner).
