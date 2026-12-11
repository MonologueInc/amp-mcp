# amp-mcp

A personal MCP server that lets other agents delegate work to Amp and follow it. It wraps the [Amp threads API](https://ampcode.com/api/external) with your personal access token and runs as one Next.js route on Vercel.

## Tools

| Tool | What it does |
| --- | --- |
| `delegate` | Starts an Amp thread in an orb, optionally in a project such as `monologue/MonologueBackend`, on Claude Opus 5.5 unless `agentMode` names another mode or model. Returns the thread ID at once. |
| `read_thread` | Reports whether the agent is working, idle, waiting for approval, or stopped on an error, plus its last reply or a condensed transcript. |
| `follow_up` | Sends a message to a thread. `steer: true` delivers it into a turn already running. |
| `list_threads` | Lists your threads, most recently updated first. |

Threads run for minutes, so `delegate` never waits. Agents call `read_thread` until the state is `idle`.

## Environment variables

| Name | Value |
| --- | --- |
| `AMP_TOKEN` | Personal access token from [Settings → Access Tokens](https://ampcode.com/settings/access-tokens) with `amp.api:threads:write`, `amp.api:threads.meta:read`, and `amp.api:threads.contents:read`. |
| `MCP_BEARER_TOKEN` | A long random string clients must send, such as the output of `openssl rand -hex 32`. |
| `AMP_API_BASE_URL` | Optional. Set it only if your workspace requires a custom domain. |

Anyone with `MCP_BEARER_TOKEN` can start orbs as you, with your credentials and credits. Rotate it if it leaks.

## Deploy

```sh
vercel link
vercel env add AMP_TOKEN production
vercel env add MCP_BEARER_TOKEN production
vercel deploy --prod
```

## Connect a client

Claude Code:

```sh
claude mcp add --transport http amp https://YOUR-APP.vercel.app/api/mcp \
  --header "Authorization: Bearer $MCP_BEARER_TOKEN"
```

Cursor (`~/.cursor/mcp.json`):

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

## Develop

```sh
npm install
AMP_TOKEN=... MCP_BEARER_TOKEN=... npm run dev
```
