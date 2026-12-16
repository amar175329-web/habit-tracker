# Habit-Fix: final report (branch fix/web-parity)

Code head: `5597bc2` (uske baad sirf `reports/` badla hai). `main` par kuch push nahi.

## SECURITY (abhi live par khula hai)
- `/api/purge-all-data` **aur** `/api/purge-all-logs` bina login ke data mitate the. **Dono endpoint hata diye** (login/secret nahi lagaya). App se purge-all-data ki call bhi hata di.
- Fix sirf is branch par hai. **`main` merge aur deploy hone tak live server khula hai**, aur repo public hai.
- Live server ko maine kabhi call nahi kiya.
- Asar: "Clear all data" ab sirf is device ka data mitata hai, server ka nahi.

## Kiya
1. Render loop fix. Test fix ke bina FAIL (5 faaltu cache writes), fix ke saath PASS.
2. Parity: web aur APK ka source ek hi hai; loop sirf 1.5.4 me tha. APK ka "Save backup file" (Today banner) ab native bridge se save karta hai (pehle WebView anchor download par bharosa tha; phone par check nahi kiya).
3. Export/import pehle se tha; round-trip test joda. Cloud token ab backup file me nahi jata (restore ke baad token dobara daalna hoga).
4. Upar SECURITY.
5. `reports/habit-sync-design.md`: saare stores aur keys, updatedAt, tombstone, RLS, update se pehle Export.

## Gates
| Gate | Nateeja |
|---|---|
| npm ci (root) | pass |
| typecheck (`tsc -b`) | pass |
| vitest | 31 files, 200/200 pass |
| build | pass (bada chunk warning) |
| gitleaks (ea451ae..dac2739) | 0 hit |
| 390px UI, nakli API | 5 pass, 1 FAIL (neeche) |
| SQL proposal RLS (memory wala PGlite, nakli `auth`) | 74/74 pass |

390px FAIL: web par 2 page errors `"AppTheme" plugin is not implemented on web` (`src/lib/theme.tsx`). `main` me bhi ye code hai; test ke baaki flow par asar nahi dikha. Fix nahi kiya.

## X NOT RUN
- APK build aur phone test: is machine par Android SDK nahi. Phone me 1.5.3 hi hai.
- Purane Playwright e2e (`e2e/dailyos.spec.ts`): wo login screen maangte hain jo App ke routes me nahi.
- `check --base`, `test:all`, `check:bundle`, packages/db, packages/memory, worker/jobs: is repo me hain hi nahi.
- gitleaks poori history par nahi chalaya.
- SQL asli Supabase par nahi chala; Jarvis ki maujooda tables ki RLS policies audit nahi ki.

## Adhoora / dhyan dene layak
- Sync: owner ne Jarvis ka Supabase project chuna. Sirf design + `reports/habit-sync.proposal.sql` bana; **apply nahi hua**, sync code nahi.
- "Sync now" kuch upload kiye bina "Sync Successful" dikhata hai aur outbox saaf karta hai. Fix nahi kiya.
- Export me custom emotions aur reminder settings jaisi localStorage keys nahi hain.
- Purani backup files me cloud token ho sakta hai: share mat karo.
- `package.json` 1.5.3 par hai, `build.gradle` 1.5.4 par.

Memory updated: yes
