// An engine: a process of the toolkit's own. It reads one JSON object per line, `{ id, op, ...body }`, and answers
// each with one line that has the same id, or with `{ id, error }`. It ends when its input does.
// Only the answers go to stdout; what it has to log goes to stderr.

import { createInterface } from 'node:readline'

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, op } = JSON.parse(line)
  const answer = op === 'ping' ? { id, word: 'pong' } : { id, error: `this engine has no op ${op}` }
  process.stdout.write(`${JSON.stringify(answer)}\n`)
})
