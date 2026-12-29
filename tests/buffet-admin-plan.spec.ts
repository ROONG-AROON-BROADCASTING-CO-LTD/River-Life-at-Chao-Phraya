import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { BUFFET_SECTIONS, generateSectionTables, sectionById } from "../apps/web/src/data/buffetSections";
// Fully mocked API: no database writes, safe to run against any dev server.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});
/**
 * A point on a section's shape to click or drag. The bow is a V (A1) with A2 nested inside it, so
 * the middle of A1's box is empty or belongs to other sections: aim at A1's point at the nose.
 */
async function spotOn(shape: Locator, code: string) {
  const box = (await shape.boundingBox())!;
  if (code !== "A1") {
    // The picked section's own tables sit on top of its area and take the pointer, so scan for a
    // spot where the area itself is the topmost thing.
    const found = await shape.evaluate((el, section) => {
      const r = el.getBoundingClientRect();
      for (const fy of [0.5, 0.15, 0.85])
        for (let x = r.left + 3; x < r.right - 3; x += 2) {
          const y = r.top + r.height * fy;
          const hit = document.elementFromPoint(x, y);
          if (hit && hit.closest(`[data-section="${section}"]`)) return { x, y };
        }
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, code);
    return { x: found.x, y: found.y, relX: found.x - box.x, relY: found.y - box.y };
  }
  const at = await shape.evaluate((el) => {
    const pts = (el.getAttribute("points") ?? "").trim().split(/\s+/).map((p) => p.split(",").map(Number));
    pts.sort((a, b) => a[0] - b[0]);
    const point = (el as SVGElement).ownerSVGElement!.createSVGPoint();
    point.x = (pts[0][0] + pts[1][0]) / 2 + 20;
    point.y = (pts[0][1] + pts[1][1]) / 2;
    const screen = point.matrixTransform((el as SVGGraphicsElement).getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
  return { x: at.x, y: at.y, relX: at.x - box.x, relY: at.y - box.y };
}
/** The Section layouts page, with the sailing's tables loaded from a saved template. */
async function openLayouts(page: Page) {
  await page.goto("/dashboard#layouts");
  const layouts = page.locator(".rx-section-layouts");
  await layouts.getByLabel("เทมเพลตที่บันทึกไว้").selectOption("t1");
  await layouts.getByRole("button", { name: "โหลดมาแก้ไข" }).click();
}

test("admin clicks a section on the ship plan and only that section's form shows", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const table = (id: string, section: string, deck: string, x: number, y: number) => ({
    id,
    section,
    deck,
    seats: 4,
    price: 480000,
    available: true,
    x,
    y,
  });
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
    tables: [
      table("B1-01", "B1", "upper", 305, 440),
      table("B1-02", "B1", "upper", 645, 440),
      table("B2-01", "B2", "upper", 305, 140),
      table("D1-01", "D1", "lower", 215, 430),
    ],
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me"))
      json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises"))
      json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/table-templates")) json = route.request().method() === "GET" ? [{ id: "t1", name: "Saved layout", tables: sailing.tables, updated_at: "" }] : { id: "t1", name: "x", tables: [], updated_at: "" };
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) json = [sailing];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await openLayouts(page);

  const planner = page.locator(".rx-buffet-planner");
  await expect(planner).toBeVisible();
  // Nothing selected: no section form at all, only the plan.
  await expect(planner.locator("fieldset")).toHaveCount(0);

  const zone = (code: string) => planner.locator(`[data-section="${code}"]`).first();
  // The sticky step bar and save bar can cover the plan edges; centre each area before clicking.
  const click = async (code: string) => {
    await zone(code).evaluate((el) => el.scrollIntoView({ block: "center" }));
    const shape = zone(code).locator("rect, polygon").first();
    const spot = await spotOn(shape, code);
    await shape.click({ position: { x: spot.relX, y: spot.relY } });
  };
  await click("B1");
  await expect(zone("B1")).toHaveAttribute("data-active", "true");
  await expect(planner.locator("fieldset")).toHaveCount(1);
  await expect(planner.locator("fieldset legend")).toContainText("B1");

  // The bow is outer and inner tables, not left and right; it can be set up before it has tables.
  await click("A1");
  await expect(planner.locator("fieldset legend")).toContainText("A1");
  await expect(planner.locator("fieldset small")).toContainText("โต๊ะริมหัวเรือ");
  await click("A2");
  await expect(planner.locator("fieldset small")).toContainText("โต๊ะกลางหัวเรือ");
  await expect(planner.locator("fieldset small")).not.toContainText("ด้านซ้าย");
  await click("B1");
  await expect(planner.locator("fieldset small")).toContainText("ด้านซ้าย");

  // Another section replaces the form and moves the highlight.
  await click("D1");
  await expect(zone("D1")).toHaveAttribute("data-active", "true");
  await expect(zone("B1")).not.toHaveAttribute("data-active", "true");
  await expect(planner.locator("fieldset")).toHaveCount(1);
  await expect(planner.locator("fieldset legend")).toContainText("D1");

  // Clicking the highlighted section again clears the selection.
  await click("D1");
  await expect(planner.locator("fieldset")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the bow has no side: A1 is a V pointing at the nose with A2 nested inside it, B and D keep their sides", () => {
  const plan = { fours: 4, twos: 0, fourPrice: 100000, twoPrice: 0, seatPrice: 0 };
  const a1 = generateSectionTables(sectionById("A1")!, plan);
  const a2 = generateSectionTables(sectionById("A2")!, { ...plan, fours: 3 });
  expect(a1.map((table) => table.id)).toEqual(["A1-01", "A1-02", "A1-03", "A1-04"]);
  expect(a1.every((table) => table.side === "" && table.section === "A1")).toBe(true);
  // Two arms slope back from the tip along each rim: the tables nearest the nose sit next to the
  // middle line, the others reach out towards the rims, and they mirror each other.
  const [tipA, outA, tipB, outB] = a1;
  expect(tipA.x).toBe(tipB.x);
  expect(outA.x).toBe(outB.x);
  expect(outA.x).toBeGreaterThan(tipA.x);
  expect(tipA.y).toBeLessThan(290);
  expect(tipB.y).toBeGreaterThan(290);
  expect(290 - tipA.y).toBe(tipB.y - 290);
  expect(290 - outA.y).toBe(outB.y - 290);
  expect(290 - outA.y).toBeGreaterThan(290 - tipA.y);
  // The inner tables are a smaller V inside it: behind the tip tables, between the two arms.
  expect(a2.every((table) => table.side === "")).toBe(true);
  expect(Math.min(...a2.map((table) => table.x))).toBeGreaterThan(tipA.x);
  // Half the gap between A1's arms at a given x; every inner table sits well inside it.
  const halfGap = (x: number) =>
    290 - tipA.y + ((x - tipA.x) / (outA.x - tipA.x)) * (290 - outA.y - (290 - tipA.y));
  for (const table of a2) expect(Math.abs(table.y - 290)).toBeLessThanOrEqual(halfGap(table.x) - 30);
  expect(generateSectionTables(sectionById("B1")!, plan).every((table) => table.side === "left")).toBe(true);
  expect(generateSectionTables(sectionById("A1")!, { ...plan, fours: 0 })).toEqual([]);
});

test("every row of the lower deck is the same length, on both sides", () => {
  const plan = { fours: 24, twos: 0, fourPrice: 100000, twoPrice: 0, seatPrice: 0 };
  const extent = (id: string) => {
    const tables = generateSectionTables(sectionById(id)!, plan);
    expect(tables.every((table) => table.side === (id === "D1" ? "left" : "right"))).toBe(true);
    return [...new Set(tables.map((table) => table.y))].sort().map((y) => {
      const xs = tables.filter((table) => table.y === y).map((table) => table.x);
      return [Math.min(...xs), Math.max(...xs), xs.length];
    });
  };
  const rows = [...extent("D1"), ...extent("D2")];
  expect(rows).toHaveLength(4);
  for (const row of rows) expect(row).toEqual(rows[0]);
});

test("a section is built from 2-seat and 4-seat tables only, each with its own price", () => {
  const tables = generateSectionTables(sectionById("B2")!, {
    fours: 3,
    twos: 2,
    fourPrice: 480000,
    twoPrice: 260000,
    seatPrice: 120000,
  });
  expect(tables.map((table) => table.seats)).toEqual([4, 4, 4, 2, 2]);
  expect(tables.map((table) => table.price)).toEqual([480000, 480000, 480000, 260000, 260000]);
  expect(tables.map((table) => table.id)).toEqual(["B2-01", "B2-02", "B2-03", "B2-04", "B2-05"]);
  expect(tables.every((table) => table.side === "right" && table.seat_price === 120000)).toBe(true);
  // No other size can come out of the generator, whatever the counts.
  const all = BUFFET_SECTIONS.flatMap((section) =>
    generateSectionTables(section, { fours: 7, twos: 5, fourPrice: 1, twoPrice: 1, seatPrice: 0 }),
  );
  expect(new Set(all.map((table) => table.seats))).toEqual(new Set([2, 4]));
});

test("admin sets 2-seat and 4-seat tables per section and nothing else", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const sailing = {
    id: "s1", vessel_id: "unicorn", title: "QA sailing", departure_at: null, boarding_at: null,
    pier: "Asiatique", status: "draft", revision: 1, verified: false, extras: [],
    // A leftover 6-seat table in B1 from before the rule.
    tables: [{ id: "B1-01", section: "B1", side: "left", deck: "upper", seats: 6, price: 480000, available: true, x: 310, y: 460 }],
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises")) json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/table-templates")) json = route.request().method() === "GET" ? [{ id: "t1", name: "Saved layout", tables: sailing.tables, updated_at: "" }] : { id: "t1", name: "x", tables: [], updated_at: "" };
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) json = [sailing];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /QA sailing/ }).click();
  const seats = page.getByLabel("Table 1 seats");
  await expect(seats.locator("option:not([disabled])")).toHaveText(["2", "4"]);
  await expect(seats.locator("option[disabled]")).toHaveCount(1);
  for (const label of ["Add 6-seat table", "Add 8-seat table", "Add 10-seat table"])
    await expect(page.getByRole("button", { name: label })).toHaveCount(0);
  // The sections themselves are not edited per sailing any more: a link leads to their page.
  await expect(page.locator(".rx-buffet-planner")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "ผังโซนเรือ" })).toHaveAttribute("href", "#layouts");

  await openLayouts(page);
  const planner = page.locator(".rx-buffet-planner");
  const pick = async (code: string) => {
    const shape = planner.locator(`[data-section="${code}"]`).first().locator("rect, polygon").first();
    await shape.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const spot = await spotOn(shape, code);
    await shape.click({ position: { x: spot.relX, y: spot.relY } });
  };

  // The old 6-seat table is flagged, not sold.
  await pick("B1");
  await expect(planner.getByRole("alert").filter({ hasText: "ไม่ใช่ 2 หรือ 4" })).toBeVisible();

  // A new section: counts and prices for each size; the seats-per-table field is gone.
  await pick("A1");
  await expect(planner.getByLabel("จำนวนที่นั่งต่อโต๊ะ")).toHaveCount(0);
  await planner.getByLabel("โต๊ะ 4 ที่นั่ง (ตัว)").fill("2");
  await planner.getByLabel("โต๊ะ 2 ที่นั่ง (ตัว)").fill("1");
  await planner.getByLabel("ราคาโต๊ะ 4 ที่นั่ง (บาท)").fill("4800");
  await planner.getByLabel("ราคาต่อที่นั่ง (บาท)").fill("1200");
  const build = planner.getByRole("button", { name: "สร้างโต๊ะของโซนนี้" });
  await expect(planner.locator("fieldset.rx-admin-table").getByRole("alert")).toContainText("ใส่ราคาโต๊ะ 2 ที่นั่งก่อน");
  await expect(build).toBeDisabled();
  await planner.getByLabel("ราคาโต๊ะ 2 ที่นั่ง (บาท)").fill("2600");
  await expect(build).toBeEnabled();
  await build.click();
  await expect(planner.locator("fieldset p").first()).toContainText("โต๊ะ 4 ที่นั่ง 2 · โต๊ะ 2 ที่นั่ง 1 · รวม 10 ที่นั่ง");
  expect(errors).toEqual([]);
});

test("admin adjusts a section by hand: add, drag, nudge, resize, reprice and remove tables", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const table = (n: number, x: number) => ({
    id: `B2-0${n}`, section: "B2", side: "right", deck: "upper", seats: 4, price: 480000, seat_price: 120000, available: true, x, y: 120,
  });
  const sailing = {
    id: "s1", vessel_id: "unicorn", title: "QA sailing", departure_at: null, boarding_at: null,
    pier: "Asiatique", status: "draft", revision: 1, verified: false, extras: [],
    tables: [table(1, 310), table(2, 370), table(3, 430)],
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises")) json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/table-templates")) json = route.request().method() === "GET" ? [{ id: "t1", name: "Saved layout", tables: sailing.tables, updated_at: "" }] : { id: "t1", name: "x", tables: [], updated_at: "" };
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) json = [sailing];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1400 });
  await openLayouts(page);
  const planner = page.locator(".rx-buffet-planner");
  const zone = planner.locator('[data-section="B2"]').first().locator("rect, polygon").first();
  await zone.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await zone.click();

  const editor = planner.locator(".rx-section-editor");
  await expect(editor).toBeVisible();
  const status = planner.locator("fieldset.rx-admin-table > p").first();
  await expect(editor.locator('[data-table][data-state="faded"]')).toHaveCount(0);
  await expect(status).toContainText("โต๊ะ 4 ที่นั่ง 3 · โต๊ะ 2 ที่นั่ง 0");

  // Add a 2-seat table: it appears on the plan as B2-04, selected, with no price yet.
  await editor.getByRole("button", { name: "เพิ่มโต๊ะ 2 ที่นั่ง" }).click();
  await expect(editor.locator('[data-table="B2-04"]')).toHaveAttribute("data-seats", "2");
  await expect(editor.getByRole("group", { name: /โต๊ะที่เลือก B2-04/ })).toBeVisible();
  await expect(editor.getByRole("alert")).toContainText("ใส่ราคาโต๊ะ");
  await expect(status).toContainText("โต๊ะ 2 ที่นั่ง 1");
  await editor.getByLabel("ราคาทั้งโต๊ะ (บาท)").fill("2600");
  await expect(editor.getByRole("alert")).toHaveCount(0);

  // Size can only be 2 or 4.
  const size = editor.locator("fieldset select");
  await expect(size.locator("option")).toHaveText(["2", "4"]);
  await size.selectOption("4");
  await expect(editor.locator('[data-table="B2-04"]')).toHaveAttribute("data-seats", "4");
  await expect(status).toContainText("โต๊ะ 4 ที่นั่ง 4 · โต๊ะ 2 ที่นั่ง 0");

  // Position: the number fields, the arrow keys and dragging all move it, inside the allowed area.
  const handle = editor.getByRole("button", { name: /B2-04/ });
  const xOf = async () => Number((await handle.getAttribute("aria-label"))!.match(/X (\d+)/)![1]);
  await editor.getByLabel("X", { exact: true }).fill("500");
  expect(await xOf()).toBe(500);
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  expect(await xOf()).toBe(510);
  await editor.getByLabel("X", { exact: true }).fill("900");
  expect(await xOf()).toBe(800);

  await editor.getByLabel("X", { exact: true }).fill("500");
  await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  expect(await xOf()).toBeGreaterThan(520);
  expect(await xOf()).toBeLessThanOrEqual(800);

  // Remove it again.
  await editor.getByRole("button", { name: "ลบโต๊ะนี้" }).click();
  await expect(editor.locator('[data-table="B2-04"]')).toHaveCount(0);
  await expect(status).toContainText("โต๊ะ 4 ที่นั่ง 3 · โต๊ะ 2 ที่นั่ง 0");
  expect(errors).toEqual([]);
});

test("a table added to a full section lands on free space, not on another table", async ({ page }) => {
  const tables = generateSectionTables(sectionById("B2")!, { fours: 15, twos: 0, fourPrice: 480000, twoPrice: 0, seatPrice: 120000 });
  const sailing = {
    id: "s1", vessel_id: "unicorn", title: "QA sailing", departure_at: null, boarding_at: null,
    pier: "Asiatique", status: "draft", revision: 1, verified: false, extras: [], tables,
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises")) json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/table-templates")) json = route.request().method() === "GET" ? [{ id: "t1", name: "Saved layout", tables: sailing.tables, updated_at: "" }] : { id: "t1", name: "x", tables: [], updated_at: "" };
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) json = [sailing];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1400 });
  await openLayouts(page);
  const planner = page.locator(".rx-buffet-planner");
  const shape = planner.locator('[data-section="B2"]').first().locator("rect, polygon").first();
  await shape.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shape.click();
  const editor = planner.locator(".rx-section-editor");
  await editor.getByRole("button", { name: "เพิ่มโต๊ะ 4 ที่นั่ง" }).click();
  const spots = await editor.getByRole("button", { name: /^โต๊ะ B2-/ }).evaluateAll((els) =>
    els.map((el) => {
      const m = el.getAttribute("aria-label")!.match(/X (\d+), Y (\d+)/)!;
      return { id: el.getAttribute("aria-label")!.split(" ")[1], x: Number(m[1]), y: Number(m[2]) };
    }),
  );
  expect(spots).toHaveLength(16);
  const added = spots.find((spot) => spot.id === "B2-16")!;
  expect(added.x).toBeGreaterThanOrEqual(200);
  expect(added.x).toBeLessThanOrEqual(800);
  for (const other of spots.filter((spot) => spot.id !== "B2-16"))
    expect(Math.abs(other.x - added.x) >= 44 || Math.abs(other.y - added.y) >= 34, `overlaps ${other.id}`).toBe(true);
});

test("the layout built on the Section layouts page is saved as a template with its sections", async ({ page }) => {
  const saved: Record<string, unknown>[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/table-templates") && request.method() === "POST") {
      saved.push(request.postDataJSON());
      json = { id: "t9", name: "Gala", tables: [], updated_at: "" };
    } else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto("/dashboard#layouts");
  await expect(page.getByRole("tab", { name: "ผังโซนเรือ" })).toHaveAttribute("aria-selected", "true");
  const planner = page.locator(".rx-buffet-planner");
  const pick = async (code: string) => {
    const shape = planner.locator(`[data-section="${code}"]`).first().locator("rect, polygon").first();
    await shape.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const spot = await spotOn(shape, code);
    await shape.click({ position: { x: spot.relX, y: spot.relY } });
  };
  await pick("B2");
  await planner.getByLabel("โต๊ะ 4 ที่นั่ง (ตัว)").fill("3");
  await planner.getByLabel("โต๊ะ 2 ที่นั่ง (ตัว)").fill("1");
  await planner.getByLabel("ราคาโต๊ะ 4 ที่นั่ง (บาท)").fill("4800");
  await planner.getByLabel("ราคาโต๊ะ 2 ที่นั่ง (บาท)").fill("2600");
  await planner.getByLabel("ราคาต่อที่นั่ง (บาท)").fill("1200");
  await planner.getByRole("button", { name: "สร้างโต๊ะของโซนนี้" }).click();
  const layouts = page.locator(".rx-section-layouts");
  await layouts.getByLabel("ชื่อเทมเพลตใหม่").fill("Gala");
  await layouts.getByRole("button", { name: "บันทึกผังปัจจุบันเป็นเทมเพลต" }).click();
  await expect.poll(() => saved.length).toBe(1);
  const tables = saved[0].tables as { id: string; section: string; side: string; seats: number }[];
  expect(tables.map((table) => [table.id, table.section, table.side, table.seats])).toEqual([
    ["B2-01", "B2", "right", 4],
    ["B2-02", "B2", "right", 4],
    ["B2-03", "B2", "right", 4],
    ["B2-04", "B2", "right", 2],
  ]);
});

test("dragging the selected section on the plan moves all its tables together, and stays in bounds", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tables = [
    ...generateSectionTables(sectionById("B2")!, { fours: 4, twos: 0, fourPrice: 480000, twoPrice: 0, seatPrice: 120000 }),
    ...generateSectionTables(sectionById("A1")!, { fours: 4, twos: 0, fourPrice: 480000, twoPrice: 0, seatPrice: 120000 }),
  ];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/dashboard/admin/table-templates")) json = [{ id: "t1", name: "Saved layout", tables, updated_at: "" }];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1600 });
  await page.goto("/dashboard#layouts");
  const layouts = page.locator(".rx-section-layouts");
  await layouts.getByLabel("เทมเพลตที่บันทึกไว้").selectOption("t1");
  await layouts.getByRole("button", { name: "โหลดมาแก้ไข" }).click();
  const planner = page.locator(".rx-buffet-planner");
  const positions = async (code: string) =>
    planner.locator(`.rx-buffet-decks [data-table^="${code}-"]`).evaluateAll((els) =>
      els.slice(0, 4).map((el) => {
        const r = el.querySelector("rect")!;
        return [Number(r.getAttribute("x")), Number(r.getAttribute("y"))];
      }),
    );
  const zone = (code: string) => planner.locator(`.rx-buffet-decks [data-section="${code}"]`).first();
  const dragZone = async (code: string, dx: number, dy: number) => {
    const shape = zone(code).locator("rect, polygon").first();
    await shape.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const { x, y } = await spotOn(shape, code);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  };

  // A plain click only selects.
  const before = await positions("B2");
  await zone("B2").locator("rect, polygon").first().click();
  await expect(zone("B2")).toHaveAttribute("data-active", "true");
  expect(await positions("B2")).toEqual(before);

  // Dragging moves every table of the section by the same amount (down towards the middle).
  await dragZone("B2", 0, 60);
  const after = await positions("B2");
  const shifts = after.map((p, i) => [p[0] - before[i][0], p[1] - before[i][1]]);
  expect(shifts.every((s) => s[0] === shifts[0][0] && s[1] === shifts[0][1])).toBe(true);
  expect(shifts[0][1]).toBeGreaterThan(0);
  expect(await positions("A1")).not.toEqual([]);
  await expect(zone("B2")).toHaveAttribute("data-active", "true");

  // Far beyond the edge: the section stops at the allowed area instead of leaving it.
  await dragZone("B2", 900, 900);
  const far = await planner.locator('.rx-buffet-decks [data-table^="B2-"] rect').evaluateAll((els) =>
    els.map((el) => [Number(el.getAttribute("x")) + Number(el.getAttribute("width")) / 2, Number(el.getAttribute("y")) + Number(el.getAttribute("height")) / 2]),
  );
  for (const [x, y] of far) {
    expect(x).toBeLessThanOrEqual(800);
    expect(y).toBeLessThanOrEqual(470);
  }

  // The limit is explained instead of the drag silently doing nothing.
  await expect(planner.locator(".rx-drag-blocked")).toContainText("ขวา");
  await expect(planner.locator(".rx-drag-blocked")).toContainText("ล่าง");
  await dragZone("B2", -40, 0);
  await expect(planner.locator(".rx-drag-blocked")).toHaveCount(0);

  // The arrow pad in the corner moves the selected section by 10 units a click.
  const pad = planner.getByRole("group", { name: /ย้ายโซน B2/ });
  const b2 = async () => (await positions("B2"))[0];
  await dragZone("B2", 0, -400);
  const start = await b2();
  await pad.getByRole("button", { name: "ย้ายโซน B2 ซ้าย", exact: true }).click();
  expect(await b2()).toEqual([start[0] - 10, start[1]]);
  await pad.getByRole("button", { name: "ย้ายโซน B2 ลง", exact: true }).click();
  expect(await b2()).toEqual([start[0] - 10, start[1] + 10]);
  await pad.getByRole("button", { name: "ย้ายโซน B2 ขึ้น", exact: true }).click();
  await pad.getByRole("button", { name: "ย้ายโซน B2 ขวา", exact: true }).click();
  expect(await b2()).toEqual(start);
  // At the top edge the up arrow is disabled.
  await dragZone("B2", 0, -400);
  await expect(pad.getByRole("button", { name: "ย้ายโซน B2 ขึ้น", exact: true })).toBeDisabled();
  await expect(pad.getByRole("button", { name: "ย้ายโซน B2 ลง", exact: true })).toBeEnabled();

  // The arrowhead area follows its tables when the bow section is moved.
  const a1Before = (await zone("A1").locator("polygon").first().boundingBox())!;
  await dragZone("A1", 40, 0);
  const a1After = (await zone("A1").locator("polygon").first().boundingBox())!;
  expect(a1After.x).toBeGreaterThan(a1Before.x + 10);
  expect(errors).toEqual([]);
});

test("the size buttons make a section wider, narrower, taller or shorter, inside the allowed area", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tables = generateSectionTables(sectionById("B2")!, { fours: 4, twos: 0, fourPrice: 480000, twoPrice: 0, seatPrice: 120000 });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/dashboard/admin/table-templates")) json = [{ id: "t1", name: "Saved layout", tables, updated_at: "" }];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1600 });
  await page.goto("/dashboard#layouts");
  const layouts = page.locator(".rx-section-layouts");
  await layouts.getByLabel("เทมเพลตที่บันทึกไว้").selectOption("t1");
  await layouts.getByRole("button", { name: "โหลดมาแก้ไข" }).click();
  const planner = page.locator(".rx-buffet-planner");
  const shape = planner.locator('[data-section="B2"]').first().locator("rect, polygon").first();
  await shape.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shape.click();

  const centres = async () =>
    planner.locator('.rx-buffet-decks [data-table^="B2-"] rect').evaluateAll((els) =>
      els.map((el) => [Number(el.getAttribute("x")) + Number(el.getAttribute("width")) / 2, Number(el.getAttribute("y")) + Number(el.getAttribute("height")) / 2]),
    );
  const spanX = async () => {
    const xs = (await centres()).map((c) => c[0]);
    return Math.max(...xs) - Math.min(...xs);
  };
  const size = (name: RegExp) => planner.getByRole("button", { name: new RegExp(`ขนาดโซน B2.*(${name.source})`) });
  const before = await spanX();

  await size(/กว้างขึ้น/).click();
  expect(await spanX()).toBe(before + 20);
  await size(/แคบลง/).click();
  await size(/แคบลง/).click();
  expect(await spanX()).toBe(before - 20);

  // B2 has two rows of two: height changes the gap between the rows, in steps of 20.
  const spanY = async () => {
    const ys = (await centres()).map((c) => c[1]);
    return Math.max(...ys) - Math.min(...ys);
  };
  const rowGap = await spanY();
  await size(/สูงขึ้น/).click();
  expect(await spanY()).toBe(rowGap + 20);
  await size(/เตี้ยลง/).click();
  expect(await spanY()).toBe(rowGap);
  // Shortening stops before the two rows touch.
  for (let i = 0; i < 10; i++) {
    if (await size(/เตี้ยลง/).isDisabled()) break;
    await size(/เตี้ยลง/).click();
  }
  await expect(size(/เตี้ยลง/)).toBeDisabled();
  expect(await spanY()).toBeGreaterThanOrEqual(34);

  // Tables never end up on top of each other: narrowing stops before they touch.
  for (let i = 0; i < 20; i++) {
    if (await size(/แคบลง/).isDisabled()) break;
    await size(/แคบลง/).click();
  }
  await expect(size(/แคบลง/)).toBeDisabled();
  const pts = await centres();
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++)
      expect(Math.abs(pts[i][0] - pts[j][0]) >= 46 || Math.abs(pts[i][1] - pts[j][1]) >= 34, `tables ${i} and ${j} overlap`).toBe(true);

  // Widening stays inside X 200-800.
  for (let i = 0; i < 40; i++) {
    if (await size(/กว้างขึ้น/).isDisabled()) break;
    await size(/กว้างขึ้น/).click();
  }
  const wide = (await centres()).map((c) => c[0]);
  expect(Math.min(...wide)).toBeGreaterThanOrEqual(200);
  expect(Math.max(...wide)).toBeLessThanOrEqual(800);
  expect(errors).toEqual([]);
});

test("a section with no tables yet can be dragged and resized, and its tables are generated where it was left", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1600 });
  await page.goto("/dashboard#layouts");
  const planner = page.locator(".rx-buffet-planner");
  const zone = planner.locator('.rx-buffet-decks [data-section="B2"]').first();
  const shape = zone.locator("rect, polygon").first();
  await shape.evaluate((el) => el.scrollIntoView({ block: "center" }));

  // Pick it, then move it with the arrows: the planned area follows.
  await shape.click();
  const pad = planner.locator(".rx-section-pad");
  const before = (await shape.boundingBox())!;
  await pad.getByRole("button", { name: "ย้ายโซน B2 ลง", exact: true }).click();
  const moved = (await shape.boundingBox())!;
  expect(moved.y).toBeGreaterThan(before.y);

  // Dragging works too.
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2);
  await page.mouse.down();
  await page.mouse.move(moved.x + moved.width / 2 - 60, moved.y + moved.height / 2, { steps: 6 });
  await page.mouse.up();
  const dragged = (await shape.boundingBox())!;
  expect(dragged.x).toBeLessThan(moved.x - 5);

  // Resizing changes the planned width.
  await pad.getByRole("button", { name: "ขนาดโซน B2: กว้างขึ้น" }).first().click();
  const wide = (await shape.boundingBox())!;
  expect(wide.width).toBeGreaterThan(dragged.width);

  // Generating puts the tables inside the area as it was left.
  const fieldset = planner.locator("fieldset");
  await fieldset.getByLabel("ราคาโต๊ะ 4 ที่นั่ง (บาท)").fill("4800");
  await fieldset.getByLabel("ราคาต่อที่นั่ง (บาท)").fill("1200");
  await fieldset.getByRole("button", { name: "สร้างโต๊ะของโซนนี้" }).click();
  const tableXs = await planner
    .locator('.rx-buffet-decks [data-table^="B2-"]')
    .evaluateAll((els) => els.map((el) => Number(el.querySelector("rect")!.getAttribute("x"))));
  expect(tableXs.length).toBeGreaterThan(0);
  expect(Math.min(...tableXs)).toBeLessThan(305);
  expect(errors).toEqual([]);
});

test("A1 is one single shape and the bow can be moved left of x 200", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tables = generateSectionTables(sectionById("A1")!, { fours: 6, twos: 0, fourPrice: 480000, twoPrice: 0, seatPrice: 120000 });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/dashboard/admin/table-templates")) json = [{ id: "t1", name: "Saved layout", tables, updated_at: "" }];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1600 });
  await openLayouts(page);
  const planner = page.locator(".rx-buffet-planner");
  const zone = planner.locator('.rx-buffet-decks [data-section="A1"]').first();
  await zone.evaluate((el) => el.scrollIntoView({ block: "center" }));
  // One outline around the whole arrowhead, not one per rim.
  await expect(zone.locator("polygon, rect")).toHaveCount(1);
  const polygon = zone.locator("polygon");
  const spot = await spotOn(polygon, "A1");
  await polygon.click({ position: { x: spot.relX, y: spot.relY } });
  const xs = () =>
    planner
      .locator('.rx-buffet-decks [data-table^="A1-"]')
      .evaluateAll((els) => els.map((el) => Number(el.querySelector("rect")!.getAttribute("x"))));
  const before = Math.min(...(await xs()));
  const pad = planner.locator(".rx-section-pad");
  const left = pad.getByRole("button", { name: "ย้ายโซน A1 ซ้าย", exact: true });
  await expect(left).toBeEnabled();
  await left.click();
  await left.click();
  expect(Math.min(...(await xs()))).toBeLessThan(before - 15);
  expect(errors).toEqual([]);
});

test("after picking a section its tables can be dragged one by one on the main plan", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tables = generateSectionTables(sectionById("B2")!, { fours: 4, twos: 0, fourPrice: 480000, twoPrice: 0, seatPrice: 120000 });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/dashboard/admin/table-templates")) json = [{ id: "t1", name: "Saved layout", tables, updated_at: "" }];
    else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1600 });
  await openLayouts(page);
  const planner = page.locator(".rx-buffet-planner");
  const decks = planner.locator(".rx-buffet-decks");
  const pos = async (id: string) =>
    decks.locator(`[data-table="${id}"]`).first().evaluate((el) => {
      const r = el.querySelector("rect")!;
      return [Number(r.getAttribute("x")), Number(r.getAttribute("y"))];
    });
  const first = decks.locator('[data-table="B2-01"]').first();
  const second = await pos("B2-02");
  // Before a section is picked the tables cannot be grabbed.
  const shape = decks.locator('[data-section="B2"]').first().locator("rect, polygon").first();
  await shape.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const spot = await spotOn(shape, "B2");
  await shape.click({ position: { x: spot.relX, y: spot.relY } });
  const before = await pos("B2-01");
  const box = (await first.locator("rect").first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 6 });
  await page.mouse.up();
  const after = await pos("B2-01");
  expect(after[1]).toBeGreaterThan(before[1] + 20);
  expect(await pos("B2-02")).toEqual(second);
  // The section stays picked and the table is selected in "Adjust section" too.
  await expect(decks.locator('[data-section="B2"]').first()).toHaveAttribute("data-active", "true");
  await expect(planner.locator(".rx-section-editor")).toContainText("B2-01");
  expect(errors).toEqual([]);
});

test("saving a sailing that is not ready says exactly what is missing, next to the Save button", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let posts = 0;
  const sailing = {
    id: "s1", vessel_id: "unicorn", title: "QA sailing", departure_at: null, boarding_at: null,
    pier: "", status: "draft", revision: 1, verified: false, extras: [],
    tables: [{ id: "B1-01", section: "B1", side: "left", deck: "upper", seats: 6, price: 0, available: true, x: 310, y: 460 }],
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises")) json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/table-templates")) json = [];
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) {
      if (route.request().method() === "POST") {
        posts++;
        await route.fulfill({ status: 400, json: { error: "เซิร์ฟเวอร์ปฏิเสธ" } });
        return;
      }
      json = [sailing];
    } else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /QA sailing/ }).click();
  const save = page.getByRole("button", { name: "บันทึกรอบเรือ" });
  await save.click();
  const box = page.locator(".rx-save-problems");
  await expect(box).toBeVisible();
  await expect(box).toContainText("2 หรือ 4 ที่นั่ง");
  await expect(box).toContainText("ใส่ราคาโต๊ะ");
  expect(posts).toBe(0);
  // Publishing asks for more.
  await page.getByLabel("สถานะรอบ").selectOption("published");
  await save.click();
  await expect(box).toContainText("ยืนยันข้อมูลแล้ว");
  await expect(box).toContainText("เวลาออกเรือ");
  await expect(box).toContainText("ท่าเรือ");
  expect(posts).toBe(0);
  expect(errors).toEqual([]);
});

test("a ready sailing is sent to the server, and a refusal from the server is shown next to the Save button", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let posts = 0;
  const sailing = {
    id: "s1", vessel_id: "unicorn", title: "QA sailing", departure_at: null, boarding_at: null,
    pier: "Asiatique", status: "draft", revision: 1, verified: false, extras: [],
    tables: [{ id: "B1-01", section: "B1", side: "left", deck: "upper", seats: 4, price: 480000, available: true, x: 310, y: 460 }],
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises")) json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/table-templates")) json = [];
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) {
      if (route.request().method() === "POST") {
        posts++;
        await route.fulfill(
          posts === 1
            ? { status: 400, json: { error: "เซิร์ฟเวอร์ปฏิเสธข้อมูลนี้" } }
            : { status: 409, json: { error: "รายการเปลี่ยนแปลงหรือโควตาไม่เพียงพอ" } },
        );
        return;
      }
      json = [sailing];
    } else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /QA sailing/ }).click();
  await page.getByRole("button", { name: "บันทึกรอบเรือ" }).click();
  const box = page.locator(".rx-save-problems");
  await expect(box).toContainText("บันทึกรอบเรือไม่สำเร็จ");
  await expect(box).toContainText("เซิร์ฟเวอร์ปฏิเสธข้อมูลนี้");
  expect(posts).toBe(1);
  // A conflict is explained: someone else changed the sailing, or it already has reservations.
  await page.getByRole("button", { name: "บันทึกรอบเรือ" }).click();
  await expect(box).toContainText("มีผู้จองแล้ว");
  await expect(box).toContainText("รีโหลด");
  expect(posts).toBe(2);
  expect(errors).toEqual([]);
});

test("in English a server refusal keeps its reason instead of a bare 'Request failed'", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("riverlife.language", "en"));
  const sailing = {
    id: "s1", vessel_id: "unicorn", title: "QA sailing", departure_at: null, boarding_at: null,
    pier: "Asiatique", status: "draft", revision: 1, verified: false, extras: [],
    tables: [{ id: "B1-01", section: "B1", side: "left", deck: "upper", seats: 4, price: 480000, available: true, x: 310, y: 460 }],
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/auth/me")) json = { authenticated: true, name: "QA", email: "a@qa.test", role: "admin" };
    else if (path.endsWith("/event")) json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises")) json = [{ id: "unicorn", name: "Unicorn", th: "", pier: "", time: "", crop: "", description: "", english: "" }];
    else if (path.endsWith("/dashboard/admin/table-templates")) json = [];
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) {
      if (route.request().method() === "POST") {
        await route.fulfill({ status: 400, json: { error: "ข้อความที่ไม่มีคำแปล" } });
        return;
      }
      json = [sailing];
    } else if (path.endsWith("/dashboard/admin")) json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations")) json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /QA sailing/ }).click();
  await page.getByRole("button", { name: "Save sailing" }).click();
  const box = page.locator(".rx-save-problems");
  await expect(box).toContainText("HTTP 400");
  await expect(box).toContainText("ข้อความที่ไม่มีคำแปล");
  expect(errors).toEqual([]);
});
