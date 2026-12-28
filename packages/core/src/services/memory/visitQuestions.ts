import { analyzeAlignment } from './visitAlignment'
import {
  alignmentSummary,
  changeText,
  roomLabel,
  describeComparison,
  isUploadTime,
  uploadNotice,
  usesUploadTimes,
  type Comparison,
  type Visit
} from './spatialVisits'

interface VisitReply {
  text: string
  sources: string[]
}

const words = (input: string) =>
  input
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []
const readable = (visit: Visit) =>
  new Date(visit.observedAt).toLocaleString('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC'
  }) + ' UTC'

/** Only the two authorized records can supply a name, date, position or distance. */
export function answerVisitQuestion(
  result: Comparison,
  prompt: string,
  alignment = analyzeAlignment(result.before, result.after)
): VisitReply {
  const { before, after, changes } = result
  const text = words(prompt).join(' ')
  const name = words(roomLabel(before)).join(' ')
  const roomQuestion = name
    ? (' ' + text + ' ')
        .replace(' my ' + name + ' ', ' the room ')
        .replace(' the ' + name + ' ', ' the room ')
        .trim()
    : text
  const uploads = usesUploadTimes(result)
  const all = changes.map((c) => c.objectId)
  const room = () => ({ text: describeComparison(result, alignment), sources: all })
  if (
    !text ||
    /^(?:what (?:has )?(?:changed|moved)|what s (?:changed|moved|different)|compare (?:the |both )?(?:two )?(?:visits|scans|rooms))(?: (?:here|in (?:this|the) room|between (?:the |these |my )?(?:two )?(?:room )?(?:scans|visits|uploads)))?$/.test(
      roomQuestion
    )
  )
    return room()
  if (/^(?:what (?:is |was )?(?:missing|removed|gone)|what did (?:you|i) (?:miss|remove))/.test(text)) {
    if (uploads) {
      const single = changes.filter((c) => c.status === 'only_before' || c.status === 'only_after')
      return {
        text:
          uploadNotice +
          ' ' +
          (single.length
            ? single
                .slice(0, 3)
                .map((c) => changeText(c, true))
                .join(' ')
            : 'I cannot establish a removal.'),
        sources: single.map((c) => c.objectId)
      }
    }
    const missing = changes.filter((c) => c.status === 'only_before')
    return {
      text: missing.length
        ? 'Only the earlier scan shows ' +
          missing
            .slice(0, 5)
            .map((c) => c.label)
            .join(', ') +
          (missing.length > 5 ? ' and ' + (missing.length - 5) + ' more' : '') +
          '. A missed sighting does not prove removal.'
        : 'No reviewed object was recorded only on the earlier visit. There may be gaps in coverage.',
      sources: missing.map((c) => c.objectId)
    }
  }
  const labels = new Map<string, string[]>()
  for (const visit of [before, after])
    for (const item of visit.objects) {
      const list = labels.get(item.objectId) ?? []
      list.push(words(item.label).join(' '))
      labels.set(item.objectId, list)
    }
  const exact = changes.filter((c) =>
    labels.get(c.objectId)?.some((name) => name && (' ' + text + ' ').includes(' ' + name + ' '))
  )
  const useful = words(text).filter(
    (word) =>
      word.length > 1 &&
      !/^(?:what|when|where|has|was|last|the|my|our|this|did|see|seen|you|show|at|earlier|later|in|is|on|to|do|me|can|find|move|moved|removed|missing|gone|it|how|far|from|first|second|room|scan|visits?)$/.test(
        word
      )
  )
  const selected = exact.length
    ? exact
    : changes.filter((c) =>
        labels
          .get(c.objectId)
          ?.some((name) => useful.length > 0 && useful.every((word) => name.split(' ').includes(word)))
      )
  if (!selected.length)
    return {
      text: 'I can compare these two visits or check a recorded object. Try “What changed?” or use an object name from the list.',
      sources: []
    }
  if (selected.length > 1)
    return {
      text: 'Several records match. Check their evidence below before identifying an object.',
      sources: selected.map((c) => c.objectId)
    }
  const change = selected[0]
  const sources = [change.objectId]
  const describeItem = () => {
    const context =
      change.status === 'unverified' && alignment.mode !== 'shared' ? ' ' + alignmentSummary(alignment) : ''
    return changeText(change, uploads, alignment) + context
  }
  if (uploads) {
    // File order cannot decide the most recent sighting or which position came first.
    const dates = [before, after]
      .map((visit, index) => {
        const item = visit.objects.find((o) => o.objectId === change.objectId)
        if (!item) return ''
        const record = index === 0 ? 'Record A' : 'Record B'
        if (!item.confirmed) return record + ' has an unconfirmed match.'
        return record + (isUploadTime(visit) ? ' was uploaded on ' : ' is dated ') + readable(visit) + '.'
      })
      .filter(Boolean)
    return { text: describeItem() + ' ' + dates.join(' ') + ' ' + uploadNotice, sources }
  }
  const last = change.status === 'only_before' ? before : after
  const sighting = last.objects.find((o) => o.objectId === change.objectId)!
  if (!sighting.confirmed)
    return {
      text:
        'I can’t verify the identity of ' +
        sighting.label +
        ' in the latest matching record. Check the sighting before relying on it.',
      sources
    }
  const lastSeen =
    'The last recorded sighting of ' +
    sighting.label +
    ' in these visits was in ' +
    last.roomName +
    ' on ' +
    readable(last) +
    '.'
  const index =
    change.status === 'only_before'
      ? ' The later scan did not record it. That cannot establish removal.'
      : change.status === 'only_after'
        ? ' It may have been missed earlier.'
        : ''
  if (/\b(?:where|when|last|time|date|find|saw|seen)\b/.test(text)) {
    const location =
      /\b(?:where|find)\b/.test(text) && last.aligned && sighting.positionM && sighting.accuracyM !== null
        ? ' Its recorded room coordinates were ' +
          sighting.positionM.map((n) => n.toFixed(2)).join(', ') +
          ' metres, with ' +
          sighting.accuracyM.toFixed(2) +
          ' m uncertainty.'
        : ''
    return { text: lastSeen + index + location + ' Its current position is unknown.', sources }
  }
  if (/\b(?:missing|gone|removed|lost|remove|disappear|disappeared|still|now)\b/.test(text))
    return { text: lastSeen + index + ' I cannot tell whether it is still there.', sources }
  if (/\b(?:moved|move|changed|shifted|far|compare|happened|distance|change)\b/.test(text)) {
    return { text: describeItem() + ' I compared ' + readable(before) + ' and ' + readable(after) + '.', sources }
  }
  return { text: 'I can check when this object was last seen and whether its position changed.', sources }
}
