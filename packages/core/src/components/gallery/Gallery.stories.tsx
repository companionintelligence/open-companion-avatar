import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'

import { CAST } from '../../services/characters'
import { StageState } from '../../services/stage'
import { defaultTTSConfig } from '../../services/tts/ttsConfig'
import { AvatarState } from '../scene/avatar/avatarState'
import { sceneFor } from '../scene/environment/scenes'
import { Gallery, GalleryButton } from './Gallery'
// The gallery fetches it when it opens. On a busy machine that takes longer than a story waits.
import './GalleryPanel'
import { GalleryState, closeGallery, type Section } from './galleryState'

/** The gallery at a section, with June on her feet beside it. The stores are put back afterwards. */
const at =
  (section: Section, stage: Partial<ReturnType<typeof StageState.get>> = {}) =>
  () => {
    const [gallery, avatar, before] = [GalleryState.get(), AvatarState.get(), StageState.get()]
    GalleryState.set({ locus: false, here: true, open: true, pressed: false, section })
    AvatarState.set((prev) => ({ ...prev, selectedModel: CAST[0].source, failedModel: null }))
    StageState.set((prev) => ({
      ...prev,
      ready: true,
      busy: false,
      seated: false,
      following: false,
      away: false,
      using: [],
      ...stage
    }))
    return () => {
      GalleryState.set(gallery)
      AvatarState.set(avatar)
      StageState.set(before)
    }
  }

const meta = {
  title: 'Gallery/Gallery',
  component: Gallery,
  // The page gives it its height.
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', height: '40rem' }}>
        <Story />
      </div>
    )
  ],
  beforeEach: at('people'),
  args: {
    name: 'June',
    scene: sceneFor('retrofutura'),
    scripted: true,
    voice: defaultTTSConfig,
    agent: { actions: { submitMessage: fn(), speak: fn(), stopSpeaking: fn() } }
  },
  // There is nothing to look at before it.
  play: async ({ canvasElement }) => void (await within(canvasElement).findByRole('tablist'))
} satisfies Meta<typeof Gallery>

export default meta
type Story = StoryObj<typeof meta>

export const People: Story = {
  args: { duet: true, neural: true, openStudio: fn() },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole('button', { name: /Avatar Studio/ })).toBeVisible()
    const mini = await within(canvasElement).findByRole('link', { name: /Neural window/ })
    await expect(mini).toHaveAttribute('href', '?mini=neural')
    await expect(mini).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(await within(canvasElement).findByRole('link', { name: /Two voices/ })).toHaveAttribute('href', '?duet=1')
  }
}

export const Moves: Story = { beforeEach: at('moves') }

/** What can be stopped takes the place of what could be started. */
export const MovesWhileSeated: Story = {
  beforeEach: at('moves', { seated: true, following: true, away: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByRole('button', { name: /^Stand up/ })).toBeInTheDocument()
    await expect(canvas.queryByRole('button', { name: /^Sit down/ })).toBeNull()
  }
}

/** Before the avatar has loaded there is nobody to ask. */
export const NobodyThere: Story = {
  beforeEach: at('moves', { ready: false }),
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('The avatar is on its way.')).toBeInTheDocument()
  }
}

export const Voices: Story = { beforeEach: at('voices') }

/** As in the Android app, which cannot use the voices of its device. What has been recorded can still be heard. */
export const RecordedVoicesOnly: Story = {
  args: { voice: { ...defaultTTSConfig, recordings: CAST[0].id } },
  beforeEach: () => {
    const putBack = at('voices')()
    const voices = Object.getOwnPropertyDescriptor(window, 'speechSynthesis')!
    Reflect.deleteProperty(window, 'speechSynthesis')
    return () => {
      Object.defineProperty(window, 'speechSynthesis', voices)
      putBack()
    }
  },
  play: async ({ canvasElement }) => {
    const gallery = within(canvasElement)
    await expect(await gallery.findByRole('button', { name: 'Hear Maya' })).toBeEnabled()
    await expect(gallery.getByRole('button', { name: 'Hear Stella' })).toBeDisabled()
  }
}

export const Scenes: Story = {
  beforeEach: at('scenes'),
  play: async ({ canvasElement }) => {
    const gallery = within(canvasElement)
    const worlds = within(await gallery.findByRole('group', { name: 'Interactive worlds' }))
    await expect(worlds.getAllByRole('link')).toHaveLength(5)
    await expect(worlds.getByRole('link', { name: /Tidewatch/ })).toHaveAttribute('href', '?env=tidewatch')
    await expect(gallery.getByRole('group', { name: 'Computer history' })).toBeInTheDocument()
    await expect(gallery.getByRole('group', { name: 'Other scenes' })).toBeInTheDocument()
  }
}

export const LocusOnAPhone: Story = {
  beforeEach: at('scenes'),
  globals: { viewport: { value: 'mobile2' } },
  play: async ({ canvasElement }) => {
    const gallery = within(canvasElement)
    const button = await gallery.findByRole('button', { name: 'Locus 17' })
    await userEvent.click(button)
    await expect(button).toHaveFocus()
    await expect(within(gallery.getByRole('list', { name: 'Locus scenes' })).getAllByRole('link')).toHaveLength(17)
    const link = gallery.getByRole('link', { name: /Atrium at Dusk/ })
    await expect(link).toHaveAttribute('href', '?locus=atrium-clouds')
    await expect(link).not.toHaveAttribute('target')
    const panel = gallery.getByRole('tabpanel')
    await expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth)
  }
}

export const ThingsToSay: Story = { beforeEach: at('say') }

/** The plain studio has no host with a script of their own, so all small talk is answered there. */
export const SmallTalk: Story = {
  beforeEach: at('say'),
  args: { name: undefined, scene: sceneFor('none') },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Ask me a riddle' }))
    await expect(args.agent.actions.submitMessage).toHaveBeenCalledWith('Ask me a riddle')
  }
}

/** The page's own way in, which gets the focus back. */
export const OpenedByItsButton: Story = {
  beforeEach: () => {
    const restore = at('moves')()
    closeGallery()
    return restore
  },
  render: (args) => (
    <>
      <GalleryButton />
      <Gallery {...args} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Open the gallery' }))
    await expect(await canvas.findByRole('tab', { name: 'Moves' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect(canvas.getByRole('button', { name: 'Open the gallery' })).toHaveFocus()
  }
}

/** A sheet over the lower half of the page, which its grip makes larger. */
export const OnAPhone: Story = {
  globals: { viewport: { value: 'mobile2' } },
  decorators: [
    (Story) => (
      <div className="with-gallery" style={{ position: 'fixed', inset: 0 }}>
        <Story />
      </div>
    )
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const grip = await canvas.findByRole('button', { name: 'Make the gallery larger' })
    // The bar that is drawn is the one a finger goes to, and nothing lies over it.
    const { width, top } = grip.getBoundingClientRect()
    await expect(width).toBeGreaterThan(innerWidth / 2)
    await expect(document.elementFromPoint(innerWidth / 2, top + 10)).toBe(grip)
    const gallery = canvas.getByRole('region', { name: 'Gallery' })
    const half = gallery.offsetHeight
    await userEvent.click(grip)
    await waitFor(() => expect(gallery.offsetHeight).toBeGreaterThan(half * 1.5))
  }
}

export const TabsWithTheKeyboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('tab', { name: 'Avatars' }))
    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    await expect(canvas.getByRole('tab', { name: 'Voices' })).toHaveFocus()
    await expect(canvas.getByRole('tabpanel', { name: 'Voices' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect(canvas.queryByRole('region')).toBeNull()
  }
}
