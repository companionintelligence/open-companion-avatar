/** Renderer-independent harbour residents. All positions, meetings and physical confirmations come from the host. */
export const residents = ['rose', 'liv', 'felix', 'nadia', 'nell', 'hugo'] as const
export type Resident = (typeof residents)[number]
export type Place = 'home' | 'studio' | 'yard' | 'screen' | 'shop' | 'market'
export const placeNames: Record<Place, string> = {
  home: 'the coastal house',
  studio: 'the film studio',
  yard: 'the broadcast yard',
  screen: 'the woodland screen',
  shop: 'the record shop',
  market: 'the harbour market'
}
export const profiles: Record<Resident, { name: string; role: string; persona: string }> = {
  rose: {
    name: 'Rose',
    role: 'Film archivist',
    persona:
      'Playful, precise and drawn to gaps in the action. Your first exhibition was on fanfold paper. Ask what changes from another angle.'
  },
  liv: {
    name: 'Liv',
    role: 'Community radio DJ',
    persona:
      'Brisk, confident, fond of odd pairings. Your first show opened with a borrowed record from Felix. Surprise the listener.'
  },
  felix: {
    name: 'Felix',
    role: 'Record collector',
    persona:
      'Wry and a little shy. Your mum kept rent receipts in record sleeves. Start with a feeling, then suggest a record.'
  },
  nadia: {
    name: 'Nadia',
    role: 'Radio producer',
    persona:
      'Speak softly and count down in short phrases. An open microphone once caught you unawares. Check every edit twice.'
  },
  nell: {
    name: 'Nell',
    role: 'Market runner',
    persona:
      'Impulsive and generous, always bargaining for one more taste. The neighbours ate every last dumpling last week.'
  },
  hugo: {
    name: 'Hugo',
    role: 'Allotment gardener',
    persona: 'Dry humour. You hate waste, measure portions by the ladle and carry the spoon Maya’s father carved.'
  }
}

export type Routine = { place: Place; activity: string }
type Shift = [from: number, place: Place, activity: string]
const shifts: Record<Resident, Shift[]> = {
  rose: [
    [0, 'home', 'cataloguing a box of old photographs'],
    [7, 'market', 'looking for film tins at the stalls'],
    [9, 'studio', 'cutting a silent scene frame by frame'],
    [13, 'yard', 'collecting harbour sounds with Liv'],
    [16, 'screen', 'checking the projector gate'],
    [21, 'home', 'drying contact sheets']
  ],
  liv: [
    [0, 'home', 'writing tomorrow’s introduction'],
    [6, 'yard', 'checking the first ferry bulletin'],
    [9, 'studio', 'testing sound effects with Rose'],
    [12, 'yard', 'recording the tide against the sea wall'],
    [15, 'shop', 'looking through Felix’s B-sides'],
    [18, 'screen', 'collecting reactions from the front row'],
    [20, 'yard', 'hosting the evening show'],
    [23, 'home', 'reading requests from listeners']
  ],
  felix: [
    [0, 'home', 'sorting a stack of old sleeves'],
    [7, 'market', 'trading spare singles for coffee'],
    [9, 'shop', 'cleaning the listening booth stylus'],
    [12, 'market', 'collecting a parcel of records'],
    [14, 'shop', 'labelling the new arrivals'],
    [18, 'screen', 'loaning a speaker to Rose'],
    [21, 'home', 'checking a list of missing records']
  ],
  nadia: [
    [0, 'home', 'editing the overnight bulletin'],
    [6, 'yard', 'testing the weather microphone'],
    [10, 'shop', 'checking the needle on the spare deck'],
    [12, 'yard', 'marking the splice on a reel'],
    [16, 'studio', 'matching frame numbers to the tape'],
    [19, 'yard', 'counting down to the live slot'],
    [22, 'home', 'logging calls from the harbour']
  ],
  nell: [
    [0, 'home', 'folding dumplings for tomorrow'],
    [6, 'market', 'putting out the first baskets'],
    [10, 'shop', 'delivering Felix’s lunch'],
    [11, 'market', 'weighing pears for the stall'],
    [15, 'yard', 'bringing soup to the recording crew'],
    [17, 'screen', 'selling warm dumplings at the gate'],
    [20, 'home', 'setting an extra place for the driver']
  ],
  hugo: [
    [0, 'home', 'sorting the seed jars'],
    [5, 'market', 'unloading the allotment cart'],
    [8, 'home', 'watering the kitchen herbs'],
    [11, 'market', 'dividing the harvest into equal shares'],
    [14, 'screen', 'trimming the hedge by the seats'],
    [17, 'market', 'collecting leftovers for stock'],
    [19, 'home', 'soaking beans for tomorrow']
  ]
}
const invitations: Record<Resident, string> = {
  rose: 'Hold your hands just there. What does a handshake sound like?',
  liv: 'Quick, before the tide turns. Which sound would you send out over the water?',
  felix: 'Brought me a feeling? I might have a record for it.',
  nadia: 'One, two. Can you hear the gulls behind my voice?',
  nell: 'Try a pear while I count. I’m better at bargaining than arithmetic.',
  hugo: 'One ladle left. Shall we save it for someone coming off the boat?'
}
export type Memory = {
  id: string
  text: string
  kind: 'note' | 'conversation' | 'choice' | 'private' | 'witness' | 'gossip'
  from?: Resident
}
type Entry = Memory & { topic?: string; hops?: number; news?: string; at: number }
type Answer = 0 | 1
type Save = {
  day: number
  serial: number
  chapter: number
  choices: Answer[]
  entries: Record<Resident, Entry[]>
  heard: Record<Resident, string[]>
}
export type Story = {
  step: number
  host: Resident
  place: Place
  title: string
  line: string
  choices: [string, string] | []
  bond: string
}
type Scene = Pick<Story, 'host' | 'title' | 'place' | 'line'> & {
  choices: [string, string]
  outcomes: [string, string]
  news: [string, string]
}
// Adapted from the Studio → Record Shop stop sequence in OpenCompanion visitStories.
// Retain the rivalry ending and keep the public account separate from the private take.
const beats: Scene[] = [
  {
    host: 'rose',
    place: 'studio',
    title: 'A scene for radio',
    line: 'Liv wants my silent film for her radio show. Can you help us describe a handshake without words?',
    choices: ['Brush our sleeves together', 'Challenge Liv with record sleeves'],
    outcomes: [
      'We heard a rustle, a pause, then a tap. The pause sounded almost shy.',
      'Liv won with two paper sleeves. The second one hesitated before it answered.'
    ],
    news: [
      'Rose and Liv found the sound of a handshake in two coat sleeves.',
      'Liv won the sound contest with two paper sleeves.'
    ]
  },
  {
    host: 'liv',
    place: 'yard',
    title: 'A sound off the water',
    line: 'Will you help Rose and me record a reply to that shy handshake in the harbour yard?',
    choices: ['Wait for the seawall to answer', 'Race the tide against the horn'],
    outcomes: [
      'We caught two soft slaps against the wall. Even the harbour took its time answering.',
      'The water won. The horn sounded like somebody wanted their hand back.'
    ],
    news: [
      'The new radio scene uses the slap of water against the harbour wall.',
      'The tide beat the horn in the sound contest.'
    ]
  },
  {
    host: 'rose',
    place: 'screen',
    title: 'A pause in the woods',
    line: 'Can you help Liv and me line the harbour sounds up with the woodland screening?',
    choices: ['Wait one beat before the reply', 'Let Liv try with her eyes shut'],
    outcomes: [
      'We let the water answer a beat late. The whole audience reached out at once.',
      'Liv missed by one beat. The audience laughed, so we kept the delay.'
    ],
    news: ['The audience reached out during the screening.', 'The crowd convinced Rose to keep Liv’s timing slip.']
  },
  {
    host: 'liv',
    place: 'shop',
    title: 'Side B for two',
    line: 'Rose has the final cut. Will you help us choose a record to follow the handshake on air?',
    choices: ['Pick a duet together', 'See whose oddest pick gets calls'],
    outcomes: [
      'We played a duet. Two old friends rang from opposite sides of the harbour.',
      'Rose’s oddball pick won. Our first caller wanted to know who played the sea.'
    ],
    news: [
      'Two old friends rang the show from opposite sides of the harbour.',
      'Someone rang the show to ask who played the sea.'
    ]
  },
  {
    host: 'nadia',
    place: 'yard',
    title: 'Ten seconds off air',
    line: 'The late bulletin needs a clean bell. I can splice the tape, or we can wait and record the next ferry. Your call.',
    choices: ['Splice in the clean bell', 'Delay for a fresh take'],
    outcomes: [
      'We aired the bell on time. The first boat answered with a blast of its horn.',
      'We held the bulletin. Rose introduced the film herself while we recorded the ferry.'
    ],
    news: [
      'The evening bulletin opened with the bell. A boat answered.',
      'The bulletin ran late and Rose introduced the film herself.'
    ]
  }
]
const rival: Scene = {
  host: 'liv',
  place: 'shop',
  title: 'A scratch on the handshake',
  line: 'Rose calls the crackle on my record a mistake. Will you listen to both cuts with us at the turntable?',
  choices: ['Keep one crackle', 'Count the votes for a clean cut'],
  outcomes: [
    'We kept one crackle. Rose called it the sound of working up the courage to say hello.',
    'Nine callers picked the clean cut. I’ve challenged Rose to try a street recording next.'
  ],
  news: ['The winning cut kept one crackle before the handshake.', 'Nine listeners called to vote for the clean cut.']
}
// A saved choice names the action and its outcome, but often omits the question
// it answered. Reconnect only an exact, still-retained choice to its public
// scene. Story progress alone must never resurrect a forgotten decision.
export function completedScene(text: string) {
  for (const scene of [...beats, rival]) {
    for (const choice of [0, 1] as const) {
      const action = scene.choices[choice]
      if (text === 'You chose “' + action + '”. ' + scene.outcomes[choice]) {
        return {
          subject: scene === beats[0] ? 'The sound we picked for a handshake in Rose’s silent film' : scene.line,
          visitorChoice: action,
          result: scene.news[choice],
          experience: scene.outcomes[choice]
        }
      }
    }
  }
}

const bondOf = (answers: Answer[]) => {
  const score = answers.slice(0, 4).reduce<number>((n, a) => Math.max(-2, Math.min(2, n + (a === 0 ? 1 : -1))), 0)
  return {
    score,
    label:
      score === 0
        ? answers.length
          ? 'Truce'
          : 'Getting acquainted'
        : ['Fierce rivals', 'Friendly rivals', '', 'Friends', 'Close friends'][score + 2]!
  }
}
const sceneFor = (answers: Answer[]) =>
  answers.length === 3 && bondOf(answers).score < 0 ? rival : beats[answers.length]
const slots = <T>(make: () => T): Record<Resident, T> => ({
  rose: make(),
  liv: make(),
  felix: make(),
  nadia: make(),
  nell: make(),
  hugo: make()
})
const harbourDay = (time: number) => {
  const date = new Date(time)
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)
}
const dailyNews: [Resident, string][] = [
  ['felix', 'Felix found a ferry ticket hidden in the sleeve of a second-hand duet.'],
  ['nell', 'Nell is testing a pear dumpling for the late screening.'],
  ['rose', 'Rose spotted a reflection of the lighthouse in the edge of a film frame.'],
  ['hugo', 'Hugo has enough spare bean seedlings to plant a whole second row.'],
  ['liv', 'Liv has a request for a song from every boat in the harbour.'],
  ['felix', 'Felix found a postcard from the island tucked inside a record box.'],
  ['nell', 'Nell is swapping a bowl of soup for a story from the night shift.']
]
const fresh = (now: number): Save => ({
  day: harbourDay(now),
  serial: 0,
  chapter: 0,
  choices: [],
  entries: slots(() => []),
  heard: slots(() => [])
})
const key = 'opencompanion.lantern-quay.life.v1'
const clean = (s: string) => s.trim().replace(/\s+/g, ' ').slice(0, 384)
const shareFor = 48 * 60 * 60 * 1000
const limit = 36
function validEntry(e: Entry) {
  return (
    e &&
    typeof e.id === 'string' &&
    typeof e.text === 'string' &&
    e.text.length <= 900 &&
    Number.isFinite(e.at) &&
    ['note', 'conversation', 'choice', 'private', 'witness', 'gossip'].includes(e.kind) &&
    (e.from === undefined || residents.includes(e.from)) &&
    (e.news === undefined ||
      (typeof e.news === 'string' &&
        e.news.length <= 200 &&
        (e.kind === 'witness' || e.kind === 'gossip' || e.kind === 'choice') &&
        typeof e.topic === 'string' &&
        [0, 1, 2].includes(e.hops ?? -1)))
  )
}
function read(storage: Storage | null): Save | undefined {
  try {
    const raw = storage?.getItem(key)
    if (!raw || raw.length > 400000) return
    const v: Save = JSON.parse(raw)
    if (!Number.isSafeInteger(v.day)) return
    if (!Number.isSafeInteger(v.serial) || v.serial < 0 || !Number.isSafeInteger(v.chapter) || v.chapter < 0) return
    if (!Array.isArray(v.choices) || v.choices.length > beats.length || !v.choices.every((n) => n === 0 || n === 1))
      return
    for (const id of residents) {
      const rows = v.entries[id],
        heard = v.heard[id]
      if (
        !Array.isArray(rows) ||
        rows.length > limit ||
        !rows.every(validEntry) ||
        !Array.isArray(heard) ||
        heard.length > 64 ||
        !heard.every((t) => typeof t === 'string')
      )
        return
    }
    return v
  } catch {
    return
  }
}
function defaultStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

export class HarbourLife {
  private state: Save
  private readonly storage: Storage | null
  private readonly offset: number
  private generation = 0
  constructor(storage: Storage | null = defaultStorage(), now = Date.now()) {
    this.storage = storage
    this.offset = now - Date.now()
    const saved = read(storage)
    this.state = saved ?? fresh(now)
    if (!saved) this.opening()
    else this.morning()
  }
  private now() {
    return Date.now() + this.offset
  }
  // On a new local day, one neighbour has something new to share. There is
  // no replay of skipped days, no inferred player action and no model request.
  private morning() {
    const day = harbourDay(this.now())
    if (day <= this.state.day) return
    this.state.day = day
    const [id, news] = dailyNews[((day % dailyNews.length) + dailyNews.length) % dailyNews.length]!
    this.add(id, { kind: 'witness', text: news, topic: 'day-' + day, hops: 0, news })
    this.save()
  }
  private opening() {
    this.add('rose', {
      kind: 'witness',
      text: 'I hung a white sheet at the woodland screen for our film.',
      topic: 'sheet',
      hops: 0,
      news: 'Rose hung a sheet at the woodland screen for her silent film.'
    })
    this.add('hugo', {
      kind: 'witness',
      text: 'I left the first basket of pears for Nell.',
      topic: 'pears',
      hops: 0,
      news: 'Hugo saved the first basket of pears for Nell.'
    })
  }
  private save() {
    try {
      this.storage?.setItem(key, JSON.stringify(this.state))
    } catch {
      /* Session memory still works on devices with storage disabled. */
    }
  }
  private add(id: Resident, entry: Omit<Entry, 'id' | 'at'>, at = this.now()) {
    const rows = this.state.entries[id]
    rows.push({ ...entry, at, id: String(++this.state.serial) })
    if (entry.topic) {
      const known = this.state.heard[id]
      known.push(entry.topic)
      if (known.length > 64) known.shift()
    }
    // Keep a busy chat from crowding out commitments and notes.
    if (entry.kind === 'conversation' && rows.filter((r) => r.kind === 'conversation').length > 5) {
      rows.splice(
        rows.findIndex((r) => r.kind === 'conversation'),
        1
      )
    }
    if (rows.length > limit) rows.shift()
  }
  routine(id: Resident, hour: number): Routine {
    const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12
    const [, place, activity] = shifts[id].findLast(([from]) => h >= from)!
    return { place, activity }
  }
  story(): Story {
    const answers = this.state.choices,
      step = answers.length
    const bond = bondOf(answers).label
    const scene = sceneFor(answers)
    if (!scene)
      return {
        step,
        bond,
        place: 'yard',
        host: 'nadia',
        title: answers.at(-1) === 0 ? 'The bell on time' : 'The late bulletin',
        line: beats[4]!.outcomes[answers[4]!],
        choices: []
      }
    return {
      step,
      bond,
      host: scene.host,
      title: scene.title,
      line: scene.line,
      place: scene.place,
      choices: [...scene.choices]
    }
  }
  /** Called after a verified local action. Only the participants and explicit nearby witnesses learn the result. */
  choose(choice: Answer, witnesses: readonly Resident[] = []): string {
    const step = this.state.choices.length,
      scene = sceneFor(this.state.choices)
    if (!scene || !(choice === 0 || choice === 1)) return ''
    const outcome = scene.outcomes[choice],
      topic = this.state.chapter + '-' + step
    const participants: Resident[] = step === 4 ? ['liv', 'nadia'] : ['rose', 'liv']
    const news = scene.news[choice]
    for (const id of participants) {
      this.add(id, {
        kind: 'choice',
        text: 'You chose “' + scene.choices[choice] + '”. ' + outcome,
        topic,
        hops: 0,
        news
      })
      if (step === 4)
        this.add(id, {
          kind: 'private',
          text: 'Liv’s laugh before the bell stayed off air. Only Liv and Nadia heard that part of the original tape.'
        })
    }
    for (const id of new Set(witnesses)) {
      if (residents.includes(id) && !participants.includes(id))
        this.add(id, { kind: 'witness', text: news, topic, hops: 0, news })
    }
    this.state.choices.push(choice)
    this.save()
    return outcome
  }
  /** A physical meeting can transfer one public fact. Notes and conversation text never become news. */
  meet(a: Resident, b: Resident): string | undefined {
    if (a === b) return
    this.morning()
    const now = this.now()
    const report = this.state.entries[a].findLast(
      (e) =>
        e.topic &&
        e.news &&
        e.hops !== undefined &&
        e.hops < 2 &&
        now >= e.at &&
        now - e.at < shareFor &&
        !this.state.heard[b].includes(e.topic)
    )
    if (!report || !report.news || !report.topic) return
    const via = report.from ? 'I heard this from ' + profiles[report.from].name + '. ' : 'I was there. '
    const speaker = profiles[a].name
    const attribution = report.from
      ? speaker + ' heard this from ' + profiles[report.from].name + '. '
      : speaker + ' told me. '
    this.add(
      b,
      {
        kind: 'gossip',
        text: attribution + report.news,
        news: report.news,
        topic: report.topic,
        from: a,
        hops: (report.hops ?? 0) + 1
      },
      report.at
    )
    this.save()
    return via + report.news
  }
  greet(id: Resident, hour: number, place?: Place): string {
    const plan = this.routine(id, hour),
      last = this.state.entries[id].findLast((e) => e.kind === 'note' || e.kind === 'choice' || e.kind === 'gossip')
    if (last?.kind === 'note') return 'I remember what you told me. Shall we pick up where we left off?'
    if (last) return last.text
    const story = this.story()
    if (story.host === id && story.place === (place ?? plan.place)) return story.line
    return (place && place !== plan.place ? '' : 'I’m ' + plan.activity + '. ') + invitations[id]
  }
  memories(id: Resident): Memory[] {
    return this.state.entries[id]
      .map(({ id, text, kind, from }) => ({ id, text, kind, ...(from ? { from } : {}) }))
      .reverse()
  }
  remember(id: Resident, text: string) {
    const note = clean(text)
    if (!note) return
    this.add(id, { kind: 'note', text: note })
    this.save()
  }
  /** An edit supersedes any pending inference and becomes a private note. */
  correct(id: Resident, memoryId: string, replacement: string) {
    const row = this.state.entries[id].find((e) => e.id === memoryId)
    if (!row) return
    this.forget(id, memoryId)
    this.remember(id, replacement)
  }
  forget(id: Resident, memoryId: string) {
    const rows = this.state.entries[id]
    const index = rows.findIndex((e) => e.id === memoryId)
    if (index < 0) return
    this.generation++
    // Later dialogue may paraphrase a deleted fact. Clear that conversational
    // context without removing other decisions, notes or eyewitness accounts.
    this.state.entries[id] = rows.filter((e, i) => i < index || (i > index && e.kind !== 'conversation'))
    this.save()
  }
  get revision() {
    return this.generation
  }
  recordTurn(id: Resident, question: string, reply: string) {
    this.add(id, {
      kind: 'conversation',
      text: 'Visitor said “' + clean(question) + '” ' + profiles[id].name + ' replied “' + clean(reply) + '”'
    })
    this.save()
  }
  restartStory() {
    this.generation++
    this.state.chapter++
    this.state.choices = []
    this.save()
  }
  reset() {
    this.generation++
    this.state = fresh(this.now())
    this.opening()
    try {
      this.storage?.removeItem(key)
    } catch {
      /* In-memory reset already took effect. */
    }
  }
}
