import { API_BASE, ChatResponse, api } from "./api";

type Frame = { kind: string; data: unknown };

async function readEvents(response: Response, onFrame: (event: Frame) => void) {
  if (!response.ok || !response.body) throw new Error("Live connection unavailable. Check your cart before retrying.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    pending += part.value;
    const lines = pending.split("\n");
    pending = lines.pop() || "";
    for (const line of lines) {
      if (line.startsWith("data: ")) onFrame(JSON.parse(line.slice(6)));
    }
  }
}

export async function sendStream(token: string, body: Parameters<typeof api.chat>[1] & {
  suggested_ids: string[]; previous_eta?: number;
}, update: (value: string) => void, signal: AbortSignal) {
  const response = await fetch(API_BASE + "/chat/stream", {
    method: "POST", signal, body: JSON.stringify(body),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
  });
  // Only retry when the old server explicitly lacks the streaming route.
  if (response.status === 404 || response.status === 405) return api.chat(token, body);
  let text = "";
  let result: ChatResponse | undefined;
  await readEvents(response, ({ kind, data }) => {
    if (kind === "tool") update("Genie · " + String(data).replaceAll("_", " "));
    if (kind === "text") update(text += String(data));
    if (kind === "result") result = data as ChatResponse;
    if (kind === "error") throw new Error(String(data));
  });
  if (!result) throw new Error("Chat was interrupted. Check your cart and orders before retrying.");
  return result;
}

export function watchOrders(token: string, onChange: (id: string, status: string) => void) {
  const controller = new AbortController();
  let previous: Record<string, string> | undefined;
  let timer: ReturnType<typeof setTimeout>;
  async function connect() {
    try {
      const response = await fetch(API_BASE + "/orders/stream/live", {
        signal: controller.signal, headers: { Authorization: "Bearer " + token },
      });
      if ([401, 403, 404].includes(response.status)) return;
      await readEvents(response, ({ kind, data }) => {
        if (kind !== "orders" || controller.signal.aborted) return;
        const next = data as Record<string, string>;
        for (const [id, status] of Object.entries(next)) {
          if (previous && previous[id] !== status) onChange(id, status);
        }
        previous = next;
      });
    } catch { /* The Orders tab also refreshes on demand. */ }
    if (!controller.signal.aborted) timer = setTimeout(connect, 4000);
  }
  connect();
  return () => { controller.abort(); clearTimeout(timer); };
}
