import { test, expect } from "@playwright/test";

test.describe("Core Studio: Auto-Scroll, Search Highlighting, Speaker Renaming & Export", () => {
  test("Upload Tab displays offline guidance when database is offline", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toContainText("Transcribe Studio");

    // Click Upload tab
    await page.getByRole("button", { name: "Upload" }).click();

    // If PostgreSQL is offline, verify notice and sample shortcut
    const offlineNotice = page.getByText(/PostgreSQL \/ Redis Offline/i);
    const isOffline = await offlineNotice.isVisible({ timeout: 2000 }).catch(() => false);
    if (isOffline) {
      await expect(page.getByText(/docker compose up -d/i)).toBeVisible();
      const sampleBtn = page.getByRole("button", { name: "Open Sample Dialogue" });
      await expect(sampleBtn).toBeVisible();
      await sampleBtn.click();
      await expect(page.getByText(/clip1\.wav/i)).toBeVisible();
    }
  });

  test("Sample Viewer supports auto-scroll toggle, search highlighting, and speaker renaming", async ({
    page,
  }) => {
    await page.goto("/");

    // Open Sample dialogue
    await page.getByRole("button", { name: "Sample" }).click();
    await expect(page.getByText(/clip1\.wav/i)).toBeVisible({ timeout: 10000 });

    // 1. Check Auto-scroll button in sticky toolbar
    const autoScrollBtn = page.getByRole("button", { name: /Auto-scroll/i });
    await expect(autoScrollBtn).toBeVisible();
    // Toggle auto-scroll off and on
    await autoScrollBtn.click();
    await autoScrollBtn.click();

    // 2. Search dialogue and verify inline <mark> highlighting
    const searchInput = page.getByPlaceholder("Search dialogue...");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("medicine");

    // Matching turns should remain visible
    const highlightedMark = page.locator("mark").filter({ hasText: /medicine/i });
    await expect(highlightedMark.first()).toBeVisible({ timeout: 5000 });
    await searchInput.fill("");

    // 3. Speaker renaming
    const firstSpeakerBadge = page.getByRole("button", { name: /^Speaker 1/i }).first();
    await expect(firstSpeakerBadge).toBeVisible();
    await firstSpeakerBadge.click();

    // An input field should appear
    const editInput = page.locator("input[type='text']:focus");
    await expect(editInput).toBeVisible();
    await editInput.fill("Dr. Sarah");
    await editInput.press("Enter");

    // The speaker label should now display "Dr. Sarah"
    await expect(page.getByRole("button", { name: "Dr. Sarah" }).first()).toBeVisible();

    // 4. Export Menu opens and displays subtitle formats
    const exportBtn = page.getByRole("button", { name: "Export" });
    await expect(exportBtn).toBeVisible();
    await exportBtn.click();

    await expect(page.getByText(/SubRip Subtitle \(\.srt\)/i)).toBeVisible();
    await expect(page.getByText(/WebVTT \(\.vtt\)/i)).toBeVisible();
    await expect(page.getByText(/Plain Text \(\.txt\)/i)).toBeVisible();
  });
});
