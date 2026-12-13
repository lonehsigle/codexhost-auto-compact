import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'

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
  find(tag) {
    return [...(this.tag === tag ? [this] : []), ...this.children.flatMap(child => child.find(tag))]
  }
}

export async function openPage(mount, hostTarget, invoke) {
  const root = new Element('root')
  const controller = new AbortController()
  let ready
  const dispose = mount(root, { hostTarget, signal: controller.signal, backend: {
    invoke: (...args) => ready = Promise.resolve(invoke(...args))
  } })
  await ready?.catch(() => {})
  await setImmediate()
  const [mode] = root.find('select')
  const [windowSize, percent, tokens] = root.find('input')
  const [confirm, refresh, apply, undo] = root.find('button')
  const [preview] = root.find('textarea')
  const [old, summary, note] = root.find('output')
  function close() {
    controller.abort()
    assert.ok(root.children[0].removed)
    dispose()
  }
  return { mode, windowSize, percent, tokens, confirm, refresh, apply, undo, preview, old, summary, note, close }
}
