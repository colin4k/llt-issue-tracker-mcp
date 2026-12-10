import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TrackerApiError,
  createIssue,
  issueUrl,
  listIssues,
  updateIssue,
} from "../src/api.js";

type Captured = { url: string; init: RequestInit };

function stubFetch(response: { status?: number; body: unknown }) {
  const calls: Captured[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const status = response.status ?? 200;
    return new Response(JSON.stringify(response.body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

process.env.LLT_API_URL = "http://tracker.test:3100";
process.env.LLT_APP_URL = "http://tracker.test:3100";
process.env.LLT_API_TOKEN = "test-token";

test("listIssues sends filters and the bearer token", async () => {
  const calls = stubFetch({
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

  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes("/api/mcp/issues?progress=designed&limit=10"));
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer test-token");
  assert.equal(issues[0].url, "http://tracker.test:3100/issue/abc123");
});

test("createIssue posts the body and returns a browser url", async () => {
  const calls = stubFetch({
    body: {
      issueId: "xyz789",
      title: "T",
      progress: "none",
      priority: "none",
      assignedTo: "none",
      labels: [],
    },
  });

  const created = await createIssue({ title: "T", description: "hello" });

  assert.equal(created.issueId, "xyz789");
  assert.equal(created.url, "http://tracker.test:3100/issue/xyz789");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.body, JSON.stringify({ title: "T", description: "hello" }));
});

test("updateIssue patches only the passed fields", async () => {
  const calls = stubFetch({
    body: {
      issueId: "xyz789",
      title: "T",
      progress: "coded",
      priority: "none",
      assignedTo: "none",
      labels: [],
      links: [],
    },
  });

  await updateIssue("xyz789", { progress: "coded" });

  assert.equal(calls[0].init.method, "PATCH");
  assert.equal(calls[0].init.body, JSON.stringify({ progress: "coded" }));
});

test("non-2xx responses surface as TrackerApiError", async () => {
  stubFetch({ status: 401, body: { error: "Unauthorized" } });

  await assert.rejects(
    () => updateIssue("xyz789", { progress: "coded" }),
    (error: unknown) => {
      assert.ok(error instanceof TrackerApiError);
      assert.equal(error.status, 401);
      assert.match(error.message, /Unauthorized/);
      return true;
    }
  );
});

test("issueUrl uses the configured app url", () => {
  assert.equal(issueUrl("abc123"), "http://tracker.test:3100/issue/abc123");
});
