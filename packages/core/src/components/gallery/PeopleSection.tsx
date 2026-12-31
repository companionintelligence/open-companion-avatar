import { useSimpleStore } from '@hexafield/simple-store/react'

import { characterName } from '../../services/characters'
import { AvatarPicker } from '../control/AvatarPicker'
import { AvatarState, setSelectedAvatarModel } from '../scene/avatar/avatarState'
import type { GalleryProps } from './Gallery'

export function PeopleSection({ scene, duet, neural, openStudio }: GalleryProps) {
  const [{ selectedModel }] = useSimpleStore(AvatarState)
  return (
    <>
      {openStudio && (
        <ul><li><button type="button" onClick={openStudio}>
          <strong>Avatar Studio</strong>
          <small>Create a guide, try voices and share a character pack.</small>
        </button></li></ul>
      )}
      {(duet || neural) && (
        <ul>
          {neural && (
            <li>
              <a
                href="?mini=neural"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  // A blocked popup leaves normal link navigation available.
                  const popup = window.open('about:blank', '_blank', 'popup,width=410,height=680,resizable=yes')
                  if (!popup) return
                  event.preventDefault()
                  popup.opener = null
                  popup.location.replace(event.currentTarget.href)
                }}
              >
                <strong>Neural window</strong>
                <small>Open a talking portrait and ask it about a camera snapshot.</small>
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
