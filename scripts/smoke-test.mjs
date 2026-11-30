#!/usr/bin/env node
// End-to-end MCP check against the live endpoint(s) in mcp.json, speaking Streamable HTTP
// the way a remote client (such as Perplexity Computer) does. Only read-only tools are called.
// Usage: node scripts/smoke-test.mjs [url]   (zero dependencies, Node 18+)

import { readFileSync } from "node:fs";

const urls = process.argv[2]
  ? [process.argv[2]]
  : Object.values(JSON.parse(readFileSync(new URL("../mcp.json", import.meta.url), "utf8")).mcpServers).map((s) => s.url);

let failures = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

let nextId = 1;
async function rpc(url, method, params, { notify = false, sessionId } = {}) {
  const body = { jsonrpc: "2.0", method, ...(params ? { params } : {}), ...(notify ? {} : { id: nextId++ }) };
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (notify) return { res };
  // Responses may be plain JSON or an SSE stream carrying the JSON-RPC message.
  const payload = text.includes("data:")
    ? text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).find((d) => d.includes('"id"'))
    : text;
  let msg;
  try {
    msg = JSON.parse(payload);
  } catch {
    msg = { parseError: text.slice(0, 200) };
  }
  return { res, msg };
}

const textOf = (result) => result?.content?.find((c) => c.type === "text")?.text ?? "";

for (const url of urls) {
  console.log(`\n${url}`);
  const base = new URL(url);

  // 1. Reachability
  const health = await fetch(new URL("/health", base)).catch((e) => ({ ok: false, statusText: e.message }));
  check(health.ok, "endpoint reachable (/health)", String(health.status ?? health.statusText));

  // 2. CORS preflight (browser-based clients)
  const pre = await fetch(url, {
    method: "OPTIONS",
    headers: { origin: "https://www.perplexity.ai", "access-control-request-method": "POST" },
  });
  check(pre.status < 300 && !!pre.headers.get("access-control-allow-origin"), "CORS preflight", String(pre.status));

  // 3. initialize
  const t0 = Date.now();
  const init = await rpc(url, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "perplexity-plugin-smoke-test", version: "1.0.0" },
  });
  const info = init.msg?.result;
  check(init.res.status === 200 && !!info?.serverInfo, "initialize", `${init.res.status}, ${info?.serverInfo?.name} ${info?.serverInfo?.version}, protocol ${info?.protocolVersion}, ${Date.now() - t0} ms`);
  check(!!info?.capabilities?.tools, "server advertises tools capability");
  const sessionId = init.res.headers.get("mcp-session-id") ?? undefined;
  check(true, "transport mode", sessionId ? `stateful (session ${sessionId.slice(0, 8)}…)` : "stateless (no session id)");

  const initd = await rpc(url, "notifications/initialized", undefined, { notify: true, sessionId });
  check(initd.res.status < 300, "notifications/initialized accepted", String(initd.res.status));

  // 4. tools/list
  const list = await rpc(url, "tools/list", {}, { sessionId });
  const tools = list.msg?.result?.tools ?? [];
  check(tools.length > 0, "tools/list", tools.map((t) => t.name).join(", "));
  for (const name of ["hn_get_stories", "hn_get_comments", "hn_search"])
    check(tools.some((t) => t.name === name), `tool present: ${name}`);
  check(tools.every((t) => t.annotations?.readOnlyHint === true), "every tool is annotated readOnlyHint");
  check(tools.every((t) => t.inputSchema?.type === "object"), "every tool has an object inputSchema");

  // 5. tools/call (read-only)
  // 4b. A request carrying a third-party Origin (as a browser or proxy might send) is accepted
  const originRes = await fetch(url, {
    method: "POST",
    headers: { origin: "https://www.perplexity.ai", "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method: "tools/list" }),
  });
  check(originRes.status === 200, "request with Origin: https://www.perplexity.ai", String(originRes.status));

  const call = await rpc(url, "tools/call", { name: "hn_get_stories", arguments: { feed: "top", limit: 3 } }, { sessionId });
  let stories;
  try {
    stories = JSON.parse(textOf(call.msg?.result));
  } catch {}
  const n = stories?.stories?.length ?? stories?.items?.length;
  check(!call.msg?.result?.isError && !!stories, "tools/call hn_get_stories", `${n ?? "?"} stories, ${textOf(call.msg?.result).length} chars`);

  const search = await rpc(url, "tools/call", { name: "hn_search", arguments: { query: "", since_hours: 2, sort: "date", limit: 3 } }, { sessionId });
  check(!search.msg?.result?.isError, "tools/call hn_search (last 2 hours)", textOf(search.msg?.result).slice(0, 80));

  // 6. Error handling: tool-level errors come back as isError results, protocol errors as JSON-RPC errors
  const bad = await rpc(url, "tools/call", { name: "hn_search", arguments: { query: "" } }, { sessionId });
  const badBody = (() => {
    try {
      return JSON.parse(textOf(bad.msg?.result));
    } catch {
      return {};
    }
  })();
  check(bad.msg?.result?.isError === true && badBody.error === "invalid_input", "invalid arguments → isError invalid_input");

  const unknown = await rpc(url, "tools/call", { name: "no_such_tool", arguments: {} }, { sessionId });
  check(!!unknown.msg?.error || unknown.msg?.result?.isError === true, "unknown tool → error", JSON.stringify(unknown.msg?.error ?? unknown.msg?.result).slice(0, 80));

  const method = await rpc(url, "no/such/method", {}, { sessionId });
  check(method.msg?.error?.code === -32601, "unknown method → JSON-RPC -32601");

  // 7. Access control on the server's private secret-path route is unchanged
  const guess = await fetch(new URL(`/mcp/${"x".repeat(32)}`, base), { method: "POST", body: "{}" });
  check(guess.status === 404, "secret-path route still rejects a wrong secret", String(guess.status));
}

console.log(failures ? `\n✗ ${failures} check(s) failed` : "\n✓ all checks passed");
process.exit(failures ? 1 : 0);
