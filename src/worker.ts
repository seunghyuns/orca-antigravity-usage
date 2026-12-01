import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { type DisplayMode, formatStatusBar, parseUsageOutput } from './usage'

const STATUS_ITEM_ID = 'agy-usage'
const DEFAULT_POLL_MIN = 3
const CMD_TIMEOUT_MS = 18_000

export interface FetchConfig {
  agyPath: string
  sshTarget: string
}

export type FetchUsageFn = (cfg: FetchConfig) => Promise<string>

function resolveLocalAgyBinary(configuredPath: string): string {
  const custom = configuredPath.trim()
  if (custom) return custom
  const home = homedir()
  const candidates =
    process.platform === 'win32'
      ? [
          join(home, '.local', 'bin', 'agy.exe'),
          join(home, '.local', 'bin', 'agy.cmd'),
          join(home, '.gemini', 'antigravity-cli', 'bin', 'agy.exe')
        ]
      : [
          join(home, '.local', 'bin', 'agy'),
          '/opt/homebrew/bin/agy',
          '/usr/local/bin/agy'
        ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return 'agy'
}

function defaultFetchUsage(cfg: FetchConfig): Promise<string> {
  const sshTarget = cfg.sshTarget.trim()
  if (sshTarget) {
    const remoteBin = cfg.agyPath.trim() || '~/.local/bin/agy'
    return new Promise((resolve, reject) => {
      execFile(
        'ssh',
        [
          '-o',
          'BatchMode=yes',
          '-o',
          'ConnectTimeout=6',
          sshTarget,
          `${remoteBin} -p "/usage"`
        ],
        { timeout: CMD_TIMEOUT_MS, maxBuffer: 256 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            reject(new Error(stderr?.trim() || err.message))
            return
          }
          resolve(stdout)
        }
      )
    })
  }

  const agyBin = resolveLocalAgyBinary(cfg.agyPath)
  const home = homedir()
  const extraPaths =
    process.platform === 'win32'
      ? [join(home, '.local', 'bin'), process.env.PATH ?? '']
      : [
          join(home, '.local', 'bin'),
          '/opt/homebrew/bin',
          '/usr/local/bin',
          process.env.PATH ?? ''
        ]

  return new Promise((resolve, reject) => {
    execFile(
      agyBin,
      ['-p', '/usage'],
      {
        timeout: CMD_TIMEOUT_MS,
        maxBuffer: 256 * 1024,
        shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(agyBin),
        env: { ...process.env, PATH: extraPaths.filter(Boolean).join(delimiter) }
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message))
          return
        }
        resolve(stdout)
      }
    )
  })
}

export function createActivator(fetchUsage: FetchUsageFn = defaultFetchUsage) {
  return function activate(orca: OrcaWorkerApi): () => void {
    let timer: ReturnType<typeof setInterval> | null = null
    let inFlight: Promise<string> | null = null
    let disposed = false

    const readConfig = async (): Promise<{
      pollMinutes: number
      agyPath: string
      sshTarget: string
      displayMode: DisplayMode
    }> => {
      try {
        const { settings } = await orca.host.call('settings.get')
        const rawMin = Number(settings.pollIntervalMinutes ?? DEFAULT_POLL_MIN)
        const pollMinutes = Number.isFinite(rawMin)
          ? Math.max(1, Math.min(60, Math.round(rawMin)))
          : DEFAULT_POLL_MIN
        const agyPath = typeof settings.agyPath === 'string' ? settings.agyPath : ''
        const sshTarget = typeof settings.sshTarget === 'string' ? settings.sshTarget : ''
        const displayMode: DisplayMode = settings.displayMode === 'used' ? 'used' : 'remaining'
        return { pollMinutes, agyPath, sshTarget, displayMode }
      } catch {
        return { pollMinutes: DEFAULT_POLL_MIN, agyPath: '', sshTarget: '', displayMode: 'remaining' }
      }
    }

    const refresh = async (): Promise<string> => {
      if (inFlight) return inFlight
      inFlight = (async () => {
        try {
          const { agyPath, sshTarget, displayMode } = await readConfig()
          const stdout = await fetchUsage({ agyPath, sshTarget })
          if (disposed) return 'disposed'
          const buckets = parseUsageOutput(stdout)
          const formatted = formatStatusBar(buckets, Date.now(), displayMode)
          await orca.host.call('statusBar.update', {
            id: STATUS_ITEM_ID,
            text: formatted.text,
            tone: formatted.tone,
            tooltip: formatted.tooltip,
            visible: true
          })
          return formatted.text
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          orca.log(`usage refresh failed: ${msg}`)
          if (!disposed) {
            await orca.host.call('statusBar.update', {
              id: STATUS_ITEM_ID,
              text: 'AGY err',
              tone: 'warning',
              tooltip: `Antigravity 사용량 조회 실패: ${msg}\n클릭하여 재시도`,
              visible: true
            })
          }
          return `error: ${msg}`
        } finally {
          inFlight = null
        }
      })()
      return inFlight
    }

    const schedule = async (): Promise<void> => {
      if (timer) clearInterval(timer)
      const { pollMinutes } = await readConfig()
      if (disposed) return
      timer = setInterval(() => {
        void refresh()
      }, pollMinutes * 60_000)
      timer.unref?.()
    }

    orca.commands.register('antigravity-usage.refresh', async () => refresh())
    const unsubSettings = orca.settings.onDidChange(() => {
      void schedule()
      void refresh()
    })

    void schedule()
    void refresh()

    return () => {
      disposed = true
      if (timer) clearInterval(timer)
      unsubSettings?.dispose?.()
    }
  }
}

let activeDispose: (() => void) | null = null

export default function activate(orca: OrcaWorkerApi): void {
  activeDispose?.()
  activeDispose = createActivator()(orca)
}

export function deactivate(): void {
  activeDispose?.()
  activeDispose = null
}
