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
  /\b(?:complimentary|gratis|discount(?:ed|s)?|cashback|coupons?|vouchers?|promos?|promotions?|giveaways?|bogo|freebies?|early bird|markdowns?|waived|half price|half off|limited time|today only|members only|buy .+ get|(?:special|introductory|exclusive) (?:deal|offer))\b/i
const perks =
  /\b(?:gift with (?:your )?purchase|(?:shipping|lifetime access|delivery|gift|first (?:lesson|class|session|visit)) (?:is )?included|on the house|on (?:us|me)|at our expense|(?:pay|for|costs?)(?: you)? nothing|cost (?:you )?a (?:thing|cent|dime)|zero cost|no (?:extra |additional |signup |registration |hidden |joining )?(?:cost|charges?|fees?|payment|purchase|credit card)|without (?:a )?(?:fee|charge|paying))\b/i
const incentives =
  /\b(?:(?:use|enter|apply) (?:the )?code [a-z0-9]+|trial (?:period|membership|subscription)|(?:day|week|month) trial|good (?:until|through)|save big)\b/i
const quantity = String.raw`(?:\d+(?:[.,]\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)`
const rate = new RegExp(
  String.raw`\b${quantity}\s*(?:(?:%|percent)\s*(?:off|savings?|less)|(?:a|an|per|\/)\s*(?:item|person|quart|pound|basket|kilo|kg|jar|bag|box|pair|ticket|seat|bottle)|each|for\s+${quantity})\b`,
  'i'
)
const amount = new RegExp(
  String.raw`\b(?:price[ds]?|costs?|charge[ds]?|pay|save|fees?)[: ]+(?:(?:is|of|at|you)\s+)?(?:(?:just|only|up to)\s+)?${quantity}\b`,
  'i'
)
// Time units can describe a habit. Require pricing context or a slash.
const subscription = new RegExp(
  String.raw`\b(?:(?:only|just|join for|starting at|membership is|tickets? (?:is|are))\s+${quantity}(?:\s+(?:a|per)\s+(?:day|week|month|year)|[.,]\d+)|${quantity}\s*\/\s*(?:mo|month|yr|year|day|week))\b`,
  'i'
)
// A number alone can mean a headcount. Require a price cue and a complete
// amount so “sign up for 10 sessions” stays available for ordinary planning.
const integerPrice = new RegExp(
  String.raw`\b(?:tickets? (?:is|are)|admission is|membership is|sign up for|join for) (?:only |just )?${quantity}(?=\s*(?:[.!?,;]|$))`,
  'i'
)
const priceRequest =
  /^(?:how much(?: is (?:it|that|this)| does (?:it|that|this) cost)?|what(?:['’]s| is) the price)[?!.]*$/i
const bareAmount = new RegExp(String.raw`^(?:only |just )?${quantity}(?=\s*(?:[.!?,;]|$))`, 'i')
// Remove only the idiom. A second claim in the same phrase still needs review.
const availability =
  /\b(?:are (?:you|we)|(?:you|we|when they)(?: are|['’]re)|am i|i am|i['’]m|is (?:he|she)|(?:he|she)(?: is|['’]s)) free(?=$|[.!?,;]| (?:on|at|this|next|today|tonight|tomorrow)\b)/gi
function offer(text: string) {
  const line = words(text)
    .replace(availability, '')
    .replace(
      /\b(?:count on (?:us|me)|(?:be|being|am|is|are) an early bird(?=$|[.!?,;])|save \d+ (?:seconds?|minutes?|hours?|days?)|feel free|free (?:up|time|space|weights)|(?:hands|gluten|dairy|nut|sugar|stress|worry|pressure|hassle) free)\b/gi,
      ''
    )
  return (
    money.test(line) ||
    deals.test(line) ||
    perks.test(line) ||
    incentives.test(line) ||
    /\bfree\b/i.test(line) ||
    rate.test(line) ||
    amount.test(line) ||
    integerPrice.test(line) ||
    subscription.test(line)
  )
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

// A produce sign may retain the product and invitation without inventing
// where it was grown. Leave ordinary uses like "local library" alone.
const produce =
  /\b(?:local|georgia|california|florida|texas|oregon|washington|idaho)\s+(peach(?:es)?|apples?|pears?|cherr(?:y|ies)|grapes?|citrus|oranges?|plums?|berries|strawberries|blueberries|tomatoes|potatoes|corn|produce)\b/gi
// Also check a claim set apart by punctuation. The model may move “local” after the product
// when the same sign is requested again.
const locality = /\b(?:fresh\s*(?:&|and|,)\s*local|local\s*(?:&|and|,)\s*fresh)\b/i
function signText(part: string, question: string) {
  const source = uncertain.test(question) ? '' : question.toLowerCase()
  const line = part.replace(produce, (match, name: string) => (source.includes(match.toLowerCase()) ? match : name))
  if (locality.test(source)) return line
  const claim = locality.exec(line)
  if (!claim) return line
  const tail = line.slice(claim.index + claim[0].length)
  if (!/^(?:[.!?]*$|\s*[-–—,:]\s+\S)/.test(tail)) return line
  const prefix = line.slice(0, claim.index)
  if (!/[-–—,:]\s*$/.test(prefix) || !/\w/.test(prefix)) return line
  return prefix.replace(/\s*[-–—,:]\s*$/, '') + tail
}

// A refusal is useful advice. Only let a complete negative sentence through
// here. A number, code or other promise in the same sentence still needs review.
const refusal = new RegExp(
  [
    /^(?:no,? )?(?:never|do not|don't|you should not|you shouldn't|i can't|i cannot|i won't) /.source,
    /(?:promise|advertise|add|invent|quote|offer) (?:an? |the )?(?:unapproved |unconfirmed )?/.source,
    /(?:discount|offer|free trial|promotion|price|deal)/.source,
    /(?: that (?:hasn't been|isn't|wasn't) (?:approved|confirmed)| without (?:approval|confirmation|knowing the (?:actual )?price(?: or offer)?))?[.!]?$/.source
  ].join(''),
  'i'
)

const clarify = 'What price or offer should I use?'
const marketing =
  /\b(?:ad|advertis\w*|invitation|invite|market|sale|sell|selling|promote|sign|slogan|pitch|shop|price|offer|discount|free|trial)\b/i

/** Gate the single stream shared by captions, speech and conversation history.
 * Keep any complete, safe sentences before an unsupported claim. Never finish
 * by returning the raw upstream answer, even for a single-event response. */
export function portraitOffers(question: string, emit: (text: string) => void, previous = '') {
  const approved = approval(question, previous)
  const ad = marketing.test(question) || marketing.test(previous) || approved !== undefined
  const pricing = priceRequest.test(question.trim())
  const needsReview = (phrase: string) => {
    if (refusal.test(words(phrase).replace(/’/g, "'"))) return false
    if (offer(phrase) || (pricing && bareAmount.test(words(phrase)))) return true
    if (!ad) return false
    const sign = signText(phrase, question)
    return origin.test(words(sign)) || (locality.test(sign) && (uncertain.test(question) || !locality.test(question)))
  }
  let pending = ''
  let visible = ''
  let held = approved !== undefined
  function accept(part: string) {
    const text = ad && approved !== statement(part) ? signText(part, question) : part
    visible += text
    emit(text)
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
      // One event can end mid-decimal, e.g. "only 9." then "99!".
      if (cut === pending.length && /\d\.$/.test(part)) break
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
      // Never let an added preamble silently restrict an approved price.
      const exact = approved === statement(pending)
      if (pending.trim() && (!needsReview(pending) || exact)) accept(pending)
      if (!visible.trim()) accept(clarify)
      return visible
    }
  }
}
