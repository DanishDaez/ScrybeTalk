import { test, expect } from "@playwright/test";

test.describe("Module 4: Subtitle Exporters & Translation Toggle", () => {
  test("TC-08: Subtitle export dropdown opens and exposes all formats", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sample" }).click();

    // Click Export dropdown
    const exportBtn = page.getByRole("button", { name: /Export/i });
    await expect(exportBtn).toBeVisible({ timeout: 10000 });
    await exportBtn.click();

    // Verify all export format options are visible matching the exact labels
    await expect(page.getByText("SubRip Subtitle (.srt)")).toBeVisible();
    await expect(page.getByText("WebVTT (.vtt)")).toBeVisible();
    await expect(page.getByText("Plain Text (.txt)")).toBeVisible();
    await expect(page.getByText("JSON Data (.json)")).toBeVisible();
    await expect(page.getByText("Copy transcript text")).toBeVisible();
  });

  test("TC-09: Language dropdown and translation options are available", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sample" }).click();

    // Verify Language selection section
    await expect(page.getByText("Language:")).toBeVisible({ timeout: 10000 });

    // Verify Original language toggle button
    const origToggle = page.getByRole("button", { name: /Original/i });
    await expect(origToggle).toBeVisible();

    // Verify target language select element
    const langSelect = page.locator("select");
    await expect(langSelect).toBeVisible();

    // Select Spanish (es)
    await langSelect.selectOption("es");
    await expect(page.getByRole("button", { name: /Translate to Spanish/i })).toBeVisible();
  });
});
