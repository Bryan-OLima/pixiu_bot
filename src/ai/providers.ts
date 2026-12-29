// Chamadas HTTP aos provedores (ARCHITECTURE_BOT.md, seções 3, 3.1 e 8). Sem SDK: fetch direto.
// Nunca registrar a chave nem o conteúdo do prompt em log.
import type { ProviderLimits } from "../config/types.js";

export interface Prompt {
  system: string;
  user: string;
  maxTokens: number;
}

export type FailureKind = "timeout" | "rate_limit" | "error" | "empty" | "model_missing";

export type CallResult =
  | { ok: true; text: string; truncated: boolean; tokens: number | null; tokensIn: number | null; tokensOut: number | null }
  | { ok: false; kind: "safety" }
  | { ok: false; kind: FailureKind; status?: number; retryAfterMs?: number };

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Corta na última frase completa (para resposta interrompida por falta de tokens). */
export function lastCompleteSentence(text: string): string {
  const re = /[.!?…](?=["'”’)\]]*(\s|$))/gu;
  let end = -1;
  for (let m = re.exec(text); m; m = re.exec(text)) end = m.index + m[0].length;
  if (end < 0) return "";
  // Inclui aspas/parênteses de fechamento logo depois da pontuação.
  const tail = /^["'”’)\]]*/u.exec(text.slice(end))?.[0] ?? "";
  return text.slice(0, end + tail.length).trim();
}

function retryAfterMs(res: Response): number | undefined {
  const v = res.headers.get("retry-after");
  if (!v) return undefined;
  const s = Number(v);
  return Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : undefined;
}

async function post(fetchImpl: FetchLike, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) {
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { res, json };
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    return { error: name === "TimeoutError" || name === "AbortError" ? ("timeout" as const) : ("error" as const) };
  }
}

function httpFailure(res: Response): CallResult {
  if (res.status === 429) {
    const ra = retryAfterMs(res);
    return ra === undefined ? { ok: false, kind: "rate_limit", status: 429 } : { ok: false, kind: "rate_limit", status: 429, retryAfterMs: ra };
  }
  if (res.status === 404) return { ok: false, kind: "model_missing", status: 404 };
  return { ok: false, kind: "error", status: res.status };
}

/** Tokens informados pelo provedor (null quando não vieram). */
interface Usage {
  total: number | null;
  in: number | null;
  out: number | null;
}

function finish(text: string, truncated: boolean, u: Usage): CallResult {
  const clean = (truncated ? lastCompleteSentence(text) : text).trim();
  if (clean === "") return { ok: false, kind: "empty" };
  return { ok: true, text: clean, truncated, tokens: u.total, tokensIn: u.in, tokensOut: u.out };
}

const GEMINI_SAFETY = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"]);

export async function callGemini(p: ProviderLimits, model: string, key: string, prompt: Prompt, fetchImpl: FetchLike = fetch): Promise<CallResult> {
  const generationConfig: Record<string, unknown> = { maxOutputTokens: prompt.maxTokens };
  if (p.thinking === "off") generationConfig.thinkingConfig = { thinkingBudget: 0 };
  else if (p.thinking !== "default") generationConfig.thinkingConfig = { thinkingLevel: p.thinking };
  const r = await post(
    fetchImpl,
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { "x-goog-api-key": key },
    {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts: [{ text: prompt.user }] }],
      generationConfig,
    },
    p.timeoutMs,
  );
  if ("error" in r) return { ok: false, kind: r.error! };
  if (!r.res.ok) return httpFailure(r.res);
  const j = r.json as {
    promptFeedback?: { blockReason?: string };
    candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    usageMetadata?: { totalTokenCount?: number; promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  } | null;
  if (j?.promptFeedback?.blockReason) return { ok: false, kind: "safety" };
  const cand = j?.candidates?.[0];
  if (cand?.finishReason && GEMINI_SAFETY.has(cand.finishReason)) return { ok: false, kind: "safety" };
  const text = (cand?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? "").join("");
  const um = j?.usageMetadata;
  const out = um?.candidatesTokenCount === undefined ? null : um.candidatesTokenCount + (um.thoughtsTokenCount ?? 0);
  return finish(text, cand?.finishReason === "MAX_TOKENS", { total: um?.totalTokenCount ?? null, in: um?.promptTokenCount ?? null, out });
}

export async function callGroq(p: ProviderLimits, model: string, key: string, prompt: Prompt, fetchImpl: FetchLike = fetch): Promise<CallResult> {
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    max_completion_tokens: prompt.maxTokens,
  };
  if (p.thinking === "low" || p.thinking === "medium" || p.thinking === "high") {
    body.reasoning_effort = p.thinking;
    body.include_reasoning = false;
  } else if (p.thinking === "off") body.reasoning_effort = "none";
  const r = await post(fetchImpl, "https://api.groq.com/openai/v1/chat/completions", { authorization: `Bearer ${key}` }, body, p.timeoutMs);
  if ("error" in r) return { ok: false, kind: r.error! };
  if (!r.res.ok) return httpFailure(r.res);
  const j = r.json as { choices?: { finish_reason?: string; message?: { content?: string } }[]; usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } } | null;
  const ch = j?.choices?.[0];
  if (ch?.finish_reason === "content_filter") return { ok: false, kind: "safety" };
  const u = j?.usage;
  return finish(ch?.message?.content ?? "", ch?.finish_reason === "length", { total: u?.total_tokens ?? null, in: u?.prompt_tokens ?? null, out: u?.completion_tokens ?? null });
}
