import { useState, useSyncExternalStore } from "react";
import { getCloudState, subscribeCloud, signIn, signOut, syncNow } from "../lib/cloudSync";

const card: React.CSSProperties = {
  background: "var(--card)", border: "1px solid var(--ln)", borderRadius: "26px",
  padding: "18px", marginTop: "12px", boxSizing: "border-box",
};
const muted: React.CSSProperties = { fontSize: "13px", lineHeight: 1.5, color: "var(--mu)", marginTop: "6px" };
const input: React.CSSProperties = {
  width: "100%", height: "48px", borderRadius: "16px", background: "var(--bg)", border: "1px solid var(--ln)",
  padding: "0 14px", fontSize: "14px", fontWeight: 600, color: "var(--tx)", fontFamily: "inherit",
  boxSizing: "border-box", marginTop: "10px", userSelect: "text", WebkitUserSelect: "text",
};
const button = (primary: boolean): React.CSSProperties => ({
  flex: 1, minWidth: 0, height: "48px", borderRadius: "24px", border: "none", cursor: "pointer",
  background: primary ? "var(--pr)" : "var(--tint)", color: primary ? "var(--on)" : "var(--prt)",
  fontFamily: "inherit", fontWeight: 800, fontSize: "14px",
});
const errorBox: React.CSSProperties = {
  marginTop: "10px", padding: "10px 14px", borderRadius: "14px", fontSize: "13px", fontWeight: 600,
  lineHeight: 1.4, background: "#FEE4E2", color: "#B42318", border: "1px solid #FDA29B", overflowWrap: "anywhere",
};

export function CloudSyncCard() {
  const sync = useSyncExternalStore(subscribeCloud, getCloudState);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const auth = async (create: boolean) => {
    if (!email.trim() || password.length < 6) {
      setMessage("Enter your email and a password of at least 6 characters.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const error = await signIn(email, password, create);
      setMessage(error);
      if (!error) setPassword("");
    } catch (e: any) {
      setMessage(e?.message || "Login failed");
    } finally {
      setBusy(false);
    }
  };

  const signedIn = sync.email !== null;
  const shown = signedIn ? sync.error : message;

  return (
    <section style={card} data-testid="cloud-sync-card">
      <div style={{ fontSize: "11px", letterSpacing: ".14em", fontWeight: 700, color: "var(--mu)" }}>CLOUD SYNC</div>

      {!sync.configured ? (
        <div style={muted}>Cloud sync is not set up in this build. Your data stays on this device.</div>
      ) : !signedIn ? (
        <form onSubmit={(e) => { e.preventDefault(); auth(false); }}>
          <div style={muted}>
            Log in to keep web and phone in step. Logging in merges the data on this device with your account; nothing is deleted.
          </div>
          <input type="email" autoComplete="email" aria-label="Email" placeholder="Email" value={email}
            onChange={(e) => setEmail(e.target.value)} style={input} />
          <input type="password" autoComplete="current-password" aria-label="Password" placeholder="Password" value={password}
            onChange={(e) => setPassword(e.target.value)} style={input} />
          <div style={{ display: "flex", gap: "10px", marginTop: "12px" }}>
            <button type="submit" disabled={busy} style={button(true)}>{busy ? "Please wait..." : "Log in"}</button>
            <button type="button" disabled={busy} onClick={() => auth(true)} style={button(false)}>Create account</button>
          </div>
        </form>
      ) : (
        <>
          <div style={{ ...muted, color: "var(--tx)", fontWeight: 700, overflowWrap: "anywhere" }}>{sync.email}</div>
          <div style={muted} data-testid="last-synced">
            Last synced: {sync.lastSynced ? new Date(sync.lastSynced).toLocaleString(undefined, {
              month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
            }) : "Never"}
            {sync.pending > 0 && ` · ${sync.pending} changes waiting`}
          </div>
          <div style={{ display: "flex", gap: "10px", marginTop: "12px" }}>
            <button type="button" disabled={sync.status === "syncing"} onClick={() => syncNow()} style={button(true)}>
              {sync.status === "syncing" ? "Syncing..." : "Sync now"}
            </button>
            <button type="button" onClick={() => signOut()} style={button(false)}>Log out</button>
          </div>
        </>
      )}

      {shown && <div role="alert" style={errorBox}>{shown}</div>}
    </section>
  );
}
