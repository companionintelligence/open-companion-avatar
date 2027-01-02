import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const file = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const job = file('.github/workflows/june-candidate.yml').split(/^ {2}scenarios:$/m)[1]

it('runs the scenarios for a release candidate, as TESTING-PIPELINE.md requires', () => {
  expect(file('docs/TESTING-PIPELINE.md')).toMatch(/^\| Release candidate \| .*L4 verticals/m)
  expect(JSON.parse(file('package.json')).scripts['test:l4']).toContain('tests/scenarios')
  expect(job).toMatch(/^ {6}- run: pnpm test:l4$/m)
})

it('keeps the pictures and traces of a scenario that failed there', () => {
  const [, report] = file('playwright.config.capture.ts').match(/outputFolder: '([\w-]+)/)
  expect(job).toMatch(new RegExp(`if: failure\\(\\)\\n +uses: actions/upload-artifact@[^]*\\n +path: ${report}$`, 'm'))
})
