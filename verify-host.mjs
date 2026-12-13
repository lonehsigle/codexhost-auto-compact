import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openPage } from './test/ui.mjs'

const root = import.meta.dirname
const baseline = 'a32b2185496bff574bcbcaafa19d983e6c0710ac'
const original = 'a63c112c38b1325be57858fb43ebfe0fdef191f3865509ec8374939499977509'
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const metadata = JSON.parse(readFileSync(join(root, 'plugin/manifest.json')))
const { id, version } = metadata
const release = join(root, `dist/${id}-${version}.zip`)
const old = `${id}-1.0.0.zip`

function oldArchive(home) {
  const local = join(root, 'dist', old)
  if (existsSync(local)) return readFileSync(local)
  const cwd = join(home, 'baseline')
  for (const directory of ['', 'plugin', 'licenses']) mkdirSync(join(cwd, directory))
  for (const file of ['build.mjs', 'README.md', 'LICENSE', 'licenses/COPYING', 'package.json', 'plugin/manifest.json', 'plugin/page.mjs', 'plugin/page.css']) {
    writeFileSync(join(cwd, file), execFileSync('git', ['show', `${baseline}:${file}`], { cwd: root }))
  }
  execFileSync(process.execPath, ['build.mjs'], { cwd, env: { PATH: '/usr/bin:/bin', HOME: home } })
  return readFileSync(join(cwd, 'dist', old))
}

function isolate() {
  assert.equal(process.platform, 'darwin')
  using scratch = mkdtempDisposableSync(join(root, '.build-host-'))
  const home = realpathSync(scratch.path)
  writeFileSync(join(home, old), oldArchive(home))
  const profile = `(version 1)
    (allow default)
    (deny network*)
    (deny file-write*)
    (allow file-write* (subpath ${JSON.stringify(home)}) (literal "/dev/null"))
    (deny file-read-data (subpath "/Users") (subpath "/Library/Managed Preferences"))
    (allow file-read-data (subpath ${JSON.stringify(root)}) (literal ${JSON.stringify(process.execPath)}))
    (deny mach-lookup (global-name "com.apple.securityd"))`
  execFileSync('/usr/bin/sandbox-exec', ['-p', profile, process.execPath, import.meta.filename, '--isolated', process.argv[2] ?? '/Applications/CodexHost.app'], {
    cwd: home, stdio: 'inherit', timeout: 45000,
    env: { HOME: home, PATH: '/usr/bin:/bin', TMPDIR: home, CODEX_HOME: join(home, 'custom'),
      CODEXHOST_DESKTOP_EXTENSIONS_STATS_URL: 'off', CODEXHOST_DESKTOP_EXTENSIONS_CATALOG_URL: 'https://registry.invalid/catalog.v2.json' }
  })
}

async function check() {
  const home = process.cwd()
  assert.ok(home.startsWith(join(root, '.build-host-')) && home === process.env.HOME)
  const base = join(process.argv[3], 'Contents/Resources/app')
  const source = path => readFileSync(join(base, path), 'utf8')
  assert.equal(JSON.parse(source('codexhost-distribution.json')).version, '0.45.0')
  const runtime = source('host-runtime.mjs')
  const stop = runtime.indexOf('var Ar=process.argv.slice(2);function Yet()')
  assert.ok(stop > 0)
  const url = pathToFileURL(join(base, 'host-runtime.mjs')).href
  const hooks = registerHooks({ load(request, context, next) {
    if (request !== url) return next(request, context)
    return { shortCircuit: true, format: 'module', source: runtime.slice(0, stop) + ';export {i_ as Manager, KW as parse, Lle as unpack, fle as index, RU as resources, vy as prepare, jU as reopen, TU as verify}' }
  } })
  const host = await import(url)
  hooks.deregister()
  const legacy = readFileSync(join(home, old))
  assert.equal(hash(legacy), original)
  const files = await host.unpack(legacy)
  const parsed = host.parse(JSON.parse(files.get('manifest.json')))
  assert.equal(parsed.state, 'valid')
  await host.resources(parsed.manifest, name => files.get(name))
  const failure = /Unsupported extension package file: licenses\/COPYING$/
  assert.throws(() => host.index(files), failure)
  function localInputs(bytes, name) {
    return [{ type: 'zip', zipBuffer: bytes }, { type: 'zip', localZipPath: join(home, name) }]
  }
  for (const source of localInputs(legacy, old)) {
    await assert.rejects(host.prepare({ dataDir: home, source, localZipRoot: home }), failure)
  }
  let download
  let catalog
  globalThis.fetch = async url => {
    if (url === 'https://registry.invalid/catalog.v2.json') return Response.json(catalog)
    assert.equal(url, catalog.extensions[0].downloadUrl)
    return new Response(download)
  }
  function stage(manifest, bytes) {
    const { version, name, description, author, repository } = manifest
    download = bytes
    catalog = { schemaVersion: 2, generatedAt: new Date().toISOString(), extensions: [{
      id, version, name, description, author, repository, format: 'codexhost', targets: ['desktop', 'web'],
      apis: { page: 1, ...(manifest.backend && { backend: 1 }) }, sha256: hash(bytes),
      downloadUrl: `${repository}/releases/download/v${version}/${id}-${version}.zip`
    }] }
  }
  const sources = bytes => [{ type: 'zip', base64: bytes.toString('base64') }, { type: 'catalog', id }]
  stage(parsed.manifest, legacy)
  for (const source of sources(legacy)) {
    const manager = new host.Manager(join(home, `old-${source.type}`), () => {})
    try {
      await assert.rejects(manager.install({ source }), failure)
      assert.deepEqual((await manager.list()).extensions, [])
      console.log('PASS', source.type, '1.0.0 rejected at full index: unsupported licenses/COPYING')
    } finally { await manager.close() }
  }
  assert.notEqual(version, '1.0.0')
  mkdirSync(join(home, '.codex'))
  mkdirSync(process.env.CODEX_HOME)
  const archive = readFileSync(release)
  const packaged = await host.unpack(archive)
  host.index(packaged)
  assert.equal(host.parse({ ...metadata, unsupportedPermission: true }).state, 'invalid')
  stage(metadata, archive)
  const name = `${id}-${version}.zip`
  writeFileSync(join(home, name), archive)
  for (const source of localInputs(archive, name)) {
    const prepared = await host.prepare({ dataDir: home, source, localZipRoot: home })
    assert.equal(prepared.manifest.version, version)
    await prepared.dispose()
  }
  const wrongVersion = { id, version: '1.0.0' }
  await assert.rejects(host.prepare({ dataDir: home, source: sources(archive)[0], expected: wrongVersion }), /id or version/)
  const badDigest = { id, version, sha256: '0'.repeat(64) }
  await assert.rejects(host.prepare({ dataDir: home, source: sources(archive)[0], expected: badDigest }), /SHA-256 mismatch/)
  console.log('PASS ZIP buffer and controlled local path, negative version and SHA-256 checks')
  for (const source of sources(archive)) {
    const dataDir = join(home, source.type)
    const manager = new host.Manager(dataDir, () => {}, console.error)
    try {
      if (source.type === 'catalog') await manager.catalog({ forceRefresh: true })
      const installation = await manager.install({ source })
      const { digest, activationId } = installation
      const active = { id, digest, activationId }
      const reopened = await host.reopen({ dataDir, id })
      assert.equal(reopened.installation.manifest.version, version)
      await host.verify(reopened.installation.directory, reopened.index)
      for (const [name, bytes] of packaged) assert.deepEqual(await reopened.read(name, bytes.length), bytes)
      const [item] = (await manager.list()).extensions
      assert.equal(item.state, 'valid')
      assert.equal(item.enabled, true)
      assert.equal(item.backendState, metadata.backend ? 'running' : 'none')
      const asset = path => manager.asset({ ...active, path })
      const script = await asset(metadata.page.entry)
      assert.equal(script.mimeType, 'text/javascript')
      assert.equal((await asset(metadata.page.style)).mimeType, 'text/css')
      const page = await import(`data:text/javascript;base64,${script.base64}`)
      assert.equal(typeof page.mount, 'function')
      assert.equal(page.generate({ mode: 'percent', windowSize: '272000', percent: '80' }).limit, '217600')
      await assert.rejects(asset(metadata.backend.entry), /not a public extension asset/)
      const invoke = (method, params) => manager.invoke({ id, activationId, method, params })
      const location = await invoke('locate')
      const path = join(home, '.codex/config.toml')
      assert.equal(location.path, path, '0.45.0 should not pass CODEX_HOME to backend')
      const ui = await openPage(page.mount, source.type === 'zip' ? 'desktop' : 'web', invoke)
      ui.windowSize.value = '272000'
      ui.windowSize.oninput()
      assert.ok(ui.apply.disabled)
      await ui.confirm.onclick()
      assert.ok(!ui.apply.disabled, ui.note.textContent)
      assert.equal(existsSync(path) && readFileSync(path, 'utf8'), source.type === 'zip' ? false : '')
      await ui.apply.onclick()
      assert.match(ui.note.textContent, /已应用/)
      assert.equal(readFileSync(path, 'utf8'), ui.preview.value + '\n')
      await ui.undo.onclick()
      assert.match(ui.note.textContent, /已撤销/)
      assert.equal(readFileSync(path, 'utf8'), '')
      assert.deepEqual(readdirSync(process.env.CODEX_HOME), [])
      ui.close()
      await manager.select({ action: 'disable', id })
      await assert.rejects(invoke('locate'))
      assert.equal((await manager.uninstall({ id, expectedDigest: digest, removeData: true })).removed, true)
      assert.deepEqual((await manager.list()).extensions, [])
      console.log('PASS', source.type, version, 'installed, reread, enabled, loaded and uninstalled', [...packaged.keys()])
    } finally { await manager.close() }
  }
  const launcher = readFileSync(join(base, '../../MacOS/codexhost'))
  assert.ok(launcher.includes('CODEXHOST_STOCK_CODEX_PATH'))
  assert.ok(launcher.includes('Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'))
  assert.match(runtime, /CODEX_HOME:\w+\["codex-home"\]\?\?\w+\.CODEX_HOME\?\?.{1,50}"\.codex"/)
  assert.match(runtime, /stockCodexPath:\w+\.stockCodexPath,cwd:.{1,150}environment:.{1,60}CODEX_HOME:/)
  assert.match(runtime, /"features\.code_mode_host=true","app-server"/)
  const webFile = readdirSync(join(base, 'web/assets')).find(name => /^surface\.module-.*\.js$/.test(name))
  for (const surface of [source('renderer-extension.js'), source(`web/assets/${webFile}`)]) {
    assert.ok(surface.includes('must export a mount(root, api) function'))
    assert.match(surface, /backend:\{async invoke\(/)
  }
  console.log('PASS native launch signatures, desktop and web page APIs')
}

if (process.argv[2] === '--isolated') await check()
else isolate()
