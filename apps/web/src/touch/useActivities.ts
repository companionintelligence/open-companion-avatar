import { useCallback, useEffect, useState } from 'react'
import { director, hasJourney, nextAct, type SceneSpec, type TouchDrive, type TouchRole } from '@ci-avatar/core'
import type { Ensemble } from '../ensemble/ensemble'
import { clearDecisions, onOutcomes, outcomes, saveDecision } from '../ensemble/outcomes'
import { destination, greet, inspect } from './activities'
import { encounters, fieldEncounters } from './encounters'
import { checkpoint, taskProp, loadProgress, nextStep, saveProgress } from './storyProgress'

type Result = {
  title: string
  text: string
  reply?: { name: string; text: string }
  walking?: boolean
  step?: 1 | 2 | 3 | 4
  prop?: string
}

type Actor = { name: string } | undefined | false
type Options = {
  scene: SceneSpec
  drive: TouchDrive
  company?: Ensemble
  actors: Record<TouchRole, Actor>
  others: TouchRole[]
  start: () => void
}

export function useActivities({ scene, drive, company, actors, others, start }: Options) {
  const [result, display] = useState<Result>()
  const field = scene.stage.things.some((t) => t.id === 'guest')
  const story = (field ? fieldEncounters : encounters)[scene.id]
  const key = 'ci.scene.touch.1.' + scene.id + (field ? '.outing' : '')
  const [progress, save] = useState(() => loadProgress(key))
  const continuation = nextAct(scene.id, field)
  const kind = field ? 'field' : 'home'
  const [past, read] = useState(() => outcomes(scene.id))
  useEffect(
    () =>
      onOutcomes(scene.id, () => {
        const stored = outcomes(scene.id)
        read(stored)
        if (!stored.latest) {
          save({ finished: 0 })
          display(undefined)
        }
      }),
    [scene.id]
  )
  const role = drive.role
  const name = (id: TouchRole) => (actors[id] || { name: 'Companion' }).name
  const person = name(role)
  const listener = others.find((id) => id !== role) ?? (!role && actors[1] ? 1 : undefined)
  const blocked = () =>
    display({ title: person, text: 'I can’t reach that spot. Move closer or try another character.' })
  const dismiss = useCallback(() => display(undefined), [])

  function play(path: 0 | 1) {
    const end = path === progress.started
    const step = nextStep(story, progress, path)
    const item = destination(step.prop)
    if (!item) return
    start()
    display({ title: step.label, text: person + ' → ' + item.label, walking: true })
    inspect(
      drive,
      item,
      listener,
      (reached) => {
        if (!reached) return blocked()
        const reply = {
          name: listener !== undefined ? name(listener) : hasJourney(scene) ? 'Offstage' : 'Visitor',
          text: step.reply
        }
        display({ title: person, text: step.line, reply, step: end ? 2 : 1 })
        save(saveProgress(key, progress, path, end))
        company?.discovered(person, step.line, reply)
      },
      step.activate
    )
  }

  function follow(path: 0 | 1) {
    if (!progress.finished || progress.started !== undefined) return
    const job = continuation.options[path]
    const end = path === progress.resolution
    const task = end ? job.last : job.first
    const item = destination(taskProp(task))
    if (!item) return blocked()
    start()
    display({ title: job.label, text: person + ' → ' + item.label, walking: true })
    inspect(
      drive,
      item,
      listener,
      (reached) => {
        if (!reached) return blocked()
        if (end) {
          save(checkpoint(key, { finished: progress.finished }))
          saveDecision(scene.id, kind, path)
          display({ title: person, text: job.result, step: 4 })
          company?.discovered(person, job.result)
        } else {
          save(checkpoint(key, { finished: progress.finished, resolution: path }))
          const reply = { name: listener === undefined ? 'Offstage' : name(listener), text: job.reply }
          display({ title: person, text: job.line, reply, step: 3 })
          company?.discovered(person, job.line, reply)
        }
      },
      task.startsWith('start-') ? true : undefined,
      task === 'wave' || task === 'clap' || task === 'bow' ? task : undefined
    )
  }
  function clear() {
    if (company) company.forget()
    else clearDecisions(scene.id)
  }
  const remembered = past[kind]
  const finishLabel =
    progress.resolution === undefined
      ? ''
      : destination(taskProp(continuation.options[progress.resolution].last))?.label

  function visit(id: string, use = false) {
    const item = director.item(id)
    if (!item) return
    const on = use && item.use ? !director.using.includes(id) : undefined
    start()
    display({ title: person, text: 'Walking to ' + item.label, walking: true })
    inspect(
      drive,
      item,
      listener,
      (reached) => {
        if (!reached) return blocked()
        const text =
          item.use && on !== undefined
            ? on
              ? item.use.line
              : item.label + ' is off.'
            : (item.line ?? 'Take a look at ' + item.label + '.')
        display({ title: person + ' · ' + item.label, text, prop: item.id })
        company?.discovered(person, text)
      },
      on
    )
  }

  function together(other: TouchRole, meet: boolean) {
    start()
    const title = person + ' & ' + name(other)
    if (meet) display({ title, text: 'Walking over to ' + name(other), walking: true })
    greet(drive, other, meet, scene.stage.floor, (reached) => {
      if (!reached) return blocked()
      const text = meet ? 'We’re together. What should we look at first?' : 'Over here!'
      display({ title, text })
      company?.discovered(person, (meet ? 'Met ' : 'Waved to ') + name(other) + '.')
    })
  }

  return {
    story,
    progress,
    play,
    result,
    dismiss,
    visit,
    together,
    continuation,
    follow,
    finishLabel,
    remembered,
    clear
  }
}
