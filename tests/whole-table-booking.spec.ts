import { expect, test } from "@playwright/test";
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

  // Concert details come from the sailing.
  const concert = page.locator(".bp-concert");
  await expect(concert).toContainText("Live on the river");
  await expect(concert).toContainText("Band A · Band B");
  await expect(concert).toContainText("Two sets after dinner");

  // Choose how to book. Individual chairs is the default.
  const seats = page.getByRole("button", { name: /^เลือกเป็นที่นั่ง/ });
  const whole = page.getByRole("button", { name: /^จองทั้งโต๊ะ/ });
  await expect(seats).toHaveAttribute("aria-pressed", "true");
  await whole.click();
  await expect(whole).toHaveAttribute("aria-pressed", "true");

  // A whole table is priced per table; guests are the table's seats.
  await page.getByRole("button", { name: "โต๊ะ U01", exact: true }).click();
  await page.getByRole("button", { name: "เลือกโต๊ะนี้" }).click();
  await expect(page.locator(".bp-summary")).toContainText("โต๊ะ U01");
  await expect(page.locator(".bp-summary")).toContainText("4,800");
  await expect(
    page.getByRole("status").filter({ hasText: "ผู้ร่วมเดินทาง" }),
  ).toContainText("4 คน");

  // Extra chairs add the chair price each, up to the table's allowance.
  const more = page.getByRole("button", { name: /เพิ่มที่นั่งเพิ่ม/ });
  await more.click();
  await more.click();
  await expect(more).toBeDisabled();
  await expect(page.locator(".bp-extra-seats output")).toHaveText("2");
  await expect(page.locator(".bp-summary")).toContainText("7,200");
  await expect(
    page.getByRole("status").filter({ hasText: "ผู้ร่วมเดินทาง" }),
  ).toContainText("6 คน");

  // A table that offers no extra chairs says so.
  await page.getByRole("button", { name: "โต๊ะ U02", exact: true }).click();
  await page.getByRole("button", { name: "เลือกโต๊ะนี้" }).click();
  await expect(page.locator(".bp-extra-seats")).toContainText(
    "ไม่เปิดให้เพิ่มที่นั่ง",
  );

  // Two tables: the customer chooses to keep them apart or combine them.
  const separate = page.getByLabel("แยกโต๊ะ");
  const combine = page.getByLabel(/รวมโต๊ะเป็นกลุ่มเดียว/);
  await expect(separate).toBeChecked();
  await combine.check();
  await expect(page.locator(".bp-summary")).toContainText("12,000");
  await expect(
    page.getByRole("status").filter({ hasText: "ผู้ร่วมเดินทาง" }),
  ).toContainText("10 คน");

  // Tables on different decks cannot be combined.
  await page.getByRole("button", { name: "ชั้นล่าง", exact: true }).click();
  await page.getByRole("button", { name: "โต๊ะ L01", exact: true }).click();
  await page.getByRole("button", { name: "เลือกโต๊ะนี้" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "ชั้นเดียวกัน" }),
  ).toBeVisible();
  await expect(
    page
      .locator(".bp-summary")
      .getByRole("button", { name: "ถัดไป", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "โต๊ะ L01", exact: true }).click();
  await page.getByRole("button", { name: "นำโต๊ะนี้ออก" }).click();
  await page.getByRole("button", { name: "ชั้นบน", exact: true }).click();

  // Switching to individual chairs clears tables, extras and the combine choice.
  await seats.click();
  await expect(page.locator(".bp-extra-seats")).toHaveCount(0);
  await expect(page.locator(".bp-combine")).toHaveCount(0);
  await whole.click();
  await page.getByRole("button", { name: "โต๊ะ U01", exact: true }).click();
  await page.getByRole("button", { name: "เลือกโต๊ะนี้" }).click();
  await expect(page.locator(".bp-combine")).toHaveCount(0);
  const again = page.getByRole("button", { name: /เพิ่มที่นั่งเพิ่ม/ });
  await again.click();
  await again.click();
  await page.getByRole("button", { name: "โต๊ะ U02", exact: true }).click();
  await page.getByRole("button", { name: "เลือกโต๊ะนี้" }).click();
  await page.getByLabel(/รวมโต๊ะเป็นกลุ่มเดียว/).check();

  await page.getByRole("button", { name: "ถัดไป", exact: true }).click();
  await page.getByLabel("ชื่อผู้จอง *", { exact: true }).fill("QA Table");
  await page.getByRole("button", { name: /^ชำระเงิน ฿/ }).click();
  await expect.poll(() => submitted).toBeTruthy();
  expect(submitted).toMatchObject({
    table_ids: ["U01", "U02"],
    seat_ids: [],
    extra_seats: { U01: 2 },
    combine_tables: true,
    guest_count: 10,
    expected_total: 1200000,
  });
  await expect(page.locator(".payment-order-summary")).toContainText(
    "โต๊ะ U01 (เพิ่มที่นั่ง 2), โต๊ะ U02 · รวมโต๊ะ",
  );
  expect(errors).toEqual([]);
});
