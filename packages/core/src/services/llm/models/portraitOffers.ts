import { proxyOpeningEnd } from './proxyOpening'

// English speech in the Neural Window. Inspect complete phrases, never model
// tokens. Strip the same inline markup as the speech queue before matching.
function words(text: string) {
  return text
    .normalize('NFKC')
    .replace(/[\p{Cf}*`_]/gu, '')
    .replace(/[‐‑–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const money = /\p{Sc}|\b(?:usd|cad|aud|gbp|eur|jpy|inr|dollars?|bucks?|cents?|pence|euros?|quid|yen|rupees?)\b/iu
const deals =
  /\b(?:complimentary|gratis|discount(?:ed|s)?|cashback|coupons?|vouchers?|promos?|promotions?|giveaways?|bogo|freebies?|free of charge|special deal|early bird|everything included|trial period|first one is ours|at no additional cost|markdowns?|waived|half price|half off|special offer|limited time|today only|members only|on the house|(?<!count )on us|at our expense|(?:pay|for|costs?) nothing|zero cost|no (?:extra )?(?:cost|charge|fees?|payment|purchase|credit card)|without (?:a )?(?:fee|charge|paying)|buy .+ get|shipping included)\b/i
const quantity = String.raw`(?:\d+(?:[.,]\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred)`
const rate = new RegExp(
  String.raw`\b${quantity}\s*(?:(?:%|percent)\s*(?:off|savings?|less)|(?:a|an|per|\/)\s*(?:mo|month|yr|year|week|day|item|person|quart|pound|basket)|for\s+${quantity})\b`,
  'i'
)
const amount = new RegExp(
  String.raw`\b(?:price[ds]?|costs?|charge[ds]?|pay|save|fees?)\s+(?:(?:is|of|at|just|only|up to)\s+)?${quantity}\b`,
  'i'
)

function offer(text: string) {
  const line = words(text).replace(
    /\b(?:save \d+ (?:seconds?|minutes?|hours?|days?)|feel free|free (?:up|time|space|weights)|(?:hands|gluten|dairy|nut|sugar|stress|worry|pressure|hassle) free)\b/gi,
    ''
  )
  return money.test(line) || deals.test(line) || /\bfree\b/i.test(line) || rate.test(line) || amount.test(line)
}

const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
// Dictation may write “four dollars” as “$4”. Preserve the subject, amount,
// currency, unit, and conditions, except for that spelling difference.
function statement(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!]+$/, '')
    .replace(/\$\s*(\d+(?:\.\d+)?)\b/g, '$1 dollars')
    .replace(/\b(\w+) dollars?\b/g, (_, word) => (digits.includes(word) ? digits.indexOf(word) : word) + ' dollars')
}

const uncertain =
  /[?]|\b(?:not|never|maybe|might|could|would|imagine|suppose|unsure|example|hypothetical|instead|avoid|omit|don['’]?t|isn['’]?t|wasn['’]?t)\b/i
const repeat =
  /^(?:please )?(?:keep|use|repeat|retain|reuse|say) (?:the |that |this )?(?:same |exact |approved |confirmed |original )*(?:sentence|offer|price|wording|line|terms|it)(?: again| verbatim| exactly)?[.!]*$/i

// Only the user's complete statement is eligible. Matching just the amount
// could drop a qualifier or change the unit. A bare question proves nothing.
function approval(question: string, previous: string) {
  const source = repeat.test(question.trim()) ? previous : question
  if (uncertain.test(source) || /^(?:can|is|are|does|do|should|what|how|if|why|will|would)\b/i.test(source.trim()))
    return
  const facts = source
    .trim()
    .split(/(?<=[.!])\s+|,\s+(?=repeat (?:this|that|the|it)\b)/i)
    .filter((line) => !repeat.test(line))
  if (facts.length !== 1 || !offer(facts[0])) return
  const fact = facts[0].replace(
    /^(?:(?:our |the )?(?:approved |confirmed )?(?:price|offer|sign|wording|fact)(?: reads)?|use|repeat)\s*:\s*/i,
    ''
  )
  return statement(fact)
}

// Sales copy must not add provenance and freshness claims either.
const origin =
  /\b(?:farm fresh|(?:hand )?picked (?:today|this morning)|grown in|locally grown|locally sourced|just harvested)\b/i

const clarify = 'What price or offer should I use?'
const marketing =
  /\b(?:ad|advertis\w*|invitation|invite|market|sale|sell|selling|promote|sign|slogan|pitch|shop|price|offer|discount|free|trial)\b/i

/** Gate the single stream shared by captions, speech and conversation history.
 * Keep any complete, safe sentences before an unsupported claim. Never finish
 * by returning the raw upstream answer, even for a single-event response. */
export function portraitOffers(question: string, emit: (text: string) => void, previous = '') {
  const approved = approval(question, previous)
  const ad = marketing.test(question) || marketing.test(previous) || approved !== undefined
  const needsReview = (phrase: string) => offer(phrase) || (ad && origin.test(words(phrase)))
  let pending = ''
  let visible = ''
  let held = false
  function accept(part: string) {
    visible += part
    emit(part)
  }
  function push(fragment: string) {
    pending += fragment
    // Hold commercial language until the end, including any qualifiers
    // that arrive later. Keep fast clause playback for ordinary questions.
    while (!held && pending) {
      const end = ad ? pending.match(/[.!?。！？]+(?=\s|$)/u)?.index : proxyOpeningEnd(pending)
      if (end === undefined || (!ad && (!end || end >= 320))) break
      const cut = ad ? end + 1 : end
      const part = pending.slice(0, cut)
      if (needsReview(part)) {
        held = true
        break
      }
      accept(part)
      pending = pending.slice(cut)
    }
  }
  return {
    push,
    finish() {
      if (pending.trim() && ((!held && !needsReview(pending)) || approved === statement(pending))) accept(pending)
      if (!visible.trim()) accept(clarify)
      return visible
    }
  }
}
