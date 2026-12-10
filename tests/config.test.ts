import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PROGRESS_IDS,
  PROGRESS_STAGES,
  readConfig,
  requireConfig,
} from "../src/config.js";

test("readConfig falls back to the default tracker url", () => {
  delete process.env.LLT_API_URL;
  delete process.env.LLT_API_TOKEN;
  const config = readConfig();
  assert.equal(config.baseUrl, "http://192.168.1.111:3100");
  assert.equal(config.appUrl, "http://192.168.1.111:3100");
  assert.equal(config.token, "");
});

test("readConfig trims trailing slashes", () => {
  process.env.LLT_API_URL = "http://example.test:3100/";
  process.env.LLT_APP_URL = "http://example.test:3100/";
  const config = readConfig();
  assert.equal(config.baseUrl, "http://example.test:3100");
  assert.equal(config.appUrl, "http://example.test:3100");
  delete process.env.LLT_APP_URL;
});

test("requireConfig rejects a missing token", () => {
  delete process.env.LLT_API_TOKEN;
  assert.throws(() => requireConfig(), /LLT_API_TOKEN is not configured/);
});

test("every progress state has a stage description", () => {
  for (const id of PROGRESS_IDS) {
    assert.ok(PROGRESS_STAGES[id], `${id} missing stage`);
  }
  assert.equal(Object.keys(PROGRESS_STAGES).length, PROGRESS_IDS.length);
});
