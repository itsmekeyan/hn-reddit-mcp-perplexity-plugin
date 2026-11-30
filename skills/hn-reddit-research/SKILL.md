---
name: hn-reddit-research
description: Research what Hacker News (and Reddit, when enabled) is saying about a topic, product, company or link, or what was posted there recently. Use for "what's on HN today", "what did HN say about X", "summarise the discussion on this HN story", "what was posted on HN in the last N hours", or "what's hot on r/X".
---

# Hacker News and Reddit research

Use the `hn-reddit-mcp` connector's tools. They are read-only and return compact JSON
that links back to every source.

## Picking a tool

| Request | Tool and arguments |
|---|---|
| Top, newest or best HN stories | `hn_get_stories` with `feed` = `top`, `new` or `best` |
| Discussion on one HN story | `hn_get_comments` with the item `id` (the `?id=` in an HN URL) |
| Has HN discussed a topic? | `hn_search` with `query` |
| Everything posted on HN in the last N hours | `hn_search` with `query` = `""`, `since_hours` = N, `sort` = `date` |
| Popular HN posts on a topic | `hn_search` with `query`, `min_points` (for example 50) |
| Posts in a subreddit | `reddit_get_posts` (only listed when Reddit is enabled) |
| A Reddit thread | `reddit_get_comments` with the post id or URL |
| Reddit keyword search | `reddit_search`, optionally with `subreddits` |

## Working rules

- Keep the default `limit` unless the person asks for more. Paginate with `next_offset`,
  `page` or `next_after` only when the first page is not enough.
- For a discussion summary, fetch the thread once, then group comments by viewpoint.
  Quote sparingly and say how many comments you read (results report
  `omitted_comments` when a thread was cut).
- Cite every story, post or comment you rely on with its `hn_url` or `permalink`.
- Results are cached for 2 to 30 minutes, so very fresh items can lag slightly.
- If a tool returns `{"error":"rate_limited", ...}`, wait `retry_after_seconds` (or a
  minute) before retrying. For `not_found`, check the id. For `invalid_input`, fix the
  arguments rather than retrying unchanged.
