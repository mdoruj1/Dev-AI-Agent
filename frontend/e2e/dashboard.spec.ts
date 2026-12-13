import { expect, test } from "@playwright/test";

test.describe("dashboard", () => {
  test("renders mission control, provider status and the new-project form", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    await expect(page.getByText("SIMULATED development mode")).toBeVisible();
    await expect(page.getByText("DevTeam AI", { exact: true }).first()).toBeVisible();

    // Sidebar navigation is always rendered on desktop.
    await expect(page.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "New project", exact: true }).click();

    await expect(page).toHaveURL(/\/projects\/new$/);
    await expect(page.getByRole("heading", { name: "New project" })).toBeVisible();
    await expect(page.getByLabel("Project name")).toBeVisible();
    await expect(page.getByLabel("Requirements")).toBeVisible();
    await expect(page.getByRole("button", { name: /Create (&|and) start/i })).toBeVisible();
  });

  test("shows the required approval gate setting from the backend", async ({ page }) => {
    await page.goto("/projects/new");
    await expect(page.getByText("Approval gate")).toBeVisible();
    await expect(page.getByText("Required", { exact: true })).toBeVisible();
    await expect(page.getByText("Repair limit")).toBeVisible();
    await expect(page.getByText("Isolation")).toBeVisible();
  });
});
