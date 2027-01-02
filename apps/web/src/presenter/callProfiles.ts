import type { CallActor, CallPreferences } from './session'

export const names = { jane: 'Jane', jack: 'Jack', john: 'John', sasha: 'Sasha', mara: 'Mara' }
export const cast = Object.keys(names) as CallActor[]
export const voices = {
  jane: 'Heart · US',
  jack: 'Michael · US',
  john: 'George · UK',
  sasha: 'Emma · UK',
  mara: 'Bella · US',
}
export const styles = { warm: 'Warm', bright: 'Bright', calm: 'Calm', direct: 'Direct' }

export type Profile = { actor: CallActor; prefs: CallPreferences; id?: string }
export type Guest = { name: string; photo: string; voice: CallActor; style?: CallPreferences['style'] }
export type Features = {
  flash?: CallActor[]
  voices?: boolean
  photos?: boolean
  body?: boolean
  clones?: string[]
  cast?: Guest[]
}

export function preset(actor: CallActor): Profile {
  return { actor, prefs: {} }
}

export function preview({ actor, prefs }: Profile) {
  if (prefs.photo) return 'data:image/jpeg;base64,' + prefs.photo
  if (actor === 'mara') return import.meta.env.VITE_CALL_MARA
  return '/assets/avatars/portraits-02/orb-' + actor + '.webp'
}

export function validName(name: string) {
  return name.length <= 32 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'-]*$/u.test(name)
}

// The host advertises what is already installed. Never derive a remote
// endpoint, file path or inference request from the URL or phone settings.
export function flashActors(available: unknown) {
  return Array.isArray(available) ? cast.filter((actor) => available.includes(actor)) : undefined
}

export function callFeatures(): Features {
  try {
    const value = JSON.parse(document.getElementById('call-features')?.textContent || '{}')
    return {
      voices: value.voices === true,
      photos: value.photos === true,
      body: value.body === true,
      flash: flashActors(value.flash),
      clones: Array.isArray(value.clones)
        ? value.clones.filter((name: unknown) => typeof name === 'string' && name.trim())
        : [],
      cast:
        value.photos === true && Array.isArray(value.cast)
          ? value.cast.filter(
              (entry: Guest) =>
                entry &&
                typeof entry.name === 'string' &&
                validName(entry.name) &&
                cast.includes(entry.voice) &&
                typeof entry.photo === 'string' &&
                /^\/assets\/presenter\/cast\/[a-z0-9_-]+\.jpe?g$/i.test(entry.photo),
            )
          : [],
    }
  } catch {
    return {}
  }
}

// Round-trip pixels instead of sending EXIF data or the source file name.
export async function portraitJPEG(file: Blob) {
  if (!/^image\/(png|jpeg|webp|heic|heif)$/i.test(file.type) || file.size > 20 * 1024 * 1024)
    throw Error('Choose a photo under 20 MB in JPEG, PNG, WebP or HEIC format.')
  const image = await createImageBitmap(file).catch(() => {
    throw Error('This phone couldn’t open that photo. Try a JPEG.')
  })
  try {
    const side = Math.min(image.width, image.height)
    if (side < 160) throw Error('Use a photo at least 160 pixels wide and high.')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = Math.min(512, side)
    const context = canvas.getContext('2d')
    if (!context) throw Error('Photo preview is unavailable on this phone.')
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      canvas.width,
      canvas.height,
    )
    for (const quality of [0.91, 0.78, 0.65]) {
      const url = canvas.toDataURL('image/jpeg', quality)
      const encoded = url.split(',')[1]
      if (url.startsWith('data:image/jpeg;base64,') && encoded && encoded.length <= 333332) return encoded
    }
    throw Error('This photo is too large. Choose a simpler background.')
  } finally {
    image.close()
  }
}

const prefix = 'companion.privateCast.v1.'

// Only read saved profiles when the user opens the picker. A fresh URL
// always connects to a preset, without sending photos or personal notes.
export function savedCast(features: Features) {
  const list: Profile[] = []
  const skipped: string[] = []
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      const id = key.slice(prefix.length)
      try {
        const { actor, prefs } = JSON.parse(localStorage.getItem(key) || '')
        if (!cast.includes(actor) || !prefs || typeof prefs !== 'object') throw Error()
        const { displayName, photo, memory, voice, style, body, flash, clone } = prefs
        if (
          photo &&
          (!features.photos ||
            actor !== 'mara' ||
            typeof photo !== 'string' ||
            photo.length > 333332 ||
            !/^\/9j\/[a-z0-9+/]+=*$/i.test(photo))
        )
          throw Error()
        const clean: CallPreferences = {}
        if (photo) clean.photo = photo
        if (typeof displayName === 'string' && validName(displayName)) clean.displayName = displayName
        if (typeof memory === 'string' && memory.length <= 480) clean.memory = memory
        if (features.voices && cast.includes(voice)) clean.voice = voice
        if (typeof style === 'string' && Object.hasOwn(styles, style))
          clean.style = style as keyof typeof styles
        if (body && features.body && actor !== 'mara') clean.body = true
        if (flash && !photo && !clean.body && features.flash?.includes(actor)) clean.flash = true
        if (!clean.voice && typeof clone === 'string' && features.clones?.includes(clone)) clean.clone = clone
        list.push({ id, actor, prefs: clean })
      } catch {
        skipped.push(id)
      }
    }
  } catch {
    return { list, skipped, blocked: true }
  }
  return { list, skipped, blocked: false }
}

export function saveProfile(profile: Profile) {
  const id = profile.id ?? crypto.randomUUID()
  localStorage.setItem(prefix + id, JSON.stringify({ actor: profile.actor, prefs: profile.prefs }))
  return { ...profile, id }
}

export function forgetProfile(id: string) {
  localStorage.removeItem(prefix + id)
}
