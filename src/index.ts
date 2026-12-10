#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnv } from "./config.js";
import { createServer } from "./server.js";

async function main() {
  loadDotEnv();
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout is reserved for the MCP protocol, so diagnostics go to stderr.
  console.error("[llt-issue-tracker-mcp] ready on stdio");
}

main().catch((error) => {
  console.error("[llt-issue-tracker-mcp] fatal:", error);
  process.exit(1);
});
