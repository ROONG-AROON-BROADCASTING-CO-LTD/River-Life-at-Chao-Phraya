import { bookChairToReview } from "./helpers/buffet";
import { expect, test } from "@playwright/test";
// Fully mocked API: nothing is written to a database.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});

const builtins = [
  {
    id: "food",
    name_th: "อาหาร",
    name_en: "Food",
    builtin: true,
    archived: false,
    items: 0,
    sort_order: 10,
  },
  {
    id: "wine",
    name_th: "ไวน์",
    name_en: "Wine",
    builtin: true,
    archived: false,
    items: 0,
    sort_order: 20,
  },
];

test("admin hub tabs, new categories and the sticky save bar", async ({
  page,
}) => {
  const errors: string[] = [];
  const categoryPosts: Array<Record<string, unknown>> = [];
  const sailingPosts: unknown[] = [];
  let importPosts = 0;
  const categories = [...builtins];
  page.on("pageerror", (e) => errors.push(e.message));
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
    tables: [],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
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
    else if (path.endsWith("/dashboard/admin/cruises/sailings")) {
      if (request.method() === "POST") {
        sailingPosts.push(request.postDataJSON());
        json = { ...sailing, ...request.postDataJSON(), revision: 2 };
      } else json = [sailing];
    } else if (path.endsWith("/dashboard/admin"))
      json = { bookings: [], zones: [], demo: true };
    else if (path.endsWith("/cruises/reservations"))
      json = { items: [], next_cursor: "" };
    else if (path.endsWith("/dashboard/admin/menu-categories")) {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        categoryPosts.push(body);
        categories.push({
          id: "desserts",
          name_th: body.name_th,
          name_en: body.name_en,
          builtin: false,
          archived: false,
          items: 0,
          sort_order: 100,
        });
        json = categories[categories.length - 1];
      } else json = categories;
    } else if (path.endsWith("/menu-items/import-sailings")) {
      importPosts += 1;
      json = { added: 2, existing: 1, skipped: 0 };
    } else if (path.endsWith("/dashboard/admin/menu-items")) json = [];
    else if (path.endsWith("/dashboard/admin/cruises/images")) json = [];
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto("/dashboard");

  // Tabs: sailings first, the address keeps the chosen tab.
  const sailingsTab = page.getByRole("tab", { name: "รอบเรือและเมนู" });
  await expect(sailingsTab).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "การจองและการชำระเงิน" }).click();
  await expect(page).toHaveURL(/#payments$/);
  await expect(sailingsTab).toHaveAttribute("aria-selected", "false");
  await page.reload();
  await expect(
    page.getByRole("tab", { name: "การจองและการชำระเงิน" }),
  ).toHaveAttribute("aria-selected", "true");
  await sailingsTab.click();
  await expect(page).toHaveURL(/#sailings$/);

  // The sailing list shows a readable status, not the raw word.
  await expect(page.locator(".rx-admin-item .rx-badge")).toHaveText("ฉบับร่าง");
  await page.getByRole("button", { name: /QA sailing/ }).click();
  await expect(page.locator(".rx-savebar")).toContainText("บันทึกแล้ว");
  await page.locator("#admin-title").fill("QA sailing renamed");
  await expect(page.locator(".rx-savebar")).toContainText(
    "มีการแก้ไขที่ยังไม่บันทึก",
  );

  // Add a category. Enter in its fields must not submit the sailing form.
  await page.locator(".rx-categories summary").click();
  await page.getByLabel("ชื่อหมวด (ไทย)").fill("ของหวาน");
  await page.getByLabel("ชื่อหมวด (อังกฤษ)").fill("Desserts");
  await page.getByLabel("ชื่อหมวด (อังกฤษ)").press("Enter");
  await expect.poll(() => categoryPosts.length).toBe(1);
  expect(categoryPosts[0]).toMatchObject({
    name_th: "ของหวาน",
    name_en: "Desserts",
  });
  expect(sailingPosts).toHaveLength(0);
  await expect(page.locator(".rx-categories")).toContainText(
    "เพิ่มหมวดหมู่แล้ว",
  );

  // Enter in the library search must not save the sailing either.
  await page.locator(".rx-library summary").click();
  await page.getByRole("searchbox", { name: "ค้นหาเมนู" }).press("Enter");
  expect(sailingPosts).toHaveLength(0);

  // One click copies the extras already on sailings into the library.
  await page
    .getByRole("button", { name: "นำเข้าบริการเสริมจากรอบเรือที่มีอยู่" })
    .click();
  await expect(page.locator(".rx-library")).toContainText(
    "นำเข้าแล้ว 2 รายการ · มีในคลังอยู่แล้ว 1 · ข้าม 0",
  );
  expect(importPosts).toBe(1);
  expect(sailingPosts).toHaveLength(0);

  // Unsaved edits survive a visit to another tab.
  await page.getByRole("tab", { name: "การจองและการชำระเงิน" }).click();
  await sailingsTab.click();
  await expect(page.locator("#admin-title")).toHaveValue("QA sailing renamed");
  await expect(page.locator(".rx-savebar")).toContainText(
    "มีการแก้ไขที่ยังไม่บันทึก",
  );

  // It is immediately available when adding an extra.
  await page
    .getByRole("button", { name: "เพิ่มบริการเสริม", exact: true })
    .click();
  const select = page.locator(".rx-extra-editor select").first();
  await expect(select.locator("option")).toHaveText([
    "อาหาร",
    "ไวน์",
    "ของหวาน",
  ]);
  await select.selectOption("desserts");
  await page
    .locator(".rx-extra-editor input")
    .first()
    .fill("Mango sticky rice");

  // Concert details and a table's extra-seat allowance are part of the sailing.
  await page.locator("#admin-concert-title").fill("Live on the river");
  await page.locator("#admin-concert-artists").fill("Band A, Band B, ");
  await page.getByRole("button", { name: "เพิ่มโต๊ะ", exact: true }).click();
  await page.getByLabel("Table 1 ID").fill("U01");
  await page.getByLabel("Table 1 price").fill("4800");
  await page.getByLabel("Table 1 seat price").fill("1200");
  await page.getByLabel("Table 1 allow extra seats").check();
  await page.getByLabel("Table 1 max extra seats").fill("2");

  // Saving clears the unsaved marker.
  await page
    .getByRole("button", { name: "บันทึกรอบเรือ", exact: true })
    .click();
  await expect(page.locator(".rx-savebar")).toContainText("บันทึกแล้ว");
  expect(sailingPosts).toHaveLength(1);
  expect(sailingPosts[0]).toMatchObject({
    concert: { title: "Live on the river", artists: ["Band A", "Band B"] },
    tables: [
      { id: "U01", price: 480000, seat_price: 120000, max_extra_seats: 2 },
    ],
  });
  expect(errors).toEqual([]);
});

test("customers see a category an admin created when the sailing sells in it", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const extra = (id: string, name: string, category: string) => ({
    id,
    name,
    category,
    price: 12000,
    remaining: 5,
    stock: 5,
    enabled: true,
  });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith("/auth/me")
      ? { authenticated: true, name: "QA", role: "user" }
      : path.endsWith("/cruise-menu-categories")
        ? [
            { id: "food", name_th: "อาหาร", name_en: "Food", archived: false },
            { id: "wine", name_th: "ไวน์", name_en: "Wine", archived: false },
            {
              id: "desserts",
              name_th: "ของหวานไทย",
              name_en: "Thai desserts",
              archived: false,
            },
            {
              id: "unused",
              name_th: "หมวดว่าง",
              name_en: "Empty one",
              archived: false,
            },
          ]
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
                tables: [
                  {
                    id: "U01",
                    deck: "upper",
                    seats: 4,
                    price: 480000,
                    seat_price: 120000,
                    available: true,
                    available_seats: ["U01:1"],
                    x: 280,
                    y: 150,
                  },
                ],
                extras: [
                  extra("f1", "QA food", "food"),
                  extra("d1", "Mango sticky rice", "desserts"),
                ],
              },
            ]
          : path.endsWith("/event")
            ? { title: "QA", zones: [], demo: true }
            : [];
    await route.fulfill({ json });
  });
  await page.goto("/booking");
  await bookChairToReview(page, "U01:1");
  const tile = page.getByRole("button", { name: "ของหวานไทย", exact: true });
  await expect(tile).toBeVisible();
  // A category with nothing on this sailing stays out of the way.
  await expect(
    page.getByRole("button", { name: "หมวดว่าง", exact: true }),
  ).toHaveCount(0);
  await tile.click();
  await expect(
    page.getByRole("heading", { name: "Mango sticky rice" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "QA food" })).toHaveCount(0);
  await page
    .getByRole("button", { name: "เพิ่ม Mango sticky rice", exact: true })
    .click();
  await expect(tile.locator(".bp-category-count")).toHaveText("1");
  expect(errors).toEqual([]);
});
