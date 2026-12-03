// What main says the toolkits offer of the open project's folder, while it waits for the person.

import { useEffect, useState } from 'react'
import type { OfferShown } from '../../shared/bridge/folders'

export function useFolderOffers(projectId: string): OfferShown[] | null {
  const [offers, setOffers] = useState<OfferShown[] | null>(null)
  useEffect(() => {
    let told = false
    let gone = false
    const off = window.molda.folders.onOffers((message) => {
      if (message.projectId !== projectId) return
      told = true
      setOffers(message.offers)
    })
    // What was told while this was on its way is newer.
    void window.molda.folders.offers(projectId).then(
      (now) => {
        if (!gone && !told) setOffers(now)
      },
      (e: unknown) => console.error(e)
    )
    return () => {
      gone = true
      off()
      setOffers(null)
    }
  }, [projectId])
  return offers
}
