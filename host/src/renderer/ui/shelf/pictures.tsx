// The picture of an entry in a row: what its toolkit made, else its toolkit's logo on a dashed edge. It is asked for only
// while its place is on screen. The chosen entry's own picture is the leaf's (`Leaf.tsx`).

import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import type { LibraryRow, LibrarySection } from '../../../shared/library'
import type { ShelfRow } from '../../../shared/shelf'
import type { ToolkitFace } from '../../../shared/toolkits'
import { useLibraryPreview } from '../../state/libraryPreview'
import type { Picture } from '../../state/previews'
import { useShelfPreview } from '../../state/shelfPreview'
import { ToolkitLogo } from '../ToolkitLogo'

/** A toolkit as an entry's picture is drawn by it. */
export type Face = ToolkitFace & { id: string }

/** How far outside the window a row is still asked for, so that a step of the keys finds it drawn. */
const NEAR = '120px'

function useOnScreen(place: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const drawn = place.current
    if (!drawn) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const watching = new IntersectionObserver((entries) => setSeen(entries.at(-1)!.isIntersecting), { rootMargin: NEAR })
    watching.observe(drawn)
    return () => watching.disconnect()
  }, [])
  return seen
}

interface PlaceProps {
  place: RefObject<HTMLSpanElement | null>
  picture: Picture
  entry: string
  toolkit: { name: string; face: Face | undefined }
}

/** The place of a picture. An `<img>` and never inline, as a logo is: what is in a picture does nothing. */
function PictureView({ place, picture, entry, toolkit }: PlaceProps): ReactNode {
  return (
    <span ref={place} className="shelf-thumb" {...(typeof picture === 'string' ? {} : { 'data-none': '' })}>
      {typeof picture === 'string' ? (
        <img className="shelf-preview-img" src={picture} alt="" data-preview={entry} />
      ) : (
        // The toolkit's name is in what is said of the entry.
        <ToolkitLogo name={toolkit.name} icon={toolkit.face?.icon} size={24} />
      )}
    </span>
  )
}

export function ShelfPicture({ entry, face }: { entry: ShelfRow; face: Face | undefined }) {
  const place = useRef<HTMLSpanElement>(null)
  const picture = useShelfPreview(entry.id, entry.version, entry.toolkit, useOnScreen(place))
  return <PictureView place={place} picture={picture} entry={entry.id} toolkit={{ name: entry.toolkitName, face }} />
}

export function LibraryPicture({ section, entry, face }: { section: LibrarySection; entry: LibraryRow; face: Face | undefined }) {
  const place = useRef<HTMLSpanElement>(null)
  const picture = useLibraryPreview(section.toolkit, section.id, entry.id, useOnScreen(place))
  return <PictureView place={place} picture={picture} entry={entry.id} toolkit={{ name: section.toolkitName, face }} />
}
