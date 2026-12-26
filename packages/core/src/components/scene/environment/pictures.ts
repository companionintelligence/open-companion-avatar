import { useLoader } from '@react-three/fiber'
import { useEffect } from 'react'
import { CanvasTexture, ImageBitmapLoader, Loader, Texture, TextureLoader } from 'three'
import { twice } from './twice'

const versionOf = (what: RegExp) => Number(what.exec(navigator.userAgent)?.[1] ?? Infinity)
/**
 * Whether the browser can unpack a picture away from the page's own thread, as three.js has it do with those in a
 * model's file. Safari before 17 and Firefox before 98 take none of the options, and three.js leaves them out as well.
 * On an iPhone every browser is Safari underneath.
 */
const canUnpackAside = () =>
  typeof createImageBitmap !== 'undefined' &&
  versionOf(/Version\/(\d+)(?!.*Chrome).*Safari/) >= 17 &&
  versionOf(/(?:iPhone|iPad|iPod).* OS (\d+)_/) >= 17 &&
  versionOf(/Firefox\/(\d+)/) >= 98

/** An <img> is unpacked only as the graphics card takes it. A large one then holds a phone up for a quarter of a second. */
async function fetchPicture(file: string, upright: boolean): Promise<Texture> {
  if (!canUnpackAside()) return Object.assign(await new TextureLoader().loadAsync(file), { flipY: upright })
  const loader = new ImageBitmapLoader()
  loader.setOptions({ premultiplyAlpha: 'none', ...(upright && { imageOrientation: 'flipY' }) })
  return Object.assign(new Texture(await loader.loadAsync(file)), { flipY: false, needsUpdate: true })
}

/** Black and see-through: no light on a wall, no land before a sky. */
function nothing(): Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  return new CanvasTexture(canvas)
}

class PictureLoader extends Loader<Texture> {
  private readonly upright: boolean

  constructor(upright: boolean) {
    super()
    this.upright = upright
  }

  override load(file: string, onLoad: (picture: Texture) => void): void {
    twice(() => fetchPicture(file, this.upright))
      .catch(nothing)
      .then(onLoad)
  }
}

const [upright, asInModels] = [new PictureLoader(true), new PictureLoader(false)]

/**
 * Pictures for what is drawn in a scene. A scene does without one that is lost, and the graphics card lets go of them
 * when nothing shows them any more. The app loads its page anew for every scene, and a page that does not would fill
 * the card up.
 *
 * `way` says where a picture has its v = 0: at its foot, or in its first row, as in a model's file.
 */
export function usePictures(files: string[], way: 'upright' | 'as in models' = 'upright'): Texture[] {
  const pictures = useLoader(way === 'upright' ? upright : asInModels, files)
  useEffect(() => () => pictures.forEach((picture) => picture.dispose()), [pictures])
  return pictures
}

/** Has them on their way while whoever will use them still waits for something else. */
usePictures.preload = (files: string[], way: 'upright' | 'as in models' = 'upright'): void =>
  void useLoader.preload(way === 'upright' ? upright : asInModels, files)
