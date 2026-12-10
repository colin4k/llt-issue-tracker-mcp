import { readConfig, requireConfig, type TrackerConfig } from "./config.js";

export class TrackerApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "TrackerApiError";
    this.status = status;
  }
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

  const response = await fetch(`${config.baseUrl}${path}`, { ...init, headers });
  const text = await response.text();

  if (!response.ok) {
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

  return (text ? JSON.parse(text) : {}) as T;
}

/** Absolute URL the user can open in a browser. */
export function issueUrl(issueId: string, config: TrackerConfig = readConfig()): string {
  return `${config.appUrl}/issue/${issueId}`;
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
  attachments: unknown[];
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
  return {
    ...body,
    url: issueUrl(issueId, config),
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
  await request(`/api/issues?issueId=${encodeURIComponent(issueId)}`, {
    method: "DELETE",
  }, config);
  return { issueId, deleted: true };
}

export async function listComments(issueId: string, config?: TrackerConfig): Promise<CommentItem[]> {
  const body = await request<{ comments: CommentItem[] }>(
    `/api/mcp/issues/${encodeURIComponent(issueId)}/comments`,
    {},
    config
  );
  return body.comments.slice().sort((a, b) => a.createdAt - b.createdAt);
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
