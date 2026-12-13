import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { generate } from './plugin/page.mjs'
import { choose, service } from './plugin/backend.mjs'

assert.equal(process.platform, 'darwin', 'Offline verification uses macOS sandbox-exec')
const binary = process.argv[2] ?? '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
const base = fileURLToPath(new URL('.', import.meta.url))
using scratch = mkdtempDisposableSync(join(base, '.verify-engine-'))
const home = realpathSync(scratch.path)
const temp = join(home, 'tmp')
const configHome = join(home, 'custom')
const fallback = join(home, '.codex')
for (const directory of [temp, configHome, fallback]) mkdirSync(directory)
const profile = `(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath ${JSON.stringify(home)}) (literal "/dev/null"))
(deny file-read-data (subpath "/Users") (subpath "/private/etc/codex") (subpath "/Library/Managed Preferences"))
(allow file-read-data (subpath ${JSON.stringify(home)}))
(deny mach-lookup (global-name "com.apple.securityd"))`
const launcher = '/usr/bin/sandbox-exec'
const prefix = ['-p', profile, binary]
const defaults = ['-c', 'features.code_mode_host=true', '-c', 'cli_auth_credentials_store="file"']
const key = 'model_auto_compact_token_limit'
const scope = `${key}_scope`
const options = (custom = true) => ({
  cwd: custom ? configHome : fallback,
  env: { HOME: home, TMPDIR: temp, PATH: '/usr/bin:/bin', ...(custom ? { CODEX_HOME: configHome } : {}) },
  timeout: 12000, killSignal: 'SIGKILL'
})

function run(args, success = true) {
  const child = spawnSync(launcher, [...prefix, ...args], { ...options(), encoding: 'utf8', maxBuffer: 16_000_000 })
  if (child.error) throw child.error
  assert.equal(child.status === 0, success, child.stderr.slice(-500) + child.stdout.slice(0, 650))
  return child.stdout
}

async function readConfig({ custom = true, flags = [], cwd } = {}) {
  const child = spawn(launcher, [...prefix, ...defaults, ...flags, 'app-server', '--stdio', '--strict-config'], options(custom))
  const lines = createInterface({ input: child.stdout })
  const send = request => child.stdin.write(`${JSON.stringify(request)}\n`)
  const done = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })
  let errors = ''
  child.stderr.on('data', bytes => { errors = (errors + bytes.toString()).slice(-700) })
  try {
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'offline_check', version: '1' } } })
    for await (const line of lines) {
      const response = JSON.parse(line)
      if (response.error) throw new Error(response.error.message)
      if (response.id === 1) {
        send({ method: 'initialized' })
        send({ id: 2, method: 'config/read', params: { includeLayers: true, cwd } })
      }
      if (response.id === 2) return response.result
    }
    throw new Error(`No config/read reply. ${errors}`)
  } finally {
    child.stdin.end()
    child.kill('SIGTERM')
    await done
  }
}

console.log(run(['--version']).trim())
const schemaDir = join(home, 'schema')
run(['app-server', 'generate-json-schema', '--out', schemaDir])
const schema = JSON.parse(readFileSync(join(schemaDir, 'v2/ConfigReadResponse.json')))
assert.equal(schema.definitions.Config.properties[key].format, 'int64')
assert.ok(schema.definitions.Config.properties[scope])
const full = schema.definitions.AutoCompactTokenLimitScope.oneOf.find(choice => choice.enum.includes('total'))
assert.match(full.description, /full active context/)
console.log('PASS engine schema', full.description)

const validate = [...defaults, 'app-server', '--strict-config', '--print-startup-config']
const file = join(configHome, 'config.toml')
const snippet = generate({ mode: 'percent', windowSize: '272000', percent: '80' }).snippet + '\n'
const invoke = service(home)
const direct = invoke('locate')
assert.equal(direct.path, join(fallback, 'config.toml'))
assert.equal(choose(home, configHome), file)
const { target } = invoke('locate')
const preview = () => invoke('preview', { target })
const apply = limit => invoke('apply', { target, revision: preview().revision, limit })
const undo = () => invoke('undo', { target, revision: preview().revision })
assert.equal(apply('217600').result, 'applied')
assert.equal(readFileSync(file, 'utf8'), snippet)
assert.ok(JSON.parse(run(validate)).appServerVersion)
const result = await readConfig()
assert.equal(result.config[key], 217600)
assert.equal(result.config[scope], 'total')
assert.equal(result.config.model_context_window, null)
assert.equal(result.origins[key].name.type, 'user')
assert.equal(result.origins[key].name.file, file)
console.log('PASS config/read custom CODEX_HOME, user layer, 217600 total')
assert.equal(undo().result, 'undone')
const absent = await readConfig()
assert.equal(absent.config[key], null)
assert.equal(absent.config[scope], null)
const before = `${key} = 132_000 # preserve\r\n${scope} = 'body_after_prefix'\r\n[features]\r\n`
writeFileSync(file, before)
assert.equal(apply('197000').result, 'applied')
const replaced = await readConfig()
assert.equal(replaced.config[key], 197000)
assert.equal(replaced.config[scope], 'total')
assert.equal(undo().result, 'undone')
assert.equal(readFileSync(file, 'utf8'), before)
const prior = await readConfig()
assert.equal(prior.config[key], 132000)
assert.equal(prior.config[scope], 'body_after_prefix')
assert.equal(apply('217600').result, 'applied')
console.log('PASS backend create, replace, undo to absence and undo to 132000 body_after_prefix')

const flags = await readConfig({ flags: ['-c', `${key}=142000`] })
assert.equal(flags.config[key], 142000)
assert.equal(flags.origins[key].name.type, 'sessionFlags')
console.log('PASS session override precedence')

writeFileSync(join(fallback, 'config.toml'), generate({ mode: 'tokens', tokens: '175000' }).snippet)
const standard = await readConfig({ custom: false })
assert.equal(standard.config[key], 175000)
assert.equal(standard.origins[key].name.file, join(fallback, 'config.toml'))
console.log('PASS fallback HOME/.codex and absolute token limit')

const project = join(home, 'example')
mkdirSync(join(project, '.codex'), { recursive: true })
writeFileSync(join(project, '.codex/config.toml'), `${key} = 104000\n`)
writeFileSync(file, `${snippet}\n[projects.${JSON.stringify(project)}]\ntrust_level = "trusted"\n`)
const local = await readConfig({ cwd: project })
assert.equal(local.config[key], 104000)
assert.equal(local.origins[key].name.type, 'project')
assert.equal(local.config[scope], 'total')
console.log('PASS trusted project override with cwd, unchanged inherited scope')

for (const invalid of [`${key} = "80%"`, `${key} = 0.8`, `${snippet}${key} = 12`, `${scope} = "unknown"`]) {
  writeFileSync(file, invalid)
  assert.match(run(validate, false), /configLoad/)
}
console.log('PASS invalid types, duplicate key and invalid scope rejected')

writeFileSync(file, '')
const restored = await readConfig()
assert.equal(restored.config[key], null)
assert.equal(restored.config[scope], null)
console.log('PASS removed both keys and restarted, no user override')
