// The files a new project is to have as its first references: dropped here or chosen, listed, and each taken out again.
// One large enough to be warned of is asked about as it is added, since a reference goes wherever the project goes.

import { useRef, useState } from 'react'
import { Button } from '../kit/Button'
import { confirmReferences } from '../brief/confirmReferences'

export interface DropZoneProps {
  files: File[]
  onFiles: (files: File[]) => void
}

/** What a choice of files offers. Main says which are references, whatever way they came. */
const ACCEPT = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.step,.stp'

const same = (a: File, b: File): boolean => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified

export function DropZone({ files, onFiles }: DropZoneProps) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const add = (chosen: File[]): void => {
    const fresh = chosen.filter((file) => !files.some((one) => same(one, file)))
    if (fresh.length && confirmReferences(fresh)) onFiles([...files, ...fresh])
  }
  return (
    <div
      className="drop-zone"
      data-over={over ? '' : undefined}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        add([...e.dataTransfer.files])
      }}
    >
      <span className="drop-kinds" aria-hidden="true">
        <span>JPG</span>
        <span>PDF</span>
        <span>STEP</span>
      </span>
      <div className="drop-words">
        <b>Drop photos, PDFs or STEP files</b>
        <small>They go into the project&#x27;s brief as references.</small>
      </div>
      <Button className="drop-choose" onClick={() => input.current?.click()}>
        Choose files
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          add([...(e.target.files ?? [])])
          // The same file may be chosen again once it was taken out.
          e.target.value = ''
        }}
      />
      {files.length > 0 && (
        <ul className="drop-files">
          {files.map((file) => (
            <li key={`${file.name} ${file.size} ${file.lastModified}`}>
              <span className="selectable">{file.name}</span>
              <Button variant="quiet" aria-label={`Take ${file.name} out`} onClick={() => onFiles(files.filter((one) => one !== file))}>
                Take out
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
