// Thin client for the Amp threads API (https://ampcode.com/api/external).
// Every call uses the personal access token in AMP_TOKEN, so it acts as you.

const API = (process.env.AMP_API_BASE_URL ?? "https://ampcode.com/api/v2").replace(/\/$/, "");

export class AmpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function amp<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const token = process.env.AMP_TOKEN;
  if (!token) throw new AmpError(500, "AMP_TOKEN is not set on the server.");
  const res = await fetch(`${API}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try {
      detail = JSON.parse(text).error ?? text;
    } catch {}
    throw new AmpError(res.status, `Amp API ${res.status}: ${detail}`);
  }
  return JSON.parse(text) as T;
}

// Accepts T-..., @T-..., or any ampcode.com thread URL.
export function threadID(ref: string): string {
  const match = ref.match(/T-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (!match) throw new AmpError(400, `Not an Amp thread ID or URL: ${ref}`);
  return match[0];
}

export const threadURL = (id: string) => `https://ampcode.com/threads/${id}`;

export type AgentState = "working" | "idle" | "awaiting_approval" | "error";

export type ThreadMeta = {
  id: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
  agentState?: { state: AgentState; updatedAt: string };
  stats?: { messageCount: number; userMessageCount: number };
};

export function createThread(body: {
  message: string;
  project?: string;
  title?: string;
  labels?: string[];
  agentMode?: string;
}) {
  return amp<{ thread: { id: string; url: string; agentMode: string } }>("/threads", {
    method: "POST",
    body,
  });
}

export function postMessage(id: string, body: { message: string; steer?: boolean }) {
  return amp<{ thread: { id: string; url: string }; messageID: string }>(
    `/threads/${id}/messages`,
    { method: "POST", body },
  );
}

export function getMetadata(id: string) {
  return amp<ThreadMeta>(`/threads/${id}/metadata`);
}

export function listUserThreads(limit: number, cursor?: string) {
  const q = new URLSearchParams({ limit: String(limit) });
  if (cursor) q.set("cursor", cursor);
  return amp<{ threads: ThreadMeta[]; nextCursor?: string }>(`/user/threads?${q}`);
}

// Messages come oldest first, 100 per page at most, so reading the latest ones
// means paging to the end. The page cap keeps one call inside the function timeout.
export async function getAllMessages(id: string, maxPages = 30): Promise<unknown[]> {
  const all: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams({ limit: "100" });
    if (cursor) q.set("cursor", cursor);
    const res = await amp<{ messages: unknown[]; nextCursor?: string }>(
      `/threads/${id}/messages?${q}`,
    );
    all.push(...res.messages);
    cursor = res.nextCursor;
    if (!cursor || res.messages.length === 0) break;
  }
  return all;
}
