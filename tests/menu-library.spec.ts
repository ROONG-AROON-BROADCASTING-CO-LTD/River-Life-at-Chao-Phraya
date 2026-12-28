import { expect, test } from "@playwright/test";
// Fully mocked API: no database writes, safe to run against any dev server.
test.use({
  baseURL: process.env.TEST_BASE_URL || "http://localhost:3000",
  reducedMotion: "reduce",
});
test("admin reuses library items and pictures instead of re-creating them", async ({
  page,
}) => {
  const errors: string[] = [];
  const saved: unknown[] = [];
  const uploads: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const imageUrl = `/api/v1/cruise-images/${"a".repeat(64)}.png`;
  const library = [
    {
      id: "m1",
      name: "Pad Thai",
      description: "Prawns",
      category: "food",
      image: imageUrl,
      default_price: 35000,
      archived: false,
    },
  ];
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
    let status = 200;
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
    else if (path.endsWith("/dashboard/admin/menu-items")) {
      if (request.method() === "POST") {
        saved.push(request.postDataJSON());
        status = 409;
        json = { error: "มีรายการนี้ในคลังเมนูแล้ว (ชื่อและหมวดหมู่เดียวกัน)" };
      } else json = library;
    } else if (path.endsWith("/dashboard/admin/cruises/images")) {
      if (request.method() === "POST") {
        uploads.push(request.method());
        json = { url: imageUrl, id: "a".repeat(64), existing: true };
      } else
        json = [
          {
            id: "a".repeat(64),
            url: imageUrl,
            original_name: "pad.png",
            size: 9,
          },
        ];
    } else if (path.startsWith("/api/v1/cruise-images/")) {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
          "base64",
        ),
      });
      return;
    }
    await route.fulfill({ status, json });
  });
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /QA sailing/ }).click();

  // Library entry is added to the sailing with its stored price, but disabled until the admin opts in.
  await page.locator(".rx-library summary").click();
  const add = page.getByRole("button", {
    name: /Add to this sailing|เพิ่มเข้ารอบนี้/,
  });
  await add.click();
  await expect(
    page.getByRole("button", { name: /^Added$|^เพิ่มแล้ว$/ }),
  ).toBeDisabled();
  const extra = page.locator(".rx-extra-editor").first();
  await expect(extra.locator("input").first()).toHaveValue("Pad Thai");
  await expect(extra.locator('input[type="number"]').first()).toHaveValue(
    "350",
  );
  await expect(extra.locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(extra.locator("img").first()).toHaveAttribute("src", imageUrl);

  // Picking an existing picture needs no upload.
  await extra.getByRole("button", { name: /Remove picture|เอารูปออก/ }).click();
  await expect(extra.locator("img")).toHaveCount(0);
  await extra
    .getByRole("button", { name: /Choose from library|เลือกจากคลังรูป/ })
    .click();
  await extra.locator(".rx-image-grid button").first().click();
  await expect(extra.locator("img").first()).toHaveAttribute("src", imageUrl);
  expect(uploads).toEqual([]);

  // Re-uploading a known picture tells the admin the existing copy was used.
  await extra.locator('input[type="file"]').setInputFiles({
    name: "same.png",
    mimeType: "image/png",
    buffer: Buffer.from("same-bytes"),
  });
  await expect(extra.getByRole("status")).toContainText(
    /already in the library|มีอยู่ในคลังแล้ว/,
  );

  // A duplicate library name is refused with the server's message.
  await extra
    .getByRole("button", { name: /Save to menu library|บันทึกเข้าคลังเมนู/ })
    .click();
  await expect(page.getByRole("alert").first()).toContainText(
    /มีรายการนี้ในคลังเมนูแล้ว/,
  );
  expect(saved).toHaveLength(1);
  expect(errors).toEqual([]);
});
