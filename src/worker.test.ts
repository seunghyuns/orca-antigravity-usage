import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { formatProviderStatusBar, parseUsageOutput, parseZaiQuotaJson } from './usage'
import { createActivator } from './worker'

const SAMPLE_AGY = [
  'Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-08T01:28:58Z',
  'Gemini Models\tFive Hour Limit Remaining\t96%\t2026-12-01T06:28:58Z',
  'Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z',
  'Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z'
].join('\n')

const SAMPLE_GLM = JSON.stringify({
  code: 200,
  msg: 'Operation successful',
  data: {
    level: 'pro',
    limits: [
      {
        type: 'CREDIT_LIMIT',
        unit: 3,
        number: 5,
        usage: 12000,
        currentValue: 1105,
        remaining: 10894,
        percentage: 9,
        nextResetTime: Date.parse('2026-12-01T06:13:00Z')
      },
      {
        type: 'CREDIT_LIMIT',
        unit: 6,
        number: 1,
        usage: 60000,
        currentValue: 1105,
        remaining: 58894,
        percentage: 1,
        nextResetTime: Date.parse('2026-12-08T00:00:00Z')
      }
    ]
  }
})

test('formats AGY and GLM status bar items cleanly within 64-char limit', () => {
  const agy = parseUsageOutput(SAMPLE_AGY)
  const glm = parseZaiQuotaJson(SAMPLE_GLM)
  assert.equal(agy.length, 4)
  assert.equal(glm.level, 'pro')
  assert.equal(glm.buckets.length, 2)

  const nowMs = Date.parse('2026-12-01T02:00:00Z')
  const agyRem = formatProviderStatusBar('AGY', 'Antigravity 사용량', agy, { nowMs, mode: 'remaining' })
  assert.equal(agyRem.text, 'AGY 남음 G 96% 4h28m · 98% 6d23h | C/G 100% · 100%')
  assert.ok(agyRem.text.length <= 64)

  const glmRem = formatProviderStatusBar('GLM', 'GLM Coding Plan 사용량', glm.buckets, {
    nowMs,
    mode: 'remaining'
  })
  assert.equal(glmRem.text, 'GLM 남음 91% 4h13m · 98% 6d22h')
  assert.ok(glmRem.text.length <= 64)
  assert.ok(glmRem.tooltip.includes('10,894 / 12,000'))

  const glmUsed = formatProviderStatusBar('GLM', 'GLM Coding Plan 사용량', glm.buckets, {
    nowMs,
    mode: 'used'
  })
  assert.equal(glmUsed.text, 'GLM 사용 9% 4h13m · 2% 6d22h')
})

test('worker updates both agy-usage and glm-usage statusBarItems with zero refusals', async () => {
  const host = mockHost({
    results: {
      'settings.get': {
        settings: {
          pollIntervalMinutes: 5,
          agyPath: '',
          sshTarget: 'dev@example-mac',
          zaiApiKey: 'test-key',
          displayMode: 'remaining'
        }
      },
      'statusBar.update': { ok: true }
    }
  })
  let seenSsh = ''
  let seenKey = ''
  let dispose: (() => void) | null = null
  const activator = createActivator(
    async (cfg) => {
      seenSsh = cfg.sshTarget
      return SAMPLE_AGY
    },
    async (key) => {
      seenKey = key
      return SAMPLE_GLM
    },
    async () => null
  )
  const worker = await mountWorker(
    {
      default: (orca) => {
        dispose = activator(orca)
      },
      deactivate: () => {
        dispose?.()
      }
    },
    { host }
  )

  const res = await worker.command('antigravity-usage.refresh')
  assert.equal(typeof res, 'string')
  assert.match(res as string, /AGY 남음 G 96%/)
  assert.match(res as string, /GLM 남음 91%/)
  assert.equal(seenSsh, 'dev@example-mac')
  assert.equal(seenKey, 'test-key')
  assert.equal(worker.refusals.length, 0)

  const updates = host.callsOf('statusBar.update') as { id: string; text?: string; visible?: boolean }[]
  assert.ok(updates.some((u) => u.id === 'agy-usage' && u.text?.includes('AGY 남음')))
  assert.ok(updates.some((u) => u.id === 'glm-usage' && u.text?.includes('GLM 남음')))

  await worker.deactivate()
})
