import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'

import { Downloads } from '../../services/downloads'
import { DownloadNotice } from './DownloadNotice'

const meta = {
  title: 'Common/DownloadNotice',
  component: DownloadNotice,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => () => Downloads.set({ active: [] })
} satisfies Meta<typeof DownloadNotice>
export default meta
type Story = StoryObj<typeof meta>

export const Progress: Story = {
  beforeEach: () => Downloads.set({ active: [{ path: '/a', label: 'this avatar', loaded: 5e6, total: 14e6 }] }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByRole('status')).toHaveTextContent('Downloading this avatar…')
  }
}

export const Question: Story = {
  beforeEach: () => Downloads.set({ active: [], question: { label: 'the motion model', bytes: 33.4e6 } }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByRole('alert')).toHaveTextContent('Download the motion model? It is 33 MB')
    await expect(page.getByRole('button', { name: 'Not now' })).toBeVisible()
  }
}

export const Offline: Story = {
  beforeEach: () => Downloads.set({ active: [], trouble: { label: 'this avatar', offline: true } }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await expect(await page.findByRole('alert')).toHaveTextContent('You’re offline')
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  }
}
