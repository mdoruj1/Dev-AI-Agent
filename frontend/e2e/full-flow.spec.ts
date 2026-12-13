import { expect, test } from "@playwright/test";

/**
 * Full browser lifecycle against the real backend:
 * create -> start -> human approval -> failing pytest run -> repair -> pass ->
 * final report and downloadable ZIP.
 */
test("project completes end to end through the approval gate", async ({ page }) => {
  const name = `Playwright items ${Date.now()}`;

  await page.goto("/projects/new");
  await page.getByLabel("Project name").fill(name);
  await page
    .getByLabel("Requirements")
    .fill(
      "Build an items API where users can create and list items. " +
        "POST /items returns 201 and echoes the created item, blank titles are rejected with 422 " +
        "and unknown ids return 404. Include automated pytest coverage.",
    );
  await page.getByRole("button", { name: /Create (&|and) start/i }).click();

  await expect(page).toHaveURL(/\/projects\/\d+\/workspace$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name })).toBeVisible();

  // The workflow pauses at the human approval gate and the modal opens itself.
  const approve = page.getByRole("button", { name: /Approve & run tests/i });
  await expect(approve).toBeVisible({ timeout: 120_000 });
  await approve.click();

  // Completion is only shown after real pytest runs finish and the report exists.
  await expect(page.getByRole("link", { name: "Download ZIP" })).toBeVisible({
    timeout: 180_000,
  });
  await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();

  await page.getByRole("link", { name: "Final Report" }).click();
  await expect(page.getByText("Delivery report")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Final Project Report/i })).toBeVisible();
  await expect(page.getByText(/SIMULATED RUN/i).first()).toBeVisible();

  // The testing tab exposes the real pytest output and the repair history.
  await page.getByRole("link", { name: "Testing" }).click();
  await expect(page.getByText(/passed/i).first()).toBeVisible();
  await expect(page.getByText(/Repair|attempt/i).first()).toBeVisible();
});
