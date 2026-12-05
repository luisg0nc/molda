#!/usr/bin/env node
// Fetches the uv that comes with the app, as `uv.json` beside this pins it, and puts `uv` alone at `host/build/bin/uv`,
// where the packaging takes it from. A tool for packaging, not part of the app. When the one there already has the
// pinned program's SHA-256, nothing is downloaded: what it says of itself is not asked, and it is not run. It takes the
// pin of the platform it runs on: x86-64 Linux or Apple silicon, which are what is packaged.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The archive is about 20 MB: far past that is not it. */
const MOST_BYTES = 100 * 1024 * 1024
/** How long the whole download has. */
const DOWNLOAD_MS = 10 * 60 * 1000
/** The one file taken out of each platform's archive. Nothing else in it is written anywhere. */
const MEMBERS = {
  'linux-x64': 'uv-x86_64-unknown-linux-musl/uv',
  'darwin-arm64': 'uv-aarch64-apple-darwin/uv'
}

const { version, platforms } = JSON.parse(readFileSync(new URL('./uv.json', import.meta.url), 'utf8'))
const platform = `${process.platform}-${process.arch}`
/** This platform's pin; none where `uv.json` has none. */
const pin = platforms[platform]
const member = MEMBERS[platform]
const bin = fileURLToPath(new URL('../host/build/bin/', import.meta.url))
const uv = join(bin, 'uv')

const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The SHA-256 of the uv there; null when there is none that can be read. */
function there() {
  try {
    return hashOf(readFileSync(uv))
  } catch {
    return null
  }
}

async function download() {
  const answer = await fetch(pin.url, { signal: AbortSignal.timeout(DOWNLOAD_MS) })
  if (!answer.ok) throw new Error(`${pin.url} answered ${answer.status}`)
  const parts = []
  let bytes = 0
  for await (const part of answer.body) {
    bytes += part.length
    if (bytes > MOST_BYTES) throw new Error(`${pin.url} is past ${MOST_BYTES} bytes`)
    parts.push(part)
  }
  const whole = Buffer.concat(parts)
  const sha256 = hashOf(whole)
  if (sha256 !== pin.sha256) throw new Error(`${pin.url} has the SHA-256 ${sha256}, and uv.json pins ${pin.sha256}. Nothing was kept.`)
  return whole
}

async function main() {
  if (pin === undefined) {
    // A uv left there is no program of this platform's pin, so the packaging must not take it.
    rmSync(uv, { force: true })
    throw new Error(`uv.json pins no uv for ${platform}, only for ${Object.keys(platforms).join(' and ')}. Nothing was kept.`)
  }
  if (there() === pin.binarySha256) {
    console.log(`uv ${version} is at ${uv} already: nothing was downloaded`)
    return
  }
  // Another program there goes first: whatever fails after this, none is left for the packaging to take.
  rmSync(uv, { force: true })
  console.log(`downloading ${pin.url}`)
  const archive = await download()
  const work = mkdtempSync(join(tmpdir(), 'fetch-uv-'))
  try {
    const file = join(work, 'uv.tar.gz')
    writeFileSync(file, archive)
    const program = execFileSync('tar', ['-xzOf', file, member], { maxBuffer: MOST_BYTES * 2 })
    const got = hashOf(program)
    if (got !== pin.binarySha256) throw new Error(`the archive's ${member} has the SHA-256 ${got}, and uv.json pins ${pin.binarySha256} as its binarySha256. Nothing was kept.`)
    mkdirSync(bin, { recursive: true })
    // Renamed into its place: the one there is whole or not there.
    writeFileSync(`${uv}.new`, program)
    chmodSync(`${uv}.new`, 0o755)
    renameSync(`${uv}.new`, uv)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  console.log(`uv ${version} is at ${uv}`)
}

main().catch((e) => {
  console.error(`fetch-uv: ${e.message}`)
  process.exit(1)
})
