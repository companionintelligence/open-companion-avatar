import * as T from 'three'
import { DIORAMAS, type DioramaId } from '../environmentTypes'
import { worldPlans } from '../scenes/worlds'
import { elevation, trackCentre } from './ground'
import type { Kit } from './kit'

const iron = '#333c49'

function boathouse(k: Kit) {
  const shed = k.add(new T.Group(), [-.54,0,18.97])
  const timber = '#804831'
  const white = '#e5cfa6'
  k.box([0,1.09,0],[2.9,2.18,2.56],timber,undefined,shed)
  for (let i=-14;i<=14;i++) {
    const x = i*.1, gable = .78 - Math.abs(x)*.51
    k.box([x,1.09+gable/2,-1.29],[.093,2.18+gable,.04],i%3?'#99462f':'#853228',undefined,shed)
  }
  for (const sign of [-1,1]) {
    k.box([.78*sign,2.56,0],[1.86,.09,3.1],'#324453',[0,0,-sign*.48],shed)
    k.beam([0,2.98,-1.56],[sign*1.61,2.14,-1.56],.069,white,shed)
    k.box([sign*1.41,1.1,-1.35],[.096,2.22,.09],white,undefined,shed)
    k.box([sign*.43,1.03,-1.35],[.832,2.04,.063],'#415962',undefined,shed)
    for (let j=1;j<=6;j++) {
      k.box([sign*j*.131,1.014,-1.386],[.008,1.98,.015],'#253840',undefined,shed)
    }
    for (const y of [.47,1.83]) {
      k.box([sign*.77,y,-1.447],[.28,.049,.025],iron,undefined,shed)
      k.drum([sign*.864,y,-1.458],.022,.022,.108,iron,10,shed)
    }
    k.box([sign*.43,1.51,-1.392],[.65,.45,.022],'#ffb559',undefined,shed,true)
    for (const bar of [.315,.545])
      k.box([sign*bar,1.51,-1.421],[.035,.49,.03],white,undefined,shed)
    for (const y of [.16,.51,1.21,1.79,1.98])
      k.box([sign*.43,y,-1.403],[.83,.064,.049],y===.51?'#647375':white,undefined,shed)
    k.beam([sign*.8,.18,-1.399],[sign*.04,1.21,-1.399],.04,white,shed)
    k.box([sign*.071,1,-1.445],[.037,.19,.064],iron,undefined,shed)
  }
  k.ring([-1.13,1.34,-1.41],.218,.057,'#e87136',[0,0,0],shed)
  k.halo([0,2.33,-1.57],1.85,'#ffbf5f',.72,shed)
  k.add(new T.PointLight('#ffb74d',4.5,3.8),[0,2.21,-1.72],shed)
}

function airlock(k: Kit) {
  const wall = k.add(new T.Group(),[0,0,18.5])
  const enamel = '#b4c5d2'
  const strip = '#8cefff'
  k.box([0,2.5,0],[14.2,5,2.78],iron,undefined,wall)
  for (const sign of [-1,1]) {
    k.box([sign*.834,1.51,-1.41],[1.63,3,.09],enamel,undefined,wall)
    k.box([sign*.71,1.82,-1.48],[.98,.6,.05],'#233947',undefined,wall)
    for (const y of [.33,.55]) k.box([sign*.834,y,-1.47],[1.66,.108,.028],'#e88537',undefined,wall)
    k.box([sign*1.85,1.64,-1.52],[.38,3.28,.29],enamel,undefined,wall)
    k.box([sign*1.85,1.93,-1.681],[.063,1.77,.029],strip,undefined,wall,true)
    for (let i=0;i<4;i++) {
      const x = sign*(2.76+1.23*i)
      k.box([x,2.37,-1.41],[1.15,4.62,.04],'#48566c',undefined,wall)
      for (let j=0;j<9;j++) k.box([x,.21+j*.066,-1.48],[.85,.03,.09],iron,undefined,wall)
      k.box([x,3.78,-1.46],[1.06,.36,.08],enamel,undefined,wall)
    }
  }
  k.box([0,3.22,-1.55],[4.13,.36,.32],enamel,undefined,wall)
  k.box([0,3.28,-1.73],[2.22,.048,.032],strip,undefined,wall,true)
  k.add(new T.PointLight(strip,8,5),[0,3.39,-2.11],wall)
}

export function destinations(k: Kit, id: DioramaId) {
  if (id === 'tidewatch') boathouse(k)
  else if (id === 'star-ferry') airlock(k)
  else {
    // Low marker lights on the verge, outside the director's walking corridor.
    for (let i=0;i<5;i++) {
      const z = -4.68-i*2.54
      const x = trackCentre(id,z) + (id === 'storm-orchard' ? -1.97 : 2.07)
      const y = elevation(x,z,id)
      k.drum([x,y+.28,z],.046,.071,.7,iron,8)
      k.drum([x,y+.61,z],.056,.056,.098,DIORAMAS[id].accent,12,k.root,true)
      k.halo([x,y+.61,z],.74,DIORAMAS[id].accent,.45)
    }
  }
  const [x,z] = worldPlans[id].bench
  const y = elevation(x,z,id)
  const bench = k.add(new T.Group(), [x,y,z])
  bench.name = 'Bench'
  bench.rotation.y = x < 0 ? Math.PI/2 : -Math.PI/2
  for (const offset of [-.29,.29]) {
    for (const back of [-.151,.151])
      k.box([offset,.14,back],[.062,.46,.06],iron,undefined,bench)
    k.box([offset,.62,-.191],[.055,.56,.053],iron,[-.12,0,0],bench)
  }
  const slat = id === 'star-ferry' ? '#c4ccd1' : '#aa744a'
  for (let i=0;i<4;i++) {
    k.box([0,.382,.15-i*.102],[.862,.056,.096],slat,undefined,bench)
    if (i) k.box([0,.437+.12*i,-.144-.014*i],[.862,.104,.046],slat,[-.12,0,0],bench)
  }
  k.shadow([x,y+.009,z],.8,1.4)
}
