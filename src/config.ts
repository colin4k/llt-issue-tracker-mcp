import { existsSync, readFileSync } from "node:fs";

export const PROGRESS_IDS = [
  "none",
  "todo",
  "design-draft",
  "design-review-failed",
  "designed",
  "progress",
  "coded",
  "code-review-failed",
  "reviewed",
  "test-failed",
  "tested",
  "deploy-failed",
  "done",
] as const;

export type ProgressId = (typeof PROGRESS_IDS)[number];

export const PRIORITY_IDS = ["none", "urgent", "high", "medium", "low"] as const;
export type PriorityId = (typeof PRIORITY_IDS)[number];

export const LABEL_IDS = ["feature", "bug", "engineering", "design", "product"] as const;
export type LabelId = (typeof LABEL_IDS)[number];

/** Each state is owned by exactly one stage task; see PROGRESS_STAGES. */
export const PROGRESS_STAGES: Record<ProgressId, string> = {
  none: "draft — not analysed yet (design task picks it up)",
  todo: "manual hold — no automatic consumer",
  "design-draft": "design produced, waiting for design review",
  "design-review-failed": "design rejected, back to the design task",
  designed: "design approved, waiting for development",
  progress: "development in progress — rework after failed review/test/deploy (dev task picks it up)",
  coded: "code produced, waiting for code review",
  "code-review-failed": "code review rejected, back to development",
  reviewed: "code review passed, waiting for tests",
  "test-failed": "tests failed, back to development",
  tested: "tests passed, waiting for deploy",
  "deploy-failed": "deploy failed, back to development",
  done: "terminal",
};

export type TrackerConfig = {
  baseUrl: string;
  token: string;
  appUrl: string;
};

export function readConfig(): TrackerConfig {
  const baseUrl = (process.env.LLT_API_URL || "http://192.168.1.111:3100").replace(/\/+$/, "");
  const token = process.env.LLT_API_TOKEN || "";
  const appUrl = (process.env.LLT_APP_URL || baseUrl).replace(/\/+$/, "");
  return { baseUrl, token, appUrl };
}

export function requireConfig(): TrackerConfig {
  const config = readConfig();
  if (!config.token) {
    throw new Error(
      "LLT_API_TOKEN is not configured. Set it in the MCP server's environment (the token must match MCP_API_TOKEN on the tracker host)."
    );
  }
  return config;
}

/**
 * Minimal .env loader so the MCP can run from its cwd without a wrapper.
 * Existing environment variables win over the file.
 */
export function loadDotEnv(path = `${process.cwd()}/.env`) {
  try {
    if (!existsSync(path)) return;
    
    for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    // missing/unreadable .env is fine: the process may get env from elsewhere
  }
}
