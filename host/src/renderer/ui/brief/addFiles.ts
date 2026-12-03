import type { EntryScope } from '@molda/sdk'

/**
 * Files the person dropped or chose, added to a scope as references, once their yes is had where one is asked
 * (`confirmReferences`). Answers what main makes of them, or why it was not asked.
 */
export function addFiles(projectId: string, scope: EntryScope, files: File[]): unknown {
  // A file that is nowhere on this computer has no path; main says which of the rest it refuses, and why.
  const paths = files.map((file) => window.molda.files.pathOf(file)).filter((path) => path !== '')
  return paths.length ? window.molda.brief.addReferences(projectId, scope, paths) : { ok: false, refusal: 'What was given is no file on this computer.' }
}
