import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const archive = process.env.PLUGIN_ZIP
const source = name => readFileSync(new URL(`../${name}`, import.meta.url))
const pluginFiles = ['manifest.json', 'page.mjs', 'page.css']
const files = [...pluginFiles, 'LICENSE', 'licenses/COPYING', 'README.md']
const originals = name => source(pluginFiles.includes(name) ? `plugin/${name}` : name)
const read = archive ? name => execFileSync('unzip', ['-p', archive, name]) : originals
const entry = archive ? `data:text/javascript;base64,${read('page.mjs').toString('base64')}` : '../plugin/page.mjs'
const { generate, mount } = await import(entry)

test('page-only manifest and bilingual release metadata agree', () => {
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
  for (const key of ['desktop', 'web', 'backend', 'widget', 'settingsSchema']) assert.equal(manifest[key], undefined)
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
  assert.equal(digest('licenses/COPYING'), '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986')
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

class Element {
  constructor(tag) {
    this.tag = tag
    this.value = ''
    this.children = []
    this.ownerDocument = { createElement: name => new Element(name) }
  }
  setAttribute(name, value) { this[name] = value }
  append(child) { this.children.push(child) }
  remove() { this.removed = true }
  focus() { this.focused = true }
  select() { this.selected = this.value }
  find(tag) {
    return [this, ...this.children.flatMap(child => child.find(tag))].filter(item => item.tag === tag)
  }
}

for (const hostTarget of ['desktop', 'web']) {
  test(`${hostTarget} mount, switch modes, select, clear invalid output, dispose`, () => {
    const root = new Element('root')
    const controller = new AbortController()
    const dispose = mount(root, { hostTarget, signal: controller.signal })
    const [mode] = root.find('select')
    const [windowSize, percent, tokens] = root.find('input')
    const [preview] = root.find('textarea')
    const [select] = root.find('button')
    assert.ok(preview.readOnly)
    assert.equal(percent.value, '80')
    assert.equal(select.disabled, true)
    windowSize.value = '272000'
    windowSize.oninput()
    assert.equal(preview.value, exact('217600').snippet)
    select.onclick()
    assert.equal(preview.selected, preview.value)
    mode.value = 'tokens'
    mode.onchange()
    assert.equal(preview.value, '')
    tokens.value = '175000'
    tokens.oninput()
    assert.equal(preview.value, exact('175000').snippet)
    tokens.value = '-1'
    tokens.oninput()
    assert.equal(preview.value, '')
    assert.equal(select.disabled, true)
    controller.abort()
    assert.ok(root.children[0].removed)
    dispose()
  })
}
