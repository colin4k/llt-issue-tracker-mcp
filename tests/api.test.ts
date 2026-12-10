import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  TrackerApiError,
  addAttachment,
  getIssue,
  createIssue,
  deleteIssue,
  issueUrl,
  listIssues,
  updateIssue,
} from "../src/api.js";

type Route = { method: string; path: string; status: number; body: unknown };
type Captured = { method: string; path: string; headers: http.IncomingHttpHeaders; body: string };

const routes: Route[] = [];
let server: http.Server;
let base = "";
let last: Captured | null = null;

function reply(route: Route | undefined) {
  return {
    // 599 keeps an unrouted request from looking like a legitimate 404.
    status: route?.status ?? 599,
    body: route ? route.body : { error: "not found" },
  };
}

before(async () => {
  server = http.createServer((req, res) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      last = { method: req.method ?? "GET", path: req.url ?? "/", headers: req.headers, body: data };
      const { status, body } = reply(
        routes.find((r) => r.method === req.method && r.path === req.url)
      );
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  base = `http://127.0.0.1:${port}`;
  process.env.LLT_API_URL = base;
  process.env.LLT_APP_URL = base;
  process.env.LLT_API_TOKEN = "test-token";
});

after(() => {
  server.close();
});

test("listIssues sends filters and the bearer token", async () => {
  routes.length = 0;
  routes.push({
    method: "GET",
    path: "/api/mcp/issues?progress=designed&limit=10",
    status: 200,
    body: {
      issues: [
        {
          issueId: "abc123",
          title: "Demo",
          progress: "designed",
          priority: "high",
          assignedTo: "__AI_AGENT",
          labels: ["feature"],
          commentsCount: 0,
          createdAt: 1,
          updatedAt: 2,
          url: "/issue/abc123",
        },
      ],
    },
  });

  const issues = await listIssues({ progress: "designed", limit: 10 });

  assert.equal(last?.path, "/api/mcp/issues?progress=designed&limit=10");
  assert.equal(last?.headers.authorization, "Bearer test-token");
  assert.equal(issues[0].url, `${base}/issue/abc123`);
});

test("createIssue posts the body and returns a browser url", async () => {
  routes.length = 0;
  routes.push({
    method: "POST",
    path: "/api/mcp/issues",
    status: 201,
    body: {
      issueId: "new1",
      title: "Hello",
      progress: "none",
      priority: "none",
      assignedTo: "none",
      labels: [],
    },
  });

  const issue = await createIssue({ title: "Hello", description: "Body" });

  assert.equal(last?.method, "POST");
  assert.equal(last?.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(last?.body ?? "{}"), { title: "Hello", description: "Body" });
  assert.equal(issue.url, `${base}/issue/new1`);
});

test("updateIssue patches only the given fields", async () => {
  routes.length = 0;
  routes.push({
    method: "PATCH",
    path: "/api/mcp/issues/abc123",
    status: 200,
    body: {
      issueId: "abc123",
      title: "Demo",
      progress: "coded",
      priority: "high",
      assignedTo: "__AI_AGENT",
      labels: [],
      links: [],
    },
  });

  await updateIssue("abc123", { progress: "coded" });

  assert.deepEqual(JSON.parse(last?.body ?? "{}"), { progress: "coded" });
});

test("addAttachment posts name and content and resolves an absolute url", async () => {
  routes.length = 0;
  routes.push({
    method: "POST",
    path: "/api/mcp/issues/abc123/attachments",
    status: 201,
    body: {
      attachment: {
        id: "a1",
        name: "design.md",
        size: 10,
        mime: "text/markdown",
        url: "/api/files/abc123/a1.md",
        uploadedAt: 1,
        uploadedBy: "__AI_AGENT",
      },
    },
  });

  const attachment = await addAttachment("abc123", { name: "design.md", content: "# 设计" });

  assert.deepEqual(JSON.parse(last?.body ?? "{}"), { name: "design.md", content: "# 设计" });
  assert.equal(attachment.url, `${base}/api/files/abc123/a1.md`);
});

test("deleteIssue uses the MCP route and treats 404 as already deleted", async () => {
  routes.length = 0;
  routes.push({ method: "DELETE", path: "/api/mcp/issues/gone", status: 404, body: { error: "Issue not found" } });

  const result = await deleteIssue("gone");

  assert.equal(last?.method, "DELETE");
  assert.deepEqual(result, { issueId: "gone", deleted: true, alreadyDeleted: true });
});

test("deleteIssue succeeds with 200", async () => {
  routes.length = 0;
  routes.push({ method: "DELETE", path: "/api/mcp/issues/live", status: 200, body: { issueId: "live" } });

  const result = await deleteIssue("live");

  assert.equal(result.deleted, true);
  assert.equal(result.alreadyDeleted, undefined);
});

test("a 404 from a wrong path is not treated as already deleted", async () => {
  routes.length = 0;
  // A misconfigured base URL answers 404 for everything; it must surface.
  routes.push({ method: "DELETE", path: "/api/mcp/issues/wrong", status: 404, body: { error: "Not Found" } });

  await assert.rejects(() => deleteIssue("wrong"));
});

test("non-JSON responses raise TrackerApiError", async () => {
  routes.length = 0;
  routes.push({
    method: "GET",
    path: "/api/mcp/issues/html",
    status: 200,
    body: "<html>not json</html>",
  });

  await assert.rejects(
    () => getIssue("html"),
    (error: unknown) =>
      error instanceof TrackerApiError && error.message.includes("non-JSON")
  );
});

test("errors carry the tracker status and message", async () => {
  routes.length = 0;
  routes.push({ method: "PATCH", path: "/api/mcp/issues/bad", status: 401, body: { error: "Unauthorized" } });

  await assert.rejects(
    () => updateIssue("bad", { title: "x" }),
    (error: unknown) =>
      error instanceof TrackerApiError &&
      error.status === 401 &&
      error.message.includes("Unauthorized")
  );
});

test("getIssue resolves attachment urls against the app url", async () => {
  routes.length = 0;
  routes.push({
    method: "GET",
    path: "/api/mcp/issues/att",
    status: 200,
    body: {
      issueId: "att",
      title: "t",
      progress: "none",
      priority: "none",
      assignedTo: "none",
      labels: [],
      links: [],
      description: "",
      attachments: [
        { id: "a1", name: "a.md", size: 1, mime: "text/markdown", url: "/api/files/att/a1.md", uploadedAt: 1, uploadedBy: "__AI_AGENT" },
        { id: "a2", name: "b.md", size: 1, mime: "text/markdown", url: "https://cdn.example.com/b.md", uploadedAt: 1, uploadedBy: "__AI_AGENT" },
      ],
      comments: [],
      commentsCount: 0,
      createdAt: 1,
      updatedAt: 1,
      url: "/issue/att",
    },
  });

  const issue = await getIssue("att");

  assert.equal(issue.attachments[0].url, `${base}/api/files/att/a1.md`);
  assert.equal(issue.attachments[1].url, "https://cdn.example.com/b.md");
});

test("every progress state has a stage description", async () => {
  const { PROGRESS_IDS, PROGRESS_STAGES } = await import("../src/config.js");
  for (const id of PROGRESS_IDS) {
    assert.ok(PROGRESS_STAGES[id], `missing stage for ${id}`);
  }
});

test("issueUrl joins the app url without duplicate slashes", () => {
  assert.equal(issueUrl("abc123", { baseUrl: base, token: "t", appUrl: `${base}/` }), `${base}/issue/abc123`);
});
