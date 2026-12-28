import { expect, test, type Page } from "@playwright/test";
// Mocked API only. Guards against the page becoming unscrollable after a redirect.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
});
async function mockApi(page: Page) {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: false };
    else if (path.endsWith("/event"))
      json = { title: "QA", zones: [], demo: true };
    await route.fulfill({ json });
  });
}
const goTo = (page: Page, path: string) =>
  page.evaluate((to) => {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
async function expectScrollable(page: Page) {
  const lock = await page.evaluate(() => ({
    html: document.documentElement.classList.contains("rl-intro-lock"),
    body: document.body.style.overflow,
  }));
  expect(lock).toEqual({ html: false, body: "" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0);
}
test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
});
test("leaving the home page during the intro does not lock scrolling", async ({
  page,
}) => {
  await page.goto("/");
  await goTo(page, "/getting-there");
  await expect(page).toHaveURL(/getting-there/);
  await page.waitForTimeout(1000);
  await expectScrollable(page);
});
test("closing the login dialog and leaving at once keeps the page scrollable", async ({
  page,
}) => {
  await page.goto("/auth");
  await page.getByRole("button", { name: /Close login|ปิดหน้าต่าง/ }).click();
  await goTo(page, "/getting-there");
  await page.waitForTimeout(1500);
  await expectScrollable(page);
});
test("the home intro releases scrolling by itself", async ({ page }) => {
  await page.goto("/");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.className), {
      timeout: 9000,
    })
    .not.toContain("rl-intro-lock");
  await expectScrollable(page);
});
