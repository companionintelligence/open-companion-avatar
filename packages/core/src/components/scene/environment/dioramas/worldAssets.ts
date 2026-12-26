import * as T from 'three'
import type { DioramaId } from '../environmentTypes'

const maps = {
  forest_ground_04_diff_1k: '/assets/environments/worlds/forest_ground_04_diff_1k.jpg',
  forest_ground_04_nor_gl_1k: '/assets/environments/worlds/forest_ground_04_nor_gl_1k.jpg',
  weathered_brown_planks_diff_1k: '/assets/environments/worlds/weathered_brown_planks_diff_1k.jpg',
  weathered_brown_planks_nor_gl_1k: '/assets/environments/worlds/weathered_brown_planks_nor_gl_1k.jpg',
  snow_02_diff_1k: '/assets/environments/worlds/snow_02_diff_1k.jpg',
  snow_02_nor_gl_1k: '/assets/environments/worlds/snow_02_nor_gl_1k.jpg',
  rock_ground_02_diff_1k: '/assets/environments/worlds/rock_ground_02_diff_1k.jpg',
  rock_ground_02_nor_gl_1k: '/assets/environments/worlds/rock_ground_02_nor_gl_1k.jpg',
  mossy_stone_wall_diff_1k: '/assets/environments/worlds/mossy_stone_wall_diff_1k.jpg',
  mossy_stone_wall_nor_gl_1k: '/assets/environments/worlds/mossy_stone_wall_nor_gl_1k.jpg',
  grassy_cobblestone_diff_1k: '/assets/environments/worlds/grassy_cobblestone_diff_1k.jpg',
  grassy_cobblestone_nor_gl_1k: '/assets/environments/worlds/grassy_cobblestone_nor_gl_1k.jpg',
  rustic_stone_wall_diff_1k: '/assets/environments/worlds/rustic_stone_wall_diff_1k.jpg',
  rustic_stone_wall_nor_gl_1k: '/assets/environments/worlds/rustic_stone_wall_nor_gl_1k.jpg',
  autumn_forest_04: '/assets/environments/worlds/autumn_forest_04.jpg',
  winter_lake_01: '/assets/environments/worlds/winter_lake_01.jpg',
  ivy_beach_dawn: '/assets/environments/worlds/ivy_beach_dawn.jpg',
  fouriesburg_mountain_cloudy: '/assets/environments/worlds/fouriesburg_mountain_cloudy.jpg',
  sunset_in_the_chalk_quarry: '/assets/environments/worlds/sunset_in_the_chalk_quarry.jpg'
}

const scans = {
  forge_portal: '/assets/environments/worlds/forge_portal.glb',
  forge_water: '/assets/environments/worlds/forge_water.glb',
  forge_frost: '/assets/environments/worlds/forge_frost.glb',
  forge_lightning: '/assets/environments/worlds/forge_lightning.glb',
  forge_warp: '/assets/environments/worlds/forge_warp.glb',
  fern_02: '/assets/environments/worlds/fern_02.glb',
  grass_medium_01: '/assets/environments/worlds/grass_medium_01.glb',
  shrub_01: '/assets/environments/worlds/shrub_01.glb',
  coast_rocks_01: '/assets/environments/worlds/coast_rocks_01.glb',
  boulder_01: '/assets/environments/worlds/boulder_01.glb',
  wooden_crate_01: '/assets/environments/worlds/wooden_crate_01.glb',
  old_military_crate: '/assets/environments/worlds/old_military_crate.glb',
  namaqualand_cliff_01: '/assets/environments/worlds/namaqualand_cliff_01.glb'
}

type Surface = 'forest_ground_04' | 'weathered_brown_planks' | 'snow_02' | 'rock_ground_02' | 'mossy_stone_wall' | 'grassy_cobblestone' | 'rustic_stone_wall'
type Photo = Exclude<keyof typeof maps, `${Surface}_${string}`>
export type Scan = keyof typeof scans

type Place = {
  sky: Photo
  yaw: number
  ground: Surface
  stone: Surface
  portal?: Photo
  scans: Scan[]
}

export const locations: Record<DioramaId, Place> = {
  'cinder-gate': {
    sky: 'autumn_forest_04', yaw: .47, ground: 'forest_ground_04', stone: 'mossy_stone_wall',
    portal: 'ivy_beach_dawn', scans: ['forge_portal', 'fern_02', 'grass_medium_01', 'shrub_01', 'wooden_crate_01']
  },
  tidewatch: {
    sky: 'ivy_beach_dawn', yaw: .69, ground: 'weathered_brown_planks', stone: 'rustic_stone_wall',
    scans: ['forge_water', 'coast_rocks_01', 'namaqualand_cliff_01', 'wooden_crate_01']
  },
  'aurora-post': {
    sky: 'winter_lake_01', yaw: .62, ground: 'snow_02', stone: 'rustic_stone_wall',
    scans: ['forge_frost', 'boulder_01', 'old_military_crate']
  },
  'storm-orchard': {
    sky: 'fouriesburg_mountain_cloudy', yaw: .36, ground: 'grassy_cobblestone', stone: 'rustic_stone_wall',
    scans: ['forge_lightning', 'grass_medium_01', 'shrub_01', 'namaqualand_cliff_01', 'wooden_crate_01']
  },
  'star-ferry': {
    sky: 'sunset_in_the_chalk_quarry', yaw: .55, ground: 'rock_ground_02', stone: 'rustic_stone_wall',
    scans: ['forge_warp', 'old_military_crate']
  }
}

function pair(key: Surface) {
  return [maps[`${key}_diff_1k`], maps[`${key}_nor_gl_1k`]]
}

export function worldFiles(id: DioramaId) {
  const place = locations[id]
  return {
    maps: [maps[place.sky], ...pair(place.ground), ...pair(place.stone), ...pair('weathered_brown_planks'),
      ...(place.portal ? [maps[place.portal]] : [])],
    models: place.scans.map(key => scans[key])
  }
}

// R3F retains the source assets for replays. Textures have identical sampler
// settings across worlds. Texture scale belongs to the mesh's UVs.
export function worldAssets(id: DioramaId, maps: T.Texture[], models: { scene: T.Group }[]) {
  maps.forEach((map, i) => {
    map.colorSpace = i === 2 || i === 4 || i === 6 ? T.NoColorSpace : T.SRGBColorSpace
    map.wrapS = T.RepeatWrapping
    map.wrapT = i === 0 || i === 7 ? T.ClampToEdgeWrapping : T.RepeatWrapping
    map.anisotropy = 4
    map.needsUpdate = true
  })
  const [sky, map, normalMap, stone, relief, timber, grain, portal] = maps
  const scans = new Map(locations[id].scans.map((key, i) => [key, models[i].scene]))
  return { sky, map, normalMap, stone, relief, timber, grain, portal, scans }
}

export type WorldAssets = ReturnType<typeof worldAssets>
