/**
 * Host half of dsh-quiet-ui.
 *
 * Owns the plugin's configuration and the route its settings page writes through:
 *   GET  /quiet-ui/config   -> { ok, config, defaults }
 *   POST /quiet-ui/config   -> validated merge, persisted to <home>/.dsh/ui-tweaks.json
 *
 * Configuration lives in a user file rather than the profile's Config field: a `link:`
 * plugin cannot resolve the profile's node_modules, so `@deepseek-ai/schemastery` (the
 * usual Config route) is unavailable, and a user file also survives reinstalls.
 *
 * The package ships NO default rules on purpose: which widgets to hide depends on which
 * plugins the user actually installed, so a baked-in default would be noise for everyone
 * else. The settings page is where a user adds their own.
 */
import { readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Required service: the web server surface for our JSON routes. */
export const inject = ['webServer']

const ROUTE_PREFIX = '/quiet-ui'
const MAX_BODY_BYTES = 65536

/** Where the user's tweaks live; outside the package so reinstalls cannot wipe it. */
export function configPath() {
  return join(homedir(), '.dsh', 'ui-tweaks.json')
}

/** Defaults as a plain object. Empty rules: hide nothing until the user says what to hide. */
export const DEFAULTS = {
  enabled: true,
  css: [],
}

/**
 * Validate a candidate patch and merge it over `base`. Exported for tests.
 * Unknown keys are dropped; a bad value keeps the base value instead of throwing, so a
 * half-written settings form can never make the plugin unusable.
 */
export function normalizeConfig(patch, base = DEFAULTS) {
  const next = {
    enabled: typeof base?.enabled === 'boolean' ? base.enabled : DEFAULTS.enabled,
    css: Array.isArray(base?.css) ? base.css.filter((x) => typeof x === 'string') : [],
  }
  if (patch === null || typeof patch !== 'object') return next
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled
  if (Array.isArray(patch.css)) {
    next.css = patch.css
      .filter((x) => typeof x === 'string')
      .map((x) => x.trim())
      .filter((x) => x !== '')
  }
  return next
}

/** Read the persisted configuration, falling back to defaults on any problem. Exported for tests. */
export async function readConfig(file = configPath()) {
  try {
    const raw = await readFile(file, 'utf8')
    return normalizeConfig(JSON.parse(raw), DEFAULTS)
  } catch {
    return normalizeConfig({}, DEFAULTS)
  }
}

/** Persist the configuration atomically (temp + rename). Exported for tests. */
export async function writeConfig(config, file = configPath()) {
  const tmp = `${file}.tmp-${process.pid}`
  await writeFile(tmp, JSON.stringify(config, null, 2) + '\n', 'utf8')
  await rename(tmp, file)
  return config
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** Host plugin body: mount the configuration route. */
export function apply(ctx) {
  ctx.effect(
    () => {
      const handler = async (req, res) => {
        let url
        try {
          url = new URL(req.url ?? '/', 'http://127.0.0.1')
        } catch {
          sendJson(res, 400, { ok: false, error: 'bad url' })
          return
        }
        if (url.pathname !== `${ROUTE_PREFIX}/config`) {
          sendJson(res, 404, { ok: false, error: 'unknown quiet-ui endpoint' })
          return
        }
        const method = req.method ?? 'GET'
        try {
          if (method === 'GET' || method === 'HEAD') {
            sendJson(res, 200, { ok: true, config: await readConfig(), defaults: DEFAULTS })
            return
          }
          if (method !== 'POST') {
            sendJson(res, 405, { ok: false, error: 'GET or POST only' })
            return
          }
          let patch
          try {
            patch = JSON.parse(await readBody(req))
          } catch {
            sendJson(res, 400, { ok: false, error: 'invalid JSON body' })
            return
          }
          const merged = normalizeConfig(patch, await readConfig())
          await writeConfig(merged)
          sendJson(res, 200, { ok: true, config: merged, defaults: DEFAULTS })
        } catch (error) {
          sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
          ctx.logger?.warn?.(`quiet-ui: config failed: ${String(error?.message ?? error)}`)
        }
      }
      return ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler })
    },
    'quiet-ui: routes',
  )
}
