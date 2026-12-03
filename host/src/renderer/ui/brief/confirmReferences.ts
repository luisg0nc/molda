import { referenceWarning } from '../../../shared/brief'

/**
 * The window's own yes before files that were dropped or chosen are added as references. It is asked only when one is
 * large enough to be warned of, since a reference goes wherever the project goes; below that the answer is yes.
 */
export function confirmReferences(files: File[]): boolean {
  const warning = referenceWarning(files)
  return warning === null || window.confirm(`${warning}\n\n${files.length === 1 ? 'Add it?' : `Add the ${files.length} files?`}`)
}
