// What the window may ask about folders a toolkit knows: its part of `Bridge`.

/** What one toolkit offers for the open project's folder, as the window draws it. */
export interface OfferShown {
  /** The toolkit's id, and what it is called. */
  toolkit: string
  name: string
  says: string
  items: Array<{ id: string; kind: string; kindName: string }>
  /** The folders it saw and does not take, each with why. */
  skipped: Array<{ folder: string; why: string }>
}

export interface FoldersBridge {
  folders: {
    /** What is offered and waits for the person; null for nothing. */
    offers(projectId: string): Promise<OfferShown[] | null>
    /** The person's yes: takes the offers of these toolkits. */
    take(projectId: string, toolkits: string[]): Promise<void>
    /** "Open it empty". */
    leave(projectId: string): Promise<void>
    onOffers(cb: (message: { projectId: string; offers: OfferShown[] | null }) => void): () => void
  }
}
