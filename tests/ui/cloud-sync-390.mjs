// 390px UI check, nakli Supabase API. Chalao:
//   VITE_SUPABASE_URL=https://fake-project.supabase.test VITE_SUPABASE_ANON_KEY=fake-anon-nakli npx vite build --outDir <dir>
//   npx vite preview --outDir <dir> --port <p>   phir:  node tests/ui/cloud-sync-390.mjs http://127.0.0.1:<p> <shots-dir>
import { chromium } from "playwright";

const base = process.argv[2], shots = process.argv[3];
const tables = {};
const pushed = [];
let down = false, stamp = 0, pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? "PASS" : "FAIL", m); };
const user = { id: "00000000-0000-0000-0000-00000000000a", email: "a@example.test", aud: "authenticated", role: "authenticated" };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 3600;
const token = `${b64({ alg: "HS256" })}.${b64({ sub: user.id, exp })}.x`;
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
await ctx.route("https://fake-project.supabase.test/**", async (route) => {
  const req = route.request(), url = new URL(req.url());
  const send = (status, body) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
  if (down) return send(500, { message: "nakli server down" });
  if (url.pathname.startsWith("/auth/v1/token")) {
    if (req.postDataJSON().password !== "nakli-pass") return send(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
    return send(200, { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "nakli", user });
  }
  if (url.pathname.startsWith("/auth/v1/logout")) return route.fulfill({ status: 204, headers: cors });
  const name = url.pathname.split("/").pop();
  const t = (tables[name] ??= new Map());
  if (req.method() === "POST") {
    const rows = req.postDataJSON();
    rows.forEach((r) => { pushed.push(r); t.set(r.key, { ...r, server_updated_at: new Date(Date.UTC(2030, 0, 1) + ++stamp * 1000).toISOString() }); });
    return send(201, rows.map((r) => ({ key: r.key })));
  }
  const after = (url.searchParams.get("server_updated_at") || "gt.").slice(3);
  return send(200, [...t.values()].filter((r) => r.server_updated_at > after));
});

const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${base}/data-backup`);
await page.evaluate(() => localStorage.setItem("dailyos_custom_emotions_v1", '[{"name":"Masti2"}]'));
await page.reload();
const card = page.getByTestId("cloud-sync-card");
await card.getByLabel("Email").waitFor();
ok(pushed.length === 0, "login ke bina kuch push nahi");
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= 390 &&
  [...document.querySelectorAll('[data-testid="cloud-sync-card"] *')].every((e) => e.getBoundingClientRect().right <= 390));
ok(await fits(), "logged out: 390px me fit");
await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${shots}/1-logged-out.png` });

await card.getByLabel("Email").fill("a@example.test");
await card.getByLabel("Password").fill("galat-pass");
await card.getByRole("button", { name: "Log in" }).click();
await card.getByRole("alert").waitFor();
ok(/Invalid login/.test(await card.getByRole("alert").innerText()), "galat password ka error dikhta hai");

await page.getByRole("button", { name: "Load Starter Habits" }).or(page.getByText("Load Starter Habits", { exact: false })).first().click();
await card.getByLabel("Password").fill("nakli-pass");
await card.getByRole("button", { name: "Log in" }).click();
await card.getByTestId("last-synced").filter({ hasNotText: "Never" }).waitFor({ timeout: 15000 });
ok((tables.habit_habits?.size ?? 0) > 0, "habits cloud me gaye");
ok(tables.habit_prefs?.has("dailyos_custom_emotions_v1"), "custom emotions reload ke baad bache aur sync hue");
ok(await fits(), "logged in: 390px me fit");
await card.screenshot({ path: `${shots}/2-synced.png` });

down = true;
await card.getByRole("button", { name: "Sync now" }).click();
await card.getByRole("alert").waitFor({ timeout: 15000 });
ok(/nakli server down/.test(await card.getByRole("alert").innerText()), "server fail par saaf error, success nahi");
ok(await fits(), "error: 390px me fit");
await card.screenshot({ path: `${shots}/3-error.png` });
ok(!JSON.stringify(pushed).includes("turso"), "turso kuch nahi gaya");
// theme.tsx ka purana error (web par native plugin nahi), main me bhi hai
const known = errors.filter((e) => e.includes('"AppTheme" plugin is not implemented'));
if (known.length) console.log("KNOWN (pehle se)", known.length, "AppTheme page errors");
ok(errors.length === known.length, "koi naya page error nahi " + errors.filter((e) => !known.includes(e)).join("; "));
await browser.close();
console.log(`UI checks: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
