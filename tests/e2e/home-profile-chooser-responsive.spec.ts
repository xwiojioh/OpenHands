import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("analytics-consent", "false");
    localStorage.setItem("openhands-telemetry-consent", "denied");
    localStorage.setItem("openhands-telemetry-first-use", "true");
    localStorage.setItem("openhands-onboarded", "1");
    localStorage.setItem(
      "openhands-backends",
      JSON.stringify([
        {
          id: "default-local",
          name: "Local QA",
          host: location.origin,
          apiKey: "",
          kind: "local",
        },
      ]),
    );
    localStorage.setItem(
      "openhands-active-backend",
      JSON.stringify({ backendId: "default-local", orgId: null }),
    );
  });
});

async function seedProfilesThroughUiAndOpenHome(
  page: Page,
  targetWidth: number,
  llmProfileNames: readonly string[] = ["default"],
) {
  // Seed LLM profile(s) on the default agent through the real Agents UI at a
  // standard viewport, then resize to the target viewport before opening Home.
  await page.setViewportSize({ width: 1024, height: 844 });
  await page.goto("/agents");

  const consent = page.getByTestId("confirm-telemetry-preferences");
  await expect(consent).toBeVisible({ timeout: 30_000 });
  await consent.click();
  await expect(page.getByTestId("telemetry-consent-form")).toHaveCount(0);

  const defaultRow = page
    .getByTestId("agent-profile-row")
    .filter({ has: page.locator('span[title="default"]') })
    .first();
  await expect(defaultRow).toBeVisible({ timeout: 15_000 });
  await defaultRow.getByTestId("agent-profile-edit").click();
  await expect(page.getByTestId("agent-settings-screen")).toBeVisible({
    timeout: 15_000,
  });

  for (const name of llmProfileNames) {
    await page.getByTestId("agent-profile-add-llm").click();
    const editor = page.getByTestId("agent-inline-llm-editor");
    await expect(editor.getByTestId("profile-name-input")).toBeVisible({
      timeout: 15_000,
    });
    await editor.getByTestId("profile-name-input").fill(name);
    await editor.getByTestId("sdk-section-all-toggle").click();
    await editor
      .getByTestId("llm-custom-model-input")
      .fill(`deepseek/deepseek-${name}`);
    await editor.getByTestId("llm-api-key-input").fill("sk-mock-key");
    await editor.getByTestId("save-profile-btn").click();
    await expect(editor).toBeHidden({ timeout: 30_000 });
    await expect(
      page.getByTestId(`agent-profile-llm-choices-edit-${name}`),
    ).toBeVisible({ timeout: 15_000 });
  }

  const saveAgentBtn = page.getByTestId("save-agent-profile-btn");
  if (await saveAgentBtn.isEnabled()) {
    await saveAgentBtn.click();
    await expect(page.getByTestId("add-agent-profile")).toBeVisible({
      timeout: 15_000,
    });
  }

  // Navigate via SPA link so MSW's in-page profile map is preserved across routes.
  await page.getByRole("link", { name: "New Chat" }).click();
  await expect(page).toHaveURL(/\/conversations$/);
  await page.setViewportSize({ width: targetWidth, height: 844 });
}

for (const width of [320, 390, 640, 1024, 1440]) {
  test(`home combined profile chooser fits inside ${width}px viewport`, async ({
    page,
  }) => {
    await seedProfilesThroughUiAndOpenHome(page, width);

    const pill = page.getByTestId("chat-input-llm-profile");
    await expect(pill).toBeVisible();
    await pill.click();

    const popover = page.getByTestId("chat-input-llm-profile-popover");
    await expect(popover).toBeVisible();

    const box = (await popover.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);

    const layout = await popover.evaluate((el) => {
      const grid = el.querySelector(":scope > li[role='presentation']")!;
      const tracks = getComputedStyle(grid)
        .gridTemplateColumns.trim()
        .split(/\s+/).length;
      return {
        tracks,
        popoverOverflowsX: el.scrollWidth > el.clientWidth + 1,
        pageOverflowsX:
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      };
    });

    expect(layout.popoverOverflowsX).toBe(false);
    expect(layout.pageOverflowsX).toBe(false);
    expect(layout.tracks).toBe(width >= 640 ? 2 : 1);

    await expect(
      popover.getByTestId("chat-input-home-agent-profile-option-default"),
    ).toBeVisible();
    await expect(
      popover.getByTestId("chat-input-home-agent-profile-option-research"),
    ).toBeVisible();
    await expect(
      popover.getByTestId("chat-input-llm-profile-option-default"),
    ).toBeVisible();
    await expect(
      popover.getByRole("link", { name: "Manage agents" }),
    ).toBeVisible();

    if (width >= 1440) {
      const pillBox = (await pill.boundingBox())!;
      expect(Math.abs(box.x - pillBox.x)).toBeLessThanOrEqual(1);
    }
  });
}

test("home combined profile chooser re-clamps horizontally on viewport resize and supports profile selection", async ({
  page,
}) => {
  await seedProfilesThroughUiAndOpenHome(page, 1440, ["default", "fast"]);

  const pill = page.getByTestId("chat-input-llm-profile");
  await pill.click();
  const popover = page.getByTestId("chat-input-llm-profile-popover");
  await expect(popover).toBeVisible();

  for (const width of [390, 320, 1024, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(async () => {
        const box = await popover.boundingBox();
        return box !== null && box.x >= 0 && box.x + box.width <= width;
      })
      .toBe(true);
  }

  await popover.getByTestId("chat-input-llm-profile-option-fast").click();
  await expect(popover).toBeHidden();
  await expect(pill).toContainText("fast");

  await pill.click();
  await expect(popover).toBeVisible();
  await popover
    .getByTestId("chat-input-home-agent-profile-option-research")
    .click();
  await expect(popover).toBeHidden();
  await expect(page.getByTestId("chat-input-home-agent-icon")).toHaveText("R");
});
