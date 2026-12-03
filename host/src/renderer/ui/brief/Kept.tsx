import { type KeptApart, keptWords } from '../../../shared/brief'

/** The entries of the brief's file that are kept as they are and not shown, and why. Nothing when it holds none. */
export function Kept({ kept }: { kept: KeptApart }) {
  return keptWords(kept).map((words) => (
    <p key={words} className="brief-kept">
      {words}
    </p>
  ))
}
