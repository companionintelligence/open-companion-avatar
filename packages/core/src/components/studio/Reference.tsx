import { useEffect, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { channelNames, nearestTone, type Design } from './design'

const channels = { skin: 'Skin tone', iris: 'Eye color', ...channelNames }

interface Props {
  photo: string
  setPhoto: (url: string) => void
  edit: (change: Partial<Design>) => void
}

/** A temporary mirror for manual fitting. Only a picked color becomes part of the design. */
export function Reference({ edit, photo, setPhoto }: Props) {
  const [target, aim] = useState<keyof typeof channels>('skin')
  const [error, fail] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo)
    },
    [photo]
  )
  return (
    <div className="studio-reference">
      <input
        type="file"
        hidden
        ref={picker}
        aria-label="Reference photo"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 12 * 1024 * 1024)
            return fail('Choose a JPEG, PNG or WebP up to 12 MB.')
          fail('')
          setPhoto(URL.createObjectURL(file))
        }}
      />
      {photo ? (
        <>
          <button
            type="button"
            className="studio-sample"
            aria-label="Sample photo color"
            onClick={(e) => {
              const img = e.currentTarget.querySelector('img')!
              if (!img.naturalWidth) return
              const { left, top, width, height } = img.getBoundingClientRect()
              const x = (e.detail ? (e.clientX - left) / width : 0.5) * img.naturalWidth
              const y = (e.detail ? (e.clientY - top) / height : 0.5) * img.naturalHeight
              const canvas = document.createElement('canvas')
              canvas.width = canvas.height = 1
              const ctx = canvas.getContext('2d')!
              ctx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1)
              const rgb = ctx.getImageData(0, 0, 1, 1).data
              if (target === 'skin') edit({ skin: nearestTone(rgb), tone: undefined })
              else edit({ [target]: '#' + [...rgb.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('') })
            }}
          >
            <img
              src={photo}
              draggable={false}
              alt="Your local reference"
              onError={() => {
                setPhoto('')
                fail('Could not open this photo.')
              }}
            />
          </button>
          <div>
            <label>
              Pick a color for
              <select value={target} onChange={(e) => aim(e.target.value as typeof target)}>
                {Object.entries(channels).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <p>Tap the photo here to pick a color. Enter picks the center. Only the color is saved.</p>
          </div>
          <button type="button" aria-label="Remove reference" onClick={() => setPhoto('')}>
            <X size={16} aria-hidden />
          </button>
        </>
      ) : (
        <button type="button" onClick={() => picker.current?.click()} title="Use a photo on this device as a guide">
          <ImagePlus aria-hidden size={16} />
          Add reference photo
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
