import { request } from "../core/http";

export async function downloadExport(job: {id: string; download_url?: string | null; file_name?: string | null}) {
  if (!job.download_url) throw new Error("Export unavailable");
  const path = "/exports/" + encodeURIComponent(job.id) + "/download";
  const a = document.createElement("a");
  if (job.download_url === path) {
    const data = await request<Blob>(path, { binary: true });
    a.href = URL.createObjectURL(data);
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } else if (job.download_url.startsWith("blob:") || job.download_url.startsWith("data:") || job.download_url.startsWith("/mock-downloads/")) {
    a.href = job.download_url;
  } else {
    throw new Error("Refresh the export before downloading");
  }
  a.download = job.file_name ?? "export";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
