#!/usr/bin/env node
// With pnpm dev:web running, run node scripts/avatars/guide-frames.mjs [server URL].
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('../../', import.meta.url))
const output = join(root, 'assets/avatars/guide-frames-01')
const server = new URL(process.argv[2] ?? 'http://127.0.0.1:5173')
if (!['127.0.0.1', 'localhost'].includes(server.hostname)) throw new Error('Use the local web dev server')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--enable-unsafe-swiftshader']
})
try {
  mkdirSync(output, { recursive: true })
  for (const guide of ['oscar', 'june', 'iris']) {
    const page = await browser.newPage()
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error(msg.text())
    })
    await page.routeWebSocket(/.*/, () => {})
    await page.route('**/*', (route) => {
      const request = new URL(route.request().url())
      if (request.origin !== server.origin) return route.abort()
      if (request.pathname === '/frame-studio')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!DOCTYPE html>'
        })
      return route.continue()
    })
    await page.goto(server.origin + '/frame-studio')
    const data = await page.evaluate(
      async ({ root, guide }) => {
        const { renderGuide } = await import('/@fs' + root + 'scripts/avatars/guide-frame-renderer.mjs')
        return renderGuide(guide)
      },
      { root, guide }
    )
    const sheet = Buffer.from(data, 'base64')
    if (sheet.toString('ascii', 8, 12) !== 'WEBP') throw new Error('WebP encoding unavailable')
    writeFileSync(join(output, guide + '.webp'), sheet)
    console.log(guide, sheet.length)
    await page.close()
  }
} finally {
  await browser.close()
}
