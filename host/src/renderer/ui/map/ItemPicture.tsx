// The picture of an item on its tag: the card picture its newest good build answered, else the one MOLDA keeps with the
// project, and its toolkit's logo while there is none. A picture is asked for only once main has told of it: one asked
// for that is not there is an error in the window's log.

import { useState } from 'react'
import { APP } from '../../../shared/app'
import type { ToolkitFace } from '../../../shared/toolkits'
import { ToolkitLogo } from '../ToolkitLogo'

export function ItemPicture({ projectId, item, version, card, owner }: { projectId: string; item: string; /** Of the one main has told of; another is another picture, which is asked for anew. */ version?: string; /** The card picture of the newest good build, by its path under the project's `.molda/`. */ card?: string; owner: ToolkitFace }) {
  /** The addresses of those that did not come. */
  const [missing, setMissing] = useState<string[]>([])
  const base = `${APP.name}-project://${projectId}/`
  const addresses = [
    ...(card === undefined ? [] : [base + card.split('/').map(encodeURIComponent).join('/')]),
    ...(version === undefined ? [] : [`${base}pictures/${encodeURIComponent(item)}.png?v=${encodeURIComponent(version)}`])
  ]
  const address = addresses.find((one) => !missing.includes(one))
  return (
    <div className="map-pic">
      {address === undefined ? <ToolkitLogo {...owner} size={32} named /> : <img key={address} alt="" src={address} draggable={false} onError={() => setMissing((was) => [...was, address])} />}
    </div>
  )
}
