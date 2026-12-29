import { useEffect, useMemo, useState } from 'react'
import { guestFor } from '../../components/scene/environment/live/guests'
import { hasJourney } from '../../components/scene/environment/live/episodes'
import type { Performance as CastPerformance } from '../../components/scene/environment/live/performance'
import type { SceneSpec } from '../../components/scene/environment/scenes/sceneSpec'
import { MuseumView } from '../../components/scene/environment/scenes/museumView'
import { deviceSpeech } from '../tts/actorSpeech'
import { createSceneGuide } from './sceneGuide'

interface Ensemble {
  readonly away: boolean
  readonly gathering: boolean
  readonly preview: boolean
  readonly people: readonly { name: string }[]
  readonly show: CastPerformance
  forgetDemonstrations?: () => void
}
/** The existing workbench guest can also visit the main gallery without a server or a saved story. */
export function useMuseumGuide(
  scene: SceneSpec | undefined,
  body: string,
  name: string,
  company: Ensemble | undefined,
  inRoom: boolean
) {
  const [invited, invite] = useState(false)
  const [arrived, arrivedAt] = useState(false)
  const guest = useMemo(
    () => (scene && hasJourney(scene) && scene.id.startsWith('museum-') ? guestFor(scene.id) : undefined),
    [scene]
  )
  // A guest who leaves and returns during the same visit still remembers what they saw.
  // Only a mounted guest receives a position, via RoomPartner's frame callback.
  const guestCast = useMemo<CastPerformance | undefined>(
    () =>
      guest
        ? {
            partner: guest.model,
            since: 0,
            reportPosition: () => arrivedAt(true)
          }
        : undefined,
    [guest]
  )
  const show = invited && !company && !inRoom ? guestCast : undefined
  useEffect(() => {
    if (!show) arrivedAt(false)
  }, [show])

  const paused = company?.away || company?.gathering
  const guide = useMemo(() => {
    if (!scene?.stage.things.length || inRoom || !name || paused || company?.preview) return
    const host = company?.people[0]?.name ?? name
    const partner = company?.people[1] ?? guest
    const cast = company?.show ?? guestCast
    const pronoun = !company
      ? scene.id === 'museum-1960s' || scene.id === 'museum-1990s'
        ? 'her'
        : 'him'
      : undefined
    return createSceneGuide(
      () => scene.id,
      () => ({
        actor: { id: scene.id + '/lead/' + host, body, name: host },
        // A name on a cast list does not establish presence. The renderer clears this mark on unmount.
        guests:
          partner && cast?.listeningTo
            ? [
                {
                  id: scene.id + '/guest/' + partner.name,
                  name: partner.name,
                  at: cast.listeningTo,
                  pronoun
                }
              ]
            : [],
        permits: () => !company?.away && !company?.preview && !company?.gathering
      }),
      () => {
        const view = MuseumView.get()
        return view.room === scene.id ? view.exhibit : undefined
      }
    )
  }, [body, name, scene, company, guest, guestCast, inRoom, paused])
  useEffect(() => {
    if (!company) return
    company.forgetDemonstrations = guide?.forget
    return () => {
      company.forgetDemonstrations = undefined
    }
  }, [guide, company])
  const onWitnessLine = (speaker: string, line: string, signal: AbortSignal) => {
    if (!guest || !show || guest.name !== speaker || signal.aborted) return
    const voice = deviceSpeech(guest, line, signal)
    if (!voice) return // Captions and transcript still carry the witness byline.
    show.since = performance.now()
    show.speaking = 1
    const end = () => {
      show.speaking = undefined
    }
    signal.addEventListener('abort', end, { once: true })
    const finish = () => {
      signal.removeEventListener('abort', end)
      if (!signal.aborted) end()
    }
    void voice.then(finish, finish)
  }
  return {
    show,
    guide,
    onWitnessLine,
    invitation:
      guest && guide && !company
        ? {
            name: guest.name,
            invited,
            arrived: arrived && !!show,
            toggle: () => {
              arrivedAt(false)
              invite((value) => !value)
            }
          }
        : undefined
  }
}
