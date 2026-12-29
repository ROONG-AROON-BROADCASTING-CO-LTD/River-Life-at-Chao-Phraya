import { test, expect } from "@playwright/test";
import { enterDetails, pickChair, pickSection, review } from "./helpers/buffet";
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://127.0.0.1:5178",
  reducedMotion: "reduce",
});
const sailing = (id: string) => ({
  id,
  title: `[DEMO] ${id}`,
  vessel_id: "unicorn",
  status: "published",
  revision: 1,
  departure_at: "2030-11-21T12:00:00Z",
  boarding_at: "2030-11-21T11:30:00Z",
  pier: "DEMO",
  extras: [],
  tables: [
    {
      id: "U01",
      deck: "upper",
      seats: 4,
      price: 480000,
      seat_price: 120000,
      available: true,
      available_seats: ["U01:1", "U01:2", "U01:3", "U01:4"],
      x: 280,
      y: 150,
    },
  ],
});
for (const width of [390, 1440])
  test(`one sailing is chosen for the customer and opens its chairs (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    await page.route("**/api/v1/sailings?*", (r) =>
      r.fulfill({ json: [sailing("only-sailing")] }),
    );
    await page.goto("/booking");
    await expect(page.locator("#sale-sailing")).toHaveValue("only-sailing");
    await expect(page.locator(".bb-fixed")).toContainText("DEMO");
    await enterDetails(page, { adults: 1 });
    await pickSection(page);
    await pickChair(page, "U01:1");
    await expect(page.locator(".bp-summary")).toContainText(
      "โต๊ะ U01 ที่นั่ง 1",
    );
    await expect(
      page.getByRole("button", { name: /^ตรวจสอบรายการ/ }),
    ).toBeEnabled();
  });
test("multiple sailings preserve the selected sailing after returning and reload", async ({
  page,
}) => {
  await page.route("**/api/v1/sailings?*", (r) =>
    r.fulfill({ json: [sailing("first"), sailing("second")] }),
  );
  await page.goto("/booking");
  await expect(page.locator("#sale-sailing")).toHaveValue("");
  await page.locator("#sale-sailing").selectOption("second");
  await page.reload();
  await expect(page.locator("#sale-sailing")).toHaveValue("second");
  // The booking carries on with that sailing, so its section list is offered.
  await enterDetails(page, { adults: 1 });
  // This sailing's tables belong to no section, so they are offered as one button under the plan.
  await expect(page.locator(".bb-section")).toHaveCount(1);
  await expect(page.locator(".bb-picked")).toHaveCount(0);
});
test("a linked sailing takes precedence over the remembered sailing", async ({
  page,
}) => {
  await page.route("**/api/v1/sailings?*", (r) =>
    r.fulfill({ json: [sailing("first"), sailing("second")] }),
  );
  await page.goto("/booking");
  await page.locator("#sale-sailing").selectOption("first");
  await page.goto("/booking?sailing=second");
  await expect(page.locator("#sale-sailing")).toHaveValue("second");
});
test("a no-longer-published selection does not silently select a different date", async ({
  page,
}) => {
  let items = [sailing("first"), sailing("second"), sailing("old")];
  await page.route("**/api/v1/sailings?*", (r) => r.fulfill({ json: items }));
  await page.goto("/booking");
  await page.locator("#sale-sailing").selectOption("old");
  items = [sailing("first"), sailing("second")];
  await page.reload();
  await expect(page.locator("#sale-sailing")).toHaveValue("");
  await expect(page.locator(".bb-notice")).toContainText("ไม่เปิดรับจองแล้ว");
  // The customer must choose again: the form will not move on without a sailing.
  await enterDetails(page, { adults: 1 });
  await expect(page.getByText("กรุณาเลือกรอบ", { exact: true }).last()).toBeVisible();
  await expect(page.locator(".bb-decks")).toHaveCount(0);
});
