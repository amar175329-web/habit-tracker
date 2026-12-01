import "fake-indexeddb/auto";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { streakDays, calculateHabitBestStreak } from "./habitRules";
import { HabitTile } from "../components/signature/HabitTile";
import { db, saveHabit, deleteHabit, deduplicateHabits, clearAllData } from "./db";
import { purgeLegacyStorage } from "./storage";

describe("Core logic invariants & regression guards", () => {
  beforeEach(async () => {
    await clearAllData();
  });

  it("INVARIANT 1: untouched habit (0 logs) NEVER gets a phantom streak on any day of the week or goalDays", () => {
    const emptyLogs = new Map<string, number>();
    // Mon 2026-11-30 through Sun 2026-12-06
    const weekDates = [
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ];

    for (const d of weekDates) {
      for (let goalDays = 1; goalDays <= 7; goalDays++) {
        expect(
          streakDays(emptyLogs, goalDays, d, "2026-11-30"),
          `streakDays should be 0 on ${d} with goalDays=${goalDays}`
        ).toBe(0);
        expect(
          calculateHabitBestStreak(emptyLogs, goalDays, d, "2026-11-30"),
          `bestStreak should be 0 on ${d} with goalDays=${goalDays}`
        ).toBe(0);
      }
    }
  });

  it("INVARIANT 2: tapping 3-dot menu on HabitTile opens menu and NEVER toggles habit completion", () => {
    const onToggle = vi.fn();
    const onMenuClick = vi.fn();

    const { getByLabelText, getByText } = render(
      <HabitTile
        name="Workout"
        state={0}
        streak={0}
        goalDays={5}
        onToggle={onToggle}
        onMenuClick={onMenuClick}
      />
    );

    const menuBtn = getByLabelText("Options for Workout");
    fireEvent.pointerDown(menuBtn);
    fireEvent.click(menuBtn);

    expect(onMenuClick).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledTimes(0);

    // Tapping the tile body itself DOES toggle and does NOT open menu
    fireEvent.click(getByText("Workout"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onMenuClick).toHaveBeenCalledTimes(1);
  });

  it("INVARIANT 3: deleting/archiving a habit and creating a new one with the same name is NEVER wiped by deduplicateHabits()", async () => {
    await saveHabit({
      id: "old-workout",
      name: "Workout",
      icon: "dumbbell",
      goalDays: 5,
      sort: 1,
      isActive: true,
      createdAt: "2026-11-28T08:00:00.000Z",
    });

    // Soft-delete / archive the old habit
    await deleteHabit("old-workout", false);

    // User starts fresh and creates a new "Workout" habit
    await saveHabit({
      id: "new-workout",
      name: "Workout",
      icon: "dumbbell",
      goalDays: 5,
      sort: 1,
      isActive: true,
      createdAt: "2026-12-01T08:00:00.000Z",
    });

    // Startup deduplication runs
    await deduplicateHabits();

    const active = await db.habits.filter((h) => h.isActive).toArray();
    expect(active.map((h) => h.id)).toContain("new-workout");
    expect(active.length).toBe(1);
  });

  it("INVARIANT 4: purgeLegacyStorage(false) never wipes active habit cache keys", () => {
    localStorage.setItem("dailyos_habits_cache_v1", JSON.stringify([{ id: "h1", name: "Read" }]));
    localStorage.setItem("dailyos_deleted_habits_v1", JSON.stringify(["old"]));
    localStorage.setItem("dailyos_legacy_junk", "stale");

    purgeLegacyStorage(false);

    expect(localStorage.getItem("dailyos_habits_cache_v1")).toContain("Read");
    expect(localStorage.getItem("dailyos_deleted_habits_v1")).toContain("old");
    expect(localStorage.getItem("dailyos_legacy_junk")).toBeNull();
  });

  it("INVARIANT 5: Android 4x2 widget XML uses only @RemoteView-safe tags and zero setBackgroundColor calls", () => {
    const xmlPath = path.resolve(process.cwd(), "android/app/src/main/res/layout/widget_4x2.xml");
    const javaPath = path.resolve(
      process.cwd(),
      "android/app/src/main/java/app/dailyos/habits/HabitWidget4x2Provider.java"
    );

    const xml = fs.readFileSync(xmlPath, "utf8");
    const java = fs.readFileSync(javaPath, "utf8");

    // Extract all opening XML tag names
    const tags = Array.from(xml.matchAll(/<([A-Za-z0-9_.]+)/g)).map((m) => m[1]);
    const allowedRemoteViews = new Set(["LinearLayout", "RelativeLayout", "FrameLayout", "TextView"]);
    for (const tag of tags) {
      expect(allowedRemoteViews.has(tag), `Disallowed RemoteView tag <${tag}> in widget_4x2.xml`).toBe(true);
    }

    // No disallowed View tag or fractional sp / weight or setBackgroundColor
    expect(xml).not.toMatch(/<View\b/);
    expect(xml).not.toMatch(/android:textSize="[0-9]+\.[0-9]+sp"/);
    expect(xml).not.toMatch(/android:layout_weight="0\.[0-9]+"/);
    expect(java).not.toContain("setBackgroundColor");
    expect(java).toContain("catch (Throwable");
  });
});
