import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempDisposableSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const read = path => readFileSync(join(root, path))
const manifest = JSON.parse(read('plugin/manifest.json'))
const metadata = JSON.parse(read('package.json'))
assert.equal(manifest.id, 'context-check')
assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
for (const key of ['version', 'author', 'repository']) assert.equal(manifest[key], metadata[key])
assert.equal(metadata.license, 'LGPL-3.0-only')
assert.equal(manifest.page.entry, 'page.mjs')
assert.equal(manifest.page.style, 'page.css')

using stage = mkdtempDisposableSync(join(root, '.build-'))
assert.equal(manifest.backend.entry, 'backend.mjs')
const plugin = ['manifest.json', manifest.page.entry, manifest.page.style, manifest.backend.entry, 'toml.mjs', 'setup.mjs']
const files = [...plugin, 'README.md', 'LICENSE', 'licenses/COPYING.txt']
const timestamp = new Date('2000-01-01T00:00:00Z')
for (const name of files) {
  const destination = join(stage.path, name)
  mkdirSync(dirname(destination), { recursive: true })
  const bytes = read(plugin.includes(name) ? `plugin/${name}` : name.replace('COPYING.txt', 'COPYING'))
  if (name.endsWith('.mjs')) assert.doesNotMatch(bytes.toString(), /\beval\s*\(|\bnew\s+Function\b|\bchild_process\b/)
  writeFileSync(destination, bytes)
  chmodSync(destination, 0o644)
  utimesSync(destination, timestamp, timestamp)
}

const output = `dist/${manifest.id}-${manifest.version}.zip`
const temporary = join(stage.path, 'release.zip')
execFileSync('zip', ['-X', '-q', temporary, ...files], {
  cwd: stage.path, env: { PATH: process.env.PATH, COPYFILE_DISABLE: '1', TZ: 'UTC' }
})
execFileSync('unzip', ['-tq', temporary])
assert.deepEqual(execFileSync('unzip', ['-Z1', temporary], { encoding: 'utf8' }).trim().split('\n'), files)
for (const name of files) assert.deepEqual(execFileSync('unzip', ['-p', temporary, name]), readFileSync(join(stage.path, name)))
mkdirSync(join(root, 'dist'), { recursive: true })
renameSync(temporary, join(root, output))
console.log(createHash('sha256').update(read(output)).digest('hex'), output)
