import { expect, test, type Page } from "@playwright/test";
import {
  generateSectionTables,
  sectionById,
} from "../apps/web/src/data/buffetSections";
import {
  enterDetails,
  payButton,
  pickChair,
  pickSection,
  review,
} from "./helpers/buffet";

// Cruise Buffet booking, start to finish: details -> section (does the party fit?) -> table or
// seats on the plan -> account -> payment -> ticket with the seat highlighted.
// The API is fully mocked: nothing is written to a database. Sections and tables come from the
// same generator the admin uses, so the fixtures have real codes, sides and positions.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});

type Free = number[]; // free chairs of each table, in table order (4 = a free whole table)

function tablesOf(
  code: string,
  free: Free,
  options: { seatPrice?: number } = {},
) {
  const section = sectionById(code)!;
  return generateSectionTables(section, {
    fours: free.length,
    twos: 0,
    fourPrice: 480000,
    twoPrice: 0,
    seatPrice: options.seatPrice ?? 120000,
  }).map((table, i) => ({
    ...table,
    available: free[i] === 4,
    available_seats: Array.from({ length: free[i] }, (_, n) => `${table.id}:${4 - free[i] + n + 1}`),
    max_extra_seats: 0,
  }));
}

const sailing = (tables: unknown[]) => ({
  id: "buffet-qa",
  vessel_id: "unicorn",
  title: "Buffet QA",
  departure_at: "2030-11-21T12:00:00Z",
  boarding_at: "2030-11-21T11:30:00Z",
  pier: "ICONSIAM",
  status: "published",
  revision: 1,
  extras: [],
  tables,
});

async function mockApi(
  page: Page,
  options: {
    signedIn: () => boolean;
    tables: unknown[];
    onReserve?: (body: Record<string, unknown>) => void;
    detail?: unknown;
  },
) {
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const send = (json: unknown, status = 200) => route.fulfill({ status, json });
    if (path.endsWith("/auth/me"))
      return send(
        options.signedIn()
          ? { authenticated: true, id: "member", name: "Member QA", email: "member@example.test", role: "user" }
          : { authenticated: false },
      );
    if (path.endsWith("/auth/google/status")) return send({ configured: false });
    if (path.endsWith("/event")) return send({ title: "QA", zones: [], demo: true, date: null });
    if (path.endsWith("/cruise-checkout/config")) return send({ payment_gateway_enabled: false });
    if (path.endsWith("/sailings")) return send([sailing(options.tables)]);
    if (path.includes("/me/cruise-reservations/") && options.detail) return send(options.detail);
    if (path.endsWith("/me/cruise-reservations")) return send([]);
    if (path.endsWith("/cruise-reservations") && request.method() === "POST") {
      const body = request.postDataJSON();
      options.onReserve?.(body);
      return send(
        {
          ...body,
          id: "held-1",
          title: "Buffet QA",
          vessel: "Unicorn",
          table_ids: [],
          total: body.expected_total,
          status: "held",
          expires_at: new Date(Date.now() + 900000).toISOString(),
        },
        201,
      );
    }
    return send([]);
  });
}

/** Click a section on the ship plan; the detail card for it then shows. */
async function pick(page: Page, code: string) {
  const zone = page.locator(`.bb-decks [data-section="${code}"]`).first();
  await zone.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await zone.dispatchEvent("click");
  await expect(zone).toHaveAttribute("data-active", "true");
  return page.locator(".bb-picked");
}

test("each section says whether the party fits, with its side, and the answer follows the party", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await mockApi(page, {
    signedIn: () => true,
    tables: [
      ...tablesOf("A1", [0, 0]), // nothing free
      ...tablesOf("A2", [4], { seatPrice: 0 }), // whole table only
      ...tablesOf("B1", [4, 4]), // plenty
      ...tablesOf("B2", [2]), // two chairs left at a shared table
    ],
  });
  await page.goto("/booking");
  await enterDetails(page, { adults: 3 });

  // Only the plan is shown until a section is clicked: no list of sections, no detail card.
  await expect(page.locator(".bb-sections")).toHaveCount(0);
  await expect(page.locator(".bb-picked")).toHaveCount(0);

  // B, C and D: number 1 is the left side and number 2 the right side. The bow (A) is split into
  // outer (rim) and inner (middle) tables, with no left or right.
  await expect(await pick(page, "A1")).toContainText("โต๊ะริมหัวเรือ");
  await expect(page.locator(".bb-picked")).not.toContainText("ด้านซ้าย");
  await expect(await pick(page, "A2")).toContainText("โต๊ะกลางหัวเรือ");
  await expect(await pick(page, "B1")).toContainText("ด้านซ้าย");
  await expect(await pick(page, "B2")).toContainText("ด้านขวา");

  // A party of three.
  let detail = await pick(page, "A1");
  await expect(detail).toContainText("เต็มแล้ว");
  await expect(detail.getByRole("button", { name: /เลือกโซน/ })).toBeDisabled();
  detail = await pick(page, "A2");
  await expect(detail).toContainText("จองเป็นโต๊ะเท่านั้น");
  await expect(detail.getByRole("button", { name: /เลือกโซน/ })).toBeEnabled();
  detail = await pick(page, "B1");
  await expect(detail).toContainText("ว่างพอสำหรับ 3 ท่าน");
  // How many tables and seats are left in it.
  await expect(detail).toContainText("เหลือ 2 โต๊ะ จาก 2");
  await expect(detail.getByRole("button", { name: /เลือกโซน/ })).toBeEnabled();
  detail = await pick(page, "B2");
  await expect(detail).toContainText("ที่ว่างไม่พอสำหรับ 3 ท่าน");
  await expect(detail.getByRole("button", { name: /เลือกโซน/ })).toBeDisabled();

  // Two guests fit the two chairs that are left.
  await page.getByRole("button", { name: "ย้อนกลับ", exact: true }).click();
  await page.getByRole("button", { name: "ลด ผู้ใหญ่", exact: true }).click();
  await page.locator("form.bb-details button[type=submit]").click();
  detail = await pick(page, "B2");
  await expect(detail.getByRole("button", { name: /เลือกโซน/ })).toBeEnabled();
  await expect(detail).toContainText("เลือกเป็นที่นั่งรายคนเท่านั้น");
  await expect(await pick(page, "B1")).toContainText("ว่างพอสำหรับ 2 ท่าน");
  expect(errors).toEqual([]);
});

test("the customer clicks a section on the ship plan, it is highlighted, and only then continues", async ({
  page,
}) => {
  await mockApi(page, {
    signedIn: () => true,
    tables: [
      ...tablesOf("A1", [0, 0]), // full: can be clicked, cannot be chosen
      ...tablesOf("B1", [4, 4]),
      ...tablesOf("B2", [4]),
    ],
  });
  await page.goto("/booking");
  await enterDetails(page, { adults: 2 });

  const zone = (code: string) =>
    page.locator(`.bb-decks [data-section="${code}"]`).first();
  const click = async (code: string) => {
    await zone(code).evaluate((el) => el.scrollIntoView({ block: "center" }));
    // A1 runs along both rims, so click its first shape rather than the middle of its box.
    await zone(code).locator("rect, polygon").first().click();
  };
  await expect(zone("B1")).toHaveAttribute("role", "button");
  // A full section can be clicked too, to see why it is not open, but it cannot be chosen.
  await expect(zone("A1")).toHaveAttribute("role", "button");

  await click("B2");
  await expect(zone("B2")).toHaveAttribute("data-active", "true");
  await expect(zone("B1")).not.toHaveAttribute("data-active", "true");
  await expect(page.locator(".bb-picked")).toContainText("B2");

  await click("B1");
  await expect(zone("B1")).toHaveAttribute("data-active", "true");
  await expect(zone("B2")).not.toHaveAttribute("data-active", "true");
  await page.getByRole("button", { name: "เลือกโซน B1" }).click();
  await expect(page.getByRole("heading", { name: /B1/ })).toBeVisible();
});

test("a guest chooses seats without an account, signs in before paying, and the booking is kept", async ({
  page,
}) => {
  let signedIn = false;
  const reservations: Record<string, unknown>[] = [];
  await mockApi(page, {
    signedIn: () => signedIn,
    tables: [...tablesOf("B1", [4, 4, 4])],
    onReserve: (body) => reservations.push(body),
  });
  await page.goto("/booking");
  await expect(page.getByText("โดยไม่ต้องมีบัญชี", { exact: false })).toBeVisible();

  // Two adults and a child take three chairs.
  await enterDetails(page, {
    name: "Guest Buyer",
    email: "guest@example.test",
    adults: 2,
    children: 1,
  });
  await pickSection(page, "B1");
  for (const n of [1, 2, 3]) await pickChair(page, `B1-01:${n}`);
  await review(page);
  await expect(page.locator(".bp-grand-total")).toContainText("3,600");

  // Paying needs an account: the button opens the sign-in, and nothing is reserved yet.
  const pay = page.locator(".bb-summary .bp-primary");
  await expect(pay).toContainText("สร้างบัญชีหรือเข้าสู่ระบบเพื่อชำระเงิน");
  await pay.click();
  await expect(page.locator("#auth-dialog-title")).toBeVisible();
  expect(reservations).toHaveLength(0);

  // Signing in can reload the page (Google): the same booking is waiting on the review page.
  signedIn = true;
  await page.reload();
  await expect(page.locator(".bp-review-block", { hasText: "Guest Buyer" })).toBeVisible();
  await expect(page.locator(".bp-summary")).toContainText("โต๊ะ B1-01 ที่นั่ง 1");
  await expect(page.locator(".bp-grand-total")).toContainText("3,600");
  await expect(payButton(page)).toBeEnabled();
  await payButton(page).click();

  await expect(page.getByRole("heading", { name: "ชำระเงิน", exact: true })).toBeVisible();
  expect(reservations).toHaveLength(1);
  expect(reservations[0]).toMatchObject({
    sailing_id: "buffet-qa",
    seat_ids: ["B1-01:1", "B1-01:2", "B1-01:3"],
    table_ids: [],
    guest_count: 3,
    adults: 2,
    children: 1,
    expected_total: 360000,
    customer_name: "Guest Buyer",
  });
});

test("the ticket shows date, times, seat, QR and barcode, and the guest's seat on the plan", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tables = [...tablesOf("B1", [4, 4]), ...tablesOf("B2", [4, 4, 4])];
  const plan = tables.map(({ id, section, side, deck, seats, x, y }) => ({ id, section, side, deck, seats, x, y }));
  await mockApi(page, {
    signedIn: () => true,
    tables,
    detail: {
      id: "res-1abcdef0",
      sailing_id: "buffet-qa",
      title: "Buffet QA",
      vessel: "Unicorn",
      departure_at: "2030-11-21T12:00:00Z",
      boarding_at: "2030-11-21T11:30:00Z",
      pier: "ICONSIAM",
      table_ids: ["B2-02"],
      seat_ids: ["B2-02:3"],
      guest_count: 1,
      adults: 1,
      children: 0,
      total: 120000,
      status: "confirmed",
      expires_at: "2030-11-21T12:00:00Z",
      customer_name: "Ticket Holder",
      email: "member@example.test",
      demo_payment: false,
      emails: [],
      plan,
      tickets: [
        { id: "ticket-1", number: "123456789012", table_id: "B2-02:3", ordinal: 1, checked_in_at: null },
      ],
    },
  });
  await page.goto("/booking?payment=res-1abcdef0");

  const pass = page.locator(".bpass");
  await expect(page.getByRole("heading", { name: "จองสำเร็จเรียบร้อย" })).toBeVisible();
  await expect(pass).toHaveCount(1);
  // Date and schedule (Bangkok time): boarding 18:30, departure 19:00.
  await expect(pass).toContainText("2573");
  await expect(pass).toContainText("18:30");
  await expect(pass).toContainText("19:00");
  await expect(pass).toContainText("ICONSIAM");
  // Seat, section and side, party and holder.
  await expect(pass).toContainText("โต๊ะ B2-02 ที่นั่ง 3");
  await expect(pass).toContainText("B2 · ดาดฟ้า ไม่มีพนักพิง ด้านขวา");
  await expect(pass).toContainText("1 ผู้ใหญ่");
  await expect(pass).toContainText("Ticket Holder");
  // QR code and barcode.
  await expect(pass.locator(".bpass-qr svg")).toBeVisible();
  await expect(pass.locator("svg.bpass-barcode")).toBeVisible();
  await expect(pass).toContainText("1234 5678 9012");
  // The plan marks the guest's table and chair, and no other table.
  const where = pass.locator(".bpass-where");
  await expect(where.locator('[data-table="B2-02"]')).toHaveAttribute("data-state", "mine");
  await expect(where.locator('[data-seat="B2-02:3"]')).toHaveAttribute("data-state", "mine");
  await expect(where.locator('[data-table][data-state="mine"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
