import { api } from "@/lib/api/core/typed";
import type { OnboardingApi } from "./api";

export const onboardingHttp: OnboardingApi = {
  get: () => api.get("/onboarding"),
  complete: (step) => api.post("/onboarding/steps/{step}/complete", { path: { step } }),
  skip: (step) => api.post("/onboarding/steps/{step}/skip", { path: { step } }),
  dismiss: () => api.post("/onboarding/checklist/dismiss"),
  restore: () => api.post("/onboarding/checklist/restore"),
};
