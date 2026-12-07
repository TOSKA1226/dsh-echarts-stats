/**
 * dsh-echarts-stats — keeps the local ECharts report library alive with dsh.
 *
 * Lifecycle contract:
 *   - dsh starts  -> spawn `scripts/server.mjs` (child of the dsh host process)
 *   - dsh quits   -> ctx.effect cleanup kills the child, and the child also
 *                    exits on its own when its stdin pipe closes (crash safety)
 *   - port busy   -> the plugin reuses the running instance instead of
 *                    spawning a second one
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import os from 'node:os'

const DEFAULT_PORT = 7788
const DEFAULT_ROOT = path.join(os.homedir(), '.dsh', 'skills', 'echarts-stats')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Any HTTP answer means something already serves this port. */
function probe(port, timeoutMs = 600) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/index', timeout: timeoutMs },
      (res) => {
        res.resume()
        resolve(true)
      },
    )
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
    req.on('error', () => resolve(false))
  })
}

async function waitForServer(port, deadlineMs) {
  const until = Date.now() + deadlineMs
  while (Date.now() < until) {
    if (await probe(port)) return true
    await sleep(150)
  }
  return false
}

export function apply(ctx, config = {}) {
  const port = Number(config.port) || DEFAULT_PORT
  const root = path.resolve(config.libraryRoot || DEFAULT_ROOT)
  const autoStart = config.autoStart !== false
  const serverPath = path.join(root, 'scripts', 'server.mjs')
  const log = (level, msg) => {
    const logger = ctx && ctx.logger
    if (logger && typeof logger[level] === 'function') logger[level](`[echarts-stats] ${msg}`)
  }

  let child = null
  let stopping = false

  const stopChild = () => {
    stopping = true
    if (!child) return
    const proc = child
    child = null
    try {
      proc.stdin?.end()
    } catch {}
    try {
      proc.kill()
    } catch {}
    // Windows: give it a beat, then hard-kill the tree if it lingers.
    setTimeout(() => {
      try {
        if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL')
      } catch {}
    }, 1500).unref?.()
  }

  const start = async () => {
    if (!existsSync(serverPath)) {
      log('warn', `服务端脚本缺失: ${serverPath}`)
      return
    }
    if (await probe(port)) {
      log('info', `端口 ${port} 已有实例，直接复用`)
      return
    }
    if (stopping) return

    // Electron host: run the Electron binary as plain Node so we never depend
    // on a `node` in PATH. Under a plain Node host this is already correct.
    const execPath = process.execPath
    const env = { ...process.env }
    if (/electron/i.test(execPath)) env.ELECTRON_RUN_AS_NODE = '1'

    child = spawn(execPath, [serverPath, '--port', String(port), '--watch-stdin'], {
      cwd: root,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    child.stdout?.on('data', (buf) => log('info', String(buf).trim()))
    child.stderr?.on('data', (buf) => log('warn', String(buf).trim()))
    child.on('exit', (code, signal) => {
      if (!stopping) log('warn', `服务进程退出 code=${code} signal=${signal}`)
      child = null
    })
    child.on('error', (err) => log('warn', `无法启动服务进程: ${err.message}`))

    const ready = await waitForServer(port, 12000)
    log(ready ? 'info' : 'warn', ready ? `报表库就绪 http://127.0.0.1:${port}` : `报表库未在 12s 内就绪`)
  }

  ctx.effect(() => {
    stopping = false
    if (autoStart) start().catch((err) => log('warn', String(err && err.message)))
    return () => stopChild()
  })

  // Last-resort cleanup for an abnormal host exit.
  const onExit = () => stopChild()
  process.once('exit', onExit)
  ctx.effect(() => () => process.removeListener('exit', onExit))
}
