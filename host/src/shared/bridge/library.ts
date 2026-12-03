// What the window may ask about the libraries of the toolkits: its part of `Bridge`. A library is what a toolkit brings;
// nothing here writes anything, and nothing names a project.

import type { LibraryDescribed, LibrarySearched, LibrarySection } from '../library'
import type { PreviewShown } from '../preview'

export interface LibraryBridge {
  library: {
    /** The libraries of the loaded toolkits, each with why it cannot be used now, if it cannot. */
    sections(): Promise<LibrarySection[]>
    /**
     * The entries of a library that match the query (at most 50, and how many matched beyond them). A newer search
     * replaces the one before: that one answers `replaced`, which is to be ignored.
     */
    search(toolkit: string, library: string, query: string): Promise<LibrarySearched>
    /** What an entry is, and the sentence for the agent that "Use in <item>" puts in the chat's box; or why not, in words. */
    describe(toolkit: string, library: string, entry: string): Promise<LibraryDescribed>
    /** The picture of an entry its toolkit made, as an address an `<img>` shows; null for none, and the toolkit's logo then. */
    preview(toolkit: string, library: string, entry: string): Promise<PreviewShown | null>
    /** The entry is no longer on screen: a picture not yet made for it is not. */
    previewLeave(toolkit: string, library: string, entry: string): Promise<void>
    onChange(cb: () => void): () => void
  }
}
