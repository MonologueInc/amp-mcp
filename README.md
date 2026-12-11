# amp-mcp

An MCP server that lets any MCP client, such as Claude Code, Cursor, or Codex, hand work to [Amp](https://ampcode.com) and follow it. The client starts an Amp thread in a cloud sandbox (an orb), checks on it while it works, and reads its answer.

It wraps the [Amp threads API](https://ampcode.com/api/external) with your Amp personal access token. The whole server is one Next.js route, so you can host it on Vercel's free plan in about five minutes.

## Tools

| Tool | What it does |
| --- | --- |
| `delegate` | Starts an Amp thread, optionally in one of your Amp projects such as `acme/web-app`, and returns its ID right away. It runs on Claude Opus 5.5 unless `agentMode` names another mode or model. |
| `read_thread` | Reports whether the agent is working, idle, waiting for approval, or stopped on an error, plus its last reply or a condensed transcript. |
| `follow_up` | Sends a message to a thread. `steer: true` delivers it into a turn already running. |
| `list_threads` | Lists your threads, most recently updated first. |

A thread usually runs for several minutes, so `delegate` doesn't wait for it to finish. The client calls `read_thread` until the state is `idle`, then reads the reply.

## Read this before you host it

Each deployment acts as **one Amp account**: the account that owns `AMP_TOKEN`. Threads it starts run as you, with your repositories, connected accounts, and Amp credits.

The server lets in only requests that carry your `MCP_BEARER_TOKEN`. **Anyone who has that token can start agents as you**, so treat it like a password. If it leaks, set a new value in Vercel and redeploy.

To share the server with teammates, have each of them deploy their own copy. Don't hand out your bearer token.

## Host it yourself

You need an [Amp](https://ampcode.com) account with credits, a [Vercel](https://vercel.com) account, and Node.js 20 or later if you deploy from your machine.

### 1. Create an Amp access token

Open [Settings → Access Tokens](https://ampcode.com/settings/access-tokens) in Amp and create a token with these scopes:

- `amp.api:threads:write` to start threads and send follow-ups
- `amp.api:threads.meta:read` to read thread state and list threads
- `amp.api:threads.contents:read` to read titles and messages

You can scope the token to one workspace. It then reaches only that workspace's projects and threads, which limits what a leaked bearer token could do.

### 2. Generate a bearer token

This is the password your MCP clients send. Any long random string works:

```sh
openssl rand -hex 32
```

### 3. Deploy to Vercel

**From the dashboard:** fork this repository, choose **Add New → Project** in Vercel, import your fork, and add the environment variables below before you click **Deploy**.

**From the command line:**

```sh
git clone https://github.com/YOUR-USER/amp-mcp.git
cd amp-mcp
npm install
npx vercel link
npx vercel env add AMP_TOKEN production
npx vercel env add MCP_BEARER_TOKEN production
npx vercel deploy --prod
```

| Variable | Required | Value |
| --- | --- | --- |
| `AMP_TOKEN` | Yes | The Amp access token from step 1. |
| `MCP_BEARER_TOKEN` | Yes | The random string from step 2. |
| `AMP_API_BASE_URL` | No | Only if your Amp workspace requires a custom domain, such as `https://your-workspace.ampcode.app/api/v2`. |

When you change a variable, redeploy so the server picks it up.

Your server URL is your deployment's domain plus `/api/mcp`, for example `https://amp-mcp-yourname.vercel.app/api/mcp`.

### 4. Check that it works

Run this with your own URL and bearer token:

```sh
curl -s https://YOUR-APP.vercel.app/api/mcp \
  -H "Authorization: Bearer $MCP_BEARER_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_threads","arguments":{"limit":3}}}'
```

You should see your three most recent Amp threads. See [Troubleshooting](#troubleshooting) if you get an error.

## Connect a client

The server speaks MCP over Streamable HTTP. Every client needs the URL and an `Authorization: Bearer <MCP_BEARER_TOKEN>` header.

**Claude Code:**

```sh
claude mcp add --transport http amp https://YOUR-APP.vercel.app/api/mcp \
  --header "Authorization: Bearer $MCP_BEARER_TOKEN"
```

**Cursor** (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "amp": {
      "url": "https://YOUR-APP.vercel.app/api/mcp",
      "headers": { "Authorization": "Bearer YOUR_MCP_BEARER_TOKEN" }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`):

```toml
[mcp_servers.amp]
url = "https://YOUR-APP.vercel.app/api/mcp"
bearer_token_env_var = "MCP_BEARER_TOKEN"
```

Other clients that support remote MCP servers with custom headers work the same way.

## Use it

Ask your agent something like "Delegate to Amp: fix the flaky checkout test in acme/web-app, then tell me what was wrong." It calls `delegate`, then `read_thread` every minute or two until the thread is idle.

Write the task as a complete brief. The Amp agent hasn't seen your conversation, so include the goal, the files or errors involved, and what done looks like. To use a project, pass its Amp name (`namespace/name`). Leave `project` out to run in an orb with no repository.

Each thread also has a link to ampcode.com, where you can watch it work, approve tool calls, or reply yourself.

## Troubleshooting

| What you see | Cause and fix |
| --- | --- |
| HTTP `401` with no MCP response | The client didn't send the right bearer token. Check the `Authorization` header and `MCP_BEARER_TOKEN` in Vercel, then redeploy. |
| `AMP_TOKEN is not set on the server.` | Add `AMP_TOKEN` in Vercel for the Production environment and redeploy. |
| `Amp API 401` | The Amp token is wrong, expired, or revoked. Create a new one. |
| `Amp API 403` | The Amp token lacks a scope from step 1, or it is scoped to a workspace you're no longer in. |
| `Amp API 404` or `400` on `delegate` | The project name is wrong, or the token can't reach it. A workspace-scoped token sees only that workspace's projects. |
| `read_thread` stays at `awaiting_approval` | The agent wants to run a tool that needs approval. Open the thread link and approve or deny it. |

## Develop locally

```sh
npm install
AMP_TOKEN=... MCP_BEARER_TOKEN=... npm run dev
```

The server listens at `http://localhost:3000/api/mcp`. The tools live in [`app/api/mcp/route.ts`](app/api/mcp/route.ts) and the Amp API client in [`lib/amp.ts`](lib/amp.ts).

## License

[MIT](LICENSE)
