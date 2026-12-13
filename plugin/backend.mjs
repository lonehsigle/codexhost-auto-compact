import { createHash, randomUUID } from 'node:crypto'
import { constants, closeSync, fstatSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { parse, validatePair } from './toml.mjs'

const config = 'config.toml'
const backup = '.context-check-undo.json'
const bookmark = '.context-check-target.json'
const lock = '.context-check.lock'
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const exclusive = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function check(condition, reason = 'unsafe') {
  if (!condition) throw new Error(reason)
}

function directory(path) {
  check(['darwin', 'linux'].includes(process.platform) && constants.O_NOFOLLOW, 'platform')
  check(isAbsolute(path) && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(path) && realpathSync.native(path) === path)
  const info = lstatSync(path, { bigint: true })
  check(info.isDirectory() && info.uid === BigInt(process.getuid()) && !(info.mode & 0o022n) && (info.mode & 0o700n) === 0o700n)
  return { path, identity: `${info.dev}:${info.ino}` }
}

function guard(folder) {
  check(directory(folder.path).identity === folder.identity, 'changed')
}

function inspect(info, name) {
  check(info.isFile() && info.nlink === 1n && info.uid === BigInt(process.getuid()))
  check((info.mode & 0o600n) === 0o600n && !(info.mode & (name === config ? 0o7133n : 0o7177n)))
  check(info.size <= (name === config ? 1048576n : 8192n))
  return `${info.dev}:${info.ino}:${info.mode}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
}

function read(folder, name) {
  guard(folder)
  const path = join(folder.path, name)
  const previous = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (!previous) return { text: '', version: null }
  const version = inspect(previous, name)
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const verify = () => check(version === inspect(fstatSync(descriptor, { bigint: true }), name), 'changed')
    verify()
    const bytes = readFileSync(descriptor)
    verify()
    check(!bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191])), 'syntax')
    return { version, text: decoder.decode(bytes) }
  } finally { closeSync(descriptor) }
}

function replace(folder, name, original, text, recheck = () => {}) {
  guard(folder)
  const path = join(folder.path, name)
  const temporary = join(folder.path, `.context-check-${randomUUID()}.tmp`)
  const descriptor = openSync(temporary, exclusive, 0o600)
  try {
    try {
      writeFileSync(descriptor, text)
      fsyncSync(descriptor)
      inspect(fstatSync(descriptor, { bigint: true }), name)
    } finally { closeSync(descriptor) }
    recheck()
    check(same(read(folder, name), original), 'changed')
    if (original.version === null) linkSync(temporary, path)
    else renameSync(temporary, path)
  } finally {
    try { unlinkSync(temporary) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

function target(home) {
  const saved = read(directory(home), bookmark)
  if (saved.version === null) return { folder: directory(join(home, '.codex')), selected: false }
  const grant = JSON.parse(saved.text)
  const folder = directory(grant.path)
  check(grant.format === 'context-check/1' && grant.identity === folder.identity, 'changed')
  return { folder, selected: true }
}

export function choose(home, path) {
  check(typeof path === 'string' && isAbsolute(path))
  const parent = directory(home)
  const folder = directory(resolve(path))
  const saved = read(parent, bookmark)
  if (saved.version !== null) check(JSON.parse(saved.text).format === 'context-check/1')
  const grant = JSON.stringify({ format: 'context-check/1', ...folder })
  if (saved.text !== grant) replace(parent, bookmark, saved, grant)
  check(same(target(home).folder, folder))
  return join(folder.path, config)
}

function snapshot(folder) {
  const current = read(folder, config)
  const saved = read(folder, backup)
  const document = parse(current.text)
  let undo = null
  if (saved.version !== null) {
    const entry = JSON.parse(saved.text)
    check(entry.format === 'context-check/1' && entry.identity === folder.identity)
    validatePair(entry.before)
    validatePair(entry.after)
    check(entry.after[0] !== null && entry.after[1] === '"total"')
    if (same(document.pair, entry.after)) undo = entry.before
  }
  return { current, saved, document, undo, revision: digest([folder, current, saved]) }
}

function describe(state) {
  return { revision: state.revision, pair: state.document.pair, undo: state.undo, exists: state.current.version !== null }
}

function change(folder, revision, limit, confirmTarget) {
  guard(folder)
  const path = join(folder.path, lock)
  const descriptor = openSync(path, exclusive, 0o600)
  try {
    const state = snapshot(folder)
    check(state.revision === revision, 'changed')
    const { current, saved, document, undo } = state
    const next = limit ? [limit, '"total"'] : undo
    check(next, 'changed')
    if (same(next, document.pair)) return { ...describe(state), result: 'unchanged' }
    const text = document.replace(next)
    check(Buffer.byteLength(text) <= 1048576 && same(parse(text).pair, next), 'syntax')
    const record = JSON.stringify({ format: 'context-check/1', identity: folder.identity, before: document.pair, after: next })
    confirmTarget()
    if (limit) replace(folder, backup, saved, record)
    const pending = read(folder, backup)
    check(limit ? pending.text === record : same(pending, saved), 'changed')
    try {
      replace(folder, config, current, text, () => {
        confirmTarget()
        check(same(read(folder, backup), pending), 'changed')
      })
    } catch (error) {
      if (limit && same(read(folder, backup), pending)) {
        if (saved.version === null) unlinkSync(join(folder.path, backup))
        else replace(folder, backup, pending, saved.text)
      }
      throw error
    }
    check(read(folder, config).text === text && same(read(folder, backup), pending), 'unverified')
    if (!limit) unlinkSync(join(folder.path, backup))
    const verified = snapshot(folder)
    check(verified.current.text === text && same(verified.document.pair, next), 'unverified')
    return { ...describe(verified), result: limit ? 'applied' : 'undone' }
  } finally {
    closeSync(descriptor)
    guard(folder)
    unlinkSync(path)
  }
}

export function service(home) {
  return (method, params = {}) => {
    try {
      check(params && typeof params === 'object' && !Array.isArray(params), 'request')
      const fields = { locate: [], preview: ['target'], apply: ['limit', 'revision', 'target'], undo: ['revision', 'target'] }
      check(Object.hasOwn(fields, method) && same(Object.keys(params).sort(), fields[method]), 'request')
      const location = target(home)
      const token = digest(location)
      const { folder, selected } = location
      if (method === 'locate') return { path: join(folder.path, config), target: token, selected }
      check(params.target === token, 'changed')
      if (method === 'preview') return describe(snapshot(folder))
      check(typeof params.revision === 'string' && /^[a-f0-9]{64}$/.test(params.revision), 'request')
      if (method === 'apply') {
        check(typeof params.limit === 'string' && /^[1-9]\d{0,18}$/.test(params.limit) && BigInt(params.limit) <= 9223372036854775807n, 'request')
      }
      return change(folder, params.revision, params.limit, () => check(digest(target(home)) === token, 'changed'))
    } catch (error) {
      const messages = ['syntax', 'changed', 'request', 'platform', 'unverified']
      return { error: error.code === 'EEXIST' ? 'busy' : messages.includes(error.message) ? error.message : 'unsafe' }
    }
  }
}

export function activate(context) {
  const invoke = service(homedir())
  for (const method of ['locate', 'preview', 'apply', 'undo']) context.handle(method, params => invoke(method, params))
}
