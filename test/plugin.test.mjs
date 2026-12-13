import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { choose, service } from '../plugin/backend.mjs'
import { openPage } from './ui.mjs'

const archive = process.env.PLUGIN_ZIP
const source = name => readFileSync(new URL(`../${name}`, import.meta.url))
const pluginFiles = ['manifest.json', 'page.mjs', 'page.css', 'backend.mjs', 'toml.mjs', 'setup.mjs']
const files = [...pluginFiles, 'LICENSE', 'licenses/COPYING.txt', 'README.md']
const originals = name => source(pluginFiles.includes(name) ? `plugin/${name}` : name.replace('COPYING.txt', 'COPYING'))
const read = archive ? name => execFileSync('unzip', ['-p', archive, name]) : originals
const entry = archive ? `data:text/javascript;base64,${read('page.mjs').toString('base64')}` : '../plugin/page.mjs'
const { generate, mount } = await import(entry)

test('page and restricted backend manifest and bilingual release metadata agree', () => {
  const manifest = JSON.parse(read('manifest.json'))
  const metadata = JSON.parse(source('package.json'))
  assert.equal(manifest.id, 'context-check')
  assert.equal(manifest.manifestVersion, 2)
  assert.equal(manifest.author, 'lonehsigle')
  assert.equal(manifest.repository, 'https://github.com/lonehsigle/codexhost-auto-compact')
  for (const key of ['author', 'repository', 'version']) assert.equal(manifest[key], metadata[key])
  assert.equal(manifest.page.apiVersion, 1)
  assert.equal(manifest.page.entry, 'page.mjs')
  assert.equal(manifest.page.style, 'page.css')
  assert.deepEqual(manifest.backend, { apiVersion: 1, entry: 'backend.mjs' })
  for (const key of ['desktop', 'web', 'widget', 'settingsSchema']) assert.equal(manifest[key], undefined)
  for (const file of pluginFiles.filter(name => name.endsWith('.mjs'))) {
    assert.doesNotMatch(read(file).toString(), /\beval\s*\(|\bnew\s+Function\b|\bchild_process\b|\bfetch\(|node:(?:http|net)|innerHTML/)
  }
  for (const locale of ['zh-CN', 'en']) {
    for (const text of [manifest.name, manifest.description, manifest.details, manifest.page.title]) assert.ok(text[locale].trim())
    assert.ok(manifest.details[locale].includes(metadata.license))
  }
  const readme = read('README.md').toString()
  assert.ok(readme.includes(`${metadata.repository}/tree/v${metadata.version}`))
  assert.ok(readme.includes(`${manifest.id}-${manifest.version}.zip`))
  assert.equal(metadata.license, 'LGPL-3.0-only')
  assert.ok(readme.includes(metadata.license))
})

test('complete LGPLv3 and incorporated GPLv3 texts', () => {
  const digest = name => createHash('sha256').update(read(name)).digest('hex')
  assert.equal(digest('LICENSE'), 'e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118')
  assert.equal(digest('licenses/COPYING.txt'), '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986')
})

if (archive) {
  test('the ZIP contains exactly the published files, byte for byte', () => {
    const names = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim().split('\n')
    assert.deepEqual(names.sort(), files.toSorted())
    for (const name of files) assert.deepEqual(read(name), originals(name))
  })
}

const fromWindow = (windowSize, percent) => generate({ mode: 'percent', windowSize, percent })
const exact = tokens => generate({ mode: 'tokens', tokens })

test('80 percent produces two top-level keys without changing model capacity', () => {
  const output = fromWindow('272000', '80')
  assert.deepEqual(output, {
    limit: '217600', reserve: '54400',
    snippet: 'model_auto_compact_token_limit = 217600\nmodel_auto_compact_token_limit_scope = "total"'
  })
  assert.equal(output.snippet, exact('217600').snippet)
})

test('floor the fraction and handle integer boundaries exactly', () => {
  assert.equal(fromWindow('1009', '80').limit, '807')
  assert.equal(fromWindow('10000', '99').limit, '9900')
  assert.equal(fromWindow('10000', '1').limit, '100')
  assert.equal(fromWindow('9223372036854775807', '80').limit, '7378697629483820645')
  assert.equal(exact('9223372036854775807').limit, '9223372036854775807')
  assert.equal(exact(' 00072000 ').limit, '72000')
})

for (const value of ['', '0', '0.5', '-1', '1e6', '272k', '10,000', '10_000', '80%', '9223372036854775808', '12\nmodel = "bad"']) {
  test(`no snippet for ${JSON.stringify(value)}`, () => {
    assert.equal(fromWindow(value, '80').snippet, undefined)
    assert.equal(fromWindow('272000', value).snippet, undefined)
    assert.equal(exact(value).snippet, undefined)
  })
}

test('reject percentages without reserve and results that floor to zero', () => {
  for (const value of ['100', '1000']) assert.equal(fromWindow('9000', value).snippet, undefined)
  assert.equal(fromWindow('10', '1').snippet, undefined)
  assert.equal(generate({ mode: 'unknown' }).snippet, undefined)
})

const key = 'model_auto_compact_token_limit'
const scope = key + '_scope'
const original = `# sample\r\n  "${key}"  = 123_000 # old\r\n${scope} = 'body_after_prefix'\r\n` +
  `private = "SECRET # []"\r\n[features]\r\n${key} = 10\r\nitems = [\r\n  { key = 'a', count = 3 }, # keep\r\n true, ]`

function fixture() {
  const scratch = mkdtempDisposableSync(join(import.meta.dirname, '../.build-test-'))
  const home = scratch.path
  const directory = join(home, '.codex')
  mkdirSync(directory, { mode: 0o700 })
  const file = join(directory, 'config.toml')
  const backup = join(directory, '.context-check-undo.json')
  const invoke = service(home)
  const { target } = invoke('locate')
  const preview = () => invoke('preview', { target })
  const apply = (limit = '217600', state = preview()) => invoke('apply', { limit, target, revision: state.revision })
  const undo = (state = preview()) => invoke('undo', { target, revision: state.revision })
  const contents = () => readFileSync(file, 'utf8')
  return { home, directory, file, backup, invoke, target, preview, apply, undo, contents, [Symbol.dispose]: () => scratch.remove() }
}

for (const hostTarget of ['desktop', 'web']) {
  test(`${hostTarget} requires confirmation and explicit apply, undo persists after reload`, async () => {
    using context = fixture()
    const calls = []
    const ui = await openPage(mount, hostTarget, (method, args) => {
      calls.push(method)
      return context.invoke(method, args)
    })
    const { mode, windowSize, percent, tokens, preview, confirm, apply, undo } = ui
    assert.ok(preview.readOnly)
    assert.equal(percent.value, '80')
    assert.equal(apply.disabled, true)
    windowSize.value = '272000'
    windowSize.oninput()
    assert.equal(preview.value, exact('217600').snippet)
    assert.equal(apply.disabled, true)
    assert.deepEqual(calls, ['locate'])
    await confirm.onclick()
    assert.equal(apply.disabled, false)
    assert.equal(undo.disabled, true)
    mode.value = 'tokens'
    mode.onchange()
    assert.equal(preview.value, '')
    tokens.value = '175000'
    tokens.oninput()
    assert.equal(preview.value, exact('175000').snippet)
    tokens.value = '-1'
    tokens.oninput()
    assert.equal(preview.value, '')
    assert.equal(apply.disabled, true)
    tokens.value = '175000'
    tokens.oninput()
    assert.deepEqual(readdirSync(context.directory), [])
    await apply.onclick()
    assert.deepEqual(calls, ['locate', 'preview', 'apply'])
    assert.equal(context.contents(), preview.value + '\n')
    assert.match(ui.note.textContent, /已应用/)
    ui.close()
    const reopened = await openPage(mount, hostTarget, service(context.home))
    await reopened.confirm.onclick()
    assert.equal(reopened.undo.disabled, false)
    await reopened.undo.onclick()
    assert.equal(context.contents(), '')
    assert.equal(reopened.undo.disabled, true)
    reopened.close()
  })
}

test('disabled backend never enables writes or exposes host errors', async () => {
  const ui = await openPage(mount, 'web', async () => { throw new Error('SECRET') })
  assert.ok(ui.apply.disabled && ui.confirm.disabled && ui.undo.disabled)
  assert.doesNotMatch(ui.note.textContent, /SECRET/)
  ui.close()
})

test('replace values only, preserve CRLF, child keys, secrets and subsequent edits', () => {
  using context = fixture()
  writeFileSync(context.file, original)
  const changed = context.apply()
  assert.equal(changed.result, 'applied')
  const expected = original.replace('123_000', '217600').replace("'body_after_prefix'", '"total"')
  assert.equal(context.contents(), expected)
  assert.doesNotMatch(JSON.stringify(changed) + readFileSync(context.backup, 'utf8'), /SECRET|features/)
  for (const file of [context.backup, context.file]) assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(context.apply().result, 'unchanged')
  assert.equal(context.preview().revision, changed.revision)
  writeFileSync(context.file, expected + '\r\nlater = true')
  assert.equal(context.undo(changed).error, 'changed')
  assert.equal(context.undo().result, 'undone')
  assert.equal(context.contents(), original + '\r\nlater = true')
  assert.ok(!existsSync(context.backup))
})

test('add missing keys above first table and undo without losing inline notes', () => {
  using context = fixture()
  const before = `# keep\r\n[model]\r\n${key} = 44\r\n`
  writeFileSync(context.file, before)
  assert.equal(context.apply().result, 'applied')
  assert.equal(context.contents(), exact('217600').snippet.replaceAll('\n', '\r\n') + '\r\n' + before)
  writeFileSync(context.file, context.contents().replace('217600', '217600 # new note'))
  assert.equal(context.undo().result, 'undone')
  assert.equal(context.contents(), '# new note\r\n' + before)
})

test('one-step undo, stale previews, conflicting edits and lock contention', () => {
  using context = fixture()
  const first = context.apply()
  assert.equal(context.apply('35000').result, 'applied')
  assert.equal(context.apply('130000', first).error, 'changed')
  assert.deepEqual(context.undo().pair, first.pair)
  const lock = join(context.directory, '.context-check.lock')
  writeFileSync(lock, '')
  assert.equal(context.apply('40000').error, 'busy')
  unlinkSync(lock)
  const changed = context.apply('93000')
  const edit = context.contents().replace('93000', '2024')
  writeFileSync(context.file, edit)
  assert.equal(context.undo(changed).error, 'changed')
  assert.equal(context.preview().undo, null)
  assert.equal(context.undo().error, 'changed')
  assert.equal(context.contents(), edit)
})

test('malformed, duplicate, ambiguous and unsupported TOML always fails closed', () => {
  using context = fixture()
  for (const bad of [Buffer.from([255]), 'broken', 'a=1\na=2', 'a=03', '[a]\n[a]', 'field= [1 2]', `"${key}"=1\n${key}=1`,
    `"\\u006dodel_auto_compact_token_limit"=1\n${key}=3`, `a = '''${key}=3'''`, '[table', `a=1\n[a.b]`, `a={b=1,b=2}`,
    `${key}=1.5`, `${scope}="SECRET"`, `[${key}]`, `${key}.foo = 3`, 'bad = "\\uD800"', 'a=1\rb=2', '[[list]]', 'a = "x']) {
    writeFileSync(context.file, bad)
    assert.ok(context.preview().error)
    assert.deepEqual(readFileSync(context.file), Buffer.from(bad))
    assert.deepEqual(readdirSync(context.directory), ['config.toml'])
  }
})

test('reject paths, content, extra fields, invalid thresholds and command-style requests', () => {
  using context = fixture()
  const target = context.target
  const args = { target, revision: context.preview().revision, limit: '12' }
  for (const extra of [{ path: 'elsewhere' }, { content: 'text' }, { command: 'none' }, { limit: '1\nx=2' }, { limit: 3 },
    { limit: '9223372036854775808' }, { limit: '0' }, { scope: 'body_after_prefix' }]) {
    assert.equal(context.invoke('apply', { ...args, ...extra }).error, 'request')
  }
  assert.equal(context.invoke('choose', { path: context.home }).error, 'request')
  assert.deepEqual(readdirSync(context.directory), [])
})

test('refuse read-only, symlink, hard link, unsafe directories and backup substitution', () => {
  using context = fixture()
  const other = join(context.home, 'other')
  writeFileSync(other, original)
  const state = context.preview()
  symlinkSync(other, context.file)
  assert.equal(context.apply('12', state).error, 'unsafe')
  unlinkSync(context.file)
  linkSync(other, context.file)
  assert.equal(context.preview().error, 'unsafe')
  unlinkSync(context.file)
  writeFileSync(context.file, original, { mode: 0o400 })
  assert.equal(context.preview().error, 'unsafe')
  chmodSync(context.file, 0o600)
  symlinkSync(other, context.backup)
  assert.equal(context.preview().error, 'unsafe')
  unlinkSync(context.backup)
  chmodSync(context.directory, 0o500)
  assert.equal(context.preview().error, 'unsafe')
  chmodSync(context.directory, 0o700)
  assert.equal(context.contents(), original)
  assert.equal(readFileSync(other, 'utf8'), original)
  renameSync(context.directory, join(context.home, 'moved'))
  symlinkSync(join(context.home, 'moved'), context.directory)
  assert.equal(context.invoke('locate').error, 'unsafe')
})

test('Host-side selection pins the custom directory and invalidates old previews', () => {
  using context = fixture()
  const previous = context.preview()
  const custom = join(context.home, 'custom')
  mkdirSync(custom)
  const path = choose(context.home, custom)
  assert.equal(context.apply('123', previous).error, 'changed')
  assert.deepEqual(readdirSync(context.directory), [])
  const { target, selected } = context.invoke('locate')
  assert.ok(selected)
  const { revision } = context.invoke('preview', { target })
  assert.equal(context.invoke('apply', { target, revision, limit: '92100' }).result, 'applied')
  assert.equal(readFileSync(path, 'utf8'), exact('92100').snippet + '\n')
  renameSync(custom, custom + '-old')
  mkdirSync(custom)
  assert.equal(context.invoke('locate').error, 'changed')
})

test('standalone helper uses the same checks and requires explicit confirmation', () => {
  using context = fixture()
  const run = (args, input) => execFileSync(process.execPath, [join(import.meta.dirname, '../plugin/setup.mjs'), ...args], {
    cwd: context.home, env: { HOME: context.home }, input, encoding: 'utf8'
  })
  run(['choose', context.directory])
  run(['apply', '91000'], 'no\n')
  assert.ok(!existsSync(context.file))
  assert.match(run(['apply', '91000'], 'YES\n'), /applied/)
  assert.equal(context.contents(), exact('91000').snippet + '\n')
  assert.match(run(['undo'], 'YES\n'), /undone/)
  assert.equal(context.contents(), '')
})
