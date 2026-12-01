export interface UsageBucket {
  group: string
  window: string
  remainingPct: number
  resetAtMs: number | null
}

export type DisplayMode = 'remaining' | 'used'

export interface FormattedStatus {
  text: string
  tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
  tooltip: string
}

const EPOCH_CUTOFF_MS = Date.UTC(2000, 0, 1)

export function parseUsageOutput(stdout: string): UsageBucket[] {
  const buckets: UsageBucket[] = []
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const cols = line.split('\t').map((c) => c.trim())
    if (cols.length < 3) continue
    const [group, windowName, pctText, resetText = ''] = cols
    const pctMatch = pctText.match(/(\d+(?:\.\d+)?)\s*%/)
    if (!pctMatch) continue
    const remainingPct = Math.max(0, Math.min(100, Math.round(Number(pctMatch[1]))))
    let resetAtMs: number | null = null
    if (resetText) {
      const parsed = Date.parse(resetText)
      if (!Number.isNaN(parsed) && parsed > EPOCH_CUTOFF_MS) {
        resetAtMs = parsed
      }
    }
    buckets.push({ group, window: windowName, remainingPct, resetAtMs })
  }
  return buckets
}

export function formatCountdown(resetAtMs: number | null, nowMs: number): string {
  if (resetAtMs === null) return ''
  const diffSec = Math.floor((resetAtMs - nowMs) / 1000)
  if (diffSec <= 0) return ''
  const totalMin = Math.floor(diffSec / 60)
  const totalHrs = Math.floor(totalMin / 60)
  const days = Math.floor(totalHrs / 24)
  if (days >= 1) {
    const remHrs = totalHrs % 24
    return remHrs > 0 ? `${days}d${remHrs}h` : `${days}d`
  }
  if (totalHrs >= 1) {
    const remMin = totalMin % 60
    return remMin > 0 ? `${totalHrs}h${remMin}m` : `${totalHrs}h`
  }
  return `${Math.max(1, totalMin)}m`
}

function windowOrder(windowName: string): number {
  const lower = windowName.toLowerCase()
  if (lower.includes('five hour') || lower.includes('5h') || lower.includes('hour')) return 0
  if (lower.includes('week')) return 1
  return 2
}

function shortWindowLabel(windowName: string): string {
  const lower = windowName.toLowerCase()
  if (lower.includes('five hour') || lower.includes('5h')) return '5시간'
  if (lower.includes('week')) return '주간'
  return windowName
}

function shortGroupLabel(group: string): string {
  const lower = group.toLowerCase()
  if (lower.includes('gemini')) return 'G'
  if (lower.includes('claude') || lower.includes('gpt')) return 'C/G'
  return group.slice(0, 6)
}

function shownPct(b: UsageBucket, mode: DisplayMode): number {
  return mode === 'used' ? 100 - b.remainingPct : b.remainingPct
}

function formatBucketCompact(b: UsageBucket, nowMs: number, mode: DisplayMode): string {
  const pct = shownPct(b, mode)
  const cd = formatCountdown(b.resetAtMs, nowMs)
  return cd ? `${pct}% ${cd}` : `${pct}%`
}

function formatResetClock(resetAtMs: number | null): string {
  if (resetAtMs === null) return '미소진'
  const d = new Date(resetAtMs)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}/${dd} ${hh}:${mi}`
}

export function formatStatusBar(
  buckets: UsageBucket[],
  nowMs = Date.now(),
  mode: DisplayMode = 'remaining'
): FormattedStatus {
  if (buckets.length === 0) {
    return {
      text: 'AGY --',
      tone: 'neutral',
      tooltip: 'Antigravity 사용량 정보를 파싱하지 못했습니다. 클릭하여 다시 조회하세요.'
    }
  }

  const grouped = new Map<string, UsageBucket[]>()
  for (const b of buckets) {
    const list = grouped.get(b.group) ?? []
    list.push(b)
    grouped.set(b.group, list)
  }

  const modeLabel = mode === 'used' ? '사용' : '남음'
  const segments: string[] = []
  const tooltipLines: string[] = [`Antigravity 전체 사용량 (${modeLabel} 기준)`]

  for (const [group, list] of grouped.entries()) {
    list.sort((a, b) => windowOrder(a.window) - windowOrder(b.window))
    const compactItems = list.map((b) => formatBucketCompact(b, nowMs, mode))
    segments.push(`${shortGroupLabel(group)} ${compactItems.join(' · ')}`)

    tooltipLines.push(`\n[${group}]`)
    for (const b of list) {
      const cd = formatCountdown(b.resetAtMs, nowMs)
      const resetInfo = b.resetAtMs ? `${cd ? `${cd} 후, ` : ''}${formatResetClock(b.resetAtMs)} 리셋` : '미소진'
      tooltipLines.push(
        `  • ${shortWindowLabel(b.window)}: 남음 ${b.remainingPct}% / 사용 ${100 - b.remainingPct}% (${resetInfo})`
      )
    }
  }

  const minRemaining = Math.min(...buckets.map((b) => b.remainingPct))
  const tone: FormattedStatus['tone'] =
    minRemaining <= 15 ? 'danger' : minRemaining <= 35 ? 'warning' : 'neutral'

  const refreshed = new Date(nowMs)
  const hh = String(refreshed.getHours()).padStart(2, '0')
  const mi = String(refreshed.getMinutes()).padStart(2, '0')
  tooltipLines.push(`\n갱신: ${hh}:${mi} · 클릭하여 새로고침`)

  return {
    text: `AGY ${modeLabel} ${segments.join(' | ')}`,
    tone,
    tooltip: tooltipLines.join('\n')
  }
}
