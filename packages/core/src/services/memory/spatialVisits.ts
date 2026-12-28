import { portalAccountSession } from '../account/portalAccountSession'
import { defaultHttpTransport } from '../account/httpTransport'
import { analyzeAlignment, type Alignment } from './visitAlignment'
import { appsUrl, parseMemoryLookup } from './memoryLookup'

export interface Observation {
  objectId: string
  label: string
  confirmed: boolean
  positionM: [number, number, number] | null
  accuracyM: number | null
  evidenceId: string | null
}

interface VisitIdentity {
  placeId: string
  placeName: string
  roomId: string
  roomName: string
  visitId: string
  observedAt: string
  revision: number
}

export interface VisitSummary extends VisitIdentity {
  objectCount: number
}

export interface Visit extends VisitIdentity {
  aligned: boolean
  frameId: string | null
  objects: Observation[]
}

export interface VisitPage {
  visits: VisitSummary[]
  nextCursor: string | null
}

interface Change {
  objectId: string
  label: string
  status: 'moved' | 'within_error' | 'unverified' | 'only_before' | 'only_after'
  distanceM: number | null
}

export interface Comparison {
  before: Visit
  after: Visit
  changes: Change[]
}

const id = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)
const label = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 160 && v.trim().length > 0 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(v)
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const accuracy = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1e6
const invalid = () => new Error('Memory returned inconsistent visits. Refresh and try again.')

function validIdentity(v: unknown): v is VisitIdentity & Record<string, unknown> {
  return (
    record(v) &&
    id(v.visitId) &&
    id(v.roomId) &&
    id(v.placeId) &&
    label(v.roomName) &&
    label(v.placeName) &&
    typeof v.observedAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v.observedAt) &&
    Number.isFinite(Date.parse(v.observedAt)) &&
    typeof v.revision === 'number' &&
    Number.isSafeInteger(v.revision) &&
    v.revision >= 1
  )
}

function validVisit(v: unknown): v is Visit {
  return (
    validIdentity(v) &&
    typeof v.aligned === 'boolean' &&
    (id(v.frameId) || (!v.aligned && v.frameId === null)) &&
    Array.isArray(v.objects) &&
    v.objects.length <= 200 &&
    v.objects.every(
      (o) =>
        record(o) &&
        id(o.objectId) &&
        label(o.label) &&
        typeof o.confirmed === 'boolean' &&
        (o.positionM === null ||
          (Array.isArray(o.positionM) &&
            o.positionM.length === 3 &&
            [...o.positionM].every((n) => typeof n === 'number' && Math.abs(n) <= 1e6))) &&
        (o.accuracyM === null || accuracy(o.accuracyM)) &&
        (o.evidenceId === null || id(o.evidenceId))
    ) &&
    new Set(v.objects.map((o) => o.objectId)).size === v.objects.length
  )
}

// Keep only picker fields, even when an older server returns complete visits.
export function visitSummary(visit: Visit | VisitSummary): VisitSummary {
  const { visitId, revision, observedAt, placeId, placeName, roomId, roomName } = visit
  const objectCount = 'objects' in visit ? visit.objects.length : visit.objectCount
  return { visitId, revision, observedAt, placeId, placeName, roomId, roomName, objectCount }
}

function validSummary(v: unknown): v is VisitSummary {
  return (
    validIdentity(v) &&
    !('objects' in v) &&
    !('aligned' in v) &&
    !('frameId' in v) &&
    typeof v.objectCount === 'number' &&
    Number.isInteger(v.objectCount) &&
    v.objectCount >= 0 &&
    v.objectCount <= 200
  )
}

export function parseVisits(raw: unknown, summaries = false): VisitPage {
  if (
    !record(raw) ||
    !Array.isArray(raw.visits) ||
    raw.visits.length > 50 ||
    !(
      raw.nextCursor === null ||
      (typeof raw.nextCursor === 'string' && raw.nextCursor.length > 0 && raw.nextCursor.length <= 2048)
    )
  )
    throw invalid()
  const visits = raw.visits.map((value: unknown) => {
    if (summaries && validSummary(value)) return visitSummary(value)
    if (!summaries && validVisit(value)) return visitSummary(value)
    throw invalid()
  })
  if (new Set(visits.map((v) => v.visitId)).size !== visits.length) throw invalid()
  return { visits, nextCursor: raw.nextCursor }
}

export function earlier(a: VisitIdentity, b: VisitIdentity): boolean {
  return (
    a.placeId === b.placeId &&
    a.roomId === b.roomId &&
    a.visitId !== b.visitId &&
    Date.parse(a.observedAt) < Date.parse(b.observedAt)
  )
}

function matchesSelection(actual: Visit, selected: VisitSummary | Visit): boolean {
  const expected = visitSummary(selected)
  return (
    actual.visitId === expected.visitId &&
    actual.placeId === expected.placeId &&
    actual.roomId === expected.roomId &&
    actual.placeName === expected.placeName &&
    actual.roomName === expected.roomName &&
    actual.revision === expected.revision &&
    Date.parse(actual.observedAt) === Date.parse(expected.observedAt) &&
    actual.objects.length === expected.objectCount
  )
}

// Check correspondence before narrating. A model, an object label and an approximate map pin
// cannot supply a missing link, scale or alignment.
function measuredChanges(before: Visit, after: Visit): Change[] {
  const a = new Map(before.objects.map((o) => [o.objectId, o]))
  const b = new Map(after.objects.map((o) => [o.objectId, o]))
  const ids = new Set([...a.keys(), ...b.keys()])
  return [...ids].sort().map((objectId): Change => {
    const x = a.get(objectId)
    const y = b.get(objectId)
    let status: Change['status'] = !x ? 'only_after' : !y ? 'only_before' : 'unverified'
    let distanceM: number | null = null
    if (
      x?.confirmed &&
      y?.confirmed &&
      before.aligned &&
      after.aligned &&
      before.frameId === after.frameId &&
      x.positionM &&
      y.positionM &&
      x.accuracyM !== null &&
      y.accuracyM !== null
    ) {
      const [u, v, w] = x.positionM
      const [r, s, t] = y.positionM
      distanceM = Math.hypot(u - r, v - s, w - t)
      status = distanceM >= 0.15 && distanceM > x.accuracyM + y.accuracyM ? 'moved' : 'within_error'
    }
    return { objectId, label: (y ?? x)!.label, status, distanceM }
  })
}

export function parseComparison(raw: unknown, first: Visit | VisitSummary, second: Visit | VisitSummary): Comparison {
  if (!record(raw) || !validVisit(raw.before) || !validVisit(raw.after) || !Array.isArray(raw.changes)) throw invalid()
  const { before, after } = raw
  if (!earlier(before, after) || !matchesSelection(before, first) || !matchesSelection(after, second)) throw invalid()
  const expected = new Map(measuredChanges(before, after).map((change) => [change.objectId, change]))
  if (raw.changes.length !== expected.size) throw invalid()
  const changes = raw.changes.map((c): Change => {
    if (!record(c) || !id(c.objectId) || !label(c.label)) throw invalid()
    const change = expected.get(c.objectId)
    if (
      !change ||
      (c.label !== change.label && !before.objects.some((o) => o.objectId === c.objectId && o.label === c.label))
    )
      throw invalid()
    expected.delete(c.objectId)
    const { status, distanceM } = change
    if (
      status !== c.status ||
      (distanceM === null
        ? c.distanceM !== null
        : typeof c.distanceM !== 'number' || !Number.isFinite(c.distanceM) || Math.abs(c.distanceM - distanceM) > 1e-6)
    )
      throw invalid()
    return { objectId: c.objectId, label: c.label, status, distanceM }
  })
  return { before, after, changes }
}

const only = (value: object, fields: string[]) =>
  Object.keys(value).length === fields.length && fields.every((key) => Object.hasOwn(value, key))

// Match Memory's strict export schema. Discard map coordinates before retaining any file data.
function fileVisit(value: unknown, selection: boolean): Visit {
  if (
    !validVisit(value) ||
    !only(value, [
      'visitId',
      'revision',
      'placeId',
      'placeName',
      'roomId',
      'roomName',
      'observedAt',
      'aligned',
      'frameId',
      'objects'
    ])
  )
    throw invalid()
  const { observedAt, revision, placeName, roomName } = value
  if (
    revision > 2147483647 ||
    observedAt.startsWith('0000') ||
    new Date(observedAt).toISOString().slice(0, 19) !== observedAt.slice(0, 19)
  )
    throw invalid()
  for (const name of [placeName, roomName, ...value.objects.map((o) => o.label)]) {
    if (name.trim() !== name || /[\p{Cs}]/u.test(name)) throw invalid()
  }
  const objects = value.objects.map((o) => {
    if (
      !only(o, ['objectId', 'label', 'confirmed', 'positionM', 'accuracyM', 'earth', 'evidenceId']) ||
      !('earth' in o)
    )
      throw invalid()
    const { earth, ...sighting } = o
    if (
      selection &&
      (earth !== null || o.evidenceId !== null || (o.positionM && Object.keys(o.positionM).length !== 3))
    )
      throw invalid()
    if (
      earth !== null &&
      !(
        record(earth) &&
        only(earth, ['lat', 'lng', 'accuracyM', 'approximate']) &&
        typeof earth.lat === 'number' &&
        Math.abs(earth.lat) <= 90 &&
        typeof earth.lng === 'number' &&
        Math.abs(earth.lng) <= 180 &&
        typeof earth.approximate === 'boolean' &&
        (accuracy(earth.accuracyM) || (earth.approximate && earth.accuracyM === null))
      )
    )
      throw invalid()
    return sighting
  })
  if (Object.keys(value.objects).length !== objects.length) throw invalid()
  return { ...value, objects }
}

export async function readVisitFile(file: File): Promise<Comparison> {
  if (!file.size || file.size > 1024 * 1024) throw invalid()
  return parsePair(JSON.parse(await file.text()), false)
}

/** Only the two redacted records are accepted on a temporary review port. */
export function parseVisitSelection(raw: unknown): Comparison {
  // MessagePort also supports sparse arrays and extra properties on arrays.
  // Validate structure and all array bounds before measuring serialized size.
  const result = parsePair(raw, true)
  if (new Blob([JSON.stringify(raw)]).size > 1024 * 1024) throw invalid()
  return result
}

function parsePair(raw: unknown, selection: boolean): Comparison {
  if (
    !record(raw) ||
    !only(raw, ['schema', 'visits']) ||
    raw.schema !== 'companion.visits.v1' ||
    !Array.isArray(raw.visits) ||
    raw.visits.length !== 2 ||
    Object.keys(raw.visits).length !== 2
  )
    throw invalid()
  const before = fileVisit(raw.visits[0], selection)
  const after = fileVisit(raw.visits[1], selection)
  if (!earlier(before, after)) throw invalid()
  return { before, after, changes: measuredChanges(before, after) }
}

// Scan v1 encodes upload dates in the exact suffix on each record independently.
const uploadMarker = ' · upload times'
export const isUploadTime = (visit: Pick<Visit, 'roomName'>) => visit.roomName.endsWith(uploadMarker)
export const usesUploadTimes = ({ before, after }: Comparison) => isUploadTime(before) || isUploadTime(after)
export const uploadNotice =
  'Upload times show when files arrived. They cannot tell us when or in what order the scans were taken.'
export const roomLabel = (visit: Pick<Visit, 'roomName'>) =>
  isUploadTime(visit) ? visit.roomName.slice(0, -uploadMarker.length) : visit.roomName

// Render the local analysis alongside the original, validated v1 verdict.
// An automatically fitted frame can never upgrade a verdict to "moved".
function distanceText(metres: number) {
  if (metres < 0.0005) return metres === 0 ? '0 cm' : 'less than 0.1 cm'
  return metres < 1 ? (metres * 100).toFixed(1) + ' cm' : metres.toFixed(2) + ' m'
}

export function alignmentSummary(alignment: Alignment) {
  switch (alignment.mode) {
    case 'shared':
      return 'Both visits use the same room coordinates.'
    case 'automatic':
      return (
        'I aligned the scans using ' +
        alignment.inliers +
        ' of ' +
        alignment.matched +
        ' matched landmarks. Their root mean square error was ' +
        distanceText(alignment.rmsM!) +
        '. This assumes those landmarks stayed fixed.'
      )
    case 'insufficient':
      return 'I need at least four well-spaced matching landmarks to align these scans.'
    case 'ambiguous':
      return 'The landmarks don’t agree on a reliable alignment. I can’t compare positions.'
  }
}

export function changeText(change: Change, neutral = false, alignment?: Alignment): string {
  if (neutral && (change.status === 'only_before' || change.status === 'only_after')) {
    return (
      change.label +
      ' · Seen only in record ' +
      (change.status === 'only_before' ? 'A' : 'B') +
      '. A missed sighting does not prove removal.'
    )
  }
  switch (change.status) {
    case 'moved':
      return change.label + ' moved ' + change.distanceM!.toFixed(2) + ' m between sightings.'
    case 'within_error':
      return (
        change.label +
        ' · Recorded positions differ by ' +
        distanceText(change.distanceM!) +
        '. No movement beyond the measurement threshold.'
      )
    case 'only_before':
      return change.label + ' · Only seen on the earlier visit. It may have been missed later.'
    case 'only_after':
      return change.label + ' · Only seen on the later visit. It may have been missed earlier.'
    case 'unverified': {
      const point = alignment?.points.find((p) => p.objectId === change.objectId)
      if (point?.distanceM == null) return change.label + ' · The match or placement could not be verified.'
      const gap = distanceText(point.distanceM)
      if (point.status === 'estimated')
        return (
          change.label +
          ' · Possible movement of ' +
          gap +
          ' after automatic alignment. Check both sightings to confirm.'
        )
      const positions = alignment?.mode === 'automatic' ? 'After automatic alignment, positions' : 'Recorded positions'
      return (
        change.label +
        ' · ' +
        positions +
        ' differ by ' +
        gap +
        '. ' +
        (point.uncertaintyM === null ? 'Measurement accuracy is unknown. ' : '') +
        'I can’t confirm movement.'
      )
    }
  }
}

export function describeComparison(
  result: Comparison,
  alignment = analyzeAlignment(result.before, result.after)
): string {
  const { before, changes } = result
  const byId = new Map(changes.map((c) => [c.objectId, c]))
  const points = alignment.points.filter((p) => byId.has(p.objectId) && p.distanceM !== null)
  const moved = changes.filter((c) => c.status === 'moved')
  const estimates = points.filter((p) => p.status === 'estimated')
  const review = (estimates.length ? estimates : points)
    .sort((a, b) => b.distanceM! - a.distanceM!)
    .slice(0, 3)
    .map((p) => byId.get(p.objectId)!.label + ' ' + distanceText(p.distanceM!))
    .join(', ')
  const summary = ['I compared two visits to ' + roomLabel(before) + '.']
  if (usesUploadTimes(result)) summary.push(uploadNotice)
  if (moved.length) {
    summary.push(...moved.slice(0, 3).map((c) => changeText(c)))
    if (moved.length > 3) summary.push('See the list for ' + (moved.length - 3) + ' more.')
  } else {
    summary.push('I can’t confirm any movement between these visits.')
    if (changes.length) summary.push(alignmentSummary(alignment))
    if (review) {
      summary.push(
        (estimates.length ? 'Possible movement to check — ' : 'Recorded position differences — ') + review + '.'
      )
      if (points.some((p) => p.uncertaintyM === null)) summary.push('Some measurements have unknown accuracy.')
    }
  }
  if (points.length < changes.length) summary.push('Some sightings cannot be compared.')
  return summary.join(' ')
}

export function exploreLink(app: 'Compass' | 'Atlas', { before, after }: Comparison): string {
  const root = app === 'Compass' ? 'https://xr.ci.computer/' : 'https://atlas.ci.computer/'
  return root + '#spatial?before=' + before.visitId + '&after=' + after.visitId
}

export function spatialBase(value: string): string {
  const error = new Error('Use a trusted HTTPS Memory origin, optionally ending in /api.')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw error
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
    !/^\/(?:api\/?)?$/.test(url.pathname)
  )
    throw error
  return url.origin + '/api/v1/spatial'
}

type Direct = { url: string; token: string } | { url: string; username: string; password: string }

async function authenticate(base: string, direct: Extract<Direct, { username: string }>, signal: AbortSignal) {
  const endpoint = new URL('/api/authenticate', base).href
  const transport = defaultHttpTransport()
  const csrf = await transport.request({ method: 'GET', url: endpoint + '/csrf', privateRequest: true, signal })
  signal.throwIfAborted()
  if (csrf.status !== 200 || !record(csrf.body) || typeof csrf.body.csrfToken !== 'string' || !csrf.body.csrfToken)
    throw invalid()
  const response = await transport.request({
    method: 'POST',
    url: endpoint,
    signal,
    privateRequest: true,
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.body.csrfToken },
    body: JSON.stringify({ username: direct.username, password: direct.password })
  })
  signal.throwIfAborted()
  if (response.status !== 200 || !record(response.body) || typeof response.body.accessToken !== 'string')
    throw invalid()
  return response.body.accessToken
}

async function read(url: string, token: string, signal: AbortSignal, accountId?: string): Promise<unknown> {
  signal.throwIfAborted()
  const result = await defaultHttpTransport().request({
    method: 'GET',
    url,
    signal,
    privateRequest: true,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      ...(accountId && { 'X-Spatial-Account': accountId })
    }
  })
  signal.throwIfAborted()
  if (result.status === 401 || result.status === 403) throw new Error('Access expired or was withdrawn. Connect again.')
  if (result.status !== 200)
    throw new Error('Could not read this Memory. Check its version, address and permission for this app.')
  return result.body
}

type RequestedPair = { before: string; after: string }

/** These identifiers only select records within the already authenticated account. */
export function linkedVisits(hash: string): RequestedPair | null {
  if (!hash.startsWith('#spatial')) return null
  const match = /^#spatial\?before=([0-9a-f]{32})&after=([0-9a-f]{32})$/.exec(hash)
  if (!match || match[1] === match[2]) throw invalid()
  return { before: match[1], after: match[2] }
}

export interface SpatialReader {
  host: string
  readonly canAsk: boolean
  list(cursor?: string): Promise<VisitPage>
  linked(pair: RequestedPair): Promise<Comparison>
  compare(first: VisitSummary, second: VisitSummary): Promise<Comparison>
  ask(pair: Comparison, prompt: string): Promise<{ text: string; sources: string[] } | null>
}

/** One in-memory capability per open panel and persona. The account is derived from the
 * authenticated server response and pinned for all subsequent reads, even across pagination. */
export async function openSpatialReader(signal: AbortSignal, direct?: Direct): Promise<SpatialReader> {
  let token: string
  let base: string
  if (direct) {
    base = spatialBase(direct.url)
    token = 'token' in direct ? direct.token.trim() : await authenticate(base, direct, signal)
    if (!/^[A-Za-z0-9._~-]{12,16384}$/.test(token)) throw new Error('Enter a temporary Memory session token.')
  } else {
    const audience = portalAccountSession.memoryAudience()
    const bearer = await portalAccountSession.getAccessToken({ signal })
    if (!audience || !bearer) throw new Error('Sign in again and select the Memory you want to read.')
    // Discovery must match the grant. Never send a Portal bearer to a user-entered address.
    const match = parseMemoryLookup(await read(appsUrl(), bearer, signal), audience)
    if (!match.ok || audience !== portalAccountSession.memoryAudience())
      throw new Error('Could not find the Memory approved for this sign-in.')
    base = spatialBase(match.memory.url)
    token = bearer
  }
  const session = await read(base + '/session', token, signal)
  if (
    !record(session) ||
    session.version !== 1 ||
    session.canRead !== true ||
    (session.canSummarize !== undefined && typeof session.canSummarize !== 'boolean') ||
    typeof session.accountId !== 'string' ||
    !/^[\w-]{1,128}$/.test(session.accountId)
  )
    throw new Error('This Memory has not granted visit access.')
  const accountId = session.accountId
  const summaries = session.canSummarize === true
  const canAsk = session.canAsk === true
  // A history grant, a writable session and an older server are not AI consent.
  // Check on both sides of a slow model request, including before reading aloud.
  const confirmAsk = async () => {
    const current = await read(base + '/session', token, signal, accountId)
    if (
      !record(current) ||
      current.version !== 1 ||
      current.accountId !== accountId ||
      current.canRead !== true ||
      current.canAsk !== true
    )
      throw invalid()
  }
  const getComparison = (pair: RequestedPair) => {
    if (!id(pair.before) || !id(pair.after) || pair.before === pair.after) throw invalid()
    return read(base + '/compare?before=' + pair.before + '&after=' + pair.after, token, signal, accountId)
  }
  return {
    host: new URL(base).host,
    canAsk,
    list: async (cursor) =>
      parseVisits(
        await read(
          base +
            '/visits?limit=50' +
            (summaries ? '&summary=1' : '') +
            (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
          token,
          signal,
          accountId
        ),
        summaries
      ),
    linked: async (pair) => {
      const result = await getComparison(pair)
      if (
        !record(result) ||
        !validVisit(result.before) ||
        !validVisit(result.after) ||
        result.before.visitId !== pair.before ||
        result.after.visitId !== pair.after
      )
        throw invalid()
      return parseComparison(result, result.before, result.after)
    },
    ask: async (pair, prompt) => {
      signal.throwIfAborted()
      const { before, after } = pair
      if (!canAsk || usesUploadTimes(pair)) return null
      if (!prompt.trim() || prompt.length > 300 || !earlier(before, after)) throw invalid()
      await confirmAsk()
      signal.throwIfAborted()
      const result = await defaultHttpTransport().request({
        method: 'POST',
        url: base + '/ask',
        signal,
        privateRequest: true,
        headers: {
          Authorization: 'Bearer ' + token,
          'X-Spatial-Account': accountId,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          before: before.visitId,
          after: after.visitId,
          beforeRevision: before.revision,
          afterRevision: after.revision,
          question: prompt.trim()
        })
      })
      signal.throwIfAborted()
      if (result.status === 200 || result.status === 503) await confirmAsk()
      if (result.status === 503) return null
      const data = result.body
      if (
        result.status !== 200 ||
        !record(data) ||
        typeof data.text !== 'string' ||
        !data.text.trim() ||
        data.text.length > 4000 ||
        !Array.isArray(data.thingIds) ||
        !data.thingIds.every((ref) => pair.changes.some((change) => change.objectId === ref))
      )
        throw invalid()
      return { text: data.text, sources: data.thingIds }
    },
    compare: async (first, second) => {
      if (!earlier(first, second)) throw invalid()
      return parseComparison(await getComparison({ before: first.visitId, after: second.visitId }), first, second)
    }
  }
}
