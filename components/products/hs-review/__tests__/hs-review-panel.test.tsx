import "@/components/ui/__tests__/helpers";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { mockHsReviewApi, mockProductsApi, resetProductsMock, setMockHsReview, type HsOverview, type HsRun } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ClassificationTab } from "../../tabs/classification-tab";

const SHRIMP = pid(18);
let runSpy: MockInstance<typeof mockHsReviewApi.run>;
let decideSpy: MockInstance<typeof mockHsReviewApi.decide>;

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetProductsMock();
  runSpy = vi.spyOn(mockHsReviewApi, "run");
  decideSpy = vi.spyOn(mockHsReviewApi, "decide");
});
afterEach(() => {
  vi.restoreAllMocks();
  resetMockGates();
  resetProductsMock();
  setCurrentDemo(null);
  setApiMode(null);
});

async function open(productId = SHRIMP, readOnly = false) {
  const product = await mockProductsApi.get(productId);
  const user = userEvent.setup();
  renderWithProviders(<ClassificationTab product={product} readOnly={readOnly} />);
  return user;
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const saved = () => screen.getByTestId("hs-saved-code");
async function toOptions(user: ReturnType<typeof userEvent.setup>, choice = "Vannamei (whiteleg)") {
  await user.click(await button("Suggest HS code"));
  await user.click(await button(choice));
  return screen.findByRole("heading", { name: /suggested codes?$/ });
}
async function pickCode(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, query: string, option: RegExp) {
  await user.click(within(dialog).getByRole("combobox", { name: /Export code/ }));
  await user.type(within(dialog).getByRole("combobox", { name: /Export code/ }), query);
  await user.click((await screen.findAllByRole("option", { name: option }))[0]);
}
const dialogOf = async (title: string) => (await screen.findByRole("heading", { name: title, level: 2 })).closest("dialog") as HTMLElement;
/** The overview the API would answer, with parts replaced. */
async function overviewWith(over: Partial<HsOverview>) {
  const real = (await mockHsReviewApi.overview(SHRIMP, "IN"))!;
  vi.spyOn(mockHsReviewApi, "overview").mockResolvedValue({ ...real, ...over });
}

describe("HS code suggestion panel", () => {
  it("is not there when the feature answers 404, and the manual tab works as before", async () => {
    setMockHsReview(false);
    const overview = vi.spyOn(mockHsReviewApi, "overview");
    await open();
    expect(await screen.findByText("No national codes yet")).toBeInTheDocument();
    await waitFor(() => expect(overview).toHaveBeenCalled());
    await overview.mock.results[0].value;
    expect(screen.queryByText("HS code suggestion")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Add country" }).length).toBeGreaterThan(0);
  });

  it("another failure offers a retry", async () => {
    const spy = vi.spyOn(mockHsReviewApi, "overview").mockRejectedValueOnce(mockError(500, "boom"));
    const user = await open();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load the HS code suggestion.");
    spy.mockRestore();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await button("Suggest HS code")).toBeInTheDocument();
  });

  it("asks with today's date, shows progress, then the question and the facts with their source", async () => {
    let release = () => {};
    const run = await mockHsReviewApi.run(SHRIMP, { country: "IN", answers: [] });
    resetProductsMock();
    runSpy.mockClear();
    runSpy.mockImplementationOnce(() => new Promise<HsRun>((resolve) => (release = () => resolve(run))));
    const user = await open();
    await user.click(await button("Suggest HS code"));
    expect(await screen.findByRole("status")).toHaveTextContent("Comparing the product with the tariff lines…");
    release();
    const heading = await screen.findByRole("heading", { name: "One question first" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(runSpy).toHaveBeenCalledWith(SHRIMP, { country: "IN", on: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), answers: [] });
    const group = screen.getByRole("group", { name: "Which species is the shrimp?" });
    expect(within(group).getAllByRole("button")).toHaveLength(7);
    expect(within(group).getByRole("button", { name: "I don't know" })).toBeInTheDocument();
    const facts = screen.getByRole("region", { name: "Facts used" });
    expect(facts).toHaveTextContent("NameFrozen shrimp, headless shell-on 16/20From the product");
  });

  it("sends the chosen classification date", async () => {
    const user = await open();
    await button("Suggest HS code");
    const date = screen.getByLabelText("Classification date");
    await user.clear(date);
    await user.type(date, "2025-03-01{Tab}");
    await user.click(await button("Suggest HS code"));
    await waitFor(() => expect(runSpy).toHaveBeenCalledWith(SHRIMP, { country: "IN", on: "2025-03-01", answers: [] }));
    await user.click(await button("Flower"));
    await waitFor(() => expect(runSpy).toHaveBeenLastCalledWith(SHRIMP, { country: "IN", on: "2025-03-01", answers: [{ fact: "species", value: "Flower" }] }));
  });

  it("sends I don't know as null, and shows it among the facts", async () => {
    const user = await open();
    await toOptions(user, "I don't know");
    expect(runSpy.mock.lastCall?.[1].answers).toEqual([{ fact: "species", value: null }]);
    expect(screen.getByRole("region", { name: "Facts used" })).toHaveTextContent("SpeciesI don't knowYour answer");
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(screen.getAllByText("The species of the shrimp")).toHaveLength(3);
  });

  it("resends the earlier answers with the next one", async () => {
    const user = await open();
    await user.click(await button("Suggest HS code"));
    await user.click(await button("Scampi (Macrobrachium)"));
    await user.click(await button("Accelerated freeze-dried"));
    expect(await screen.findByRole("article", { name: /0306\.17\.11/ })).toBeInTheDocument();
    expect(runSpy.mock.lastCall?.[1].answers).toEqual([
      { fact: "species", value: "Scampi (Macrobrachium)" },
      { fact: "process", value: "Accelerated freeze-dried" },
    ]);
  });

  it("shows an option in full, and approving saves it", async () => {
    const user = await open();
    await toOptions(user);
    const option = screen.getByRole("article", { name: /0306\.17\.20/ });
    for (const text of ["Shrimps, vannamei, frozen", "The line names this shrimp in frozen form.", "Species: Vannamei (whiteleg)", "Facts for", "Facts against", "Still not stated", "94% confident"]) expect(option).toHaveTextContent(text);
    expect(option).toHaveTextContent(/Edition: DGFT Appendix 4R w\.e\.f\. 2024-10-10 · In force since .*2024/);
    expect(screen.getByText("Suggested by AI")).toBeInTheDocument();
    expect(saved()).toHaveTextContent("No code saved yet");
    expect(decideSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Approve code 0306.17.20" }));
    await waitFor(() => expect(saved()).toHaveTextContent("0306.17.20"));
    const run = (await runSpy.mock.results.at(-1)!.value) as HsRun;
    expect(decideSpy).toHaveBeenCalledWith(SHRIMP, { country: "IN", outcome: "approved", run_id: run.id, on: run.classified_on, code: "03061720" }, null);
    expect(await screen.findByText("0306.17.20 approved")).toBeInTheDocument();
    expect(screen.queryByRole("article")).toBeNull();
    const history = screen.getByRole("region", { name: "Decision history" });
    expect(history).toHaveTextContent("Approved0306.17.20Shrimps, vannamei, frozen");
    await waitFor(() => expect(history).toHaveTextContent("Asha Mehta"));
    await waitFor(() => expect(saved()).toHaveFocus());
  });

  it("the saved code stays until the approval succeeds, and its version is sent", async () => {
    await mockProductsApi.saveClassification(SHRIMP, "IN", { export_code: "03061790", import_code: null, notes: null }, null);
    let finish = () => {};
    const user = await open();
    await toOptions(user);
    decideSpy.mockImplementationOnce(() => new Promise((_, reject) => (finish = () => reject(mockError(422, "0306.17.20 isn't a tariff line in force.", { code: "hs_code_not_in_force" })))));
    const approve = screen.getByRole("button", { name: "Approve code 0306.17.20" });
    await user.click(approve);
    expect(decideSpy.mock.lastCall?.[2]).toBe(1);
    expect(saved()).toHaveTextContent("0306.17.90");
    finish();
    const option = screen.getByRole("article", { name: /0306\.17\.20/ });
    expect(await within(option).findByRole("alert")).toHaveTextContent("0306.17.20 isn't a tariff line in force.");
    expect(saved()).toHaveTextContent("0306.17.90");
    expect(approve).toBeEnabled();
    await user.click(approve);
    await waitFor(() => expect(saved()).toHaveTextContent("0306.17.20"));
    expect(screen.getByRole("region", { name: "Decision history" })).toHaveTextContent("Replaced 0306.17.90");
  });

  it("a prefix can't be approved", async () => {
    const run = await mockHsReviewApi.run(SHRIMP, { country: "IN", answers: [{ fact: "species", value: "Flower" }] });
    const [first] = run.options;
    await overviewWith({ latest_run: { ...run, options: [{ ...first, line: { ...first.line, code: "030617", formatted: "0306.17" } }] } });
    await open();
    expect(await button("Approve code 0306.17")).toBeDisabled();
    expect(screen.getByText("A full 8-digit code is needed to approve.")).toBeInTheDocument();
  });

  it("choosing another code needs a full code and a reason", async () => {
    const user = await open();
    await toOptions(user);
    await user.click(await button("Choose another code"));
    const dialog = await dialogOf("Choose another code");
    const save = within(dialog).getByRole("button", { name: "Save this code" });
    expect(save).toBeDisabled();
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "  Lab report says flower shrimp ");
    await pickCode(user, dialog, "0306", /^(?!.*0306\.\d\d\.\d\d).*0306/);
    expect(within(dialog).getByText("A full 8-digit code is needed to approve.")).toBeInTheDocument();
    expect(save).toBeDisabled();
    await pickCode(user, dialog, "flower", /0306\.17\.50/);
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await waitFor(() => expect(saved()).toHaveTextContent("0306.17.50"));
    const run = (await runSpy.mock.results.at(-1)!.value) as HsRun;
    expect(decideSpy).toHaveBeenCalledWith(SHRIMP, { country: "IN", outcome: "corrected", run_id: run.id, on: run.classified_on, code: "03061750", reason: "Lab report says flower shrimp" }, null);
    expect(screen.getByRole("region", { name: "Decision history" })).toHaveTextContent("Reason: Lab report says flower shrimp");
  });

  it("rejecting needs a reason and leaves the saved code alone", async () => {
    const user = await open();
    await toOptions(user);
    await user.click(await button("Reject suggestions"));
    const dialog = await dialogOf("Reject suggestions");
    const reject = within(dialog).getByRole("button", { name: "Reject suggestions" });
    expect(reject).toBeDisabled();
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Not shrimp");
    await user.click(reject);
    await waitFor(() => expect(screen.getByRole("region", { name: "Decision history" })).toHaveTextContent("RejectedReason: Not shrimp"));
    expect(decideSpy.mock.lastCall?.[1]).toMatchObject({ outcome: "rejected", reason: "Not shrimp" });
    expect(decideSpy.mock.lastCall?.[1]).not.toHaveProperty("code");
    expect(saved()).toHaveTextContent("No code saved yet");
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("changed elsewhere (412): says so, blocks approving until a reload, then sends the new version", async () => {
    const user = await open();
    await toOptions(user);
    await mockProductsApi.saveClassification(SHRIMP, "IN", { export_code: "03061740", import_code: null, notes: null }, null);
    decideSpy.mockRejectedValueOnce(mockError(412, "stale", { current_version: 1 }));
    const approve = screen.getByRole("button", { name: "Approve code 0306.17.20" });
    await user.click(approve);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The saved code changed after you opened it.");
    expect(approve).toBeDisabled();
    await user.click(within(alert).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(saved()).toHaveTextContent("0306.17.40"));
    await waitFor(() => expect(approve).toBeEnabled());
    await user.click(approve);
    await waitFor(() => expect(saved()).toHaveTextContent("0306.17.20"));
    expect(decideSpy.mock.lastCall?.[2]).toBe(1);
  });

  it("no version sent (428) reads the same way, inside the dialog, and keeps what was typed", async () => {
    const user = await open();
    await toOptions(user);
    await mockProductsApi.saveClassification(SHRIMP, "IN", { export_code: "03061740", import_code: null, notes: null }, null);
    await user.click(await button("Choose another code"));
    const dialog = await dialogOf("Choose another code");
    await user.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Flower");
    await pickCode(user, dialog, "flower", /0306\.17\.50/);
    await user.click(within(dialog).getByRole("button", { name: "Save this code" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("Reload, then decide again.");
    await user.click(within(alert).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(within(dialog).queryByRole("alert")).toBeNull());
    expect(within(dialog).getByRole("textbox", { name: /Reason/ })).toHaveValue("Flower");
    await user.click(within(dialog).getByRole("button", { name: "Save this code" }));
    await waitFor(() => expect(saved()).toHaveTextContent("0306.17.50"));
  });

  it("product changed (409 hs_run_stale): asks again with the same answers", async () => {
    const user = await open();
    await toOptions(user);
    const p = await mockProductsApi.get(SHRIMP);
    await mockProductsApi.update(SHRIMP, { description: "Peeled" }, p.version);
    await user.click(screen.getByRole("button", { name: "Approve code 0306.17.20" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The product changed after this suggestion was made.");
    runSpy.mockClear();
    await user.click(within(alert).getByRole("button", { name: "Ask again" }));
    await waitFor(() => expect(runSpy).toHaveBeenCalledTimes(1));
    expect(runSpy.mock.lastCall?.[1].answers).toEqual([{ fact: "species", value: "Vannamei (whiteleg)" }]);
    await waitFor(() => expect(screen.getByRole("region", { name: "Facts used" })).toHaveTextContent("Peeled"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("unresolved: the server's message and the manual way", async () => {
    const user = await open(pid(17));
    await user.click(await button("Suggest HS code"));
    expect(await screen.findByRole("heading", { name: "No suggestion" })).toBeInTheDocument();
    expect(screen.getByText(/None of the tariff lines we searched fits this product\. Choose the code yourself/)).toBeInTheDocument();
    expect(screen.getByText(/add it by hand under the country below/)).toBeInTheDocument();
    expect(await button("Choose another code")).toBeEnabled();
  });

  it("unresolved without a message still says why", async () => {
    const run = await mockHsReviewApi.run(pid(17), { country: "IN", answers: [] });
    await overviewWith({ latest_run: { ...run, reason: "suggestion_unavailable", message: null } });
    await open();
    expect(await screen.findByText("Suggestions aren't available right now. Try again in a few minutes.")).toBeInTheDocument();
  });

  it("AI off: no suggest button, choosing a code by hand still works", async () => {
    setMockWorkspaceAi(false);
    await open();
    expect(await button("Choose another code")).toBeEnabled();
    await waitFor(() => expect(screen.getByText(/AI is off for this workspace/)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Suggest HS code" })).toBeNull();
  });

  it("409 ai_feature_disabled is shown inline", async () => {
    runSpy.mockRejectedValueOnce(mockError(409, "AI is switched off for your workspace.", { code: "ai_feature_disabled" }));
    const user = await open();
    await user.click(await button("Suggest HS code"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("AI is switched off for your workspace.");
    expect(within(alert).queryByRole("button")).toBeNull();
  });

  it("history is newest first, and review reasons show as Needs review", async () => {
    const run = await mockHsReviewApi.run(SHRIMP, { country: "IN", answers: [{ fact: "species", value: "Flower" }] });
    await mockHsReviewApi.decide(SHRIMP, { country: "IN", outcome: "rejected", run_id: run.id, reason: "Check first" }, null);
    await mockHsReviewApi.decide(SHRIMP, { country: "IN", outcome: "approved", run_id: run.id, code: "03061750" }, null);
    await overviewWith({ review_reasons: ["facts_changed", "line_not_in_force"] });
    await open();
    const items = within(await screen.findByRole("region", { name: "Decision history" })).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([expect.stringMatching(/^Approved/), expect.stringMatching(/^Rejected/)]);
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    expect(screen.getByText("The product's facts changed after this code was decided.")).toBeInTheDocument();
    expect(screen.getByText("The saved code is not a tariff line in force today.")).toBeInTheDocument();
  });

  it("read-only people see the code and the suggestion, without actions", async () => {
    await mockHsReviewApi.run(SHRIMP, { country: "IN", answers: [{ fact: "species", value: "Flower" }] });
    await open(SHRIMP, true);
    expect(await screen.findByRole("article", { name: /0306\.17\.50/ })).toBeInTheDocument();
    for (const name of [/^Approve/, /^Reject/, "Choose another code", "Start again"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });
});
