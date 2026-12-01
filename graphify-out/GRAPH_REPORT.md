# Graph Report - orca-antigravity-usage  (2026-12-01)

## Corpus Check
- 6 files · ~1,904 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 16 nodes · 25 edges · 4 communities (3 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c7140fff`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- usage.ts
- formatStatusBar
- formatBucketCompact
- worker.test.ts

## God Nodes (most connected - your core abstractions)
1. `formatStatusBar()` - 8 edges
2. `formatBucketCompact()` - 4 edges
3. `formatCountdown()` - 3 edges
4. `parseUsageOutput()` - 2 edges
5. `windowOrder()` - 2 edges
6. `shortWindowLabel()` - 2 edges
7. `shortGroupLabel()` - 2 edges
8. `shownPct()` - 2 edges
9. `formatResetClock()` - 2 edges
10. `UsageBucket` - 1 edges

## Surprising Connections (you probably didn't know these)
- `formatStatusBar()` --calls--> `formatCountdown()`  [EXTRACTED]
  src/usage.ts → src/usage.ts  _Bridges community 2 → community 1_

## Import Cycles
- None detected.

## Communities (4 total, 1 thin omitted)

### Community 0 - "usage.ts"
Cohesion: 0.40
Nodes (4): DisplayMode, EPOCH_CUTOFF_MS, FormattedStatus, UsageBucket

### Community 1 - "formatStatusBar"
Cohesion: 0.40
Nodes (5): formatResetClock(), formatStatusBar(), shortGroupLabel(), shortWindowLabel(), windowOrder()

### Community 2 - "formatBucketCompact"
Cohesion: 0.67
Nodes (3): formatBucketCompact(), formatCountdown(), shownPct()

## Knowledge Gaps
- **5 isolated node(s):** `UsageBucket`, `DisplayMode`, `FormattedStatus`, `EPOCH_CUTOFF_MS`, `SAMPLE_USAGE`
  These have ≤1 connection - possible missing edges or undocumented components.
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `formatStatusBar()` connect `formatStatusBar` to `usage.ts`, `formatBucketCompact`, `worker.test.ts`?**
  _High betweenness centrality (0.124) - this node is a cross-community bridge._
- **Why does `formatBucketCompact()` connect `formatBucketCompact` to `usage.ts`, `formatStatusBar`?**
  _High betweenness centrality (0.010) - this node is a cross-community bridge._
- **What connects `UsageBucket`, `DisplayMode`, `FormattedStatus` to the rest of the system?**
  _5 weakly-connected nodes found - possible documentation gaps or missing edges._