import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { promisify } from 'node:util'
import { runInNewContext } from 'node:vm'
import { crc32, inflateRaw } from 'node:zlib'

const base = join(process.argv[2] ?? '/Applications/CodexHost.app', 'Contents/Resources/app')
const source = path => readFileSync(join(base, path), 'utf8')
const desktop = source('desktop-controller.mjs')
const runtime = source('host-runtime.mjs')
const renderer = source('renderer-extension.js')
const webFile = readdirSync(join(base, 'web/assets')).find(name => /^surface\.module-.*\.js$/.test(name))
const web = source(`web/assets/${webFile}`)

function excerpt(text, start, end) {
  const offset = text.indexOf(start)
  const stop = text.indexOf(end, offset)
  assert.ok(offset >= 0 && stop > offset, `Check CodexHost version, missing ${start} or ${end}`)
  return text.slice(offset, stop)
}

const parse = runInNewContext([
  'var __defProp=Object.defineProperty',
  excerpt(desktop, 'var __export=', ',__copyProps='),
  excerpt(desktop, 'var external_exports=', ',documentationUrlSchema='),
  excerpt(desktop, 'var DESKTOP_EXTENSION_API_VERSION=', 'var THREAD_TREE_MAX_NODES='),
  'parseHostExtensionManifest'
].join(';'), { URL, TextEncoder, TextDecoder }, { timeout: 2000 })

const zipTools = runInNewContext([
  excerpt(runtime, 'var $W=1,Po=64,UT=', ',F0=SC'),
  'var Xt=new TextDecoder("utf-8",{fatal:true})',
  excerpt(runtime, 'var V$e=256*1024*1024', 'var VU=300*1e3'),
  excerpt(runtime, 'function kU({page:', 'import{randomUUID as S$e}'),
  '({ unpack: Lle, check: RU })'
].join(';'), { TextDecoder, F$e: promisify, G$e: inflateRaw, B$e: crc32, Hle: setImmediate }, { timeout: 2000 })

const local = file => readFileSync(new URL(file, import.meta.url))
const { id, version } = JSON.parse(local('plugin/manifest.json'))
const archive = local(`dist/${id}-${version}.zip`)
const files = await zipTools.unpack(archive)
const parsed = parse(JSON.parse(files.get('manifest.json')))
assert.equal(parsed.state, 'valid', parsed.error)
const { manifest } = parsed
assert.equal(parse({ ...manifest, unsupportedPermission: true }).state, 'invalid')
assert.equal(manifest.id, id)
assert.equal(manifest.version, version)
const plugin = ['manifest.json', manifest.page.entry, manifest.page.style]
const entries = [...plugin, 'LICENSE', 'licenses/COPYING', 'README.md']
for (const key of ['widget', 'backend', 'desktop', 'web', 'settingsSchema']) assert.equal(manifest[key], undefined)
assert.deepEqual([...files.keys()].sort(), entries.sort())
for (const [path, bytes] of files) assert.deepEqual(bytes, local(plugin.includes(path) ? `plugin/${path}` : path))
await zipTools.check(manifest, (path, max) => {
  const bytes = files.get(path)
  assert.ok(bytes && bytes.length <= max)
  return bytes
})
console.log('PASS 0.45.0 ZIP, manifest, declared resources and source equality')

const launcher = readFileSync(join(base, '../../MacOS/codexhost'))
assert.ok(launcher.includes('/Applications/ChatGPT.app'))
assert.ok(launcher.includes('Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'))
assert.ok(launcher.includes('CODEXHOST_STOCK_CODEX_PATH'))
assert.match(runtime, /CODEX_HOME:\w+\["codex-home"\]\?\?\w+\.CODEX_HOME\?\?.{1,50}"\.codex"/)
assert.match(runtime, /stockCodexPath:\w+\["stock-codex"\]/)
assert.match(runtime, /"features\.code_mode_host=true","app-server"/)
assert.match(runtime, /stockCodexPath:\w+\.stockCodexPath,cwd:.{1,150}environment:.{1,60}CODEX_HOME:/)
assert.match(runtime, /"thread\/compact\/start"/)
assert.doesNotMatch(runtime, /model_auto_compact_token_limit|modelAutoCompactTokenLimit/)
console.log('PASS bundled executable lookup and native app-server launch signatures')
for (const [surface, tail] of [[renderer, 'oe=()=>{b.aborted'], [web, 'return{async mount(){h();']]) {
  const api = excerpt(surface, 'hostTarget:"' + (surface === web ? 'web' : 'desktop') + '"', tail)
  assert.match(api, /signal:/)
  assert.ok(surface.includes('must export a mount(root, api) function'))
}

const load = path => import(`data:text/javascript;base64,${files.get(path).toString('base64')}`)
const { mount, generate } = await load(manifest.page.entry)
assert.equal(typeof mount, 'function')
assert.equal(generate({ mode: 'percent', windowSize: '272000', percent: '80' }).limit, '217600')
assert.doesNotMatch(files.get(manifest.page.entry).toString(), /fetch\(|localStorage|clipboard|backend\.|node:|\.storage\.|innerHTML/)
console.log('PASS ZIP page module import and generation, Desktop and Web mount signatures')
