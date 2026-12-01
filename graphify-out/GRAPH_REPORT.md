# Graph Report - orca-antigravity-usage  (2026-12-01)

## Corpus Check
- 6 files · ~2,981 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 35 nodes · 62 edges · 7 communities (5 shown, 2 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e4e97a09`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- usage.ts
- formatProviderStatusBar
- formatBucketCompact
- worker.test.ts
- worker.ts
- curlWithBearer
- defaultFetchAgy

## God Nodes (most connected - your core abstractions)
1. `formatProviderStatusBar()` - 12 edges
2. `createActivator()` - 7 edges
3. `parseZaiQuotaJson()` - 5 edges
4. `parseUsageOutput()` - 4 edges
5. `formatBucketCompact()` - 4 edges
6. `formatCountdown()` - 3 edges
7. `UsageBucket` - 2 edges
8. `DisplayMode` - 2 edges
9. `zaiWindowLabel()` - 2 edges
10. `windowOrder()` - 2 edges

## Surprising Connections (you probably didn't know these)
- `createActivator()` --calls--> `formatProviderStatusBar()`  [EXTRACTED]
  src/worker.ts → src/usage.ts
- `createActivator()` --calls--> `parseUsageOutput()`  [EXTRACTED]
  src/worker.ts → src/usage.ts
- `createActivator()` --calls--> `parseZaiQuotaJson()`  [EXTRACTED]
  src/worker.ts → src/usage.ts

## Import Cycles
- None detected.

## Communities (7 total, 2 thin omitted)

### Community 0 - "usage.ts"
Cohesion: 0.40
Nodes (4): clampStatusText(), EPOCH_CUTOFF_MS, FormattedStatus, ZaiLimitRow

### Community 1 - "formatProviderStatusBar"
Cohesion: 0.33
Nodes (6): formatProviderStatusBar(), formatResetClock(), formatStatusBar(), shortGroupLabel(), shortWindowLabel(), windowOrder()

### Community 2 - "formatBucketCompact"
Cohesion: 0.67
Nodes (3): formatBucketCompact(), formatCountdown(), shownPct()

### Community 3 - "worker.test.ts"
Cohesion: 0.28
Nodes (8): parseUsageOutput(), parseZaiQuotaJson(), zaiWindowLabel(), activate(), createActivator(), resolveZaiApiKey(), SAMPLE_AGY, SAMPLE_GLM

### Community 4 - "worker.ts"
Cohesion: 0.25
Nodes (6): DisplayMode, UsageBucket, FetchAgyFn, FetchConfig, FetchGlmFn, ZAI_ENDPOINTS

## Knowledge Gaps
- **9 isolated node(s):** `FormattedStatus`, `EPOCH_CUTOFF_MS`, `ZaiLimitRow`, `SAMPLE_AGY`, `SAMPLE_GLM` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `formatProviderStatusBar()` connect `formatProviderStatusBar` to `usage.ts`, `formatBucketCompact`, `worker.test.ts`, `worker.ts`?**
  _High betweenness centrality (0.152) - this node is a cross-community bridge._
- **Why does `createActivator()` connect `worker.test.ts` to `formatProviderStatusBar`, `worker.ts`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **Why does `parseZaiQuotaJson()` connect `worker.test.ts` to `usage.ts`, `worker.ts`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **What connects `FormattedStatus`, `EPOCH_CUTOFF_MS`, `ZaiLimitRow` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._