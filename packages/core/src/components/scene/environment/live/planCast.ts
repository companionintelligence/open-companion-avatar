import type { JourneyId } from '../environmentTypes'
import type { Life, Resident } from './life'
import { initialPlans, intention, nextPlan, planPairs, planSlots, tieName, type Plans } from './plans'
import { planStories, traditions } from './planStories'

export function progressReport(id: JourneyId, p: Plans, slot: Resident) {
  const story = planStories[id][slot]
  return p.built[slot] === 2 ? story.contest : story.together
}
export function sharedPlan(id: JourneyId, life: Life) {
  const p = life.plans ?? initialPlans()
  const slot = nextPlan(p)
  const [from, to] = planPairs[slot]
  const story = planStories[id][slot]
  const way = intention(life, id)
  const standing = tieName(p, slot)
  const recurring = !!p.built[slot]
  const proposal = recurring ? traditions[id][slot] : story.proposal
  const answer = recurring
    ? way === 2
      ? [
          'Only if I get a chance to beat your time.',
          'Deal. This time I get first pick.',
          'You’re on. Let’s ask the others to judge.'
        ][slot]
      : [
          'Yes. I’ll take the first shift if you take the last.',
          'Count me in. Shall we bring the others?',
          'Let’s do it. I’ll set up while you get everyone together.'
        ][slot]
    : way === 2
      ? story.challenge
      : story.reply
  return { slot, from, to, story, way, standing, recurring, proposal, answer }
}
export function socialFacts(id: JourneyId, life: Life, names: string[]) {
  const p = life.plans ?? initialPlans()
  const plan = sharedPlan(id, life)
  return {
    upcoming: {
      pair: [names[plan.from], names[plan.to]],
      project: plan.story.title,
      activity: plan.recurring ? 'regular gathering' : 'new installation',
      invitation: plan.proposal,
      reply: plan.answer,
      visitorSuggestion: ['none', 'cooperate', 'compete'][p.suggestion],
      approach: plan.way === 1 ? 'teamwork' : 'friendly contest'
    },
    pairs: planSlots.map((slot) => {
      const [a, b] = planPairs[slot]
      return {
        people: [names[a], names[b]],
        relationship: tieName(p, slot),
        ...(p.built[slot]
          ? {
              installed: planStories[id][slot].title,
              where: slot === 2 ? 'field workbench' : 'home base',
              account: progressReport(id, p, slot),
              mostRecent: p.latest[slot] === 1 ? 'worked together' : 'competed'
            }
          : {})
      }
    })
  }
}
