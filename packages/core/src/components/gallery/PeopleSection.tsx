import { useSimpleStore } from '@hexafield/simple-store/react'

import { characterName } from '../../services/characters'
import { AvatarPicker } from '../control/AvatarPicker'
import { AvatarState, setSelectedAvatarModel } from '../scene/avatar/avatarState'
import type { GalleryProps } from './Gallery'

export function PeopleSection({ scene, duet, pocket }: GalleryProps) {
  const [{ selectedModel }] = useSimpleStore(AvatarState)
  return (
    <>
      {(duet || pocket) && (
        <ul>
          {pocket && (
            <li>
              <a href="/pocket.html">
                <strong>Pocket portraits</strong>
                <small>Try a talking portrait and ask about a camera frame on this device.</small>
              </a>
            </li>
          )}
          {duet && (
            <li>
              <a href="?duet=1">
                <strong>Two voices</strong>
                <small>Cast two presenters and play a conversation.</small>
              </a>
            </li>
          )}
        </ul>
      )}
      <AvatarPicker current={selectedModel} host={characterName(scene.host)} onChoose={setSelectedAvatarModel} />
    </>
  )
}
