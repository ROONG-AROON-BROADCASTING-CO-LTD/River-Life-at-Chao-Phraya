import { test, expect } from "@playwright/test";
// Fully mocked API: no database writes, safe to run against any dev server.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});
test("admin drags tables on the plan and previews the customer view", async ({
  page,
}) => {
  const errors: string[] = [];
  const saves: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const table = (id: string, deck: string, x: number, y: number) => ({
    id,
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
      table("U01", "upper", 300, 150),
      table("U02", "upper", 500, 410),
      table("L01", "lower", 300, 150),
    ],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && path.endsWith("/cruises/sailings"))
      saves.push(request.method());
    let json: unknown = [];
    if (path.endsWith("/auth/me"))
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
  await page.getByRole("button", { name: /QA sailing/ }).click();

  const plan = page.getByRole("group", {
    name: /Vessel plan for placing tables|ผังเรือสำหรับจัดโต๊ะ/,
  });
  await expect(plan).toBeVisible();
  // The sticky step bar and save bar can cover the plan edges; centre it first.
  await plan.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const u01 = plan.getByRole("button", { name: /U01/ });
  await expect(u01).toHaveAttribute("aria-label", /X 300, Y 150/);

  // Drag across the plan: coordinates change and the numeric fields follow.
  const area = (await plan.boundingBox())!;
  const start = (await u01.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.7, area.y + area.height * 0.7, {
    steps: 6,
  });
  await page.mouse.up();
  const label = (await u01.getAttribute("aria-label"))!;
  expect(label).not.toMatch(/X 300, Y 150/);
  const x = Number(label.match(/X (\d+)/)![1]);
  expect(x).toBeGreaterThan(550);
  await expect(
    page.locator('#rx-admin-table-0 input[type="number"]').first(),
  ).toHaveValue(String(x));

  // Keyboard nudge.
  await u01.focus();
  await page.keyboard.press("ArrowLeft");
  // The default grid is 20 units wide, so one arrow press is one grid cell.
  await expect(u01).toHaveAttribute("aria-label", new RegExp(`X ${x - 20},`));

  // Deck switch only lists that deck's tables.
  await page
    .getByRole("button", { name: /Lower deck|ชั้นล่าง/ })
    .first()
    .click();
  await expect(plan.getByRole("button", { name: /L01/ })).toBeVisible();
  await expect(plan.getByRole("button", { name: /U01/ })).toHaveCount(0);

  // Customer preview: switching views must not submit (save) the sailing form.
  await page.locator(".rx-seating-preview summary").click();
  for (const view of [
    /Table list|รายการโต๊ะ/,
    /Vessel 3D|เรือ 3D/,
    /Deck plan|ผังละเอียด/,
  ])
    await page.getByRole("button", { name: view }).first().click();
  await page.waitForTimeout(500);
  expect(saves).toEqual([]);
  expect(errors).toEqual([]);
});
