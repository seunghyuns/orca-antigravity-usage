import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { formatStatusBar, parseUsageOutput } from './usage'
import { createActivator } from './worker'

const SAMPLE_USAGE = [
  'Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-08T01:28:58Z',
  'Gemini Models\tFive Hour Limit Remaining\t96%\t2026-12-01T06:28:58Z',
  'Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z',
  'Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z'
].join('\n')

test('parses all 4 Antigravity quota buckets and formats remaining/used modes', () => {
  const buckets = parseUsageOutput(SAMPLE_USAGE)
  assert.equal(buckets.length, 4)

  const nowMs = Date.parse('2026-12-01T02:00:00Z')
  const rem = formatStatusBar(buckets, nowMs, 'remaining')
  assert.equal(rem.tone, 'neutral')
  assert.equal(rem.text, 'AGY 남음 G 96% 4h28m · 98% 6d23h | C/G 100% · 100%')
  assert.ok(rem.tooltip.includes('남음 96% / 사용 4%'))

  const used = formatStatusBar(buckets, nowMs, 'used')
  assert.equal(used.text, 'AGY 사용 G 4% 4h28m · 2% 6d23h | C/G 0% · 0%')
})

test('switches status bar tone to warning/danger when any bucket is low', () => {
  const lowSample = 'Gemini Models\tFive Hour Limit Remaining\t12%\t2026-12-01T06:28:58Z\n'
  const formatted = formatStatusBar(parseUsageOutput(lowSample), Date.parse('2026-12-01T02:00:00Z'))
  assert.equal(formatted.tone, 'danger')
})

test('worker updates statusBar on activation and forwards sshTarget setting', async () => {
  const host = mockHost({
    results: {
      'settings.get': {
        settings: {
          pollIntervalMinutes: 5,
          agyPath: '',
          sshTarget: 'dev@example-mac',
          displayMode: 'remaining'
        }
      },
      'statusBar.update': { ok: true }
    }
  })
  let seenSshTarget = ''
  let dispose: (() => void) | null = null
  const activator = createActivator(async (cfg) => {
    seenSshTarget = cfg.sshTarget
    return SAMPLE_USAGE
  })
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
  assert.ok(typeof res === 'string' && res.startsWith('AGY 남음 G 96%'))
  assert.equal(seenSshTarget, 'dev@example-mac')
  assert.equal(worker.refusals.length, 0)

  const updates = host.callsOf('statusBar.update') as { id: string; text: string; visible: boolean }[]
  assert.ok(updates.length >= 1)
  assert.ok(updates[updates.length - 1].text.includes('C/G 100% · 100%'))

  await worker.deactivate()
})
