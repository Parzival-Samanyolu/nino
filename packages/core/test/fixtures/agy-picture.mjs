#!/usr/bin/env node
// A stand-in for one picture run of the Antigravity program. AGY_HOME is where it keeps files;
// AGY_SAYS makes it fail with that text, AGY_SEEN is where it notes what it was given.
import fs from 'node:fs'
import path from 'node:path'

const out = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
const id = '0b0e4c1a-5f7d-4a53-9a63-0c8e6d1b2f3a'
let input = ''
for await (const d of process.stdin) input += d
const { message } = JSON.parse(input)
if (process.env.AGY_SEEN) fs.appendFileSync(process.env.AGY_SEEN, `${JSON.stringify({ args: process.argv.slice(2), prompt: message.content, files: fs.readdirSync('.'), key: process.env.GEMINI_API_KEY ?? null })}\n`)
out({ event: 'init', conversation_id: id })
if (process.env.AGY_SAYS) out({ event: 'result', result: process.env.AGY_SAYS })
else {
  const dir = path.join(process.env.AGY_HOME, '.gemini', 'antigravity-cli', 'brain', id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'fox_1.png'), 'picture')
  out({ event: 'result', result: 'Done.' })
}
