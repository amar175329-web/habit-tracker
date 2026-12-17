import "fake-indexeddb/auto";
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { CloudSyncCard } from "./CloudSyncCard";
import { initCloudSync, stopCloudSync } from "../lib/cloudSync";
import { clearAllData } from "../lib/db";
import { fakeServer } from "../test/fakeSupabase";

beforeEach(async () => {
  await clearAllData();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  stopCloudSync();
});

describe("CloudSyncCard", () => {
  it("env na ho to login form nahi", () => {
    render(<CloudSyncCard />);
    expect(screen.getByText(/not set up in this build/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("signup -> last synced; offline par saaf error", async () => {
    const server = fakeServer();
    await initCloudSync(server.client() as any);
    render(<CloudSyncCard />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "nakli-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(screen.getByTestId("last-synced").textContent).not.toContain("Never"));
    server.offline = true;
    fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/fetch/));
  });
});
