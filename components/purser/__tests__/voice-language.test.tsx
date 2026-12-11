import { Providers } from "@/components/ui/__tests__/helpers";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetAiAdminMock } from "@/lib/api/ai-admin";
import { resetMockGates } from "@/lib/api/me";
import { isNotForRoleError, purserApi, resetPurserMock } from "@/lib/api/purser";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ANSWER_LANGUAGE_STORAGE_KEY, getAnswerLanguage, resetAnswerLanguageCache, setAnswerLanguage } from "@/lib/api/purser/languages";
import { PurserNotForRole } from "@/components/ai-assist/ai-settings/purser-not-for-role";
import { opKey } from "@/lib/api/core/ops";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Composer } from "../composer";
import { usePurserChat } from "../use-purser-chat";

/* ------------------------------------------------------------- a fake SpeechRecognition (jsdom has none) */

interface Heard {
  transcript: string;
  isFinal: boolean;
}

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = true;
  started = 0;
  stopped = 0;
  aborted = 0;
  /** What a real engine may still deliver when asked to stop: a final result for the words it was hearing. */
  finalOnStop: string | null = null;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    this.started += 1;
  }
  stop() {
    this.stopped += 1;
    if (this.finalOnStop) this.say({ transcript: this.finalOnStop, isFinal: true });
    this.onend?.();
  }
  abort() {
    this.aborted += 1;
  }
  say(...heard: Heard[]) {
    const results = heard.map((h) => Object.assign([{ transcript: h.transcript }], { isFinal: h.isFinal }));
    this.onresult?.({ resultIndex: 0, results });
  }
}

const win = window as unknown as Record<string, unknown>;

function withSpeech() {
  win.SpeechRecognition = FakeRecognition;
}

beforeEach(() => {
  window.localStorage.clear();
  resetAnswerLanguageCache();
  FakeRecognition.last = null;
  delete win.SpeechRecognition;
  delete win.webkitSpeechRecognition;
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
  vi.unstubAllGlobals();
});

const box = () => screen.getByRole("textbox", { name: "Your question for Purser" }) as HTMLTextAreaElement;

function renderComposer(props: Partial<React.ComponentProps<typeof Composer>> = {}) {
  const onAsk = vi.fn(() => true);
  render(<Composer onAsk={onAsk} {...props} />, { wrapper: Providers });
  return onAsk;
}

describe("voice input", () => {
  it("ac1_speech_fills_box_without_sending", async () => {
    withSpeech();
    const onAsk = renderComposer();
    const mic = await screen.findByRole("button", { name: "Speak your question" });
    expect(mic.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(mic);
    const rec = FakeRecognition.last!;
    expect(rec.started).toBe(1);
    expect(rec.lang).toBe("en");
    expect(rec.interimResults).toBe(true);
    expect(rec.continuous).toBe(false);
    expect(screen.getByRole("button", { name: "Speak your question" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Listening");

    act(() => rec.say({ transcript: "where is EXP-04", isFinal: false }));
    expect(box().value).toBe("where is EXP-04");
    expect(box().className).toMatch(/(^| )text-ink-4/);

    act(() => rec.say({ transcript: "where is EXP-0418", isFinal: true }));
    expect(box().value).toBe("where is EXP-0418");
    expect(box().className).not.toMatch(/(^| )text-ink-4/);
    expect(onAsk).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Speak your question" }));
    expect(rec.stopped).toBe(1);
    expect(screen.getByRole("button", { name: "Speak your question" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("status").textContent).toBe("Stopped");
    expect(onAsk).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(onAsk).toHaveBeenCalledWith("where is EXP-0418"));
  });

  it("listens in the picked answer language's tag, else the UI language", async () => {
    withSpeech();
    setAnswerLanguage("hi");
    renderComposer();
    fireEvent.click(await screen.findByRole("button", { name: "Speak your question" }));
    expect(FakeRecognition.last!.lang).toBe("hi-IN");
  });

  it("Ask while listening sends the grey words too and nothing arrives afterwards", async () => {
    withSpeech();
    const onAsk = renderComposer();
    fireEvent.click(await screen.findByRole("button", { name: "Speak your question" }));
    const rec = FakeRecognition.last!;
    rec.finalOnStop = "where is EXP-0418 now";
    act(() => rec.say({ transcript: "where is EXP-0418", isFinal: false }));
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(onAsk).toHaveBeenCalledWith("where is EXP-0418"));
    expect(rec.aborted).toBe(1);
    expect(rec.stopped).toBe(0);
    // a late result from the engine is ignored: the box stays empty
    act(() => rec.say({ transcript: "late words", isFinal: true }));
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.getByRole("button", { name: "Speak your question" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("listens in the profile language when Automatic, then the UI language", async () => {
    withSpeech();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(opKey("me"), { language: "hi" });
    render(
      <QueryClientProvider client={qc}>
        <Composer onAsk={() => true} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Speak your question" }));
    expect(FakeRecognition.last!.lang).toBe("hi-IN");
  });

  it("ac2_mic_disabled_offline", async () => {
    withSpeech();
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => false });
    renderComposer();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    try {
      expect((await screen.findByRole("button", { name: "Speak your question" })).hasAttribute("disabled")).toBe(true);
    } finally {
      delete (window.navigator as unknown as Record<string, unknown>).onLine;
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("ac2_mic_hidden_or_blocked", async () => {
    // no SpeechRecognition: no mic button, typing works
    const { unmount } = render(<Composer onAsk={() => true} />, { wrapper: Providers });
    expect(screen.queryByRole("button", { name: /Speak your question/ })).toBeNull();
    fireEvent.change(box(), { target: { value: "typed" } });
    expect(box().value).toBe("typed");
    unmount();

    // webkit prefix is enough
    win.webkitSpeechRecognition = FakeRecognition;
    const second = render(<Composer onAsk={() => true} />, { wrapper: Providers });
    const mic = await screen.findByRole("button", { name: "Speak your question" });
    fireEvent.click(mic);
    act(() => FakeRecognition.last!.onerror?.({ error: "not-allowed" }));
    expect(screen.getByRole("alert").textContent).toBe("Microphone access is blocked. Allow it in your browser to speak your question.");
    fireEvent.change(box(), { target: { value: "still typing" } });
    expect(box().value).toBe("still typing");
    second.unmount();

    // disabled while streaming, offline or blocked
    withSpeech();
    const streaming = render(<Composer onAsk={() => true} streaming />, { wrapper: Providers });
    expect((await screen.findByRole("button", { name: "Speak your question" })).hasAttribute("disabled")).toBe(true);
    streaming.unmount();
    render(<Composer onAsk={() => true} disabledReason="Purser is off" />, { wrapper: Providers });
    expect((await screen.findByRole("button", { name: "Speak your question" })).hasAttribute("disabled")).toBe(true);
  });
});

/* ------------------------------------------------------------- answer language, through the http adapter */

interface Call {
  method: string;
  url: string;
  body: unknown;
}

function stubHttp(post: () => Response) {
  setApiMode("http");
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : null });
      if (method === "POST") return post();
      return new Response(JSON.stringify({ id: "c-1", title: null, status: "active", skill_id: null, message_count: 0, last_message_at: null, created_at: new Date().toISOString(), messages: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return calls;
}

const problem = (status: number, code: string, detail: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ title: "Error", status, detail, details: { code, ...extra } }), { status, headers: { "Content-Type": "application/problem+json" } });

function Harness() {
  const chat = usePurserChat("c-1");
  return (
    <>
      <Composer onAsk={(text) => chat.ask(text)} onStop={chat.stop} streaming={chat.streaming} />
      {chat.error ? (
        <p data-testid="failure">
          {(chat.error as Error).message}
        </p>
      ) : null}
      {isNotForRoleError(chat.error) ? <PurserNotForRole /> : null}
    </>
  );
}

const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST");
const language = () => screen.getByLabelText(/^Answer in/) as HTMLSelectElement;

describe("answer language", () => {
  it("ac3_answer_language_sent_and_remembered", async () => {
    const calls = stubHttp(() => problem(500, "x", "stop here"));
    render(<Harness />, { wrapper: Providers });
    // 30 backend codes plus Automatic
    expect(language().options).toHaveLength(31);
    expect(language().value).toBe("");
    expect(Array.from(language().options).map((o) => o.textContent)).toContain("Hindi");

    fireEvent.change(language(), { target: { value: "hi" } });
    expect(window.localStorage.getItem(ANSWER_LANGUAGE_STORAGE_KEY)).toBe("hi");
    fireEvent.change(box(), { target: { value: "EXP-0377 kab tak?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0].url).toMatch(/\/purser\/conversations\/c-1\/messages$/);
    expect(posts(calls)[0].body).toEqual({ content: "EXP-0377 kab tak?", answer_language: "hi" });

    // survives a reload (a fresh read of storage)
    resetAnswerLanguageCache();
    expect(getAnswerLanguage()).toBe("hi");

    // Automatic sends no answer_language
    fireEvent.change(language(), { target: { value: "" } });
    expect(window.localStorage.getItem(ANSWER_LANGUAGE_STORAGE_KEY)).toBeNull();
    fireEvent.change(box(), { target: { value: "second" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts(calls)).toHaveLength(2));
    expect(posts(calls)[1].body).toEqual({ content: "second" });
  });

  it("ignores a stored pick this build doesn't know", () => {
    window.localStorage.setItem(ANSWER_LANGUAGE_STORAGE_KEY, "xx");
    resetAnswerLanguageCache();
    expect(getAnswerLanguage()).toBeNull();
  });

  it("works when storage is unavailable", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    resetAnswerLanguageCache();
    expect(getAnswerLanguage()).toBeNull();
    setAnswerLanguage("gu");
    expect(getAnswerLanguage()).toBe("gu");
    get.mockRestore();
    set.mockRestore();
  });

  it("ac4_language_and_role_errors", async () => {
    // 422: the question comes back into the box, the note shows, the pick resets, no failure panel
    let calls = stubHttp(() => problem(422, "answer_language_unsupported", "Purser can't answer in that language yet.", { supported: ["en", "hi"] }));
    const first = render(<Harness />, { wrapper: Providers });
    fireEvent.change(language(), { target: { value: "gu" } });
    fireEvent.change(box(), { target: { value: "EXP-0377 ક્યારે?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Purser can't answer in that language yet."));
    expect(box().value).toBe("EXP-0377 ક્યારે?");
    expect(language().value).toBe("");
    expect(getAnswerLanguage()).toBeNull();
    expect(screen.queryByTestId("failure")).toBeNull();
    expect(posts(calls)).toHaveLength(1);
    first.unmount();

    // 403: the failure carries the backend's text, and nothing retries
    calls = stubHttp(() => problem(403, "purser_not_enabled_for_role", "Purser isn't turned on for your role."));
    render(<Harness />, { wrapper: Providers });
    fireEvent.change(box(), { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(screen.getByTestId("failure").textContent).toBe("Purser isn't turned on for your role."));
    expect(screen.getByTestId("purser-not-for-role")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(posts(calls)).toHaveLength(1);
  });

  it("ac5_phone_and_compact_layout", async () => {
    withSpeech();
    for (const compact of [false, true]) {
      const { unmount } = render(<Composer onAsk={() => true} compact={compact} />, { wrapper: Providers });
      const mic = await screen.findByRole("button", { name: "Speak your question" });
      const ask = screen.getByRole("button", { name: "Ask" });
      const lang = language().parentElement!;
      // one row: textarea, mic, language, Ask; every target 44 px on phones and touch
      expect(box().parentElement).toBe(mic.parentElement);
      expect(lang.parentElement).toBe(mic.parentElement);
      expect(ask.parentElement).toBe(mic.parentElement);
      for (const el of [mic, lang, ask]) expect(el.className).toContain("max-md:size-11");
      expect(mic.parentElement!.className).not.toContain("flex-wrap");
      unmount();
    }
  });
});

describe("mock mode", () => {
  it("answers in the picked language label and 422s an unknown code", async () => {
    setApiMode("mock");
    resetPurserMock();
    resetAiAdminMock();
    resetMockGates();
    setCurrentDemo("demo_owner");
    const c = await purserApi.create({});
    const hindi = await purserApi.ask(c.id, "What could miss the vessel?", { answerLanguage: "hi" });
    expect(hindi.content.startsWith("[Answer in Hindi]")).toBe(true);
    await expect(purserApi.ask(c.id, "Hello", { answerLanguage: "xx" })).rejects.toMatchObject({ code: "answer_language_unsupported", status: 422 });
    const plain = await purserApi.ask(c.id, "What could miss the vessel?");
    expect(plain.content.startsWith("[Answer in")).toBe(false);
  });
});
