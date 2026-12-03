// The picture of an item on its tag: the one MOLDA keeps with the project, and its toolkit's logo while there is none.
// A picture is asked for only once main has told of it: one asked for that is not there is an error in the window's log.

import { useState } from 'react'
import { APP } from '../../../shared/app'
import type { ToolkitFace } from '../../../shared/toolkits'
import { ToolkitLogo } from '../ToolkitLogo'

export function ItemPicture({ projectId, item, version, owner }: { projectId: string; item: string; /** Of the one main has told of; another is another picture, which is asked for anew. */ version?: string; owner: ToolkitFace }) {
  /** The address of the one that did not come. */
  const [missing, setMissing] = useState<string | null>(null)
  const address = version === undefined ? null : `${APP.name}-project://${projectId}/pictures/${encodeURIComponent(item)}.png?v=${encodeURIComponent(version)}`
  return (
    <div className="map-pic">
      {address === null || missing === address ? <ToolkitLogo {...owner} size={32} named /> : <img alt="" src={address} draggable={false} onError={() => setMissing(address)} />}
    </div>
  )
}
