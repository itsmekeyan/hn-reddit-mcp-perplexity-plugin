# Developer examples

The endpoint is `https://hn-reddit-mcp.late-river-a166.workers.dev/mcp`.
It uses Streamable HTTP in stateless mode, so no session id is involved, and it needs no credentials.

## Raw JSON-RPC with curl

```bash
URL=https://hn-reddit-mcp.late-river-a166.workers.dev/mcp
H=(-H 'content-type: application/json' -H 'accept: application/json, text/event-stream')

# initialize
curl -s "$URL" "${H[@]}" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'

# tools/list
curl -s "$URL" "${H[@]}" -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# tools/call: everything posted on HN in the last 2 hours
curl -s "$URL" "${H[@]}" -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"hn_search","arguments":{"query":"","since_hours":2,"sort":"date","limit":5}}}'
```

## MCP Inspector

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP, URL: the endpoint above
```

## Other MCP clients

You can use the same server outside Perplexity. [`mcp-client-config.json`](mcp-client-config.json) is the usual `mcpServers` shape that Claude Code (`.mcp.json`), Cursor and similar clients accept.

## Pointing the plugin at your own deployment

1. Deploy the server, then confirm that `https://<your-worker>/mcp` answers `initialize`.
2. Change `url` in [`../mcp.json`](../mcp.json).
3. Run `npm run validate && node scripts/smoke-test.mjs`, then `npm run build`.

The validator rejects URLs that Perplexity would silently skip: non-HTTPS URLs, placeholders such as `${VAR}`, entries with `headers`, and stdio entries. It also rejects URLs that look like they contain a secret path segment, because this repo is public.
