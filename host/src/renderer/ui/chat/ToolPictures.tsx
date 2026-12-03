// The pictures of a tool's card: each small under its result, and large over the window on a press. A card names one
// by its hash (`shared/chatPicture.ts`), and the window reads it from the project's `.molda/` and from nowhere else.

import { useEffect, useRef, useState } from 'react'
import { APP } from '../../../shared/app'
import { type ChatImage, isAppTool, toolLabel } from '../../../shared/chat'
import { pictureFile } from '../../../shared/chatPicture'
import { pressed } from '../../../shared/keys'
import { useChatPlace } from './place'

/** A tool as its picture is called by: one of MOLDA's by its own name, another server's as `server · tool`. */
const toolName = (name: string): string => (isAppTool(name) ? toolLabel(name, undefined).split(' · ')[1]! : name.startsWith('mcp__') ? name.slice(5).replace('__', ' · ') : name)

export const pictureName = (tool: string, width?: number, height?: number): string => `${toolName(tool)} picture${width && height ? `, ${width} by ${height}` : ''}`

/** A picture the person sent, as it is called. */
export const sentName = (width?: number, height?: number): string => `Picture you sent${width && height ? `, ${width} by ${height}` : ''}`

/** The picture over the whole window, until Escape, its Close or a press beside it. */
function Large({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  // Closed by the dialog itself, so that the focus goes back to what opened it.
  const close = (): void => dialog.current?.close()
  return (
    <dialog
      ref={dialog}
      className="chat-picture-large"
      aria-label={name}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && close()}
      onKeyDown={(e) => {
        if (!pressed(e, 'sheet.close')) return
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
    >
      <button type="button" className="molda-button chat-picture-close" autoFocus onClick={close}>
        Close
      </button>
      <img src={src} alt={name} />
    </dialog>
  )
}

function Kept({ src, tool, width, height }: { src: string; tool: string | null; width?: number; height?: number }) {
  const [gone, setGone] = useState(false)
  const [large, setLarge] = useState(false)
  // What the file says of its size, for a record that says none.
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null)
  const name = tool === null ? sentName(width ?? natural?.width, height ?? natural?.height) : pictureName(tool, width ?? natural?.width, height ?? natural?.height)
  if (gone) return <p className="chat-picture-note">This picture is no longer kept: a chat drops its oldest pictures to make room.</p>
  return (
    <>
      <button type="button" className="chat-picture" title="Show it large" onClick={() => setLarge(true)}>
        <img
          src={src}
          alt={name}
          width={width}
          height={height}
          onError={() => setGone(true)}
          onLoad={(e) => (width ? undefined : setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight }))}
        />
      </button>
      {large && <Large src={src} name={name} onClose={() => setLarge(false)} />}
    </>
  )
}

export function ToolPictures({ name, images }: { name: string; images: ChatImage[] }) {
  const { project } = useChatPlace()
  return images.map((image) => {
    if (image.keeping) return null
    const file = pictureFile(image)
    return file !== null && project !== undefined ? (
      <Kept key={image.id} src={`${APP.name}-project://${project}/${file}`} tool={name} width={image.width} height={image.height} />
    ) : (
      <p key={image.id} className="chat-picture-note">
        A picture, not kept here
      </p>
    )
  })
}

/** The pictures of a prompt the person sent: read from the project's store by their hash, or said to be no longer kept. */
export function SentPictures({ images }: { images: ChatImage[] }) {
  const { project } = useChatPlace()
  return (
    <div className="chat-sent-pictures">
      {images.map((image) => {
        const file = pictureFile(image)
        return file !== null && project !== undefined ? <Kept key={image.id} src={`${APP.name}-project://${project}/${file}`} tool={null} width={image.width} height={image.height} /> : null
      })}
    </div>
  )
}
