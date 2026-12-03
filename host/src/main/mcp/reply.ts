// How a tool answers: its text capped, an error said as an error.

/** The most characters of any tool's text. */
export const TOOL_TEXT_LIMIT = 8000

/** A text no longer than `limit`, cut at a line, saying how much was left out. */
export function capText(text: string, limit: number = TOOL_TEXT_LIMIT): string {
  if (text.length <= limit) return text
  const room = limit - 40
  const cut = text.lastIndexOf('\n', room)
  const kept = text.slice(0, cut > room / 2 ? cut : room)
  return `${kept}\n(cut: ${text.length - kept.length} more characters)`
}

export interface Reply {
  [key: string]: unknown
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>
  isError?: boolean
}

export const text = (said: string): Reply => ({ content: [{ type: 'text', text: capText(said) }] })
export const refused = (said: string): Reply => ({ ...text(said), isError: true })
