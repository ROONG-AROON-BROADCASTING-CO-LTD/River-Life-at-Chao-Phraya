import { expect, test } from "@playwright/test";
// Fully mocked API: nothing is written to a database.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});

const section = (id: string, deck: string, side: string, view: string, remaining: number) => ({
  id,
  name_th: `โซน ${id}`,
  name_en: `Area ${id}`,
  deck,
  side,
  view,
  capacity: 8,
  table_step: 2,
  max_party: 6,
  seat_price: 150000,
  sort_order: 10,
  remaining,
});

test("customer enters a party size, sees the position, confirms it, then holds it", async ({
  page,
}) => {
  const errors: string[] = [];
  const proposals: Record<string, unknown>[] = [];
  let submitted: Record<string, unknown> | null = null;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/cruise-dynamic/proposal")) {
      const body = request.postDataJSON();
      proposals.push(body);
      const placement = (id: string) => ({
        section_id: id,
        name_th: `โซน ${id}`,
        name_en: `Area ${id}`,
        deck: id === "UP" ? "upper" : "lower",
        side: id === "UP" ? "starboard" : "port",
        view: "",
        table: `${id}-1`,
        footprint: 4,
        seat_price: 150000,
      });
      // Upper starboard is full; the lower deck can take the group.
      if (body.section_id === "LO")
        return route.fulfill({
          json: {
            possible: true,
            reason: "",
            placement: placement("LO"),
            seat_ids: ["LO-1:1", "LO-1:2", "LO-1:3"],
            guests: body.guest_count,
            total: 150000 * body.guest_count,
            matches_preference: false,
            alternatives: [],
          },
        });
      if (body.deck === "upper")
        return route.fulfill({
          json: {
            possible: false,
            reason: "full",
            seat_ids: [],
            guests: body.guest_count,
            total: 0,
            matches_preference: false,
            alternatives: [section("LO", "lower", "port", "river", 4)],
          },
        });
      return route.fulfill({
        json: {
          possible: true,
          reason: "",
          placement: placement("LO"),
          seat_ids: ["LO-1:1", "LO-1:2", "LO-1:3"],
          guests: body.guest_count,
          total: 150000 * body.guest_count,
          matches_preference: true,
          alternatives: [],
        },
      });
    }
    if (path.endsWith("/cruise-reservations") && request.method() === "POST") {
      submitted = request.postDataJSON();
      return route.fulfill({
        json: {
          id: "held-1",
          sailing_id: "qa",
          title: "QA",
          vessel: "Unicorn",
          table_ids: ["LO-1"],
          seat_ids: ["LO-1:1", "LO-1:2", "LO-1:3"],
          extra_seats: {},
          guest_count: 3,
          total: 450000,
          table_total: 450000,
          extras_total: 0,
          status: "held",
          expires_at: new Date(Date.now() + 900000).toISOString(),
          items: [],
          dynamic: {
            section_id: "LO",
            name_th: "โซน LO",
            name_en: "Area LO",
            deck: "lower",
            side: "port",
            view: "river",
            table: "LO-1",
            footprint: 4,
            seat_price: 150000,
          },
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
              booking_mode: "dynamic",
              tables: [],
              extras: [],
              sections: [
                section("UP", "upper", "starboard", "stage", 0),
                section("LO", "lower", "port", "river", 4),
              ],
            },
          ]
        : path.endsWith("/event")
          ? { title: "QA", zones: [], demo: true }
          : [];
    await route.fulfill({ json });
  });
  await page.goto("/booking");

  // No plan or table buttons: the customer describes the group instead.
  const finder = page.locator(".bp-dynamic");
  await expect(finder).toBeVisible();
  await expect(page.getByRole("button", { name: /^จองทั้งโต๊ะ/ })).toHaveCount(0);
  await expect(finder).toContainText("เหลือ 4 ที่นั่ง");
  await expect(finder).toContainText("เต็ม");
  const next = page
    .locator(".bp-summary")
    .getByRole("button", { name: "ถัดไป", exact: true });
  await expect(next).toBeDisabled();

  await finder.getByLabel("จำนวนผู้เดินทาง").fill("3");
  await finder.getByLabel("ชั้น", { exact: true }).selectOption("upper");
  await finder.getByRole("button", { name: "ตรวจสอบที่นั่งว่าง" }).click();

  // The preferred area is full, so the answer is "not possible" with an alternative.
  const refused = finder.locator(".is-no");
  await expect(refused).toContainText("เต็ม");
  await expect(next).toBeDisabled();
  expect(proposals[0]).toMatchObject({ sailing_id: "qa", guest_count: 3, deck: "upper" });
  await refused.getByRole("button", { name: "ดูตำแหน่ง" }).click();

  // The alternative position is shown and must be confirmed before moving on.
  const ok = finder.locator(".is-ok");
  await expect(ok).toContainText("โต๊ะ LO-1");
  await expect(ok).toContainText("4,500");
  await expect(ok).toContainText("ไม่ตรงกับความต้องการ");
  await expect(next).toBeDisabled();
  await ok.getByRole("button", { name: "ยืนยันตำแหน่งนี้" }).click();
  await expect(ok).toContainText("ยืนยันตำแหน่งแล้ว");
  await expect(page.locator(".bp-summary")).toContainText("โต๊ะ LO-1");
  await expect(page.locator(".bp-summary")).toContainText("4,500");

  // Changing the party invalidates the confirmation.
  await finder.getByLabel("จำนวนผู้เดินทาง").fill("2");
  await expect(next).toBeDisabled();
  await finder.getByLabel("จำนวนผู้เดินทาง").fill("3");
  await finder.getByLabel("ชั้น", { exact: true }).selectOption("lower");
  await finder.getByRole("button", { name: "ตรวจสอบที่นั่งว่าง" }).click();
  await finder.getByRole("button", { name: "ยืนยันตำแหน่งนี้" }).click();
  await expect(next).toBeEnabled();
  await next.click();

  // The hold names the section and the confirmed table; the server picks the seats.
  await expect(page.getByText(/ตรวจสอบรายการก่อนชำระเงิน/)).toBeVisible();
  await page.getByLabel(/ชื่อ/).first().fill("QA Guest");
  await page.getByRole("button", { name: /ชำระเงิน/ }).first().click();
  await expect.poll(() => submitted).not.toBeNull();
  expect(submitted).toMatchObject({
    sailing_id: "qa",
    section_id: "LO",
    expected_table: "LO-1",
    guest_count: 3,
    expected_total: 450000,
    table_ids: [],
    seat_ids: [],
  });
  expect(errors).toEqual([]);
});

test("admin switches a sailing to dynamic sections and saves them", async ({ page }) => {
  const errors: string[] = [];
  const saves: Record<string, any>[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => void d.accept());
  const sailing = {
    id: "s1",
    vessel_id: "unicorn",
    title: "QA sailing",
    departure_at: null,
    boarding_at: null,
    pier: "Asiatique",
    status: "draft",
    revision: 1,
    verified: false,
    extras: [],
    booking_mode: "fixed",
    sections: [],
    tables: [
      { id: "U01", deck: "upper", seats: 4, price: 480000, available: true, x: 300, y: 150 },
    ],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && path.endsWith("/cruises/sailings")) {
      saves.push(request.postDataJSON());
      return route.fulfill({ json: { ...request.postDataJSON(), id: "s1", revision: 2 } });
    }
    let json: unknown = [];
    if (path.endsWith("/auth/me"))
      json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises"))
      json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) json = [sailing];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /QA sailing/ }).click();

  const old = page.getByRole("button", { name: /Fixed tables|โต๊ะคงที่/ });
  const dynamic = page.getByRole("button", { name: /Dynamic sections|โซนแบบไดนามิก/ });
  await expect(old).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: /Vessel plan|ผังเรือ/ })).toBeVisible();

  // Switching asks first, because the fixed tables are dropped.
  await dynamic.click();
  await expect(dynamic).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: /Vessel plan|ผังเรือ/ })).toHaveCount(0);
  await page.getByRole("button", { name: /เพิ่มโซน ชั้นบน|Add Upper deck/ }).first().click();
  const card = page.locator(".rx-section").first();
  await expect(card).toBeVisible();
  await card.getByLabel(/Seats in this section|จำนวนที่นั่งของโซน/).fill("32");
  await card.getByLabel(/Price per seat|ราคาต่อที่นั่ง/).fill("1500");
  await expect(card).toContainText(/8 table|8 โต๊ะ/);

  await page.getByRole("button", { name: /Save|บันทึก/ }).last().click();
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  expect(saves[0]).toMatchObject({ booking_mode: "dynamic", tables: [] });
  expect(saves[0].sections).toHaveLength(1);
  expect(saves[0].sections[0]).toMatchObject({
    id: "S1",
    deck: "upper",
    capacity: 32,
    seat_price: 150000,
    table_step: 2,
  });
  expect(errors).toEqual([]);
});
