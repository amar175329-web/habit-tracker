import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "fake-indexeddb/auto";
import Today from "./Today";
import { db, initDatabase } from "../lib/db";
import { ThemeProvider } from "../lib/theme";

function renderToday(initialPath = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/" element={<Today />} />
            <Route path="/day/:date" element={<Today />} />
            <Route path="/new-habit" element={<div>new habit screen</div>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe("Habbitrack — First Run Zero Habits", () => {
  beforeEach(async () => {
    await db.habits.clear();
    await db.habit_logs.clear();
    await db.sleep_logs.clear();
    await db.mood_logs.clear();
    await db.reflections.clear();
    await db.outbox.clear();
    await initDatabase(true); // seedZero = true
  });

  it("renders Habbitrack header and first-run empty state", async () => {
    renderToday("/");

    expect(screen.getByText("Habbitrack")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("No habits yet")).toBeInTheDocument();
      expect(screen.getByText("+ Add habit")).toBeInTheDocument();
    });
  });

  it("renders Weekly Momentum, Sleep, Mood, and Reflection cards", async () => {
    renderToday("/");

    expect(screen.getByText("WEEKLY MOMENTUM")).toBeInTheDocument();
    expect(screen.getByText("LAST NIGHT")).toBeInTheDocument();
    expect(screen.getByText("How are you feeling?")).toBeInTheDocument();
    expect(screen.getByText("Today’s reflection")).toBeInTheDocument();
  });

  it("settles after mount and '+ Add habit' opens the new habit screen", async () => {
    renderToday("/");
    await waitFor(() => expect(screen.getByText("+ Add habit")).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 200));

    // Regression: a cache-sync effect loop kept rewriting storage forever, which
    // starved react-router's transition so navigation never painted on web.
    const writes = vi.spyOn(Storage.prototype, "setItem");
    await new Promise((r) => setTimeout(r, 200));
    expect(writes.mock.calls.filter(([k]) => k === "dailyos_habits_cache_v1")).toHaveLength(0);
    writes.mockRestore();

    fireEvent.click(screen.getByText("+ Add habit"));
    await waitFor(() => expect(screen.getByText("new habit screen")).toBeInTheDocument());
  });
});

describe("Backup reminder on Android", () => {
  it("saves through the native bridge (WebView ignores anchor downloads)", async () => {
    await db.habits.put({ id: "h1", name: "Read", icon: "book", isActive: true, sort: 1, createdAt: "2026-01-01" } as any);
    for (let d = 1; d <= 7; d++) {
      const date = `2026-01-0${d}`;
      await db.habit_logs.put({ id: `h1_${date}`, habitId: "h1", date, state: 2 } as any);
    }
    const saveJsonFile = vi.fn((_name: string, _json: string) => true);
    (window as any).AndroidTheme = { saveJsonFile };
    try {
      renderToday("/");
      fireEvent.click(await screen.findByText(/save backup|back ?up now|download backup/i));
      await waitFor(() => expect(saveJsonFile).toHaveBeenCalledOnce());
      expect(saveJsonFile.mock.calls[0][0]).toMatch(/^habbitrack-backup-.*\.json$/);
    } finally {
      delete (window as any).AndroidTheme;
    }
  });
});
