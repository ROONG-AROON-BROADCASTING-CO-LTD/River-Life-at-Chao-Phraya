import { expect, test } from "@playwright/test";
// Fully mocked API: nothing is written to a database.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});

const at = (days: number, hour = 12) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
const fixed = (id: string, title: string, days: number, left: number) => ({
  id,
  title,
  vessel_id: "unicorn",
  status: "published",
  revision: 1,
  departure_at: at(days),
  boarding_at: at(days, 11),
  pier: "ICONSIAM",
  booking_mode: "fixed",
  tables: [
    {
      id: "U01",
      deck: "upper",
      seats: 4,
      price: 480000,
      seat_price: 120000,
      available: left > 0,
      available_seats: Array.from({ length: left }, (_, i) => `U01:${i + 1}`),
    },
  ],
  extras: [],
  sections: [],
});

test("customers browse upcoming sailings on a calendar and open the booking", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const sailings = [
    {
      ...fixed("s-concert", "Concert night", 10, 4),
      concert: { title: "Live on the river", artists: ["Band A"], description: "" },
    },
    fixed("s-full", "Sold out dinner", 12, 0),
    {
      ...fixed("s-dyn", "Dynamic dinner", 20, 0),
      booking_mode: "dynamic",
      tables: [],
      sections: [
        { id: "UP", name_th: "บน", name_en: "Upper", deck: "upper", side: "port", view: "", capacity: 20, table_step: 2, max_party: 6, seat_price: 90000, sort_order: 1, remaining: 18 },
      ],
    },
  ];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith("/auth/me")
      ? { authenticated: false }
      : path.endsWith("/sailings")
        ? sailings
        : path.endsWith("/event")
          ? { title: "QA", zones: [], demo: true }
          : [];
    await route.fulfill({ json });
  });
  await page.goto("/upcoming-cruises");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // Every upcoming sailing is listed with availability and a starting price.
  const cards = page.locator(".uc-card");
  await expect(cards).toHaveCount(3);
  const concert = page.locator('[data-sailing="s-concert"]');
  await expect(concert).toContainText("Live on the river");
  await expect(concert).toContainText("Band A");
  await expect(concert).toContainText("1,200");
  await expect(page.locator('[data-sailing="s-full"] .uc-book')).toBeDisabled();
  await expect(page.locator('[data-sailing="s-dyn"]')).toContainText("900");
  await expect(page.locator('[data-sailing="s-dyn"] .uc-book')).toBeEnabled();

  // The calendar marks sailing days: open (green) and sold out (red); other days are inert.
  const open = page.locator(".uc-day.is-open");
  const full = page.locator(".uc-day.is-full");
  expect(await open.count()).toBeGreaterThan(0);
  expect(await full.count()).toBeGreaterThan(0);
  await expect(page.locator(".uc-day.is-none").first()).toBeDisabled();

  // Picking a day narrows the list to that day.
  await open.first().click();
  await expect(cards).toHaveCount(1);
  await page.getByRole("button", { name: /Show all sailings|ดูทุกรอบ/ }).click();
  await expect(cards).toHaveCount(3);

  // Booking opens the live booking page on that sailing.
  await concert.locator(".uc-book").click();
  await expect(page).toHaveURL(/\/booking\?sailing=s-concert/);
  expect(errors).toEqual([]);
});

test("an empty calendar says so", async ({ page }) => {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({
      json: path.endsWith("/auth/me")
        ? { authenticated: false }
        : path.endsWith("/event")
          ? { title: "QA", zones: [], demo: true }
          : [],
    });
  });
  await page.goto("/upcoming-cruises");
  await expect(page.getByRole("status").filter({ hasText: /ยังไม่มีรอบ|No sailings/ })).toBeVisible();
});

test("the concert page lists other sailings and links to the calendar", async ({ page }) => {
  const day = (n: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    d.setUTCHours(12, 0, 0, 0);
    return d.toISOString();
  };
  const sailing = (id: string, n: number) => ({
    id,
    title: `Sailing ${id}`,
    vessel_id: "unicorn",
    status: "published",
    revision: 1,
    departure_at: day(n),
    boarding_at: day(n),
    pier: "ICONSIAM",
    tables: [{ id: "U01", deck: "upper", seats: 4, price: 480000, seat_price: 120000, available: true, available_seats: ["U01:1", "U01:2"] }],
    extras: [],
  });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({
      json: path.endsWith("/auth/me")
        ? { authenticated: false }
        : path.endsWith("/sailings")
          ? [sailing("current", 5), sailing("a", 8), sailing("b", 9), sailing("c", 10), sailing("d", 11)]
          : path.endsWith("/event")
            ? { title: "QA", zones: [], demo: true, sailing_id: "current", date: day(5).slice(0, 10) }
            : [],
    });
  });
  await page.goto("/concert");
  const other = page.locator(".uc-other");
  await expect(other).toBeVisible();
  // The sailing on this page is left out and only the next three are shown.
  await expect(other.locator(".uc-card")).toHaveCount(3);
  await expect(other.locator('[data-sailing="current"]')).toHaveCount(0);
  await other.locator('[data-sailing="a"] .uc-book').click();
  await expect(page).toHaveURL(/\/booking\?sailing=a/);
  await page.goto("/concert");
  await page.locator(".uc-more").click();
  await expect(page).toHaveURL(/\/upcoming-cruises/);
  await expect(page.locator(".uc-card")).toHaveCount(5);
});
