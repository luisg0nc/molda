// The first step of CI's Package job. With an exactly empty toolkits.lock.json there is nothing to package: it says so,
// in the log and in the job's summary, and tells the job's other steps to stand aside (`empty=true`). Under any other
// lock, one that cannot be read too, the job goes on and fails where it fails.

import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { lockIsEmpty, summarise } from './lock-words.mjs'

const empty = lockIsEmpty(fileURLToPath(new URL('..', import.meta.url)))
if (empty) summarise("no package: the lock is empty. toolkits.lock.json names no toolkit, so no AppImage or tar.gz was made and the package's tests were not run.")
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `empty=${empty}\n`)
