# llt-issue-tracker-mcp

自建 Linear 风格 issue tracker（`linear-like-issue-tracker-local`，llt-local）的 MCP 服务器。
通过服务端的 `/api/mcp/*` 桥接接口读写 issue，状态机为「12 态 / 6 个自动任务」。

## 状态机

| 状态 | 含义 | 谁消费 |
|---|---|---|
| `none` | 新建草稿 | 设计任务 |
| `todo` | 人工挂起（无自动流转） | — |
| `design-draft` | 设计稿已产出 | 设计评审任务 |
| `design-review-failed` | 设计未通过 | 设计任务（重做） |
| `designed` | 设计已通过 | 开发任务 |
| `coded` | 代码已完成 | 代码评审任务 |
| `code-review-failed` | 代码评审未通过 | 开发任务（修复） |
| `reviewed` | 代码评审通过 | 测试任务 |
| `test-failed` | 测试未通过 | 开发任务（修复） |
| `tested` | 测试通过 | 部署任务 |
| `deploy-failed` | 部署失败 | 开发任务（修复） |
| `done` | 终态 | — |

设计评审、代码评审、测试、部署任一步失败都回到「开发」环节形成闭环；`deploy-failed` 也可人工直接改回 `tested` 重试部署。

## 环境变量

| 变量 | 说明 |
|---|---|
| `LLT_API_URL` | tracker 地址，默认 `http://192.168.1.111:3100` |
| `LLT_API_TOKEN` | 与服务端 `MCP_API_TOKEN` 一致；未设置时所有写操作报错 |
| `LLT_APP_URL` | 拼可点击链接用，默认同 `LLT_API_URL` |

服务端需在 llt-web 的 `.env` 中配置 `MCP_API_TOKEN`；两端 token 一致即可。

## 工具

| 工具 | 用途 |
|---|---|
| `list_statuses` | 列出状态枚举、优先级、标签及各状态由谁消费 |
| `list_issues` | 按状态/优先级/负责人/标签/标题搜索列 issue |
| `get_issue` | 单条详情（正文、标签、链接、评论） |
| `create_issue` | 建单（`description` 为纯文本/Markdown-ish） |
| `update_issue` | 只改传入字段（状态、负责人、标签、正文等） |
| `delete_issue` | 删除（需人类明确同意） |
| `list_comments` | 评论列表（含回复） |
| `add_comment` | 发评论/回复（设计稿、评审意见、测试证据、部署记录都写这里） |
| `add_attachment` | 给 issue 挂文本附件（`.md/.txt/.json/.csv`，单个 ≤2 MB） |

正文或评论超过 **1000 字**时：正文/评论只写概要（结论 + 关键点），完整内容写成 Markdown 用 `add_attachment` 挂到同一 issue。

## 开发

```bash
npm install
npm run typecheck
npm test
npm run build
node dist/index.js
```

## 接入 DSH

在 `cordis.patch.yml` 里以 stdio 方式插入：

```yaml
- id: llt-mcp
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: llt
    transport: stdio
    command: /Users/colin/.brv-cli/bin/node
    args: [/Users/colin/workspace/llt-issue-tracker-mcp/dist/index.js]
    cwd: /Users/colin/workspace/llt-issue-tracker-mcp
    toolCallTimeoutMs: 120000
    failOnStartupError: true
  env:
    LLT_API_URL: http://192.168.1.111:3100
    LLT_API_TOKEN: <与服务端一致>
```

## 安装

未发布到 npm registry，直接从 GitHub 安装（`prepare` 会构建 `dist`）：

```bash
npm install git+https://github.com/colin4k/llt-issue-tracker-mcp.git
```

- `node_modules/.bin/llt-mcp`：stdio MCP 服务器
- `node_modules/.bin/llt-mcp-client --base-url <url> --token <token>`：查看最新 issue（调试用）

### MCP 配置示例

```json
{
  "mcpServers": {
    "llt": {
      "command": "node",
      "args": ["<repo>/node_modules/@colin4k/llt-issue-tracker-mcp/dist/index.js"],
      "env": {
        "LLT_API_URL": "http://192.168.1.111:3100",
        "LLT_API_TOKEN": "<与 tracker 的 MCP_API_TOKEN 一致>"
      }
    }
  }
}
```

### 作为客户端库使用（不经过 MCP）

```ts
import { createTrackerClient } from "@colin4k/llt-issue-tracker-mcp/client";

const llt = createTrackerClient({
  baseUrl: "http://192.168.1.111:3100",
  token: process.env.LLT_API_TOKEN!,
});

const tested = await llt.listIssues({ progress: "tested" });
await llt.addComment(tested[0].issueId, { body: "部署完成，已验证。" });
await llt.updateIssue(tested[0].issueId, { progress: "done" });
```

导出：`createTrackerClient`、`TrackerClient` 类型、`PROGRESS_IDS` / `PRIORITY_IDS` / `LABEL_IDS`，以及 `listIssues` / `getIssue` / `createIssue` / `updateIssue` / `deleteIssue` / `listComments` / `addComment` / `issueUrl` 等函数。

## 开发

```bash
npm run build      # tsc → dist/
npm run typecheck
npm test
```

## 分发

当前以 GitHub 仓库为准，不发布 npm 包。需要作为依赖时用：

```bash
npm install git+https://github.com/colin4k/llt-issue-tracker-mcp.git
```
