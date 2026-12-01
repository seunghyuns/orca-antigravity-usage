import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  type DisplayMode,
  formatProviderStatusBar,
  parseUsageOutput,
  parseZaiQuotaJson,
  type UsageBucket
} from './usage'

const AGY_ITEM_ID = 'agy-usage'
const GLM_ITEM_ID = 'glm-usage'
const DEFAULT_POLL_MIN = 3
const CMD_TIMEOUT_MS = 18_000
const SNAPSHOT_REL_PATH = '.gemini/config/antigravity-usage-latest.json'

interface UsageSnapshot {
  updatedAt: number
  agy: UsageBucket[]
  glm: UsageBucket[]
}

function localSnapshotPath(): string {
  return join(homedir(), SNAPSHOT_REL_PATH)
}

function writeLocalSnapshot(agy: UsageBucket[], glm: UsageBucket[]): void {
  if (agy.length === 0 && glm.length === 0) return
  try {
    const file = localSnapshotPath()
    mkdirSync(dirname(file), { recursive: true })
    const snap: UsageSnapshot = { updatedAt: Date.now(), agy, glm }
    writeFileSync(file, JSON.stringify(snap), 'utf-8')
  } catch {
    // non-fatal cache write failure
  }
}

function resolveSshBinary(): string {
  if (process.platform === 'win32') {
    const sysRoot = process.env.SystemRoot || 'C:\\Windows'
    const winSsh = join(sysRoot, 'System32', 'OpenSSH', 'ssh.exe')
    if (existsSync(winSsh)) return winSsh
    return 'ssh.exe'
  }
  return 'ssh'
}

function buildSshArgs(sshTarget: string, remoteCmd: string): string[] {
  const args = [
    '-T',
    '-n',
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=6',
    '-o',
    'StrictHostKeyChecking=accept-new'
  ]
  const sshDir = join(homedir(), '.ssh')
  for (const keyName of ['id_ed25519', 'id_rsa']) {
    const keyPath = join(sshDir, keyName)
    if (existsSync(keyPath)) {
      args.push('-i', keyPath)
      break
    }
  }
  const knownHosts = join(sshDir, 'known_hosts')
  if (existsSync(knownHosts)) {
    args.push('-o', `UserKnownHostsFile=${knownHosts}`)
  }
  args.push(sshTarget, remoteCmd)
  return args
}

function runSshCommand(sshTarget: string, remoteCmd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const sshBin = resolveSshBinary()
    const args = buildSshArgs(sshTarget, remoteCmd)
    const child = spawn(sshBin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill()
      reject(new Error(`ssh timeout (${CMD_TIMEOUT_MS}ms)`))
    }, CMD_TIMEOUT_MS)
    timer.unref?.()

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code !== 0) {
        reject(new Error(`exit ${code}: ${stderr.trim() || 'no stderr'}`))
        return
      }
      resolve(stdout)
    })
  })
}

function fetchHttpSnapshot(
  urlStr: string,
  log?: (msg: string) => void
): Promise<UsageSnapshot | null> {
  return new Promise((resolve) => {
    const client = urlStr.startsWith('https://') ? https : http
    const req = client.get(urlStr, { timeout: 6000 }, (res) => {
      if ((res.statusCode ?? 0) !== 200) {
        log?.(`http snapshot failed: HTTP ${res.statusCode}`)
        res.resume()
        resolve(null)
        return
      }
      let body = ''
      res.setEncoding('utf-8')
      res.on('data', (chunk) => {
        body += chunk
      })
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body) as Partial<UsageSnapshot>
          if (Array.isArray(parsed.agy) || Array.isArray(parsed.glm)) {
            resolve({
              updatedAt: Number(parsed.updatedAt || Date.now()),
              agy: Array.isArray(parsed.agy) ? parsed.agy : [],
              glm: Array.isArray(parsed.glm) ? parsed.glm : []
            })
            return
          }
        } catch (e) {
          log?.(`http snapshot parse failed: ${e instanceof Error ? e.message : String(e)}`)
        }
        resolve(null)
      })
    })
    req.on('timeout', () => {
      req.destroy()
      log?.('http snapshot failed: timeout')
      resolve(null)
    })
    req.on('error', (err) => {
      log?.(`http snapshot failed: ${err.message}`)
      resolve(null)
    })
  })
}

async function fetchRemoteSnapshot(
  target: string,
  log?: (msg: string) => void
): Promise<UsageSnapshot | null> {
  if (/^https?:\/\//i.test(target)) {
    return fetchHttpSnapshot(target, log)
  }
  try {
    const stdout = await runSshCommand(target, `cat ~/${SNAPSHOT_REL_PATH}`)
    if (!stdout.trim()) {
      log?.('remote snapshot failed: empty stdout')
      return null
    }
    const parsed = JSON.parse(stdout) as Partial<UsageSnapshot>
    if (Array.isArray(parsed.agy) || Array.isArray(parsed.glm)) {
      return {
        updatedAt: Number(parsed.updatedAt || Date.now()),
        agy: Array.isArray(parsed.agy) ? parsed.agy : [],
        glm: Array.isArray(parsed.glm) ? parsed.glm : []
      }
    }
  } catch (e) {
    log?.(`remote snapshot failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  return null
}

const ZAI_ENDPOINTS = [
  'https://api.z.ai/api/monitor/usage/quota/limit',
  'https://open.bigmodel.cn/api/monitor/usage/quota/limit'
]

export interface FetchConfig {
  agyPath: string
  sshTarget: string
  zaiApiKey: string
}

export type FetchAgyFn = (cfg: FetchConfig) => Promise<string>
export type FetchGlmFn = (apiKey: string) => Promise<string>
export type FetchSnapshotFn = (
  sshTarget: string,
  log?: (msg: string) => void
) => Promise<UsageSnapshot | null>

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

export function resolveZaiApiKey(configuredKey: string): string {
  const direct = configuredKey.trim()
  if (direct) return direct
  const fromEnv = (process.env.ZAI_API_KEY || process.env.GLM_API_KEY || '').trim()
  if (fromEnv) return fromEnv

  const home = homedir()
  const authCandidates =
    process.platform === 'win32'
      ? [
          join(home, '.local', 'share', 'opencode', 'auth.json'),
          join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'opencode', 'auth.json')
        ]
      : [join(home, '.local', 'share', 'opencode', 'auth.json')]

  for (const file of authCandidates) {
    try {
      if (!existsSync(file)) continue
      const data = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>
      for (const k of ['zai-coding-plan', 'zai', 'zhipu', 'glm']) {
        const entry = data[k]
        if (typeof entry === 'string' && entry.trim()) return entry.trim()
        if (entry && typeof entry === 'object') {
          const rec = entry as Record<string, unknown>
          const val = rec.key ?? rec.apiKey ?? rec.token
          if (typeof val === 'string' && val.trim()) return val.trim()
        }
      }
    } catch {
      // ignore unreadable auth file
    }
  }
  return ''
}

function defaultFetchAgy(cfg: FetchConfig): Promise<string> {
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

function curlWithBearer(url: string, apiKey: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl'
    const child = spawn(
      curlBin,
      ['-sS', '--max-time', '8', '-H', 'Accept: application/json', '-K', '-', url],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    )
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', (err) => reject(err))
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `curl exit ${code}`))
        return
      }
      resolve(stdout)
    })
    // Pass Authorization header via stdin so the API key never appears in process args
    child.stdin.write(`header = "Authorization: Bearer ${apiKey}"\n`)
    child.stdin.end()
  })
}

async function defaultFetchGlm(apiKey: string): Promise<string> {
  let lastErr: Error | null = null
  for (const url of ZAI_ENDPOINTS) {
    try {
      const body = await curlWithBearer(url, apiKey)
      const parsed = JSON.parse(body) as { code?: number; data?: { limits?: unknown[] } }
      if (parsed.code === 200 && Array.isArray(parsed.data?.limits)) {
        return body
      }
      lastErr = new Error(`unexpected response from ${url}`)
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err))
    }
  }
  throw lastErr ?? new Error('GLM quota fetch failed')
}

export function createActivator(
  fetchAgy: FetchAgyFn = defaultFetchAgy,
  fetchGlm: FetchGlmFn = defaultFetchGlm,
  fetchSnap: FetchSnapshotFn = fetchRemoteSnapshot
) {
  return function activate(orca: OrcaWorkerApi): () => void {
    let timer: ReturnType<typeof setInterval> | null = null
    let server: http.Server | null = null
    let listeningPort = 0
    let latestSnap: UsageSnapshot | null = null
    let inFlight: Promise<string> | null = null
    let disposed = false

    const stopServer = (): void => {
      if (server) {
        try {
          server.close()
        } catch {
          // ignore
        }
        server = null
        listeningPort = 0
      }
    }

    const ensureServer = (port: number, enabled: boolean): void => {
      if (!enabled || port <= 0 || port > 65535) {
        stopServer()
        return
      }
      if (server && listeningPort === port) return
      stopServer()
      try {
        const srv = http.createServer((req, res) => {
          if (req.method === 'GET' && (req.url === '/usage.json' || req.url === '/')) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify(latestSnap ?? { updatedAt: 0, agy: [], glm: [] }))
            return
          }
          res.writeHead(404)
          res.end()
        })
        srv.on('error', (err) => {
          orca.log(`snapshot server error on :${port}: ${err.message}`)
          if (server === srv) {
            server = null
            listeningPort = 0
          }
        })
        srv.listen(port, '0.0.0.0')
        srv.unref?.()
        server = srv
        listeningPort = port
      } catch (err) {
        orca.log(`snapshot server start failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    const readConfig = async (): Promise<{
      pollMinutes: number
      agyPath: string
      sshTarget: string
      zaiApiKey: string
      displayMode: DisplayMode
      servePort: number
    }> => {
      try {
        const { settings } = await orca.host.call('settings.get')
        const rawMin = Number(settings.pollIntervalMinutes ?? DEFAULT_POLL_MIN)
        const pollMinutes = Number.isFinite(rawMin)
          ? Math.max(1, Math.min(60, Math.round(rawMin)))
          : DEFAULT_POLL_MIN
        const agyPath = typeof settings.agyPath === 'string' ? settings.agyPath : ''
        const sshTarget = typeof settings.sshTarget === 'string' ? settings.sshTarget : ''
        const zaiApiKey = typeof settings.zaiApiKey === 'string' ? settings.zaiApiKey : ''
        const displayMode: DisplayMode = settings.displayMode === 'used' ? 'used' : 'remaining'
        const rawPort = Number(settings.servePort ?? 18421)
        const servePort = Number.isFinite(rawPort) ? Math.max(0, Math.min(65535, Math.round(rawPort))) : 0
        return { pollMinutes, agyPath, sshTarget, zaiApiKey, displayMode, servePort }
      } catch {
        return {
          pollMinutes: DEFAULT_POLL_MIN,
          agyPath: '',
          sshTarget: '',
          zaiApiKey: '',
          displayMode: 'remaining',
          servePort: 0
        }
      }
    }

    const refresh = async (): Promise<string> => {
      if (inFlight) return inFlight
      inFlight = (async () => {
        try {
          const { agyPath, sshTarget, zaiApiKey, displayMode, servePort } = await readConfig()
          const resolvedZaiKey = resolveZaiApiKey(zaiApiKey)
          ensureServer(servePort, !sshTarget.trim())

          let agyBuckets: UsageBucket[] = []
          let agyError: string | undefined
          let glmBuckets: UsageBucket[] = []
          let glmError: string | undefined

          // When remote host is configured (HTTP URL or SSH), read the host's snapshot first.
          const remoteSnap = sshTarget.trim()
            ? await fetchSnap(sshTarget.trim(), (m) => orca.log(m))
            : null
          if (disposed) return 'disposed'

          if (remoteSnap) {
            agyBuckets = remoteSnap.agy
            glmBuckets = remoteSnap.glm
          } else if (/^https?:\/\//i.test(sshTarget.trim())) {
            agyError = `failed to fetch ${sshTarget.trim()}`
          } else {
            const [agyRes, glmRes] = await Promise.allSettled([
              fetchAgy({ agyPath, sshTarget, zaiApiKey: resolvedZaiKey }),
              resolvedZaiKey ? fetchGlm(resolvedZaiKey) : Promise.resolve('')
            ])

            if (disposed) return 'disposed'

            if (agyRes.status === 'fulfilled') {
              agyBuckets = parseUsageOutput(agyRes.value)
            } else {
              agyError = agyRes.reason instanceof Error ? agyRes.reason.message : String(agyRes.reason)
              orca.log(`AGY refresh failed: ${agyError}`)
            }

            if (glmRes.status === 'fulfilled' && glmRes.value) {
              try {
                glmBuckets = parseZaiQuotaJson(glmRes.value).buckets
              } catch (e) {
                glmError = e instanceof Error ? e.message : String(e)
                orca.log(`GLM parse failed: ${glmError}`)
              }
            } else if (glmRes.status === 'rejected') {
              glmError = glmRes.reason instanceof Error ? glmRes.reason.message : String(glmRes.reason)
              orca.log(`GLM refresh failed: ${glmError}`)
            }

            // Persist snapshot locally (zero secrets) so remote HTTP/SSH clients can read it cleanly
            if (!sshTarget.trim()) {
              latestSnap = { updatedAt: Date.now(), agy: agyBuckets, glm: glmBuckets }
              writeLocalSnapshot(agyBuckets, glmBuckets)
            }
          }

          const nowMs = Date.now()
          const agyFormatted = formatProviderStatusBar('AGY', 'Antigravity 사용량', agyBuckets, {
            nowMs,
            mode: displayMode,
            error: agyError
          })
          await orca.host.call('statusBar.update', {
            id: AGY_ITEM_ID,
            text: agyFormatted.text,
            tone: agyFormatted.tone,
            tooltip: agyFormatted.tooltip,
            visible: true
          })

          let glmText = ''
          if (resolvedZaiKey || glmBuckets.length > 0) {
            const glmFormatted = formatProviderStatusBar('GLM', 'GLM Coding Plan 사용량', glmBuckets, {
              nowMs,
              mode: displayMode,
              error: glmError
            })
            glmText = glmFormatted.text
            await orca.host.call('statusBar.update', {
              id: GLM_ITEM_ID,
              text: glmFormatted.text,
              tone: glmFormatted.tone,
              tooltip: glmFormatted.tooltip,
              visible: true
            })
          } else {
            await orca.host.call('statusBar.update', {
              id: GLM_ITEM_ID,
              visible: false
            })
          }

          return glmText ? `${agyFormatted.text} || ${glmText}` : agyFormatted.text
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          orca.log(`usage refresh failed: ${msg}`)
          if (!disposed) {
            await orca.host.call('statusBar.update', {
              id: AGY_ITEM_ID,
              text: 'AGY err',
              tone: 'warning',
              tooltip: `사용량 조회 실패: ${msg}\n클릭하여 재시도`,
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
      stopServer()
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
