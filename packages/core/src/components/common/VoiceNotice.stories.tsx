import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'

import { VoiceNotice } from './VoiceNotice'

const meta = {
  title: 'Common/VoiceNotice',
  component: VoiceNotice,
  parameters: { layout: 'fullscreen' },
  args: { open: true, onDismiss: fn() }
} satisfies Meta<typeof VoiceNotice>

export default meta
type Story = StoryObj<typeof meta>

/** The Android app cannot use the voices of its device, so it says how a reply can be heard. */
export const NotHeard: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert')).toHaveTextContent('this reply is text only')
    await userEvent.click(canvas.getByRole('button', { name: 'OK' }))
    await expect(args.onDismiss).toHaveBeenCalledTimes(1)
  }
}
