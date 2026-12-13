/**
 * Host half of @local/dsh-ui-tweaks.
 *
 * Three jobs:
 *   1. Serve a read-only catalog of the local Agent Skills, so the composer's native
 *      `@` menu can list them:  GET /quiet-ui/skills
 *   2. Own the plugin's configuration (total switch, reveal char, CSS rules):
 *        GET  /quiet-ui/config   -> { ok, config, defaults }
 *        POST /quiet-ui/config   -> validated merge, persisted to <home>/.dsh/ui-tweaks.json
 *   3. Never depend on profile-installed packages: a `link:` plugin cannot resolve the
 *      profile's node_modules, so `@deepseek-ai/schemastery` (the usual Config route) is
 *      out. Configuration lives in a plain JSON file owned by the user instead, which
 *      survives every plugin upgrade and applies without a restart.
 *
 * Skill-catalog failure policy: a missing directory or a broken SKILL.md yields an empty
 * or short list, never a 500 — the menu group then has nothing to show and the trigger
 * pipeline drops it silently.
 */
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Required service: the web server surface for our JSON routes. */
export const inject = ['webServer']

const ROUTE_PREFIX = '/quiet-ui'
const MAX_DOC_BYTES = 16384
const MAX_SKILLS = 400
const MAX_BODY_BYTES = 65536

/** Where the user's tweaks live; outside the package so reinstalls cannot wipe it. */
export function configPath() {
  return join(homedir(), '.dsh', 'ui-tweaks.json')
}

/** Default CSS rules: hide the noisy third-party widgets this plugin ships for. */
export const DEFAULT_CSS = [
  '.st-strip{display:none!important}',
  ':root:not([data-uit-reveal]) button[aria-label="技能"],:root:not([data-uit-reveal]) button[aria-label="MCP"]{display:none!important}',
  ':root:not([data-uit-reveal]) .dsh-ig-pill-root,:root:not([data-uit-reveal]) .dsh-image-quick-button{display:none!important}',
]

/** Defaults as a plain object (the Client shows a "restore" action against these). */
export const DEFAULTS = {
  enabled: true,
  triggerChar: '#',
  css: DEFAULT_CSS.slice(),
}

/** Parse `name` and `description` out of a SKILL.md frontmatter block. Exported for tests. */
export function parseSkillDoc(text) {
  const src = String(text ?? '')
  if (!src.startsWith('---')) return null
  const end = src.indexOf('\n---', 3)
  if (end < 0) return null
  const block = src.slice(3, end)
  const fields = {}
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    const m = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    let value = m[2].trim()
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value[value.length - 1] === value[0]) {
      value = value.slice(1, -1)
    }
    if (value !== '') fields[m[1]] = value
  }
  if (fields.name === undefined) return null
  return { name: fields.name, description: fields.description ?? '' }
}

/** Read the local skill catalog. Exported for tests. */
export async function listSkills(rootDir = join(homedir(), '.dsh', 'skills')) {
  let entries
  try {
    entries = await readdir(rootDir, { withFileTypes: true })
  } catch {
    return []
  }
  const out = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    let text
    try {
      text = await readFile(join(rootDir, entry.name, 'SKILL.md'), 'utf8')
    } catch {
      continue
    }
    const parsed = parseSkillDoc(text.slice(0, MAX_DOC_BYTES))
    if (parsed === null) continue
    out.push({ name: parsed.name, description: parsed.description, dir: entry.name })
    if (out.length >= MAX_SKILLS) break
  }
  out.sort((a, b) => a.name.localeCompare(b.name))
  return out
}

/**
 * Validate a candidate patch and merge it over `base`. Exported for tests.
 * Unknown keys are dropped; a bad value keeps the base value instead of throwing, so a
 * half-written settings form can never make the plugin unusable.
 */
export function normalizeConfig(patch, base = DEFAULTS) {
  const next = {
    enabled: typeof base?.enabled === 'boolean' ? base.enabled : DEFAULTS.enabled,
    triggerChar: typeof base?.triggerChar === 'string' && base.triggerChar !== '' ? base.triggerChar : DEFAULTS.triggerChar,
    css: Array.isArray(base?.css) ? base.css.filter((x) => typeof x === 'string') : DEFAULTS.css.slice(),
  }
  if (patch === null || typeof patch !== 'object') return next
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled
  if (typeof patch.triggerChar === 'string') {
    const ch = Array.from(patch.triggerChar.trim())[0]
    if (ch !== undefined) next.triggerChar = ch
  }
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

/** Host plugin body: mount the catalog and configuration routes. */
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
        const pathname = url.pathname
        const method = req.method ?? 'GET'

        try {
          if (pathname === `${ROUTE_PREFIX}/skills`) {
            if (method !== 'GET' && method !== 'HEAD') {
              sendJson(res, 405, { ok: false, error: 'GET only' })
              return
            }
            sendJson(res, 200, { ok: true, skills: await listSkills() })
            return
          }

          if (pathname === `${ROUTE_PREFIX}/config`) {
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
            return
          }

          sendJson(res, 404, { ok: false, error: 'unknown quiet-ui endpoint' })
        } catch (error) {
          if (pathname === `${ROUTE_PREFIX}/skills`) {
            sendJson(res, 200, { ok: true, skills: [] })
          } else {
            sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
          }
          ctx.logger?.warn?.(`quiet-ui: ${pathname} failed: ${String(error?.message ?? error)}`)
        }
      }
      return ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler })
    },
    'quiet-ui: routes',
  )
}
