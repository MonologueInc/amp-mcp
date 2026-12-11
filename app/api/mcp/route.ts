import { timingSafeEqual } from "node:crypto";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { z } from "zod";
import {
  createThread,
  getAllMessages,
  getMetadata,
  listUserThreads,
  postMessage,
  threadID,
  threadURL,
  type ThreadMeta,
} from "@/lib/amp";

export const maxDuration = 60;

type Block = { type: string; text?: string; name?: string; input?: unknown };
type Message = { role: string; createdAt?: string; content?: Block[] | string };

const ok = (text: string) => ({ content: [{ type: "text" as const, text }] });
const fail = (e: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }],
});

function state(meta: ThreadMeta) {
  const s = meta.agentState?.state;
  const hint: Record<string, string> = {
    working: "the agent is still working; read again in a minute or two",
    idle: "the agent finished its turn and is waiting for the next message",
    awaiting_approval: "the agent is waiting for a person to approve a tool call in Amp",
    error: "the turn stopped on an error; Amp may retry it on its own",
  };
  return s ? `${s} (${hint[s]})` : "starting (the agent has not reported yet; read again shortly)";
}

function blocks(m: Message): Block[] {
  return typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content ?? []);
}

function brief(input: unknown): string {
  const s = JSON.stringify(input ?? {});
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
}

// Renders user text, agent text, and one line per tool call; drops thinking and tool output.
function transcript(messages: Message[], includeTools: boolean): string {
  const out: string[] = [];
  for (const m of messages) {
    for (const b of blocks(m)) {
      if (b.type === "text" && b.text?.trim()) {
        out.push(`### ${m.role === "user" ? "User" : "Agent"}\n${b.text.trim()}`);
      } else if (b.type === "tool_use" && includeTools) {
        out.push(`- tool: ${b.name} ${brief(b.input)}`);
      }
    }
  }
  return out.join("\n\n");
}

function lastAgentText(messages: Message[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "assistant") continue;
    const text = blocks(messages[i])
      .filter((b) => b.type === "text" && b.text?.trim())
      .map((b) => b.text!.trim())
      .join("\n\n");
    if (text) return text;
  }
}

const handler = createMcpHandler(
  (server) => {
    server.registerTool(
      "delegate",
      {
        title: "Delegate to Amp",
        description:
          "Start a new Amp thread that works on a task in its own cloud machine (an orb) with the repository checked out, as the Amp account owner. Returns at once with the thread ID; the agent keeps working for minutes. Check on it with read_thread. Write the message as a complete brief: the agent has not seen this conversation.",
        inputSchema: z.object({
          message: z.string().min(1).describe("The task for the Amp agent."),
          project: z
            .string()
            .optional()
            .describe(
              "Amp project as namespace/name, such as monologue/MonologueBackend. Omit for a thread with no repository.",
            ),
          title: z.string().max(256).optional().describe("Thread title. Omit to let Amp name it."),
          labels: z.array(z.string()).max(20).optional().describe("Lowercase labels, letters, digits and hyphens."),
          agentMode: z
            .string()
            .default("anthropic/claude-opus-5-5")
            .describe("Amp agent mode or model key, such as anthropic/claude-fable-5-2. Defaults to Claude Opus 5.5."),
        }),
      },
      async (args) => {
        try {
          const { thread } = await createThread(args);
          return ok(`Started ${thread.id}\nURL: ${thread.url}\nMode: ${thread.agentMode}\nUse read_thread to follow it.`);
        } catch (e) {
          return fail(e);
        }
      },
    );

    server.registerTool(
      "read_thread",
      {
        title: "Read Amp thread",
        description:
          "Read an Amp thread: whether its agent is working, idle (finished), waiting for approval, or stopped on an error, and what it said. mode 'latest' returns the state and the agent's last reply; 'transcript' returns the conversation, newest part last, trimmed from the start to max_chars.",
        inputSchema: z.object({
          thread: z.string().describe("Thread ID (T-...) or ampcode.com thread URL."),
          mode: z.enum(["latest", "transcript"]).default("latest"),
          include_tools: z.boolean().default(true).describe("Transcript only: list the tools the agent ran."),
          max_chars: z.number().int().min(1000).max(200000).default(40000),
        }),
        annotations: { readOnlyHint: true },
      },
      async ({ thread, mode, include_tools, max_chars }) => {
        try {
          const id = threadID(thread);
          const [meta, messages] = await Promise.all([getMetadata(id), getAllMessages(id)]);
          const head = [
            `Thread: ${id}${meta.title ? ` "${meta.title}"` : ""}`,
            `URL: ${threadURL(id)}`,
            `State: ${state(meta)}`,
            `Updated: ${meta.updatedAt}`,
          ].join("\n");
          let body =
            mode === "latest"
              ? `Last agent reply:\n${lastAgentText(messages as Message[]) ?? "(none yet)"}`
              : transcript(messages as Message[], include_tools);
          if (body.length > max_chars) body = `…(earlier part trimmed)\n${body.slice(-max_chars)}`;
          return ok(`${head}\n\n${body}`);
        } catch (e) {
          return fail(e);
        }
      },
    );

    server.registerTool(
      "follow_up",
      {
        title: "Send follow-up to Amp thread",
        description:
          "Send a message to an existing Amp thread. If the agent is idle it starts a new turn; if it is working, the message waits for the turn to end unless steer is true, which delivers it into the current turn.",
        inputSchema: z.object({
          thread: z.string().describe("Thread ID (T-...) or ampcode.com thread URL."),
          message: z.string().min(1),
          steer: z.boolean().default(false),
        }),
      },
      async ({ thread, message, steer }) => {
        try {
          const res = await postMessage(threadID(thread), { message, steer });
          return ok(`Sent ${res.messageID} to ${res.thread.id}\nURL: ${res.thread.url}\nUse read_thread to see the reply.`);
        } catch (e) {
          return fail(e);
        }
      },
    );

    server.registerTool(
      "list_threads",
      {
        title: "List my Amp threads",
        description:
          "List the account owner's Amp threads, most recently updated first, with title, agent state, and last update. Pass next_cursor from a previous call to get the next page.",
        inputSchema: z.object({
          limit: z.number().int().min(1).max(100).default(20),
          cursor: z.string().optional(),
        }),
        annotations: { readOnlyHint: true },
      },
      async ({ limit, cursor }) => {
        try {
          const res = await listUserThreads(limit, cursor);
          const lines = res.threads.map(
            (t) => `${t.id}  ${t.agentState?.state ?? "-"}  ${t.updatedAt}  ${t.title ?? "(untitled)"}`,
          );
          if (res.nextCursor) lines.push(`next_cursor: ${res.nextCursor}`);
          return ok(lines.join("\n") || "No threads.");
        } catch (e) {
          return fail(e);
        }
      },
    );
  },
  { serverInfo: { name: "amp", version: "0.1.0" } },
);

// Clients must send Authorization: Bearer <MCP_BEARER_TOKEN>.
function verifyToken(_req: Request, token?: string) {
  const expected = process.env.MCP_BEARER_TOKEN;
  if (!expected || !token) return undefined;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;
  return { token, clientId: "owner", scopes: [] };
}

const authed = withMcpAuth(handler, verifyToken, { required: true });

export { authed as GET, authed as POST, authed as DELETE };
