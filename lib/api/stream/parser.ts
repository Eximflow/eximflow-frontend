/**
 * Server-sent events parser (WHATWG "event stream interpretation"). We read `GET /stream` with fetch instead of
 * EventSource because the API needs `Authorization: Bearer` and the workspace header (via `tenantHeaders()`, currently off), which EventSource can't send.
 */

export interface SseFrame {
  id: string | null;
  event: string;
  data: string;
}

export interface SseParser {
  /** Feed a chunk of text; returns the complete frames it finished. */
  push(chunk: string): SseFrame[];
  /** The last `retry:` value the server sent (ms), if any. */
  retry(): number | null;
  /** The last event id seen (persists across frames, per spec). */
  lastId(): string | null;
}

export function createSseParser(): SseParser {
  let buffer = "";
  let data: string[] = [];
  let event = "";
  let id: string | null = null;
  let lastId: string | null = null;
  let retry: number | null = null;

  function line(raw: string, out: SseFrame[]) {
    if (raw === "") {
      if (data.length) {
        if (id !== null) lastId = id;
        out.push({ id: lastId, event: event || "message", data: data.join("\n") });
      }
      data = [];
      event = "";
      id = null;
      return;
    }
    if (raw.startsWith(":")) return; // comment / heartbeat
    const colon = raw.indexOf(":");
    const field = colon === -1 ? raw : raw.slice(0, colon);
    let value = colon === -1 ? "" : raw.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    switch (field) {
      case "data":
        data.push(value);
        break;
      case "event":
        event = value;
        break;
      case "id":
        if (!value.includes("\0")) {
          id = value;
          lastId = value;
        }
        break;
      case "retry":
        if (/^\d+$/.test(value)) retry = Number(value);
        break;
    }
  }

  return {
    push(chunk) {
      buffer += chunk;
      const out: SseFrame[] = [];
      let nl: number;
      while ((nl = buffer.search(/\r\n|\r|\n/)) !== -1) {
        const raw = buffer.slice(0, nl);
        const sepLen = buffer.startsWith("\r\n", nl) ? 2 : 1;
        buffer = buffer.slice(nl + sepLen);
        line(raw, out);
      }
      return out;
    },
    retry: () => retry,
    lastId: () => lastId,
  };
}
