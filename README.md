# hn-reddit-mcp: Perplexity Computer plugin

This plugin connects [Perplexity Computer](https://www.perplexity.ai) to the **hn-reddit-mcp** remote MCP server, which gives read-only access to Hacker News, and to Reddit when the server has Reddit enabled.

The repo contains only the plugin: a manifest, a connector config and one skill. The server runs separately on Cloudflare Workers, and its source code is not part of this repo.

## Install

**From GitHub (recommended)**

1. Open Perplexity, go to **Plugins**, select **Add custom**, then select **Import plugin from GitHub**.
2. Paste `https://github.com/itsmekeyan/hn-reddit-mcp-perplexity-plugin`.
3. Open the installed plugin and check that the **hn-reddit-mcp** connector is listed. Perplexity drops connectors it can't use without showing an error, so always check this.
4. Select **Connect** on the connector. The server needs no sign-in, so if you're asked to choose an authentication method, choose **None**.
5. In a Computer session, type **/** and pick the plugin, or just ask a question, for example *"What was posted on HN in the last 2 hours?"*

**From a ZIP (fallback)**

1. Download `hn-reddit-mcp-perplexity-plugin-v1.0.0.zip` from the [latest release](https://github.com/itsmekeyan/hn-reddit-mcp-perplexity-plugin/releases/latest).
2. Go to **Plugins**, select **Add custom**, then **Upload plugin or skill**, and choose the ZIP.
3. Carry on from step 3 above.

**Updating.** Perplexity copies the repo when you import it, so pushing new commits does not change a plugin that is already installed. To update, open the plugin, select **More actions**, then **Replace file**, and upload the ZIP from the latest release. You can also delete the plugin and import it again.

**Requirements.** Skills need a Perplexity plan that includes Computer. Inside an organization, custom connectors also depend on the org's connector settings.

## Authentication

**None.** The endpoint `https://hn-reddit-mcp.late-river-a166.workers.dev/mcp` is public. Every tool is read-only and returns public Hacker News or Reddit content. Requests are rate-limited per IP to 120 a minute. Above that, the server returns HTTP 429 with `Retry-After: 60`.

The public route is intentionally unauthenticated, because a public repo can't hold a secret. Perplexity skips plugin connectors that need fixed headers or have placeholder URLs, and GitHub import only accepts public repos. The server's other, secret-path endpoint, used by existing clients such as ChatGPT, keeps its own access control and is not referenced here.

You never need to enter an API key. Don't put one in `mcp.json`.

## Tools

| Tool | What it does |
|---|---|
| `hn_get_stories` | Stories from the HN `top`, `new` or `best` feed, with `offset` pagination. |
| `hn_get_comments` | A story and its whole discussion thread, flattened in reading order with depth. |
| `hn_search` | Algolia search by keyword and/or time window (`since_hours`). Filters: type (`story`, `comment`, `ask_hn`, `show_hn`), sort by date, `min_points`. |
| `reddit_get_posts`, `reddit_get_comments`, `reddit_search` | Subreddit posts, a thread's comments, and keyword search. These appear only when the server operator has configured Reddit API credentials. |

All tools carry `readOnlyHint: true`. Results are compact JSON that link back to the source (`hn_url` / `permalink`). Errors come back as tool results with `isError: true` and one of these reasons: `rate_limited`, `unavailable`, `not_found`, `forbidden`, `timeout`, `invalid_input` or `upstream_error`.

The bundled skill, [`skills/hn-reddit-research`](skills/hn-reddit-research/SKILL.md), tells Computer when to use each tool and how to cite results.

## Layout

```
plugin.json                       manifest (name, version, description)
mcp.json                          remote connector: streamable-http, HTTPS, no headers
skills/hn-reddit-research/SKILL.md
examples/                         curl, MCP Inspector, other-client config
scripts/validate.mjs              Perplexity import rules + secret scan (no dependencies)
scripts/smoke-test.mjs            live initialize / tools/list / tools/call / error checks
scripts/build-zip.sh              builds dist/*.zip for upload
.github/workflows/validate.yml    CI: validate, gitleaks, smoke test, build
```

## Development

Requires Node 18 or later. There are no dependencies to install.

```bash
npm run validate      # manifest, mcp.json and skill checks against Perplexity's rules, plus a secret scan
npm run smoke-test    # MCP handshake, tool discovery and read-only tool calls against the live server
npm run build         # dist/hn-reddit-mcp-perplexity-plugin-v<version>.zip
```

To release a version, bump `version` in `plugin.json` and `package.json`, then:

```bash
npm run build
git tag vX.Y.Z && git push --tags
gh release create vX.Y.Z dist/*.zip
```

To point the plugin at a different deployment, see [`examples/README.md`](examples/README.md).

## Perplexity compatibility notes

These rules come from Perplexity's help center as of November 2026. `scripts/validate.mjs` checks for them.

- `plugin.json` needs a `name`. `description` is optional, up to 1,024 characters.
- Connectors are defined in `mcp.json` at the package root, not in `plugin.json`. Each one needs an HTTPS `url` and a `type` of `streamable-http`, `http` or `sse`.
- Perplexity skips these connectors without showing an error: stdio entries, entries without a `type`, entries with fixed `headers`, URLs with unresolved placeholders, and any servers past the 15th.
- Limits: 32 skills, 1,000 files, 20 MB uncompressed. A plugin needs at least one skill or connector.
- GitHub import works only with public repositories.
