import { test, expect, type Page } from "@playwright/test";
// Fully mocked API: no database writes, safe to run against any dev server.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});

type Table = Record<string, unknown>;
const table = (id: string, deck: string, x: number, y: number): Table => ({
  id,
  deck,
  seats: 4,
  price: 480000,
  seat_price: 0,
  max_extra_seats: 0,
  available: true,
  x,
  y,
});

async function open(page: Page, templates: Table[], posts: unknown[]) {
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
    // U01 is off the 20-unit grid on purpose.
    tables: [table("U01", "upper", 307, 153), table("U02", "upper", 500, 410)],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let json: unknown = [];
    if (path.endsWith("/dashboard/admin/table-templates")) {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        posts.push(body);
        const saved = {
          ...body,
          id: body.id || `tpl-${templates.length + 1}`,
          updated_at: "2026-01-01T00:00:00Z",
        };
        templates.push(saved);
        json = saved;
      } else json = templates;
    } else if (path.endsWith("/auth/me"))
      json = {
        authenticated: true,
        name: "QA",
        email: "a@qa.test",
        role: "admin",
      };
    else if (path.endsWith("/event"))
      json = { title: "QA", zones: [], demo: true };
    else if (path.endsWith("/cruises"))
      json = [
        {
          id: "unicorn",
          name: "Unicorn",
          th: "",
          pier: "",
          time: "",
          crop: "",
          description: "",
          english: "",
        },
      ];
    else if (path.endsWith("/dashboard/admin/cruises/sailings"))
      json = [sailing];
    else if (path.endsWith("/dashboard/admin"))
      json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations"))
      json = { items: [], next_cursor: "" };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto("/dashboard");
  await page.evaluate(() => localStorage.removeItem("riverlife.seating.grid"));
  await page.getByRole("button", { name: /QA sailing/ }).click();
  const plan = page.getByRole("group", {
    name: /Vessel plan for placing tables|ผังเรือสำหรับจัดโต๊ะ/,
  });
  await expect(plan).toBeVisible();
  await plan.evaluate((el) => el.scrollIntoView({ block: "center" }));
  return plan;
}

const coords = async (page: Page, plan: ReturnType<Page["locator"]>, id: string) => {
  const label = (await plan
    .getByRole("button", { name: new RegExp(id) })
    .getAttribute("aria-label"))!;
  const m = label.match(/X (\d+), Y (\d+)/)!;
  return { x: Number(m[1]), y: Number(m[2]) };
};

async function dragTo(page: Page, plan: ReturnType<Page["locator"]>, id: string, fx: number, fy: number) {
  const area = (await plan.boundingBox())!;
  const box = (await plan.getByRole("button", { name: new RegExp(id) }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * fx, area.y + area.height * fy, { steps: 6 });
  await page.mouse.up();
}

test("tables snap to the grid, which can be hidden, resized or turned off", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const plan = await open(page, [], []);
  const grid = page.getByTestId("seating-grid");
  const snapBox = page.getByLabel(/Snap tables to grid|จัดโต๊ะให้ตรงตาราง/);
  const showBox = page.getByLabel(/Show grid|แสดงตาราง/);
  const size = page.getByLabel(/Grid size|ขนาดช่อง/);

  // On by default: grid visible and drags land on its cells (origin 200,110).
  await expect(snapBox).toBeChecked();
  await expect(grid).toHaveAttribute("fill", "url(#rx-grid)");
  await dragTo(page, plan, "U02", 0.63, 0.57);
  let p = await coords(page, plan, "U02");
  expect((p.x - 200) % 20).toBe(0);
  expect((p.y - 110) % 20).toBe(0);

  // Hiding the lines does not stop snapping.
  await showBox.uncheck();
  await expect(grid).toHaveAttribute("fill", "none");
  await dragTo(page, plan, "U02", 0.57, 0.49);
  p = await coords(page, plan, "U02");
  expect((p.x - 200) % 20).toBe(0);
  expect((p.y - 110) % 20).toBe(0);
  await showBox.check();

  // A bigger grid snaps to bigger cells, and the arrow keys move one cell.
  await size.selectOption("50");
  await dragTo(page, plan, "U02", 0.66, 0.6);
  p = await coords(page, plan, "U02");
  expect((p.x - 200) % 50).toBe(0);
  expect((p.y - 110) % 50).toBe(0);
  await plan.getByRole("button", { name: /U02/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(plan.getByRole("button", { name: /U02/ })).toHaveAttribute(
    "aria-label",
    new RegExp(`X ${Math.min(800, p.x + 50)},`),
  );

  // The off-grid table is pulled onto the grid in one click.
  expect(await coords(page, plan, "U01")).toEqual({ x: 307, y: 153 });
  await page.getByRole("button", { name: /Snap all tables to grid|จัดทุกโต๊ะเข้าตาราง/ }).click();
  expect(await coords(page, plan, "U01")).toEqual({ x: 300, y: 160 });

  // With the grid off, the controls lock and placement is free (1-unit steps).
  await snapBox.uncheck();
  await expect(size).toBeDisabled();
  await expect(grid).toHaveAttribute("fill", "none");
  await plan.getByRole("button", { name: /U01/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(plan.getByRole("button", { name: /U01/ })).toHaveAttribute("aria-label", /X 310,/);

  // The choice is remembered.
  await page.reload();
  await page.getByRole("button", { name: /QA sailing/ }).click();
  await expect(snapBox).not.toBeChecked();
  expect(errors).toEqual([]);
});

test("layouts can be saved as templates and loaded into a sailing", async ({ page }) => {
  const posts: any[] = [];
  const templates: Table[] = [
    {
      id: "tpl-0",
      name: "Gala night",
      updated_at: "2026-01-01T00:00:00Z",
      tables: [table("G01", "upper", 400, 200), table("G02", "upper", 600, 300), table("G03", "lower", 500, 250)],
    },
  ];
  page.on("dialog", (d) => void d.accept());
  const plan = await open(page, templates, posts);
  await page.locator(".rx-layout-templates summary").click();

  // Save the current layout under a new name.
  await page.getByLabel(/Template name|ชื่อเทมเพลตใหม่/).fill("Dinner cruise");
  await page.getByRole("button", { name: /Save current layout|บันทึกผังปัจจุบันเป็นเทมเพลต/ }).click();
  await expect(page.getByRole("status").filter({ hasText: /Template saved|บันทึกเทมเพลตแล้ว/ })).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0].name).toBe("Dinner cruise");
  expect(posts[0].id).toBe("");
  expect(posts[0].tables.map((t: Table) => t.id)).toEqual(["U01", "U02"]);

  // Load the older template: its tables replace this sailing's tables.
  await page.getByLabel(/Saved templates|เทมเพลตที่บันทึกไว้/).selectOption({ label: "Gala night (3)" });
  await page.getByRole("button", { name: /Load into this sailing|โหลดเข้ารอบนี้/ }).click();
  await expect(plan.getByRole("button", { name: /G01/ })).toBeVisible();
  await expect(plan.getByRole("button", { name: /G02/ })).toBeVisible();
  await expect(plan.getByRole("button", { name: /U01/ })).toHaveCount(0);
  await expect(page.locator('[id^="rx-admin-table-"]')).toHaveCount(3);
});
