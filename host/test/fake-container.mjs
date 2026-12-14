#!/usr/bin/env node
// A stand-in for a container runtime's CLI (`docker` or `podman`), for the tests: no test starts a real container.
// MOLDA runs it when `MOLDA_CONTAINER_CMD` names it, which it hears only under `MOLDA_TEST=1`.
//
// It keeps a book, a JSON file that `MOLDA_FAKE_CONTAINER_BOOK` names:
//   { registry: { <ref>: Image }, images: { <ref>: Image }, containers: { <name>: Container }, calls: string[][] }
// where an Image is `{ labels?, platform?, size? }`. A test puts in `registry` what a pull may fetch and in `images`
// what is present already. Every call is written to `calls`.
//
// `run` checks the flags it is given as MOLDA must give them, and fails loudly on one that is wrong: a name and a run's
// label, the person's user or `--userns=keep-id`, `--rm`, `-i`, `--pull never`, and each `-v` a real path mounted at
// itself. Then it starts the command on this computer, in a process group of its own, with the `-e` variables and
// `PATH`; `/opt/venv/bin/python` is the `python3` on `PATH`. As a real runtime does, a SIGKILL of this client leaves
// the container in the book and its command running, and only `kill` or `rm -f` of its name ends it. A SIGTERM or a
// SIGINT is passed on to the command.
//
// A mount is at its own path, but for one whose source is under the folder `MOLDA_FAKE_CONTAINER_COPIES` names, which is
// a copy of what is mounted. A source under `MOLDA_FAKE_CONTAINER_UNREACHABLE` is a folder a daemon running as root
// cannot enter (an AppImage's mount), and the run fails as Docker's does.
//
// A run that the runtime refuses is said as Docker says it: the error, an empty line and then a hint to run `--help`.
//
// `MOLDA_FAKE_CONTAINER_AS=podman` answers as Podman; `MOLDA_FAKE_CONTAINER_DOWN=1` has `info` say the daemon does not
// answer; `MOLDA_FAKE_CONTAINER_PULL_MS` is the time between a pull's lines (100 ms when not said).
// `MOLDA_FAKE_CONTAINER_INSPECT_FAILS` is what `image inspect` says as it fails, whatever the book holds, and
// `MOLDA_FAKE_CONTAINER_INSPECT_MS` how long it takes before it answers.

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { constants } from 'node:os'
import { isAbsolute } from 'node:path'

const BOOK = process.env.MOLDA_FAKE_CONTAINER_BOOK
const AS = process.env.MOLDA_FAKE_CONTAINER_AS === 'podman' ? 'podman' : 'docker'
const PULL_MS = Number(process.env.MOLDA_FAKE_CONTAINER_PULL_MS ?? 100)
const COPIES = process.env.MOLDA_FAKE_CONTAINER_COPIES
const UNREACHABLE = process.env.MOLDA_FAKE_CONTAINER_UNREACHABLE
const INSPECT_FAILS = process.env.MOLDA_FAKE_CONTAINER_INSPECT_FAILS
const INSPECT_MS = Number(process.env.MOLDA_FAKE_CONTAINER_INSPECT_MS ?? 0)
const RUN_LABEL = 'me.luisg.molda.run'
const within = (folder, path) => path === folder || path.startsWith(`${folder}/`)
const NAME = /^molda-[a-z][a-z0-9-]*-[0-9a-f]{8}$/

const fail = (words, code = 1) => {
  process.stderr.write(`Error: ${words}\n`)
  process.exit(code)
}

if (!BOOK) fail('MOLDA_FAKE_CONTAINER_BOOK names no book', 125)

/** A run the daemon refused, as Docker and Podman say it. */
const refused = (words) => {
  process.stderr.write(AS === 'podman' ? `Error: ${words}\n` : `docker: Error response from daemon: ${words}\n\nRun 'docker run --help' for more information\n`)
  process.exit(125)
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Changes the book under a lock, so that two calls at once lose nothing; answers what `change` answers. */
function withBook(change) {
  const lock = `${BOOK}.lock`
  for (let tries = 0; ; tries++) {
    try {
      mkdirSync(lock)
      break
    } catch {
      // One that has held it for 5 s has gone without letting go.
      if (tries > 500) break
      pause(10)
    }
  }
  try {
    const book = existsSync(BOOK) ? JSON.parse(readFileSync(BOOK, 'utf8')) : {}
    book.registry ??= {}
    book.images ??= {}
    book.containers ??= {}
    book.calls ??= []
    const answer = change(book)
    writeFileSync(`${BOOK}.new`, JSON.stringify(book, null, 2))
    renameSync(`${BOOK}.new`, BOOK)
    return answer
  } finally {
    try {
      rmdirSync(lock)
    } catch {}
  }
}

const args = process.argv.slice(2)
withBook((book) => void book.calls.push(args))

/** Ends a container's command, its group with it, and takes it out of the book; false for one not there. */
function end(name) {
  return withBook((book) => {
    const container = book.containers[name]
    if (!container) return false
    try {
      process.kill(-container.pid, 'SIGKILL')
    } catch {}
    delete book.containers[name]
    return true
  })
}

const [verb, ...rest] = args

if (verb === '--version') {
  process.stdout.write(AS === 'podman' ? 'podman version 5.2.0\n' : 'Docker version 27.3.1, build ce12230\n')
} else if (verb === 'info') {
  if (process.env.MOLDA_FAKE_CONTAINER_DOWN === '1') {
    // Docker's `info --format` ends what it says with a line of its own that gives no reason.
    fail(AS === 'podman' ? 'cannot connect to Podman socket' : 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\nerrors pretty printing info')
  }
  const format = rest[rest.indexOf('--format') + 1] ?? ''
  process.stdout.write(format.includes('Rootless') ? 'true\n' : AS === 'podman' ? '5.2.0\n' : '27.3.1\n')
} else if (verb === 'image' && rest[0] === 'inspect') {
  const ref = rest[1]
  if (INSPECT_MS > 0) pause(INSPECT_MS)
  if (INSPECT_FAILS !== undefined) fail(INSPECT_FAILS)
  const image = withBook((book) => book.images[ref])
  if (!image) fail(AS === 'podman' ? `${ref}: image not known` : `No such image: ${ref}`)
  const [os, architecture] = (image.platform ?? 'linux/amd64').split('/')
  process.stdout.write(`${JSON.stringify([{ Id: 'sha256:fake', Os: os, Architecture: architecture, Size: image.size ?? 1000, Config: { Labels: image.labels ?? null } }])}\n`)
} else if (verb === 'pull') {
  const ref = rest[0]
  const offered = withBook((book) => book.registry[ref])
  if (!offered) fail(`${ref}: manifest unknown`)
  for (const line of [`${ref}: Pulling from registry`, 'layer one: Downloading', 'layer one: Pull complete', 'Digest: ok']) {
    process.stdout.write(`${line}\n`)
    pause(PULL_MS)
  }
  withBook((book) => void (book.images[ref] = offered))
  process.stdout.write(`Status: Downloaded newer image for ${ref}\n`)
} else if (verb === 'kill') {
  if (!end(rest[0])) fail(`No such container: ${rest[0]}`)
  process.stdout.write(`${rest[0]}\n`)
} else if (verb === 'rm') {
  for (const name of rest.filter((one) => !one.startsWith('-'))) if (end(name)) process.stdout.write(`${name}\n`)
} else if (verb === 'ps') {
  const filters = rest.flatMap((one, i) => (rest[i - 1] === '--filter' ? [one] : []))
  const names = withBook((book) =>
    Object.entries(book.containers)
      .filter(([, c]) =>
        filters.every((filter) => {
          const [, key, value] = /^label=([^=]+)(?:=(.*))?$/.exec(filter) ?? []
          if (key === undefined) fail(`the stand-in knows no filter ${filter}`, 125)
          return key in c.labels && (value === undefined || c.labels[key] === value)
        })
      )
      .map(([name]) => name)
  )
  for (const name of names) process.stdout.write(`${name}\n`)
} else if (verb === 'run') {
  run(rest)
} else {
  fail(`the stand-in knows no ${verb}`, 125)
}

/** Reads `run`'s flags, checks them, starts the command and stays until it ends. */
function run(given) {
  const flags = { rm: false, interactive: false, init: false, labels: {}, mounts: [], env: {}, envNames: [], securityOpt: [] }
  let at = 0
  const value = (flag) => {
    const [name, inline] = flag.split(/=(.*)/s)
    if (inline !== undefined) return inline
    at += 1
    if (at >= given.length) fail(`${name} needs a value`, 125)
    return given[at]
  }
  for (; at < given.length && given[at].startsWith('-'); at++) {
    const flag = given[at]
    const name = flag.split('=')[0]
    if (flag === '--rm') flags.rm = true
    else if (flag === '-i' || flag === '--interactive') flags.interactive = true
    else if (flag === '--init') flags.init = true
    else if (name === '--name') flags.name = value(flag)
    else if (name === '--label') {
      const [key, v = ''] = value(flag).split(/=(.*)/s)
      flags.labels[key] = v
    } else if (name === '--user' || flag === '-u') flags.user = value(flag)
    else if (name === '--userns') flags.userns = value(flag)
    else if (name === '--network') flags.network = value(flag)
    else if (name === '--shm-size') flags.shm = value(flag)
    else if (name === '--pull') flags.pull = value(flag)
    else if (name === '--workdir' || flag === '-w') flags.workdir = value(flag)
    else if (name === '--security-opt') flags.securityOpt.push(value(flag))
    else if (name === '--volume' || flag === '-v') {
      const [source, target, mode = 'rw', ...more] = value(flag).split(':')
      if (more.length > 0 || !['ro', 'rw'].includes(mode)) fail(`a mount the stand-in cannot read: ${source}`, 125)
      flags.mounts.push({ source, target, mode })
    } else if (name === '--env' || flag === '-e') {
      const [key, v] = value(flag).split(/=(.*)/s)
      if (v === undefined) {
        flags.envNames.push(key)
        if (process.env[key] !== undefined) flags.env[key] = process.env[key]
      } else flags.env[key] = v
    } else fail(`the stand-in knows no flag ${flag}`, 125)
  }
  const [ref, ...command] = given.slice(at)

  const wrong = []
  if (!flags.rm) wrong.push('no --rm')
  if (!flags.interactive) wrong.push('no -i')
  if (flags.pull !== 'never') wrong.push('no --pull never: a run would pull an image nobody said yes to')
  if (!flags.name || !NAME.test(flags.name)) wrong.push(`a name that is not molda-<id>-<8 hex>: ${flags.name}`)
  if (!flags.labels[RUN_LABEL]) wrong.push(`no ${RUN_LABEL} label`)
  if (AS === 'podman' && flags.userns !== 'keep-id' && !/^\d+:\d+$/.test(flags.user ?? '')) wrong.push('neither --userns=keep-id nor --user <uid>:<gid>')
  if (AS === 'docker' && !/^\d+:\d+$/.test(flags.user ?? '')) wrong.push('no --user <uid>:<gid>')
  if (AS === 'docker' && flags.userns !== undefined) wrong.push('--userns, which is for Podman')
  for (const { source, target } of flags.mounts) {
    if (UNREACHABLE && isAbsolute(source) && within(UNREACHABLE, source)) {
      refused(`error while creating mount source path '${source}': mkdir ${UNREACHABLE}: file exists`)
    }
    if (!isAbsolute(source) || !isAbsolute(target)) wrong.push(`a mount that is no whole path: ${source} at ${target}`)
    else if (source !== target && !(COPIES && within(COPIES, source))) wrong.push(`a mount at another path: ${source} at ${target}`)
    else if (!existsSync(source)) wrong.push(`a mount of what is not there: ${source}`)
  }
  if (flags.workdir !== undefined && !flags.mounts.some(({ target }) => flags.workdir === target || flags.workdir.startsWith(`${target}/`))) {
    wrong.push(`a workdir under no mount: ${flags.workdir}`)
  }
  if (!ref || command.length === 0) wrong.push('no image or no command')
  if (wrong.length > 0) fail(`the stand-in refuses this run: ${wrong.join('; ')}`, 125)
  const present = withBook((book) => book.images[ref])
  if (!present) refused(AS === 'podman' ? `${ref}: image not known` : `No such image: ${ref}`)

  const [program, ...rest] = command
  const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', ...flags.env }
  const cwd = flags.workdir !== undefined && statSync(flags.workdir, { throwIfNoEntry: false })?.isDirectory() ? flags.workdir : undefined
  const child = spawn(program === '/opt/venv/bin/python' ? 'python3' : program, rest, { stdio: 'inherit', detached: true, env, cwd })
  let started = false
  child.once('spawn', () => {
    started = true
    withBook((book) => {
      book.containers[flags.name] = {
        pid: child.pid,
        client: process.pid,
        ref,
        labels: flags.labels,
        user: flags.user ?? null,
        userns: flags.userns ?? null,
        network: flags.network ?? null,
        shm: flags.shm ?? null,
        init: flags.init,
        workdir: flags.workdir ?? null,
        mounts: flags.mounts,
        env: flags.env,
        envNames: flags.envNames,
        securityOpt: flags.securityOpt,
        command
      }
    })
  })
  const leave = (code) => {
    if (started) withBook((book) => void delete book.containers[flags.name])
    process.exit(code)
  }
  child.once('error', (e) => {
    process.stderr.write(`Error: could not run ${program}: ${e.message}\n`)
    leave(127)
  })
  child.once('exit', (code, signal) => leave(code ?? 128 + (constants.signals[signal] ?? 9)))
  for (const name of ['SIGTERM', 'SIGINT']) {
    process.on(name, () => {
      try {
        process.kill(-child.pid, name)
      } catch {}
    })
  }
}
