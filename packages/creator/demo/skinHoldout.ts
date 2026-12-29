// Offline measurement only. This module is not imported by the editor.
import { Scene, type Mesh, type MeshStandardMaterial } from 'three'
import { createAvatar, disposeAvatar, readyAvatar, type Recipe } from '../src/index'
import { humanForm } from '../src/realBody'
import { compareSkin } from '../src/portraitBake'
import { holdoutCamera } from '../src/portraitSolve'
import { readFace } from './portraitInput'

async function diffuse(recipe: Recipe) {
  const scene = createAvatar(recipe)
  try {
    await readyAvatar(scene)
    const skin = scene.getObjectByName('Expression') as Mesh
    const canvas = (skin.material as MeshStandardMaterial).map!.image as HTMLCanvasElement
    return canvas.getContext('2d')!.getImageData(1480, 840, 524, 436).data
  } finally {
    disposeAvatar(scene)
  }
}

export async function checkSkin(source: Recipe, fitted: Recipe, files: File[]) {
  const base = await diffuse(source)
  const after = await diffuse(fitted)
  const form = humanForm(new Scene(), fitted)
  const { geometry } = form.body()
  try {
    const measurements = []
    for (const file of files) {
      const view = await readFace(file)
      const { direction, project } = holdoutCamera(form.points, view)
      measurements.push(compareSkin(geometry, { ...view, direction }, project, base, after))
    }
    return measurements
  } finally {
    geometry.dispose()
    form.skeleton.dispose()
  }
}
