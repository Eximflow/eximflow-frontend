"use client";

/**
 * Is the AI layer on? GET /ai/features → `enabled` (F0 core's useAiEnabled). While it loads the AI group stays
 * hidden rather than flashing in.
 *
 * Demo: `?ai=off` / `?ai=on` flips the mock workspace switch (cookie `ef_mock_ai`, read by core's mock) for AI-off
 * walkthroughs and tests. `?workspace=suspended` / `?workspace=pending` / `?workspace=active` shows or clears ST-04.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { getApiMode } from "@/lib/api/core";
import { setMockWorkspaceAi, useAiEnabled as useCoreAiEnabled } from "@/lib/api/me";
import { demoHold } from "./session";

export function useAiEnabled(): boolean {
  return useCoreAiEnabled().enabled;
}

export function useAiQueryParam(): void {
  const client = useQueryClient();
  useEffect(() => {
    if (getApiMode() !== "mock") return;
    const params = new URLSearchParams(window.location.search);
    const hold = params.get("workspace");
    if (hold === "suspended") demoHold.set("billing");
    if (hold === "pending") demoHold.set("pending_approval");
    if (hold === "active") demoHold.set(null);
    const v = params.get("ai");
    if (v !== "off" && v !== "on") return;
    setMockWorkspaceAi(v === "on");
    document.cookie = `ef_mock_ai=${v}; path=/; max-age=31536000; SameSite=Lax`;
    void client.invalidateQueries({ queryKey: ["ai"] });
  }, [client]);
}
