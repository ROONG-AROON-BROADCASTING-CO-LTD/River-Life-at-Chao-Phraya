import { expect, type Page } from "@playwright/test";

// The Cruise Buffet booking wizard: details -> section -> seats -> review and pay.
// These helpers walk it by what a customer sees (Thai labels), so the specs read like the flow.

export type Party = {
  name?: string;
  email?: string;
  phone?: string;
  adults?: number;
  children?: number;
};

async function setCount(page: Page, key: "adults" | "children", wanted: number) {
  const label = key === "adults" ? "ผู้ใหญ่" : "เด็ก";
  const output = page.locator(`output[aria-labelledby="bb-${key}"]`);
  for (let i = 0; i < 60; i++) {
    const now = Number(await output.textContent());
    if (now === wanted) return;
    await page
      .getByRole("button", { name: `${now < wanted ? "เพิ่ม" : "ลด"} ${label}`, exact: true })
      .click();
  }
  throw new Error(`could not set ${key} to ${wanted}`);
}

/** Step 1: who is booking and how many are travelling, then on to the sections. */
export async function enterDetails(page: Page, party: Party = {}) {
  const {
    name = "QA Guest",
    email = "qa-guest@example.test",
    phone = "0812345678",
    adults = 1,
    children = 0,
  } = party;
  const nameBox = page.getByLabel("ชื่อผู้จอง *");
  await expect(nameBox).toBeVisible();
  await nameBox.fill(name);
  const emailBox = page.getByLabel("อีเมล *");
  // A signed-in customer's email comes from the account and cannot be edited here.
  if (await emailBox.isEditable()) await emailBox.fill(email);
  await page.getByLabel("เบอร์โทรศัพท์ *").fill(phone);
  await setCount(page, "adults", adults);
  await setCount(page, "children", children);
  await page.locator("form.bb-details button[type=submit]").click();
}

/** Step 2: pick a section by its code ("" is the group of tables that belong to no section). */
export async function pickSection(page: Page, code = "") {
  if (!code) {
    // Tables outside any section are offered as a button under the plan.
    const card = page.locator(".bb-section", { has: page.locator(".bb-code", { hasText: "—" }) });
    await expect(card).toBeEnabled();
    await card.click();
    return;
  }
  // Click the section on the ship plan, then confirm it in the detail card.
  const zone = page.locator(`.bb-decks [data-section="${code}"]`).first();
  await zone.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await zone.dispatchEvent("click");
  const choose = page.getByRole("button", { name: `เลือกโซน ${code}` });
  await expect(choose).toBeEnabled();
  await choose.click();
}

/** Step 3: tap a chair on the plan. `id` is the chair id, for example "U01:2". */
export async function pickChair(page: Page, id: string) {
  await page.getByRole("button", { name: `ที่นั่ง ${id.replace(":", " · ")}`, exact: true }).click();
}

/** Step 3: tap a whole table on the plan. */
export async function pickTable(page: Page, id: string) {
  await page.getByRole("button", { name: `โต๊ะ ${id}`, exact: true }).click();
}

export async function review(page: Page) {
  await page.getByRole("button", { name: /^ตรวจสอบรายการ/ }).click();
}

export const payButton = (page: Page) =>
  page.locator(".bb-summary").getByRole("button", { name: /^ชำระเงิน ฿/ });

/** Details, section, one chair, review: stops on the review page, ready to pay. */
export async function bookChairToReview(
  page: Page,
  chair: string,
  options: Party & { section?: string } = {},
) {
  await enterDetails(page, { adults: 1, ...options });
  await pickSection(page, options.section ?? "");
  await pickChair(page, chair);
  await review(page);
}
