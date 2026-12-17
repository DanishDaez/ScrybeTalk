import { test, expect } from "@playwright/test";

test.describe("Module 5 & 6: Live Streaming, Diagnostics & AI Agent", () => {
  test("TC-14: In-browser Diagnostics tab measures WebSocket streaming latencies", async ({
    page,
  }) => {
    await page.goto("/");

    // Click on Diagnostics tab
    const diagTab = page.getByRole("button", { name: "Diagnostics" });
    await expect(diagTab).toBeVisible({ timeout: 10000 });
    await diagTab.click();

    // Verify diagnostic banner & metric cards
    await expect(page.getByText("Audio & Live Pipeline Diagnostics")).toBeVisible();
    await expect(page.getByText("API Latency")).toBeVisible();
    await expect(page.getByText("WS Handshake")).toBeVisible();
    await expect(page.getByText("Partial Latency")).toBeVisible();
    await expect(page.getByText("Final Turn Latency")).toBeVisible();

    // Click "Test Live WebSocket Stream"
    const testWsBtn = page.getByRole("button", { name: "Test Live WebSocket Stream" });
    await expect(testWsBtn).toBeVisible();
    await testWsBtn.click();

    // Verify logs populate with connection success
    const logSection = page.locator("div.font-mono");
    await expect(logSection.getByText(/WebSocket connected successfully/i)).toBeVisible({
      timeout: 10000,
    });

    // Verify copy report button
    const copyBtn = page.getByRole("button", { name: /Copy Diagnostic Report/i });
    await expect(copyBtn).toBeVisible();
  });

  test("TC-13: AI Agent chat interface loads with suggestions and input box", async ({ page }) => {
    await page.goto("/");

    // Click on AI Agent tab
    const agentTab = page.getByRole("button", { name: "AI Agent" });
    await expect(agentTab).toBeVisible({ timeout: 10000 });
    await agentTab.click();

    // Verify chat UI elements
    await expect(page.getByText("Cross-Transcript Intelligence Agent")).toBeVisible({
      timeout: 10000,
    });
    await expect(
      page.getByPlaceholder("Ask anything about your past transcripts, meetings, and recordings...")
    ).toBeVisible();

    // Verify sample query suggestion chips
    await expect(page.getByText("What was discussed about AI in healthcare?")).toBeVisible();
  });
});
