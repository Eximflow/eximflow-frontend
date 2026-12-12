"use client";

/**
 * Profile extras for SH-07: PUT /me/signature and GET/PUT /me/notification-preferences. Name, phone, language and
 * time zone go through F0 core's useMe / useUpdateMe / usePreferences (lib/api/me).
 * http: typed operations. mock: in-memory state, so edits stick for the session.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callOp, callOpWithMeta, etagFor, getApiMode, mockResponse, type Schema } from "@/lib/api/core";

export type NotificationPreferences = Schema<"NotificationPreferencesRead">;
export type NotificationKind = Schema<"NotificationKind">;

/** Signature preview for this session (mock shows the uploaded image; http only knows `has_signature`). */
let signaturePreview: string | null = null;

// ---------- mock state ----------

let mockPrefs: NotificationPreferences | null = null;

const KIND_LABEL: Record<NotificationKind, string> = {
  task_assigned: "Tasks assigned to me",
  task_reminder: "Task reminders",
  mention: "Mentions",
  approval_waiting: "Approvals waiting for me",
  cutoff_near: "Cut-offs and deadlines",
  payment_overdue: "Overdue payments",
  shipment_alert: "Shipment alerts",
  export_ready: "Exports ready to download",
  ai_allowance: "AI allowances",
  expiry_reminder: "KYC files and registrations expiring",
  integration_failed: "Integrations that stopped working",
  access_request: "Requests for access",
  lead_received: "New leads",
  automation_demoted: "Automations set back to always ask",
  autonomy_digest: "Summary of what ran on its own",
  enquiry_assigned: "Enquiries assigned to me",
  alert_assigned: "Alerts assigned to me",
  report_schedule_problem: "Report schedules that failed or were paused",
};

function seedPrefs(): NotificationPreferences {
  const kinds = Object.keys(KIND_LABEL) as NotificationKind[];
  return {
    version: 1,
    daily_digest: true,
    digest_hour: 8,
    email_available: true,
    push_available: true,
    kinds: kinds.map((kind) => ({ kind, label: KIND_LABEL[kind], in_app: true, push: false, email: ["approval_waiting", "cutoff_near", "payment_overdue", "mention"].includes(kind) })),
  };
}

export function resetProfileMock(): void {
  mockPrefs = null;
  signaturePreview = null;
}

const isMock = () => getApiMode() === "mock";

// ---------- hooks ----------

export const profileKeys = { prefs: ["me", "notification-preferences"] as const, signature: ["me", "signature-preview"] as const };

/** The uploaded signature as an image URL (this session), if any. */
export function useSignaturePreview() {
  return useQuery({ queryKey: profileKeys.signature, queryFn: () => signaturePreview, staleTime: Infinity });
}

export function useUploadSignature() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<string | null> => {
      if (isMock()) {
        const url = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(r.error);
          r.readAsDataURL(file);
        });
        signaturePreview = url;
        await mockResponse(null);
        return url;
      }
      const form = new FormData();
      form.append("file", file);
      await callOp("put_my_signature", { form });
      signaturePreview = URL.createObjectURL(file);
      return signaturePreview;
    },
    onSuccess: (url) => {
      client.setQueryData(profileKeys.signature, url);
      client.invalidateQueries({ queryKey: ["me", "me"] });
    },
  });
}

export function useNotificationPreferences() {
  return useQuery({
    queryKey: profileKeys.prefs,
    queryFn: async (): Promise<NotificationPreferences> => {
      if (isMock()) return mockResponse((mockPrefs ??= seedPrefs()));
      return callOp("get_notification_preferences");
    },
  });
}

export function useSaveNotificationPreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (next: NotificationPreferences): Promise<NotificationPreferences> => {
      const channels = Object.fromEntries(next.kinds.map((k) => [k.kind, { in_app: k.in_app, email: k.email, ...(next.push_available ? { push: k.push } : {}) }]));
      if (isMock()) {
        mockPrefs = { ...next, version: next.version + 1 };
        return mockResponse(mockPrefs);
      }
      const res = await callOpWithMeta("put_notification_preferences", {
        body: { channels, daily_digest: next.daily_digest, digest_hour: next.digest_hour },
        ifMatch: etagFor(next.version),
      });
      return res.data;
    },
    onSuccess: (p) => client.setQueryData(profileKeys.prefs, p),
  });
}
