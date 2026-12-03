// What the window may ask about the shelf: its part of `Bridge`. Each change it asks for is the person's own click.

import type { PreviewShown } from '../preview'
import type { ShelfListing, ShelfUseResult, ShelfUses } from '../shelf'

export interface ShelfBridge {
  shelf: {
    /** Every entry; with the open project's id, which of its items each can be put into and what they hold of it. */
    list(projectId: string | null): Promise<ShelfListing>
    /** Where each entry is used in the projects MOLDA knows, read from their folders with nothing opened or written. */
    uses(): Promise<ShelfUses>
    /**
     * "Put into <item>" and "Update <item>": copies the entry into the item. A copy with changes of its own is not
     * written over: the answer says so, and the window asks the person, then asks again with `replace`, the version the
     * question showed. A shelf that has another by then refuses, and nothing is written.
     */
    use(projectId: string, entry: string, item: string, replace?: number): Promise<ShelfUseResult>
    /** "Remove from the shelf", after the window's yes. Copies in projects stay. */
    remove(entry: string): Promise<void>
    /** "Change folder": asks for a folder in the system's dialog. False when none is chosen. Nothing is copied. */
    changeFolder(): Promise<boolean>
    /**
     * The picture of an entry its toolkit made, for the room and the overlay, which ask only for the entries they show;
     * null for none, and the entry then shows its toolkit's logo. It can take a while: the toolkit's turn comes after
     * its builds. Nothing is shown for a failure, and the person is told nothing.
     */
    preview(entry: string): Promise<PreviewShown | null>
    /** The entry is no longer on screen: a picture not yet made for it is not. */
    previewLeave(entry: string): Promise<void>
    /**
     * A toolkit's pictures that were not made are worth asking for again: its readiness changed, or its environment was
     * synced. It is of the shelf's entries and of its libraries' alike.
     */
    onPreviewsAgain(cb: (toolkit: string) => void): () => void
    onChange(cb: () => void): () => void
  }
}
