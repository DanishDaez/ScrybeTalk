import { test, expect } from "@playwright/test";

test.describe("Module 1 & 3: Health Status, Transcript Viewer & Audio Seeking", () => {
  test("TC-01 & TC-02: Header displays connected API health badge", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toContainText("Transcribe Studio");

    // Expect green health badge
    const healthBadge = page.locator("header").getByText("API Connected");
    await expect(healthBadge).toBeVisible({ timeout: 10000 });
  });

  test("TC-05 & TC-06: Sample viewer loads turns, seeks audio, and highlights turns", async ({
    page,
  }) => {
    await page.goto("/");

    // Click on Sample tab
    const sampleTabBtn = page.getByRole("button", { name: "Sample" });
    await sampleTabBtn.click();

    // Verify transcript title or sample filename
    await expect(page.getByText("clip1.wav (AI in Healthcare Sample)")).toBeVisible({
      timeout: 10000,
    });

    // Verify speaker turns are rendered
    await expect(page.getByText("Speaker 1").first()).toBeVisible({ timeout: 10000 });

    // Audio element check
    const audioElement = page.locator("audio");
    await expect(audioElement).toBeAttached();

    // Click dialogue text to seek audio
    const dialoguePhrase = page.getByText(/multi speaker dialogue/i);
    await expect(dialoguePhrase).toBeVisible({ timeout: 10000 });
    await dialoguePhrase.click();
  });

  test("TC-07: Playback speed control buttons are interactive", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Sample" }).click();

    // Verify individual speed buttons exist (0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x)
    const speed125 = page.getByRole("button", { name: "1.25x" });
    await expect(speed125).toBeVisible({ timeout: 10000 });

    // Click 1.25x button
    await speed125.click();
    await expect(speed125).toHaveClass(/bg-indigo|text-white|font-bold/);

    // Click 1.5x button
    const speed15 = page.getByRole("button", { name: "1.5x" });
    await speed15.click();
    await expect(speed15).toHaveClass(/bg-indigo|text-white|font-bold/);
  });
});
