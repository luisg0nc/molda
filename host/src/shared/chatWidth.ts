// How wide the chat column of a project is. The person's width is this computer's (config.json), and is held to what the
// window has room for each time it is drawn, so a narrow window changes what is shown and not what is kept. In pixels.

/** A window this narrow or narrower is narrow: the chat is narrower by default, and so are an item's columns (`styles/item.css`). */
export const NARROW_AT = 1340

/** The chat's width until the person chooses one. */
export const defaultChatWidth = (windowWidth: number): number => (windowWidth <= NARROW_AT ? 330 : 372)

/** Under this the chat's head and the box a prompt is written in have no room. */
export const CHAT_LEAST = 300
export const CHAT_MOST = 720
/** What the chat leaves the open page, whatever is asked: an item's panels, its rail and a view beside them. */
export const WORKSPACE_LEAST = 640

export const greatestChatWidth = (windowWidth: number): number => Math.max(CHAT_LEAST, Math.min(CHAT_MOST, windowWidth - WORKSPACE_LEAST))

/** What is drawn in a window this wide: the person's width, or the default (null), within the least and the greatest. */
export function chatWidthShown(chosen: number | null, windowWidth: number): number {
  if (chosen === null) return defaultChatWidth(windowWidth)
  return Math.min(greatestChatWidth(windowWidth), Math.max(CHAT_LEAST, Math.round(chosen)))
}

/** The room the open page has beside the chat. */
export const workspaceRoom = (chosen: number | null, windowWidth: number): number => windowWidth - chatWidthShown(chosen, windowWidth)

/** A width as it may be kept. */
export const isChatWidth = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= CHAT_LEAST && (value as number) <= CHAT_MOST
