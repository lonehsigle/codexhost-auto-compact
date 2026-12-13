import { homedir } from 'node:os'
import { createInterface } from 'node:readline/promises'
import { choose, service } from './backend.mjs'

async function setup() {
  const [action, argument, ...extra] = process.argv.slice(2)
  if (extra.length) throw new Error()
  if (action === 'choose' && argument) {
    console.log('Selected directory for this Host account. Config unchanged.', choose(homedir(), argument))
    return
  }
  if (!(action === 'undo' && !argument) && !(action === 'apply' && /^[1-9]\d{0,18}$/.test(argument) && BigInt(argument) <= 9223372036854775807n)) {
    console.error('node setup.mjs choose /absolute/engine/directory | apply TOKENS | undo')
    process.exitCode = 1
    return
  }
  const invoke = service(homedir())
  const { path, target } = invoke('locate')
  if (!target) throw new Error()
  const { pair, revision, undo } = invoke('preview', { target })
  if (!pair || (action === 'undo' && !undo)) throw new Error()
  console.log('Confirm the actual Host engine directory. Shared user config affects other clients.', path)
  console.log('Limit, scope (null means absent)', pair, '→', action === 'undo' ? undo : [argument, '"total"'])
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    if (await terminal.question('Restart Host and engine after tasks finish. Type YES to proceed. ') !== 'YES') return
    const response = invoke(action, { revision, target, ...(action === 'apply' && { limit: argument }) })
    if (response.error) throw new Error()
    console.log(response.result, response.pair)
  } finally { terminal.close() }
}

setup().catch(() => {
  console.error('Unable to verify. Check the selection, permissions, syntax and undo availability before retrying.')
  process.exitCode = 1
})
