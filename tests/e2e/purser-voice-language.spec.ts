import { expect as baseExpect, test, type Page } from "@playwright/test";

/** FE #256: speak a question and choose the answer language on Purser (AI-01). Mock mode, desktop and 390 px. */

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

const composer = (page: Page) => page.locator("#purser-composer");
const language = (page: Page) => page.locator("#purser-composer-language");

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** A deterministic stand-in for the browser's speech recognition (CI Chromium has none that works). */
const FAKE_SPEECH = `
  window.SpeechRecognition = class {
    start() { setTimeout(() => this.onresult && this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: "Where is EXP-0418" }], { isFinal: true })] }), 50); }
    stop() { setTimeout(() => this.onend && this.onend(), 0); }
    abort() {}
  };
`;

for (const size of [{ name: "desktop", width: 1440, height: 900 }, { name: "390 px", width: 390, height: 844 }]) {
  test.describe(`Purser voice and language, ${size.name}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
    });

    test("pick Hindi, ask, the answer shows in that language", async ({ page }) => {
      await page.goto("/purser?c=new");
      // the page may not be hydrated yet when the first change event fires: retry until the pick is stored
      await expect(async () => {
        await language(page).selectOption("hi");
        expect(await page.evaluate(() => window.localStorage.getItem("eximflow.purser.answerLanguage"))).toBe("hi");
      }).toPass();
      await composer(page).fill("What could miss the vessel this week?");
      await noHorizontalScroll(page);
      // targets are at least 44 px tall on a phone
      if (size.width < 768) {
        for (const target of [language(page).locator(".."), page.getByRole("button", { name: "Ask", exact: true })]) {
          expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      }
      await composer(page).press("Enter");
      await expect(page.getByText("[Answer in Hindi]").first()).toBeVisible();
      await noHorizontalScroll(page);
      // remembered on this device
      await page.goto("/purser?c=new");
      await expect(language(page)).toHaveValue("hi");
    });

    test("the mic is hidden where speech recognition doesn't exist", async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as Record<string, unknown>;
        delete w.SpeechRecognition;
        delete w.webkitSpeechRecognition;
      });
      await page.goto("/purser?c=new");
      await expect(composer(page)).toBeVisible();
      await expect(page.getByRole("button", { name: "Speak your question", exact: true })).toHaveCount(0);
    });

    test("speech fills the box and waits for Ask", async ({ page }) => {
      await page.addInitScript(FAKE_SPEECH);
      await page.goto("/purser?c=new");
      await page.getByRole("button", { name: "Speak your question", exact: true }).filter({ visible: true }).click();
      await expect(composer(page)).toHaveValue("Where is EXP-0418");
      if (size.width < 768) expect((await page.getByRole("button", { name: "Speak your question", exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByRole("link", { name: /Open EXP-/ })).toHaveCount(0);
      await noHorizontalScroll(page);
    });
  });
}
