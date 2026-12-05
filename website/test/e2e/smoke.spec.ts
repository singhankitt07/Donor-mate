import { test, expect } from "@playwright/test";

test("home, search, and request pages load", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /When every moment matters/i })).toBeVisible();

  await page.goto("/find-donors");
  await expect(page.getByRole("heading", { name: "A little closer to help." })).toBeVisible();

  await page.goto("/request");
  await expect(page.getByRole("heading", { name: "Let your community know." })).toBeVisible();
});
