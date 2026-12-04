// What a test has to know of the disk its temporary folder is on. For tests only.

import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Why a case that needs two files whose names differ only in capitals is skipped where the disk makes one of them. */
export const ONE_FILE_HERE = 'this disk takes two names that differ only in capitals for one file, so the two cannot both be made'

/** Whether the disk that holds `dir` takes `a` and `A` for two files, found by writing one there and looking for the other. */
export function tellsCapitalsApart(dir: string): boolean {
  const probe = join(dir, 'a.case-probe')
  writeFileSync(probe, '')
  try {
    return !existsSync(join(dir, 'A.CASE-PROBE'))
  } finally {
    rmSync(probe)
  }
}
