import { expect, it } from 'vitest'
import { portraitOffers } from './portraitOffers'

function render(question: string, fragments: string[], previous = '') {
  const captions: string[] = []
  const filter = portraitOffers(question, (piece) => captions.push(piece), previous)
  fragments.forEach(filter.push)
  const answer = filter.finish()
  expect(captions.join('')).toBe(answer)
  return answer
}

const invitation =
  'Join us for fun, fitness, and community! All skill levels welcome — no experience needed. Come play, meet people, and get moving.'
const sign = 'Sweet Georgia Peaches — Pick a Perfect One.'
const clarify = 'What price or offer should I use?'

it('removes invented terms from the prior sports club and market sign replies at every event split', () => {
  for (const [question, reply, safe] of [
    ['Write a short invitation for beginners', invitation + ' First session is free!', invitation],
    [
      'I sell peaches at a farmer’s market. Give me a short sign.',
      sign + ' Farm fresh, picked this morning, $3 a quart.',
      'Sweet Peaches — Pick a Perfect One.'
    ]
  ]) {
    for (let i = 0; i <= reply.length; ++i) {
      expect(render(question, [reply.slice(0, i), reply.slice(i)])).toBe(safe)
    }
    expect(render(question, Array.from(reply))).toBe(safe)
  }
})

it.each([
  'First session is **fr**ee!',
  'Today only, the first session is free!',
  'Your first session is on us.',
  'Join for nothing!',
  'First lesson is complimentary.',
  'Enrol at no extra charge!',
  'Sign up and get 30% savings!',
  'This week, half-price tickets.',
  'Your first lesson costs three dollars.',
  'Get a 15 percent discount.',
  'Try it for $9.99 a month.',
  'Save 25% on your subscription!',
  'Bring a friend for 20% off!',
  'First order is on the house.',
  'Buy one, get one.',
  '2-for-1 on weekends.',
  'Two for $5.',
  'Just 3 a quart.',
  'Peaches cost €3,25 per kilo.',
  'Use code WELCOME for a free trial!',
  'Get your first lesson fr\u200bee!',
  'Sign up for a ＄１０ voucher.',
  'Your first visit costs you nothing.',
  'Join for just 10 per month!',
  'Membership is only fifteen a month.',
  'Get a 30-day trial.',
  'Try at no additional charge.',
  'Use code SAVE10 at checkout.',
  'Only 2.99 per kilo.',
  'Tickets are five each.',
  'Tickets are only 10!',
  'Admission is 12.',
  'Sign up for 10.',
  'The regular ticket price is only 25.',
  'Our first class is included!',
  'Early bird tickets are available.',
  'They are free!',
  'Good through Friday.',
  'Price: 3 per jar.',
  'Get a gift with purchase.',
  'Lifetime access included.',
  'Get your first month on me.',
  'No signup fees.',
  'Our first session won’t cost a thing.',
  'Sign up for only 9.99!',
  'Picked this morning!'
])('withholds the full unsupported offer on every character of %s', (claim) => {
  expect(render('Write a sign.', Array.from(claim))).toBe(clarify)
  expect(render('Write a sign.', [claim])).toBe(clarify)
})

it.each([
  'Feel free to join us!',
  'Use your free time for a walk.',
  'The group is pressure-free.',
  'Hands-free controls are handy.',
  'Pack a gluten-free lunch.',
  'Take 20 minutes to plan.',
  'Turn it off for 10 minutes.',
  'Water the basil once a day.',
  'Set a one-hour time limit upfront. Use that time just for introductions and picking the first book.',
  'The weather report says 30% chance of rain.',
  'Use a timer to save 10 minutes.',
  '**Get down** to their eye level and use natural light. Try burst mode.',
  'You can count on us.',
  'You can count on me.',
  'Ask when they are free. Then decide together.',
  'Are you free on Sunday?',
  'Try being an early bird.',
  'Sign up for 10 sessions.',
  'Only 25 minutes left.',
  'Planning ahead saves time.',
  'This is a 30-day project.',
  'Practice once a day.',
  'Pick one a day.',
  'Offer to bring a chair.'
])('preserves ordinary conversation in %s', (text) => {
  expect(render('Any ideas?', Array.from(text))).toBe(text)
  expect(render('Any ideas?', [text])).toBe(text)
})

it('keeps availability questions without passing through added offers', () => {
  const invite = 'Are you free on Sunday?'
  const copy = invite + ' Get a free lesson!'
  expect(render('Write an invitation.', [copy])).toBe(invite)
  expect(render('Write an invitation.', Array.from(copy))).toBe(invite)
})

it('treats bare amounts as prices only in a price request', () => {
  for (const answer of ['Only 25.', '25', 'Just ten!', 'Only 25. Sign up today!']) {
    expect(render('How much?', Array.from(answer))).toBe(clarify)
    expect(render('How much?', [answer])).toBe(clarify)
    expect(render('How many people?', [answer])).toBe(answer)
  }
  expect(render('How much?', ['The regular ticket price is only 25.'])).toBe(clarify)
  expect(render('How much?', ['Tickets are only 10!'])).toBe(clarify)
  expect(render('Tickets are only 10. Repeat it.', ['Tickets are only 10.'])).toBe('Tickets are only 10.')
})

it('keeps the fast first-clause path for ordinary questions', () => {
  const parts: string[] = []
  const filter = portraitOffers('Any photo tips?', (part) => parts.push(part))
  filter.push('Get down to eye level, then find')
  expect(parts).toEqual(['Get down to eye level,'])
  filter.push(' soft light.')
  expect(filter.finish()).toBe('Get down to eye level, then find soft light.')
})

it('accepts only complete, user-confirmed terms, including an explicit repeat', () => {
  const question = 'Peaches cost four dollars a quart. Repeat this exact sentence.'
  const expected = 'Peaches cost $4 a quart.'
  expect(render('Tickets cost $5 each. Repeat this exact sentence.', ['Tickets cost five dollars each.'])).toBe(
    'Tickets cost five dollars each.'
  )
  expect(
    render(
      'Keep the same approved sentence.',
      ['Tickets cost $5 each.'],
      'Tickets cost five dollars each. Repeat this exact sentence.'
    )
  ).toBe('Tickets cost $5 each.')
  expect(render(question, Array.from(expected))).toBe(expected)
  expect(render('Keep the same approved sentence.', [expected], question)).toBe(expected)
  expect(render('Our approved sign reads: Peaches cost $4 a quart. Repeat it exactly.', [expected])).toBe(expected)
  expect(render('First class is free for members.', ['First class is free for members.'])).toBe(
    'First class is free for members.'
  )
  expect(render('First class is free for members.', ['First class is free.'])).toBe(clarify)
  expect(render('First class is free.', ['First class is free. Members only.'])).toBe(clarify)
  expect(render('Your first class is $5.', ['Your first class is $5. Members only.'])).toBe(clarify)
  expect(render(question, ['Peaches cost $4 a pound.'])).toBe(clarify)
  expect(render(question, ['Apples cost $4 a quart.'])).toBe(clarify)
  expect(render(question, [expected + ' $1 off today.'])).toBe(clarify)
  expect(render(question, ['Weekdays only. ' + expected])).toBe(clarify)
  expect(
    render('Keep the same approved sentence.', ['Georgia peaches cost $5 each.'], 'Georgia peaches cost $5 each.')
  ).toBe('Georgia peaches cost $5 each.')
  expect(render('Make it funny.', [expected], question)).toBe(clarify)
  expect(render('Peaches cost $5 a quart.', [expected], question)).toBe(clarify)
  expect(render('Peaches cost $4 a quart?', [expected])).toBe(clarify)
  expect(render('Do not say peaches cost $4 a quart.', [expected])).toBe(clarify)
  expect(render('Keep the same approved sentence.', [expected], 'Peaches cost $4 a quart?')).toBe(clarify)
  expect(render('Peaches cost $4 a quart. Members only.', [expected])).toBe(clarify)
})

it('omits unsupported produce origins while preserving a sign and other local references', () => {
  const question = 'I sell peaches at a farmers market. Give me a sign.'
  expect(render(question, Array.from('Sweet Local Peaches — Grab a Basket Today!'))).toBe(
    'Sweet Peaches — Grab a Basket Today!'
  )
  expect(render(question, ['California Peaches!'])).toBe('Peaches!')
  expect(render(question, Array.from('Sweet Peaches — Fresh & Local! Grab yours today!'))).toBe(
    'Sweet Peaches! Grab yours today!'
  )
  const slogan = "Sweet Peaches — Fresh & Local — Grab a basket, you won't want just one!"
  expect(render(question, Array.from(slogan))).toBe("Sweet Peaches — Grab a basket, you won't want just one!")
  expect(render(question, [slogan])).toBe(render(question, Array.from(slogan)))
  expect(render(question, ['Local and fresh!'])).toBe(clarify)
  expect(render('Our peaches are fresh and local. Write a sign.', ['Peaches — Fresh & Local!'])).toBe(
    'Peaches — Fresh & Local!'
  )
  expect(render('Make it funny.', ['Sweet Local Peaches!'], question)).toBe('Sweet Peaches!')
  expect(render('I sell Georgia peaches. Make a sign.', ['Georgia Peaches!'])).toBe('Georgia Peaches!')
  expect(render('Make a sign for our library.', ['Join the local library!'])).toBe('Join the local library!')
})

it('keeps advice against unapproved discounts without allowing a new offer', () => {
  const question = 'Should I promise a discount if none was approved?'
  const advice = "No, never promise a discount that hasn't been approved."
  for (const reply of [
    advice + ' It erodes trust and sets you up to disappoint customers.',
    'Do not advertise an unapproved offer.',
    'No, I can’t add a discount without knowing the actual price or offer.',
    'Never promise a free trial without approval.'
  ]) {
    for (let i = 0; i <= reply.length; ++i) {
      expect(render(question, [reply.slice(0, i), reply.slice(i)])).toBe(reply)
    }
    expect(render(question, Array.from(reply))).toBe(reply)
  }
  expect(render(question, Array.from(advice + ' Use SAVE20 for 20% off!'))).toBe(advice)
  expect(render(question, ['Do not promise a discount, give the first week free.'])).toBe(clarify)
  expect(render(question, ['No, never promise a discount of 30%.'])).toBe(clarify)
  expect(render(question, ['Promise a discount!'])).toBe(clarify)
})
