// What passes between a toolkit's UI and its main side: bodies and answers, which are JSON of at most 4 MB. One rule,
// so that the window refuses a body before it is sent in the words main would use.

export const MAX_BODY_BYTES = 4 * 1024 * 1024

/** The body as JSON carries it, which is what the other side is handed; or why it is not passed on. */
export function jsonBody(body: unknown): { ok: true; body: unknown } | { ok: false; problem: string } {
  // No body is a body: `call(op)`.
  if (body === undefined) return { ok: true, body }
  let text: string | undefined
  try {
    text = JSON.stringify(body)
  } catch {
    // A circle, a BigInt, or a `toJSON` that throws.
  }
  if (text === undefined) return { ok: false, problem: 'the body is not JSON' }
  // No character is under one byte, so a text that long needs no counting.
  if (text.length > MAX_BODY_BYTES || new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { ok: false, problem: `the body is over ${MAX_BODY_BYTES / 1024 / 1024} MB` }
  }
  return { ok: true, body: JSON.parse(text) as unknown }
}
