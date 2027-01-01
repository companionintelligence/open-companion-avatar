import { start, accuracy, provenance, stamp, dateLabel } from './activity-session.js'

// No model, tool calls or transcript. Only the selected task and approved
// observation can answer a question. Words are never an action command.
export function answer(task, question) {
  const q = question.toLowerCase().trim()
  const o = task.observation
  const preview = task.status === 'preview'
  const intent = preview ? 'This is a one-time preview.' : 'Your reminder is “' + task.title + '”.'
  if (preview && /\b(returned|finished|completed|done|packed|due|deadline|remind|schedule)\b/.test(q)) {
    return 'This preview has no task to update. You can create a reminder in Memory.'
  }
  if (/\b(returned|finished|completed|done|packed)\b/.test(q)) {
    if (task.status === 'done') return 'This reminder is already done.'
    return intent + (task.status === 'packed' ? ' It is marked packed.' : '') +
      ' Choose a status below and confirm it in Memory.'
  }
  if (/\b(due|deadline|remind|schedule)\b/.test(q)) {
    return intent + (task.dueAt ? ' It is due ' + dateLabel(task.dueAt) + '.' : ' No due date is set.')
  }
  if (/\b(moved|move|missing|gone|removed|stolen|still|current|now|changed)\b/.test(q)) {
    return 'I can’t confirm a change or a current location from this selection.'
  }
  if (!/\b(where|when|what|need|leave|find|locate|show|scan|bring|last|seen|sure|which|evidence|source|why|accurate)\b/.test(q)) {
    return preview ? 'Ask me where or when this item was recorded.' :
      'I can help with the selected reminder, its due date and the last recorded sighting.'
  }
  if (!o) return intent + ' I don’t have a linked sighting. You can check or relink the source in Memory.'
  const scene = '“' + o.label + '” in ' + o.roomName
  if (o.simulated) return intent + ' This simulation shows ' + scene + '. It can’t tell us where the real item is.'
  const prefix = o.simulated === null ? 'Source type unknown. ' : ''
  const timing = o.basis === 'upload'
    ? 'The record for ' + scene + ' was uploaded ' + dateLabel(o.observedAt) + '. Its capture time is unknown.'
    : 'The selected scan recorded ' + scene + ' on ' + dateLabel(o.observedAt) + '.'
  return intent + ' ' + prefix + timing + ' ' + accuracy(o) + '. I can’t tell whether it’s still there.'
}

function render(task, { current, options, byId }) {
  const o = task.observation
  byId('evidence').textContent = o
    ? [provenance(o), 'Revision ' + o.revision, stamp(o), o.label, o.roomName, accuracy(o)].join(' · ')
    : 'Task only. Check the source in Memory to reconnect a sighting.'
  const speech = window.speechSynthesis
  const speak = byId('speak')
  let utterance
  function stop() {
    if (!utterance) return
    utterance.onend = utterance.onerror = null
    utterance = undefined
    speech.cancel()
    speak.textContent = 'Read aloud'
  }
  function localVoice() {
    return speech?.getVoices().find(voice => voice.localService === true && /^en\b/i.test(voice.lang))
  }
  if (speech && window.SpeechSynthesisUtterance) {
    const update = () => { speak.hidden = !localVoice() }
    speech.addEventListener('voiceschanged', update, options)
    update()
    options.signal.addEventListener('abort', stop, { once: true })
    speak.addEventListener('click', () => {
      if (!current() || utterance) return stop()
      const voice = localVoice()
      if (!voice) return update()
      const line = new SpeechSynthesisUtterance(byId('answer').textContent)
      line.voice = voice
      line.lang = voice.lang
      line.onend = line.onerror = () => {
        if (utterance !== line) return
        utterance = undefined
        speak.textContent = 'Read aloud'
      }
      utterance = line
      speak.textContent = 'Stop reading'
      speech.speak(line)
    }, options)
  }
  const question = byId('question')
  byId('answer').textContent = answer(task, 'What do I need before I leave?')
  byId('ask-form').addEventListener('submit', event => {
    event.preventDefault()
    if (!current() || !question.value.trim()) return
    stop()
    byId('answer').textContent = answer(task, question.value)
    question.value = ''
  }, options)
}

if (typeof window !== 'undefined') start(render)
