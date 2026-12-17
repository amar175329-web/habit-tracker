import { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { App as CapApp } from "@capacitor/app";
import { LocalNotifications } from "@capacitor/local-notifications";
import { ThemeProvider } from "./lib/theme";
import { queryClient as qc } from "./lib/queryClient";
import { initDatabase, purgeLegacyStorage, db, type MoodLog } from "./lib/db";
import { checkAndRestoreAutoBackup } from "./lib/autoBackup";
import { quietly } from "./lib/syncMeta";
import { initCloudSync } from "./lib/cloudSync";
import { BottomNav as BottomNavPrimitive } from "./components/primitives/BottomNav";
import { ErrorBoundary } from "./components/ErrorBoundary";

// Pages
import Today from "./pages/Today";
import Calendar from "./pages/Calendar";
import DayDetail from "./pages/DayDetail";
import Insights from "./pages/Insights";
import Timeline from "./pages/Timeline";
import Mind from "./pages/Mind";
import ReflectionsListPage from "./pages/ReflectionsList";
import ReflectionReader from "./pages/ReflectionReader";
import WriteToday from "./pages/WriteToday";
import SleepPage from "./pages/SleepPage";
import Settings from "./pages/Settings";
import NewHabit from "./pages/NewHabit";
import IconPicker from "./pages/IconPicker";
import DataBackup from "./pages/DataBackup";
import ExportPage from "./pages/Export";
import MoodSleepHistory from "./pages/MoodSleepHistory";
import InstallGuide from "./pages/InstallGuide";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname]);
  return null;
}

function AppNavigation() {
  const location = useLocation();
  const navigate = useNavigate();

  // Hidden on subpages like write-today, sleep, settings, design-check, etc.
  const hiddenPaths = [
    "/write-today",
    "/sleep",
    "/settings",
    "/new-habit",
    "/icon-picker",
    "/data-backup",
    "/export",
    "/mood-sleep-history",
    "/install",
  ];

  const shouldHide = hiddenPaths.some((p) => location.pathname.startsWith(p)) || location.pathname.startsWith("/reflection/");

  if (shouldHide) return null;

  // Active tab derivation
  let currentTab = "today";
  if (location.pathname === "/calendar") currentTab = "cal";
  else if (location.pathname === "/insights") currentTab = "insights";
  else if (location.pathname === "/mind" || location.pathname === "/reflections") currentTab = "mind";
  else if (location.pathname === "/" || location.pathname.startsWith("/day/")) currentTab = "today";

  const handleTabChange = (tabId: string) => {
    if (tabId === "today") navigate("/");
    else if (tabId === "cal") navigate("/calendar");
    else if (tabId === "insights") navigate("/insights");
    else if (tabId === "mind") navigate("/mind");
  };

  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 40,
        pointerEvents: "none",
        display: "flex",
        justifyContent: "center",
        paddingTop: "14px",
        background: "linear-gradient(to top, var(--bg) 70%, transparent 100%)",
      }}
    >
      <div style={{ width: "100%", maxWidth: "430px", padding: "0 14px 10px", pointerEvents: "auto", boxSizing: "border-box" }}>
        <BottomNavPrimitive activeTab={currentTab} onChangeTab={handleTabChange} fixed={false} />
      </div>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    // Purge stale legacy storage keys (preserving saved theme) and initialize Dexie store on startup
    purgeLegacyStorage();
    // Clean up any legacy unconfirmed auto-seeded default mood logs
    // quietly: ye safai is device ki hai, cloud par delete nahi banta
    // cloud se jude device par nahi: warna ye device baaki devices se alag ho jata
    quietly(db, ["mood_logs"], async () => {
      if (await db.sync_meta.get("_state|link")) return;
      await db.mood_logs.filter((m: MoodLog) => !m.changeCount || m.changeCount === 0).delete();
    }).catch(() => {});
    initDatabase()
      .then(() => {
        return checkAndRestoreAutoBackup().catch(() => {});
      })
      .then(() => initCloudSync())
      .catch(() => {});

    // Notify native Android splash overlay that React has mounted and painted
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          try {
            if ((window as any).notifyAppReady) {
              (window as any).notifyAppReady();
            } else if ((window as any).AndroidTheme?.onAppReady) {
              (window as any).AndroidTheme.onAppReady();
            }
          } catch (e) {}
        });
      });
    }

    // Tap notification opens Today
    try {
      LocalNotifications.addListener("localNotificationActionPerformed", () => {
        if (window.location.pathname !== "/") {
          window.location.href = "/";
        }
      });
    } catch {}

    // Hardware back-button listener for Android: closes sheets first, then goes back, then exits
    try {
      const handler = CapApp.addListener("backButton", ({ canGoBack }) => {
        // 1. Check if any sheet or modal is open
        const hasOpenSheet = document.querySelector('[data-sheet-open="true"], [data-modal-open="true"], .sheet-open');
        if (hasOpenSheet) {
          window.dispatchEvent(new CustomEvent("dailyos_back_pressed"));
          return;
        }

        // 2. Otherwise navigate back if possible and not at root
        if (canGoBack && window.location.pathname !== "/") {
          window.history.back();
        } else {
          // 3. Exit application
          CapApp.exitApp();
        }
      });
      return () => {
        handler.then((h) => h.remove());
      };
    } catch {
      // Ignored if not on native device
    }
  }, []);

  return (
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <BrowserRouter>
          <ScrollToTop />
          <ErrorBoundary fallbackTitle="Application Error">
            <AppNavigation />
            <Routes>
              {/* Core bottom-tab screens */}
              <Route path="/" element={<Today />} />
              <Route path="/day/:date" element={<Today />} />
              <Route path="/calendar" element={<Calendar />} />
              <Route path="/day-detail/:date" element={<DayDetail />} />
              <Route path="/insights" element={<Insights />} />
              <Route path="/mind" element={<Mind />} />

              {/* Subpages & Flow screens */}
              <Route path="/timeline" element={<Timeline />} />
              <Route path="/reflections" element={<ReflectionsListPage />} />
              <Route path="/reflection/:date" element={<ReflectionReader />} />
              <Route path="/write-today" element={<WriteToday />} />
              <Route path="/sleep" element={<SleepPage />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/new-habit" element={<NewHabit />} />
              <Route path="/icon-picker" element={<IconPicker />} />
              <Route path="/data-backup" element={<DataBackup />} />
              <Route path="/export" element={<ExportPage />} />
              <Route path="/mood-sleep-history" element={<MoodSleepHistory />} />
              <Route path="/install" element={<InstallGuide />} />

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
