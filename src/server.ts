import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  LABEL_IDS,
  PRIORITY_IDS,
  PROGRESS_IDS,
  PROGRESS_STAGES,
} from "./config.js";
import {
  addAttachment,
  addComment,
  createIssue,
  deleteIssue,
  getIssue,
  listComments,
  listIssues,
  updateIssue,
} from "./api.js";

function ok(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: "text" as const, text: `Error: ${message}` }],
    isError: true,
  };
}

function handler<T>(fn: (args: T) => Promise<unknown>) {
  return async (args: T) => {
    try {
      return ok(await fn(args));
    } catch (error) {
      return fail(error);
    }
  };
}

const progressEnum = z.enum(PROGRESS_IDS);
const priorityEnum = z.enum(PRIORITY_IDS);

const longBodyRule =
  "If the full body exceeds 1000 characters, write only a short summary (≤1000 chars) and attach the complete Markdown document with add_attachment, keeping the summary pointing at the attachment. If the issue does not exist yet, create it first, then call add_attachment with the returned issueId.";

const stageLines = PROGRESS_IDS.map(
  (id) => `- ${id}: ${PROGRESS_STAGES[id]}`
).join("\n");

export function createServer(): McpServer {
  const server = new McpServer({
    name: "llt-issue-tracker-mcp",
    version: "0.1.0",
  });

  server.registerTool(
    "list_statuses",
    {
      title: "List statuses",
      description: `Explain the tracker's statuses and which task consumes each one. Statuses:\n${stageLines}`,
      inputSchema: {},
    },
    handler(async () => ({
      statuses: PROGRESS_IDS.map((id) => ({ id, meaning: PROGRESS_STAGES[id] })),
      priorities: PRIORITY_IDS,
      labels: LABEL_IDS,
    }))
  );

  server.registerTool(
    "list_issues",
    {
      title: "List issues",
      description:
        "List issues, newest first. Use filters to narrow down (e.g. progress='designed' for work waiting to be developed). Returns issueId, title, status, priority, assignee, labels and a browser url.",
      inputSchema: {
        progress: progressEnum.optional().describe("Filter by status"),
        priority: priorityEnum.optional().describe("Filter by priority"),
        assignedTo: z
          .string()
          .optional()
          .describe("Filter by assignee, e.g. __AI_AGENT, or 'none' for unassigned"),
        label: z
          .enum(LABEL_IDS)
          .optional()
          .describe("Filter by label"),
        search: z.string().optional().describe("Case-insensitive title substring"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe("Max issues to return (default 50)"),
      },
    },
    handler(async (args: Parameters<typeof listIssues>[0]) => listIssues(args))
  );

  server.registerTool(
    "get_issue",
    {
      title: "Get issue",
      description:
        "Fetch one issue: title, description (plain text from the Lexical body), status, priority, assignee, labels, links, attachments and comments.",
      inputSchema: {
        issueId: z.string().min(1).describe("Issue id"),
      },
    },
    handler(async ({ issueId }: { issueId: string }) => getIssue(issueId))
  );

  server.registerTool(
    "create_issue",
    {
      title: "Create issue",
      description:
        `Create an issue. description is plain text (Markdown-ish: blank line = new paragraph, single newline = soft break). Search for an existing issue first to avoid duplicates. ${longBodyRule} Returns issueId and browser url.`,
      inputSchema: {
        title: z.string().min(1).describe("Issue title, e.g. '[PETR] 登录页密码重置邮件延迟'"),
        description: z
          .string()
          .optional()
          .describe("Issue body, plain text / Markdown-ish. Keep it ≤1000 chars; move long content to an attachment."),
        progress: progressEnum
          .optional()
          .describe("Initial status (default 'none')"),
        priority: priorityEnum.optional().describe("Initial priority (default 'none')"),
        assignedTo: z
          .string()
          .optional()
          .describe("Assignee id, e.g. __AI_AGENT; omit or 'none' for unassigned"),
        labels: z.array(z.enum(LABEL_IDS)).optional().describe("Labels"),
        links: z
          .array(z.string())
          .optional()
          .describe("Related URLs; each must be absolute, e.g. https://example.com/x — relative paths are rejected"),
      },
    },
    handler(async (args: Parameters<typeof createIssue>[0]) => createIssue(args))
  );

  server.registerTool(
    "update_issue",
    {
      title: "Update issue",
      description:
        "Update only the fields you pass. Statuses follow the pipeline: none → (design) → design-draft → (design review) → designed / design-review-failed → (dev) → progress / coded → (code review) → reviewed / code-review-failed → (test) → tested / test-failed → (deploy) → done / deploy-failed. Failed states go back to development as progress; todo is a manual hold.",
      inputSchema: {
        issueId: z.string().min(1).describe("Issue id"),
        title: z.string().min(1).optional().describe("New title"),
        description: z
          .string()
          .optional()
          .describe(
            `Replace the whole body (plain text / Markdown-ish). ${longBodyRule}`
          ),
        
        progress: progressEnum.optional().describe("New status"),
        priority: priorityEnum.optional().describe("New priority"),
        assignedTo: z.string().optional().describe("New assignee, or 'none'"),
        labels: z.array(z.enum(LABEL_IDS)).optional().describe("Replace the label list"),
        links: z
          .array(z.string())
          .optional()
          .describe("Replace the link list; each must be absolute http(s) URLs — relative paths are rejected"),
      },
    },
    handler(
      async (args: Parameters<typeof updateIssue>[1] & { issueId: string }) => {
        const { issueId, ...patch } = args;
        return updateIssue(issueId, patch);
      }
    )
  );

  server.registerTool(
    "delete_issue",
    {
      title: "Delete issue",
      description:
        "Permanently delete an issue (soft-deleted on the server, removed from the list). Requires explicit human approval first.",
      inputSchema: {
        issueId: z.string().min(1).describe("Issue id"),
      },
    },
    handler(async ({ issueId }: { issueId: string }) => deleteIssue(issueId))
  );

  server.registerTool(
    "list_comments",
    {
      title: "List comments",
      description:
        "List the comment threads of an issue, oldest first. Replies carry parentId.",
      inputSchema: {
        issueId: z.string().min(1).describe("Issue id"),
      },
    },
    handler(async ({ issueId }: { issueId: string }) => listComments(issueId))
  );

  server.registerTool(
    "add_comment",
    {
      title: "Add comment",
      description:
        `Add a comment to an issue, optionally as a reply (parentId). Use it for design docs, review findings, test evidence and deploy notes. ${longBodyRule}`,
      inputSchema: {
        issueId: z.string().min(1).describe("Issue id"),
        body: z
          .string()
          .min(1)
          .describe("Comment body (Markdown). Keep it ≤1000 chars; move long content to an attachment."),
        parentId: z
          .string()
          .optional()
          .describe("Reply to this comment id instead of starting a thread"),
        authorId: z
          .string()
          .optional()
          .describe("Author id (default __AI_AGENT)"),
        authorName: z.string().optional().describe("Author display name"),
      },
    },
    handler(
      async (
        args: Parameters<typeof addComment>[1] & { issueId: string }
      ) => {
        const { issueId, ...comment } = args;
        return addComment(issueId, comment);
      }
    )
  );

  server.registerTool(
    "add_attachment",
    {
      title: "Add attachment",
      description:
        "Attach a text/Markdown document (.md/.markdown/.txt/.json/.csv, ≤2 MB) to an issue. Use it whenever a description or comment would exceed 1000 characters: put a short summary in the body and the full document here. Returns the attachment record and its download url.",
      inputSchema: {
        issueId: z.string().min(1).describe("Issue id"),
        name: z
          .string()
          .min(1)
          .describe("File name with extension, e.g. 'design.md'"),
        content: z
          .string()
          .min(1)
          .refine(
            (value) => Buffer.byteLength(value, "utf8") <= 2 * 1024 * 1024,
            { message: "content is larger than 2 MB (UTF-8 bytes)" }
          )
          .describe("Full UTF-8 text content of the file (≤2 MB by UTF-8 bytes)"),
        uploadedBy: z
          .string()
          .optional()
          .describe("Uploader id (default __AI_AGENT)"),
      },
    },
    handler(
      async (
        args: Parameters<typeof addAttachment>[1] & { issueId: string }
      ) => {
        const { issueId, ...input } = args;
        return addAttachment(issueId, input);
      }
    )
  );

  return server;
}
