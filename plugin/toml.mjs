const targets = ['model_auto_compact_token_limit', 'model_auto_compact_token_limit_scope']
const decimal = /^[+-]?(?:0|[1-9](?:_?[0-9])*)$/
const scope = /^(?:"(?:total|body_after_prefix)"|'(?:total|body_after_prefix)')$/

function requireSyntax(valid) {
  if (!valid) throw new Error('syntax')
}

export function validatePair(pair) {
  requireSyntax(Array.isArray(pair) && pair.length === 2)
  const [limit, basis] = pair
  if (limit !== null) {
    requireSyntax(typeof limit === 'string' && limit.length <= 48 && decimal.test(limit))
    const count = BigInt(limit.replaceAll('_', ''))
    requireSyntax(count >= -9223372036854775808n && count <= 9223372036854775807n)
  }
  requireSyntax(basis === null || (typeof basis === 'string' && scope.test(basis)))
  return pair
}

export function parse(text) {
  requireSyntax(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(text))
  let position = 0
  const root = new Map()
  let table = root
  const pair = [null, null]
  const spans = []
  function take(pattern) {
    pattern.lastIndex = position
    const match = pattern.exec(text)
    if (!match) return ''
    position = pattern.lastIndex
    return match[0]
  }
  function spaces() { take(/[ \t]+/y) }
  function lines() { take(/(?:[ \t\r\n]+|#[^\r\n]*)+/y) }
  function quoted() {
    const quote = text[position++]
    requireSyntax(!text.startsWith(quote.repeat(2), position))
    let decoded = ''
    while (position < text.length) {
      const character = text[position++]
      if (character === quote) return decoded
      requireSyntax(character !== '\n' && character !== '\r')
      if (character !== '\\' || quote === "'") {
        decoded += character
        continue
      }
      const escape = take(/(?:[btnfr"\\]|u[\da-fA-F]{4}|U[\da-fA-F]{8})/y)
      requireSyntax(escape)
      if (escape.length === 1) decoded += JSON.parse(`"\\${escape}"`)
      else {
        const scalar = Number.parseInt(escape.slice(1), 16)
        requireSyntax(scalar <= 0x10ffff && (scalar < 0xd800 || scalar > 0xdfff))
        decoded += String.fromCodePoint(scalar)
      }
    }
    throw new Error('syntax')
  }
  function keys() {
    const parts = []
    do {
      spaces()
      if (text[position] === '"' || text[position] === "'") parts.push(quoted())
      else {
        const key = take(/[a-zA-Z0-9_-]+/y)
        requireSyntax(key)
        parts.push(key)
      }
      spaces()
    } while (take(/\./y))
    return parts
  }
  function define(parent, parts, header) {
    const last = parts.pop()
    for (const key of parts) {
      if (!parent.has(key)) parent.set(key, { type: header ? 'implicit' : 'dotted', children: new Map() })
      const node = parent.get(key)
      requireSyntax(node.children && (header || node.type === 'dotted'))
      parent = node.children
    }
    if (!header) {
      requireSyntax(!parent.has(last))
      parent.set(last, { type: 'value' })
      return
    }
    const previous = parent.get(last)
    requireSyntax(!previous || previous.type === 'implicit')
    const children = previous?.children ?? new Map()
    parent.set(last, { type: 'table', children })
    return children
  }
  function assignment(parent, depth) {
    const parts = keys()
    const index = parent === root && parts.length === 1 ? targets.indexOf(parts[0]) : -1
    define(parent, parts, false)
    requireSyntax(take(/=/y))
    spaces()
    const start = position
    value(depth)
    if (index !== -1) {
      pair[index] = text.slice(start, position)
      spans[index] = { start, end: position }
    }
    return index
  }
  function value(depth) {
    requireSyntax(depth <= 48)
    if (text[position] === '"' || text[position] === "'") return quoted()
    if (take(/\[/y)) {
      lines()
      while (!take(/\]/y)) {
        value(depth + 1)
        lines()
        if (take(/\]/y)) return
        requireSyntax(take(/,/y))
        lines()
      }
      return
    }
    if (take(/\{/y)) {
      const inline = new Map()
      spaces()
      if (take(/\}/y)) return
      do {
        assignment(inline, depth + 1)
        spaces()
        if (take(/\}/y)) return
      } while (take(/,/y))
      throw new Error('syntax')
    }
    const token = take(/[^\s,\]}#]+/y)
    if (token === 'true' || token === 'false') return
    if (decimal.test(token)) return validatePair([token, null])
    requireSyntax(/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token) && Number.isFinite(Number(token)))
  }
  while (position < text.length) {
    const line = position
    spaces()
    let index = -1
    if (take(/\[/y)) {
      table = define(root, keys(), true)
      requireSyntax(take(/\]/y))
    } else if (position < text.length && !/[#\r\n]/.test(text[position])) index = assignment(table, 0)
    spaces()
    const comment = position
    const suffix = take(/#[^\r\n]*/y)
    requireSyntax(position === text.length || take(/\r?\n/y))
    if (index !== -1) Object.assign(spans[index], { line, next: suffix ? comment : position })
  }
  for (const key of targets) requireSyntax(!root.has(key) || root.get(key).type === 'value')
  validatePair(pair)
  function replace(next) {
    validatePair(next)
    const newline = text.match(/\r?\n/)?.[0] ?? '\n'
    const edits = []
    let prefix = ''
    for (const [index, raw] of next.entries()) {
      if (pair[index] === raw) continue
      const span = spans[index]
      if (!span) prefix += `${targets[index]} = ${raw}${newline}`
      else if (raw === null) edits.push([span.line, span.next, ''])
      else edits.push([span.start, span.end, raw])
    }
    let body = text
    for (const [start, end, replacement] of edits.sort((left, right) => right[0] - left[0])) {
      body = body.slice(0, start) + replacement + body.slice(end)
    }
    return prefix + body
  }
  return { pair, replace }
}
