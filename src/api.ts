import http from "node:http";
import https from "node:https";
import { readConfig, requireConfig, type TrackerConfig } from "./config.js";

export class TrackerApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "TrackerApiError";
    this.status = status;
  }
}

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Uses node:http(s) instead of global fetch on purpose: fetch honours
 * NODE_USE_ENV_PROXY / HTTP(S)_PROXY and would send LAN traffic
 * (e.g. http://192.168.1.111:3100) through a user proxy.
 */
function performRequest(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined
): Promise<{ status: number; statusText: string; text: string }> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    // Keep-alive sockets to the LAN host hang between requests on this
    // machine (the connection stays open but the next response never
    // arrives), so every call uses a fresh, explicitly closed connection.
    const req = transport.request(
      url,
      {
        method,
        headers: { ...headers, Connection: "close" },
        agent: false,
        timeout: REQUEST_TIMEOUT_MS,
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (data += chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, statusText: res.statusMessage ?? "", text: data })
        );
      }
    );
    req.on("timeout", () =>
      req.destroy(new TrackerApiError(`Tracker API ${url.pathname} timed out after 30s`, 0))
    );
    req.on("error", (error: Error) =>
      reject(
        error instanceof TrackerApiError
          ? error
          : new TrackerApiError(`Tracker API ${url.pathname} failed: ${error.message}`, 0)
      )
    );
    req.end(body === undefined ? undefined : body);
  });
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  config: TrackerConfig = requireConfig()
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.token}`,
    ...(init.body ? { "Content-Type": "application/json" } : {}),
  };

  const response = await performRequest(
    new URL(`${config.baseUrl.replace(/\/+$/, "")}${path}`),
    init.method ?? "GET",
    headers,
    init.body ? String(init.body) : undefined
  );
  const text = response.text;

  if (response.status < 200 || response.status >= 300) {
    let detail = text;
    try {
      detail = (JSON.parse(text) as { error?: string }).error ?? text;
    } catch {
      // keep raw text
    }
    throw new TrackerApiError(
      `Tracker API ${response.status} for ${path}: ${detail || response.statusText}`,
      response.status
    );
  }

  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new TrackerApiError(
      `Tracker API returned non-JSON for ${path} (status ${response.status}): ${text.slice(0, 200)}`,
      response.status
    );
  }
}

/** Absolute URL the user can open in a browser. */
export function issueUrl(issueId: string, config: TrackerConfig = readConfig()): string {
  return `${config.appUrl.replace(/\/+$/, "")}/issue/${issueId}`;
}

/** Turns the tracker's site-relative file paths into clickable URLs. */
function toAbsoluteUrl(url: string, config: TrackerConfig): string {
  try {
    return new URL(url, `${config.appUrl.replace(/\/+$/, "")}/`).toString();
  } catch {
    return url;
  }
}

export type IssueListItem = {
  issueId: string;
  title: string;
  progress: string;
  priority: string;
  assignedTo: string;
  labels: string[];
  commentsCount: number;
  createdAt: number;
  updatedAt: number;
  url: string;
};

export type IssueDetail = IssueListItem & {
  description: string;
  links: string[];
  attachments: AttachmentItem[];
  comments: CommentItem[];
};

export type CommentItem = {
  id: string;
  authorId: string;
  authorName?: string;
  body: string;
  createdAt: number;
  parentId?: string;
  resolved?: boolean;
};

export type ListIssuesParams = {
  progress?: string;
  priority?: string;
  assignedTo?: string;
  label?: string;
  search?: string;
  limit?: number;
};

export type CreateIssueInput = {
  title: string;
  description?: string;
  progress?: string;
  priority?: string;
  assignedTo?: string;
  labels?: string[];
  links?: string[];
};

export type UpdateIssueInput = {
  title?: string;
  description?: string;
  progress?: string;
  priority?: string;
  assignedTo?: string;
  labels?: string[];
  links?: string[];
};

export async function listIssues(params: ListIssuesParams = {}, config?: TrackerConfig): Promise<IssueListItem[]> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const body = await request<{ issues: IssueListItem[] }>(`/api/mcp/issues${suffix}`, {}, config);
  return body.issues.map((issue) => ({
    ...issue,
    url: issueUrl(issue.issueId, config),
  }));
}

export async function getIssue(issueId: string, config?: TrackerConfig): Promise<IssueDetail> {
  const body = await request<IssueDetail>(`/api/mcp/issues/${encodeURIComponent(issueId)}`, {}, config);
  const cfg = config ?? readConfig();
  return {
    ...body,
    url: issueUrl(issueId, cfg),
    attachments: (body.attachments ?? []).map((item) => ({
      ...item,
      url: toAbsoluteUrl(item.url, cfg),
    })),
    comments: (body.comments ?? []).slice().sort((a, b) => a.createdAt - b.createdAt),
  };
}

export async function createIssue(input: CreateIssueInput, config?: TrackerConfig) {
  const body = await request<{
    issueId: string;
    title: string;
    progress: string;
    priority: string;
    assignedTo: string;
    labels: string[];
  }>("/api/mcp/issues", { method: "POST", body: JSON.stringify(input) }, config);

  return { ...body, url: issueUrl(body.issueId, config) };
}

export async function updateIssue(issueId: string, patch: UpdateIssueInput, config?: TrackerConfig) {
  const body = await request<{
    issueId: string;
    title: string;
    progress: string;
    priority: string;
    assignedTo: string;
    labels: string[];
    links: string[];
  }>(`/api/mcp/issues/${encodeURIComponent(issueId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  }, config);

  return { ...body, url: issueUrl(issueId, config) };
}

export async function deleteIssue(issueId: string, config?: TrackerConfig) {
  try {
    await request(`/api/mcp/issues/${encodeURIComponent(issueId)}`, {
      method: "DELETE",
    }, config);
  } catch (error) {
    // Deleting an already-deleted issue is a no-op, not a failure. Any other
    // 404 (wrong LLT_API_URL, missing route) must surface, otherwise a
    // misconfigured server would look like a successful delete.
    if (
      error instanceof TrackerApiError &&
      error.status === 404 &&
      error.message.includes("Issue not found")
    ) {
      return { issueId, deleted: true, alreadyDeleted: true };
    }
    throw error;
  }
  return { issueId, deleted: true };
}

export type AttachmentItem = {
  id: string;
  name: string;
  size: number;
  mime: string;
  url: string;
  uploadedAt: number;
  uploadedBy: string;
};

/** Uploads a text/Markdown file and attaches it to the issue. */
export async function addAttachment(
  issueId: string,
  input: { name: string; content: string; uploadedBy?: string },
  config?: TrackerConfig
): Promise<AttachmentItem> {
  const body = await request<{ attachment: AttachmentItem }>(
    `/api/mcp/issues/${encodeURIComponent(issueId)}/attachments`,
    { method: "POST", body: JSON.stringify(input) },
    config
  );
  const cfg = config ?? readConfig();
  return {
    ...body.attachment,
    url: toAbsoluteUrl(body.attachment.url, cfg),
  };
}

export async function listComments(issueId: string, config?: TrackerConfig): Promise<CommentItem[]> {
  const body = await request<{ comments: CommentItem[] }>(
    `/api/mcp/issues/${encodeURIComponent(issueId)}/comments`,
    {},
    config
  );
  return (body.comments ?? []).slice().sort((a, b) => a.createdAt - b.createdAt);
}

export async function addComment(
  issueId: string,
  input: { body: string; authorId?: string; authorName?: string; parentId?: string },
  config?: TrackerConfig
): Promise<CommentItem> {
  const body = await request<{ comment: CommentItem }>(
    `/api/mcp/issues/${encodeURIComponent(issueId)}/comments`,
    { method: "POST", body: JSON.stringify(input) },
    config
  );
  return body.comment;
}
