// The picture of an entry, small in a row and large where the entry is chosen: what its toolkit made, else its toolkit's
// logo. It is asked for only while its place is on screen.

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
  name: string
  toolkit: { name: string; face: Face | undefined }
  large: boolean
}

/** The place of a picture. An `<img>` and never inline, as a logo is: what is in a picture does nothing. */
function PictureView({ place, picture, entry, name, toolkit, large }: PlaceProps): ReactNode {
  return (
    <>
      <span ref={place} className={large ? 'shelf-thumb shelf-thumb-large' : 'shelf-thumb'}>
        {typeof picture === 'string' ? (
          <img className="shelf-preview-img" src={picture} alt={large ? `${name}, as a picture` : ''} data-preview={entry} />
        ) : (
          // The toolkit's name is in what is said of the entry.
          <ToolkitLogo name={toolkit.name} icon={toolkit.face?.icon} size={large ? 32 : 24} />
        )}
      </span>
      {large && picture === null && <p className="shelf-nopicture">No picture was made of this one.</p>}
    </>
  )
}

export function ShelfPicture({ entry, face, large = false }: { entry: ShelfRow; face: Face | undefined; large?: boolean }) {
  const place = useRef<HTMLSpanElement>(null)
  const picture = useShelfPreview(entry.id, entry.version, entry.toolkit, useOnScreen(place))
  return <PictureView place={place} picture={picture} entry={entry.id} name={entry.name} toolkit={{ name: entry.toolkitName, face }} large={large} />
}

export function LibraryPicture({ section, entry, face, large = false }: { section: LibrarySection; entry: LibraryRow; face: Face | undefined; large?: boolean }) {
  const place = useRef<HTMLSpanElement>(null)
  const picture = useLibraryPreview(section.toolkit, section.id, entry.id, useOnScreen(place))
  return <PictureView place={place} picture={picture} entry={entry.id} name={entry.name} toolkit={{ name: section.toolkitName, face }} large={large} />
}
