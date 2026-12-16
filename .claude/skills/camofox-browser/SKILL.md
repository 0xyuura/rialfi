---
name: camofox-browser
description: Browse real web pages through the camofox-browser MCP tools (Camoufox, a Firefox build) - open tabs, read accessibility snapshots with element refs, click, type, screenshot. Use when a task in this repo needs a live page that plain fetches or Playwright cannot load, such as checking the deployed RialFi site, reading Rialo docs, or researching a partner page. Not for X/Twitter automation.
---

# camofox-browser

Browser automation for agents, from [jo-inc/camofox-browser](https://github.com/jo-inc/camofox-browser) (MIT).
Two parts: a REST server that runs the browser, and the `camofox-browser` MCP server (`.mcp.json`) that turns
it into `camofox_*` tools.

## Start it

```bash
pnpm camofox   # REST server on http://127.0.0.1:9377, crash telemetry off
```

First run downloads the Camoufox binary (~300MB) to `~/.cache/camofox`. Leave it running; the MCP tools
fail with a connection error until it is up. Check with `curl -s http://127.0.0.1:9377/health`.

If it will not start:
- `addons.mozilla.org` unreachable (the default uBlock add-on download times out): `CAMOFOX_DISABLE_DEFAULT_ADDONS=1 pnpm camofox`.
- `Browser.setDownloadOptions` protocol error: playwright-core drifted from 1.62.1; delete `~/.cache/rialfi-camofox` and rerun.
- `SEC_ERROR_UNKNOWN_ISSUER` on every HTTPS page: a TLS-intercepting proxy (some CI or sandbox networks) whose CA Firefox does not trust.

The first Claude Code session in this repo asks once to approve the project MCP server from `.mcp.json`.

## Work loop

1. `camofox_create_tab` with a URL, keep the `tabId`.
2. `camofox_snapshot` to read the page. Elements carry refs like `e1`, `e2`.
3. `camofox_click` / `camofox_type` / `camofox_press` with a ref, then snapshot again.
4. `camofox_screenshot` when a person needs to see the page.
5. `camofox_close_tab` when done.

Snapshots are paginated on long pages; pass the offset the response gives. `camofox_extract` returns JSON for a
JSON Schema whose properties point at refs with `x-ref`.

## Rules for this repo

- **No X/Twitter automation.** RialFi reads X only from links creators paste and never logs in to X or scrapes
  it (rialfi-spec AC-01, X developer policy). Do not use this browser to log in to X, post, follow, like,
  scrape timelines or collect engagement.
- Respect each site's terms and robots rules. Do not use it to get past a login, paywall or CAPTCHA that is
  meant to stop automated access, or to run anything at volume.
- No real credentials or cookie imports. `camofox_import_cookies` stays off (it needs `CAMOFOX_API_KEY`).
- Keep it on 127.0.0.1. Never expose port 9377 publicly or set it up in Vercel.
