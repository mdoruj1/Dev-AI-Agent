import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright configuration for the DevTeam AI dashboard.
 *
 * Two dev servers are started automatically:
 *  - FastAPI on :8000 using an isolated SQLite database and workspace directory
 *    (SIMULATED agent templates, real Git + pytest, approval gate enabled);
 *  - Vite on :5173, proxying /api to the backend.
 *
 * Each run gets a fresh database/workspace so the lifecycle test is deterministic.
 */
const root = path.resolve(process.cwd(), "..");
const runId = `${Date.now()}-${process.pid}`;
const databaseFile = path
  .join(root, "generated_projects", "e2e", `e2e-${runId}.db`)
  .replaceAll("\\", "/");
const workspacesDir = path.join(root, "generated_projects", "e2e", `ws-${runId}`);

const inheritedEnv: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  ),
);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 25_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "python -m uvicorn app.main:app --host 127.0.0.1 --port 8000",
      cwd: path.join(root, "backend"),
      url: "http://127.0.0.1:8000/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        ...inheritedEnv,
        DATABASE_URL: `sqlite:///${databaseFile}`,
        WORKSPACES_DIR: workspacesDir,
        AI_MODEL_PROVIDER: "mock",
        SECRET_KEY: "playwright-e2e-secret-key-change-me-123456",
        AUTH_REQUIRED: "false",
        REQUIRE_APPROVAL: "true",
        MOCK_INJECT_BUG: "true",
        SEED_DEMO_USER: "true",
        DOCKER_EXECUTION_ENABLED: "false",
      },
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5173",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
