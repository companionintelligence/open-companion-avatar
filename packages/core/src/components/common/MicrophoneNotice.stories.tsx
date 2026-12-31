import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'

import { MicrophoneNotice } from './MicrophoneNotice'

const meta = {
  title: 'Common/MicrophoneNotice',
  component: MicrophoneNotice,
  parameters: { layout: 'fullscreen' },
  args: { problem: 'denied', onDismiss: fn() }
} satisfies Meta<typeof MicrophoneNotice>

export default meta
type Story = StoryObj<typeof meta>

/** Refused: it says where to allow it, and that typing still works. */
export const Denied: Story = {
  play: async ({ canvasElement }) => {
    const notice = within(canvasElement).getByRole('alert')
    await expect(notice).toHaveTextContent('The microphone is blocked')
    await expect(notice).toHaveTextContent('type instead')
  }
}

export const SpeechRecognitionDenied: Story = {
  args: { problem: 'speech-denied' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('Speech recognition isn’t allowed')
  }
}

/** The browser has a recognizer that cannot reach its service, or that never returns a word. */
export const SpeechRecognitionDown: Story = {
  args: { problem: 'speech-down' },
  play: async ({ canvasElement }) => {
    const notice = within(canvasElement).getByRole('alert')
    await expect(notice).toHaveTextContent('Speech recognition isn’t working in this browser')
    await expect(notice).toHaveTextContent('type instead')
  }
}

/** Firefox has no recognizer, so the microphone is not turned on. */
export const Unsupported: Story = {
  args: { problem: 'unsupported' },
  play: async ({ canvasElement }) => {
    const notice = within(canvasElement).getByRole('alert')
    await expect(notice).toHaveTextContent('This browser can’t turn speech into text')
    await expect(notice).toHaveTextContent('type instead')
  }
}

/** The server's transcription failed. The microphone is still on, so the words can be said again. */
export const Unheard: Story = {
  args: { problem: 'unheard' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('Say them again')
  }
}

export const DismissFires: Story = {
  args: { problem: 'failed' },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'OK' }))
    await expect(args.onDismiss).toHaveBeenCalledTimes(1)
  }
}
