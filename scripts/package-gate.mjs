// The look at the lock of CI's Package job and of the Mac's workflow, before they package. With an exactly empty
// toolkits.lock.json there is nothing to package: it says so, in the log and in the job's summary, and tells the steps
// of the package to stand aside (`empty=true`). Under any other lock, one that cannot be read too, the job goes on and
// fails where it fails.

import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { lockIsEmpty, summarise } from './lock-words.mjs'

const empty = lockIsEmpty(fileURLToPath(new URL('..', import.meta.url)))
const files = process.platform === 'darwin' ? 'dmg or zip' : 'AppImage or tar.gz'
if (empty) summarise(`no package: the lock is empty. toolkits.lock.json names no toolkit, so no ${files} was made and the package's tests were not run.`)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `empty=${empty}\n`)
