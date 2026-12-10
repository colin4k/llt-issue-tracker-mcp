#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PROGRESS_IDS, PRIORITY_IDS, LABEL_IDS, type TrackerConfig, type ProgressId, type PriorityId, type LabelId } from "./config.js";
import {
  addAttachment,
  addComment,
  createIssue,
  deleteIssue,
  getIssue,
  issueUrl,
  listComments,
  listIssues,
  updateIssue,
  type CommentItem,
  type CreateIssueInput,
  type IssueDetail,
  type IssueListItem,
  type ListIssuesParams,
  type UpdateIssueInput,
} from "./api.js";

export { PROGRESS_IDS, PRIORITY_IDS, LABEL_IDS };
export type {
  CommentItem,
  CreateIssueInput,
  IssueDetail,
  IssueListItem,
  ListIssuesParams,
  LabelId,
  PriorityId,
  ProgressId,
  TrackerConfig,
  UpdateIssueInput,
};

export type TrackerClientOptions = {
  baseUrl: string;
  token: string;
  appUrl?: string;
};

/**
 * Tracker client for the self-hosted linear-like issue tracker (LLT).
 * No MCP involved: plain fetch calls against the tracker REST API.
 */
export function createTrackerClient(options: TrackerClientOptions) {
  const config: TrackerConfig = {
    baseUrl: options.baseUrl.replace(/\/+$/, ""),
    token: options.token,
    appUrl: (options.appUrl ?? options.baseUrl).replace(/\/+$/, ""),
  };

  return {
    config,
    issueUrl: (issueId: string) => issueUrl(issueId, config),
    listIssues: (params: ListIssuesParams = {}) => listIssues(params, config),
    getIssue: (issueId: string) => getIssue(issueId, config),
    createIssue: (input: CreateIssueInput) => createIssue(input, config),
    updateIssue: (issueId: string, patch: UpdateIssueInput) => updateIssue(issueId, patch, config),
    deleteIssue: (issueId: string) => deleteIssue(issueId, config),
    listComments: (issueId: string) => listComments(issueId, config),
    addComment: (
      issueId: string,
      input: { body: string; authorId?: string; authorName?: string; parentId?: string }
    ) => addComment(issueId, input, config),
    addAttachment: (
      issueId: string,
      input: { name: string; content: string; uploadedBy?: string }
    ) => addAttachment(issueId, input, config),
  };
}

export type TrackerClient = ReturnType<typeof createTrackerClient>;

// CLI entry (bin: llt-mcp-client): prints usage, or lists the newest issues.
const thisFile = fileURLToPath(import.meta.url);
function samePath(a: string, b: string) {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return resolve(a) === resolve(b);
  }
}
const invoked = process.argv[1] ? samePath(process.argv[1], thisFile) : false;

if (invoked) {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const baseUrl = flag("base-url") ?? process.env.LLT_API_URL;
  const token = flag("token") ?? process.env.LLT_API_TOKEN;
  const appUrl = flag("app-url") ?? process.env.LLT_APP_URL;

  if (!baseUrl || !token) {
    console.log("Usage: llt-mcp-client --base-url <url> --token <token> [--app-url <url>]");
    console.log("   or: import { createTrackerClient } from \"@colin4k/llt-issue-tracker-mcp/client\";");
    process.exit(1);
  }

  const client = createTrackerClient({ baseUrl, token, appUrl });
  client
    .listIssues({ limit: 5 })
    .then((issues) => {
      for (const issue of issues) {
        console.log(`[${issue.progress}] ${issue.title} ${issue.url}`);
      }
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
