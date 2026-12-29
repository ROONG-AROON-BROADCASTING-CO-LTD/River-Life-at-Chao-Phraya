import { expect, test } from "@playwright/test";
import { enterDetails, payButton, pickSection, pickTable, review } from "./helpers/buffet";
// Fully mocked API: nothing is written to a database.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});

const table = (
  id: string,
  extra: number,
  deck = "upper",
  seatPrice = 120000,
) => ({
  id,
  deck,
  seats: 4,
  price: 480000,
  seat_price: seatPrice,
  max_extra_seats: extra,
  available: true,
  available_seats: [`${id}:1`, `${id}:2`, `${id}:3`, `${id}:4`],
  x: id === "U01" ? 280 : 420,
  y: 150,
});

test("customer books a whole table with extra seats, and sees the concert", async ({
  page,
}) => {
  const errors: string[] = [];
  let submitted: Record<string, unknown> | null = null;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/cruise-reservations") && request.method() === "POST") {
      submitted = request.postDataJSON();
      return route.fulfill({
        json: {
          id: "held-1",
          sailing_id: "qa",
          title: "QA",
          vessel: "Unicorn",
          table_ids: ["U01", "U02"],
          seat_ids: [],
          extra_seats: { U01: 2 },
          combine_tables: true,
          guest_count: 10,
          total: 1200000,
          table_total: 1200000,
          extras_total: 0,
          status: "held",
          expires_at: new Date(Date.now() + 900000).toISOString(),
          items: [],
        },
      });
    }
    const json = path.endsWith("/auth/me")
      ? { authenticated: true, name: "QA", role: "user" }
      : path.endsWith("/sailings")
        ? [
            {
              id: "qa",
              title: "QA",
              vessel_id: "unicorn",
              status: "published",
              revision: 1,
              departure_at: "2030-11-21T12:00:00Z",
              boarding_at: "2030-11-21T11:45:00Z",
              pier: "QA",
              concert: {
                title: "Live on the river",
                artists: ["Band A", "Band B"],
                description: "Two sets after dinner on the upper deck.",
              },
              tables: [
                table("U01", 2),
                table("U02", 0),
                table("L01", 0, "lower"),
              ],
              extras: [],
            },
          ]
        : path.endsWith("/event")
          ? { title: "QA", zones: [], demo: true }
          : [];
    await route.fulfill({ json });
  });
  await page.goto("/booking");

  // Ten guests are booking: eight adults and two children.
  await enterDetails(page, { name: "QA Table", adults: 8, children: 2 });

  // Concert details come from the sailing and stay on the section page.
  const concert = page.locator(".bp-concert");
  await expect(concert).toContainText("Live on the river");
  await expect(concert).toContainText("Band A · Band B");
  await expect(concert).toContainText("Two sets after dinner");
  await pickSection(page);

  // Choose how to book. Individual chairs is the default; tables of both decks are on offer.
  const seats = page.getByRole("button", { name: /^เลือกเป็นที่นั่ง/ });
  const whole = page.getByRole("button", { name: /^จองทั้งโต๊ะ/ });
  await expect(seats).toHaveAttribute("aria-pressed", "true");
  await whole.click();
  await expect(whole).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "ชั้นบน" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "ชั้นล่าง" })).toBeVisible();

  // A whole table is priced per table. Four seats do not cover ten guests, and it says so.
  await pickTable(page, "U01");
  await expect(page.locator(".bp-summary")).toContainText("4,800");
  await expect(page.getByRole("alert").filter({ hasText: "ไม่พอ" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^ตรวจสอบรายการ/ })).toBeDisabled();

  // Extra chairs add the chair price each, up to the table's allowance.
  const more = page.getByRole("button", { name: /เพิ่มที่นั่งเพิ่ม/ });
  await more.click();
  await more.click();
  await expect(more).toBeDisabled();
  await expect(page.locator(".bp-extra-seats output")).toHaveText("2");
  await expect(page.locator(".bp-summary")).toContainText("7,200");

  // A second table that offers no extra chairs says so; together they seat the party.
  await pickTable(page, "U02");
  await expect(page.locator(".bp-extra-seats")).toContainText("ไม่เปิดให้เพิ่มที่นั่ง");
  await expect(page.getByRole("alert").filter({ hasText: "ไม่พอ" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^ตรวจสอบรายการ/ })).toBeEnabled();

  // Two tables on one deck can be set up together; the price is the tables and the extras.
  const combine = page.getByLabel(/จัดโต๊ะที่เลือกให้ติดกัน/);
  await expect(combine).not.toBeChecked();
  await combine.check();
  await expect(page.locator(".bp-summary")).toContainText("12,000");

  // Tables on different decks cannot be set up together: the choice is dropped and explained.
  await pickTable(page, "U02"); // remove U02
  await pickTable(page, "L01");
  await expect(page.locator(".bp-combine")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "ชั้นเดียวกัน" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^ตรวจสอบรายการ/ })).toBeEnabled();
  await pickTable(page, "L01"); // remove L01
  await pickTable(page, "U02");

  // Switching to individual chairs clears tables, extras and the combine choice.
  await seats.click();
  await expect(page.locator(".bp-extra-seats")).toHaveCount(0);
  await expect(page.locator(".bp-combine")).toHaveCount(0);
  await whole.click();
  await pickTable(page, "U01");
  await expect(page.locator(".bp-combine")).toHaveCount(0);
  await more.click();
  await more.click();
  await pickTable(page, "U02");
  await page.getByLabel(/จัดโต๊ะที่เลือกให้ติดกัน/).check();

  await review(page);
  await expect(page.locator(".bp-review-block", { hasText: "QA Table" })).toBeVisible();
  await payButton(page).click();
  await expect.poll(() => submitted).toBeTruthy();
  expect(submitted).toMatchObject({
    table_ids: ["U01", "U02"],
    seat_ids: [],
    extra_seats: { U01: 2 },
    combine_tables: true,
    guest_count: 10,
    adults: 8,
    children: 2,
    expected_total: 1200000,
  });
  await expect(page.locator(".payment-order-summary")).toContainText(
    "โต๊ะ U01 (เพิ่มที่นั่ง 2), โต๊ะ U02 · รวมโต๊ะ",
  );
  expect(errors).toEqual([]);
});
