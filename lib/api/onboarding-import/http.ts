import { apiUrl } from "@/lib/api/core/config";
import { apiErrorFrom, type Problem } from "@/lib/api/core/errors";
import { getLocaleContext } from "@/lib/locale-context";
import { emitUnauthenticated, getAccessToken, tenantHeaders } from "@/lib/auth/token";

/**
 * `GET /onboarding-imports/{id}/files/{file_id}/content`: the stored bytes as an attachment. A plain link can't send
 * the bearer token, so the file is fetched with the same headers as every API call and handed over as a Blob.
 */
export async function fetchOnboardingFileContent(importId: string, fileId: string, signal?: AbortSignal): Promise<Blob> {
  const headers: Record<string, string> = { Accept: "*/*", "Accept-Language": getLocaleContext().uiLocale };
  const token = await getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  Object.assign(headers, tenantHeaders());
  let res: Response;
  try {
    res = await fetch(apiUrl(`/onboarding-imports/${encodeURIComponent(importId)}/files/${encodeURIComponent(fileId)}/content`), { headers, signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw apiErrorFrom({ title: "Network error", status: 0, detail: null });
  }
  if (!res.ok) {
    let problem: Problem = { title: res.statusText || "Request failed", status: res.status };
    try {
      problem = { ...problem, ...((await res.json()) as Partial<Problem>), status: res.status };
    } catch {
      /* not JSON */
    }
    if (res.status === 401) emitUnauthenticated(problem);
    throw apiErrorFrom(problem);
  }
  return res.blob();
}
