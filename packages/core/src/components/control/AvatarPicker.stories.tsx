import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ComponentProps } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'

import { CAST } from '../../services/characters'
import { AvatarPicker } from './AvatarPicker'
// Load the lazy module before the interaction timer starts, as the gallery stories do.
import '../studio/Studio'

/** The settings put a choice on screen at once, so the story does too. */
function Settings(args: ComponentProps<typeof AvatarPicker>) {
  const [current, setCurrent] = useState(args.current)
  return (
    <div style={{ width: '21rem', padding: '1rem', background: 'var(--card)' }}>
      <AvatarPicker
        {...args}
        current={current}
        onChoose={(source) => {
          args.onChoose(source)
          setCurrent(source)
        }}
      />
    </div>
  )
}

const person = (id: string) => CAST.find((character) => character.id === id)!.source

const meta = {
  title: 'Control/AvatarPicker',
  component: AvatarPicker,
  render: (args) => <Settings {...args} />,
  args: { current: person('ruby'), onChoose: fn() }
} satisfies Meta<typeof AvatarPicker>

export default meta
type Story = StoryObj<typeof meta>

export const OneOfTheCast: Story = {}

export const HumanPicker: Story = {
  parameters: { a11y: { context: 'body' } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(page.getByRole('button', { name: 'Create avatar' }))
    const editor = within(await page.findByRole('dialog', { name: 'Avatar studio' }, { timeout: 5000 }))
    const humans = within(editor.getByRole('group', { name: 'Human characters' }))
    await expect(humans.getAllByRole('button')).toHaveLength(9)
    await userEvent.click(humans.getByRole('button', { name: 'Nia' }))
    await expect(humans.getByRole('button', { name: 'Nia' })).toHaveAttribute('aria-pressed', 'true')
  }
}

export const StudioOpen: Story = {
  parameters: { a11y: { context: 'body' } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(page.getByRole('button', { name: 'Create avatar' }))
    const editor = within(await page.findByRole('dialog', { name: 'Avatar studio' }, { timeout: 5000 }))
    await userEvent.click(editor.getByRole('button', { name: 'Use library characters or photos' }))
    await userEvent.click(editor.getByRole('button', { name: 'Hair' }))
    await expect(editor.getByRole('button', { name: 'Curls' })).toHaveAttribute('aria-pressed', 'true')
  }
}

export const CreateAnAvatar: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body)
    await userEvent.click(page.getByRole('button', { name: 'Create avatar' }))
    const editor = within(await page.findByRole('dialog', { name: 'Avatar studio' }, { timeout: 5000 }))
    await userEvent.click(editor.getByRole('button', { name: 'Use library characters or photos' }))
    await userEvent.click(editor.getByRole('button', { name: 'Outfit' }))
    await userEvent.click(editor.getByRole('button', { name: 'Top · Plum' }))
    await expect(editor.getByRole('button', { name: 'Top · Plum' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(editor.getByRole('button', { name: 'Undo' }))
    await expect(editor.getByRole('button', { name: 'Top · Plum' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.keyboard('{Escape}')
    await expect(page.queryByRole('dialog', { name: 'Avatar studio' })).toBeNull()
    await expect(args.onChoose).not.toHaveBeenCalled()
  }
}

/** Their other clothes are beside them, and the big picture changes with a choice. */
export const OtherClothes: Story = {
  args: { current: person('maya') },
  play: async ({ canvasElement }) => {
    const clothes = within(within(canvasElement).getByRole('radiogroup', { name: 'Clothes' }))
    await userEvent.click(clothes.getByRole('radio', { name: 'Rust shirt' }))
    await expect(clothes.getByRole('radio', { name: 'Rust shirt' })).toBeChecked()
    await expect(within(canvasElement).getByRole('radio', { name: /^Maya Kitchen/ })).toBeChecked()
  }
}

/** The host of a scene is there each time it opens. */
export const AtHome: Story = { args: { current: person('june'), host: 'June' } }

/** An orb has no job and no clothes. */
export const AnOrb: Story = { args: { current: 'orb:violet' } }

export const CompanionMark: Story = { args: { current: 'orb:companion' } }

export const YourOwnModel: Story = { args: { current: 'https://example.com/models/me.vrm' } }

export const ImportedGLB: Story = {
  args: { current: 'local-rig:preview' },
  play: async ({ canvasElement }) => {
    const picker = within(canvasElement)
    await expect(picker.getByText('Imported GLB')).toBeVisible()
    await expect(picker.getByText('This tab only')).toBeVisible()
    await expect(picker.queryByText(/local-rig:/)).toBeNull()
  }
}

/** Everybody there is, with the arrow keys moving from one to the next. */
export const EverySection: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    for (const title of ['Companion and shapes', 'More people', 'Illustrated'])
      await userEvent.click(canvas.getByText(title))
    canvas.getByRole('radio', { name: /^Ruby/ }).focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect(args.onChoose).toHaveBeenCalledWith(person('harriet'))
    await expect(canvas.getByRole('radio', { name: /^Harriet/ })).toHaveFocus()
  }
}
