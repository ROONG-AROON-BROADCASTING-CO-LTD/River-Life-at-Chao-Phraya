import { test, expect } from "@playwright/test";
import { enterDetails, payButton, pickChair, pickSection, review } from "./helpers/buffet";

test.use({
  baseURL: process.env.TEST_BASE_URL || "http://127.0.0.1:5178",
  reducedMotion: "reduce",
});

// The booking wizard draws a 2D plan only. The 3D chair view is still covered on /booking-preview
// (the two tests below and unicorn-booking-3d.spec.ts).
test("booking keeps server chair availability, price and reservation IDs", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        id: "3d-test",
        name: "QA",
        email: "qa@example.test",
        role: "user",
      },
    }),
  );
  await page.route("**/api/v1/sailings?*", (route) =>
    route.fulfill({
      json: [
        {
          id: "unicorn-3d-test",
          title: "[DEMO] 3D chair integration",
          vessel_id: "unicorn",
          status: "published",
          revision: 1,
          departure_at: "2030-11-21T12:00:00Z",
          boarding_at: "2030-11-21T11:45:00Z",
          pier: "QA",
          extras: [],
          tables: [
            {
              id: "U01",
              deck: "upper",
              seats: 4,
              price: 800000,
              seat_price: 210000,
              available: false,
              available_seats: ["U01:2", "U01:3", "U01:4"],
              x: 280,
              y: 150,
            },
          ],
        },
      ],
    }),
  );
  let submitted: Record<string, unknown> | undefined;
  await page.route("**/api/v1/cruise-reservations", async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      json: {
        ...submitted,
        id: "3d-held",
        title: "[DEMO] 3D chair integration",
        table_ids: ["U01"],
        total: 210000,
        status: "held",
        expires_at: new Date(Date.now() + 900000).toISOString(),
      },
    });
  });
  await page.goto("/booking");
  const root = page.locator(".booking-preview");
  await enterDetails(page, { name: "QA Chair", adults: 1 });
  await pickSection(page);
  // Only the chairs the server lists as free can be picked.
  await expect(
    page.getByRole("button", { name: "ที่นั่ง U01 · 1", exact: true }),
  ).toHaveCount(0);
  await pickChair(page, "U01:2");
  // The price on screen is the server's chair price, and it is what is sent.
  await expect(root.locator(".bp-summary")).toContainText("โต๊ะ U01 ที่นั่ง 2");
  await expect(root.locator(".bp-summary")).toContainText("2,100");
  await review(page);
  await expect(root.locator(".bp-summary")).toContainText("2,100");
  await payButton(page).click();
  await expect.poll(() => submitted).toBeTruthy();
  expect(submitted).toMatchObject({
    table_ids: [],
    seat_ids: ["U01:2"],
    guest_count: 1,
    expected_total: 210000,
  });
  await expect(root).toContainText("โต๊ะ U01 ที่นั่ง 2");
  expect(errors).toEqual([]);
});

test("a browser without WebGL can return to its selected chair in the 2D plan", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      type: string,
      ...args: unknown[]
    ) {
      if (/webgl/i.test(type)) return null;
      return Reflect.apply(original, this, [type, ...args]);
    } as typeof original;
  });
  await page.goto("/booking-preview");
  await page
    .getByRole("button", { name: "เก้าอี้ U01:2", exact: true })
    .click();
  await page.getByRole("button", { name: "เรือ 3D", exact: true }).click();
  await expect(page.getByTestId("unicorn-booking-3d")).toHaveAttribute(
    "data-state",
    "error",
  );
  await page
    .getByRole("button", { name: "กลับไปเลือกในผัง", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "เก้าอี้ U01:2", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("bp-table-total")).toContainText("1,200");
});

test("an unavailable optional 3D JavaScript chunk does not discard the booking form", async ({
  page,
}) => {
  await page.goto("/booking-preview");
  await page
    .getByRole("button", { name: "เก้าอี้ U01:3", exact: true })
    .click();
  await page.route(/UnicornBooking3D[^/]*\.(?:tsx|js)(?:\?|$)/, (route) =>
    route.abort("failed"),
  );
  await page.getByRole("button", { name: "เรือ 3D", exact: true }).click();
  await page
    .getByRole("button", { name: "กลับไปเลือกในผัง", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "เก้าอี้ U01:3", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("bp-table-total")).toContainText("1,200");
  await expect(page.locator(".bp-summary")).toContainText("U01:3");
});
