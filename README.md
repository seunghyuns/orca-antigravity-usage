# Antigravity Usage (`orca-antigravity-usage`)

Orca desktop status bar plugin that displays **all Antigravity (`agy`) quota buckets** (Gemini 5-hour & Weekly, Claude/GPT 5-hour & Weekly) with reset countdowns, hover tooltip details, and click-to-refresh.

## Status bar example

```text
AGY G 95% 4h04m · 98% 6d23h | C/G 100% · 100%
```

- **G**: Gemini Models (5-hour · Weekly)
- **C/G**: Claude and GPT models (5-hour · Weekly)
- Click the status bar item to refresh immediately.

## Install in Orca

1. Enable plugins in Orca (**Settings → Plugins → Turn on plugins**, or `orca plugin system on`).
2. Install from GitHub:
   ```bash
   orca plugin install seunghyuns/orca-antigravity-usage
   ```
3. Re-run with the `--approve <fingerprint>` flag printed by Orca.

## Settings

Open **Settings → Plugins → Antigravity Usage**:

- **Display mode**: `남음 (%)` (remaining, default) or `사용 (%)` (used)
- **Refresh interval (minutes)**: Polling interval (`1`–`60`, default `3`)
- **Antigravity CLI path**: Optional path to `agy` (auto-detected on macOS/Windows/Linux when blank)
- **SSH host (optional)**: Set `user@host` (or SSH alias) to poll `agy -p "/usage"` from another machine over SSH
