import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReviewAngles } from './ReviewAngles'

afterEach(cleanup)

it('does not let a delayed toggle overwrite the first explicit angle', () => {
  const inspect = vi.fn()
  render(
    <ReviewAngles
      checks={[
        { angle: 0, overlap: 0.9 },
        { angle: -90, overlap: 0.7 },
        { angle: 180, overlap: 0.8 }
      ]}
      inspect={inspect}
    />
  )
  const details = screen.getByText('Review capture angles').closest('details')!
  const picker = screen.getByLabelText('Capture angle') as HTMLSelectElement
  expect(picker.value).toBe('1')
  details.open = true
  fireEvent.change(picker, { target: { value: '2' } })
  fireEvent(details, new Event('toggle'))
  expect(picker.value).toBe('2')
  expect(inspect).toHaveBeenLastCalledWith(180)
  fireEvent.click(screen.getByText('Inspect weakest view'))
  expect(inspect).toHaveBeenLastCalledWith(-90)
})
