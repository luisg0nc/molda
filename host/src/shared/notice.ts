/** Something main has to tell the person. The window shows it, once for each `id`, until they dismiss it. */
export interface Notice {
  id: string
  /** A sentence for the person. */
  text: string
  /** What they can do about it themselves, folded under its label until they ask. */
  how?: NoticeHow
}

export interface NoticeHow {
  label: string
  intro: string
  /** In the order they are offered. `commands` are the person's to run, as they stand, and may be empty. */
  steps: Array<{ words: string; commands: string }>
}

/** All of it as plain text, a line to each thing said: for a log and for a dialog. */
export const howText = ({ label, intro, steps }: NoticeHow): string =>
  [label, intro, ...steps.flatMap(({ words, commands }) => [words, commands])].filter(Boolean).join('\n')
