/**
 * An entry of the brief or a mark as its file holds it, read: one written before SDK 1.0 has under `at` the time that
 * is `madeAt`. `madeAt` is read where there is one. What comes back has no `at`, in the old key's place, so the next
 * write has `madeAt` alone.
 */
export function withMadeAt(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || !Object.hasOwn(raw, 'at')) return raw
  const both = Object.hasOwn(raw, 'madeAt')
  return Object.fromEntries(Object.entries(raw).flatMap(([key, value]) => (key !== 'at' ? [[key, value]] : both ? [] : [['madeAt', value]])))
}
