import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { parseSigning, releaseNotes } from './native-release-notes.mjs'
import { aboutBuild } from './third-party-notices.mjs'

const DESKTOP = [
  'avatar-companion-v0.2.0-windows-x64-setup.exe',
  'avatar-companion-v0.2.0-windows-x64.msi',
  'avatar-companion-v0.2.0-macos-universal.dmg',
  'avatar-companion-v0.2.0-linux-amd64.deb',
  'avatar-companion-v0.2.0-linux-x86_64.rpm',
  'LICENSE',
  'SHA256SUMS.txt',
  'THIRD-PARTY-NOTICES.txt'
]

const base = {
  tag: 'v0.2.0',
  version: '0.2.0',
  commit: '0123456789abcdef',
  repo: 'companionintelligence/Companion-Avatar',
  errorCodes: false
}

describe('native release notes', () => {
  const notes = releaseNotes({
    ...base,
    files: [...DESKTOP, 'avatar-companion-v0.2.0-android-throwaway-signed.apk'],
    signing: { mode: 'throwaway', cert: 'AB:CD' }
  })

  it('says it is a pre-release and not a store build', () => {
    expect(notes).toContain('**pre-release**')
    expect(notes).toContain('not a store build')
    expect(notes).toContain('not code-signed or notarized')
  })

  it('leads to what is new, as it stood at the tag', () => {
    expect(notes).toContain('(https://github.com/companionintelligence/Companion-Avatar/blob/v0.2.0/CHANGELOG.md)')
  })

  it('lists every installer and how to check it', () => {
    for (const file of DESKTOP.slice(0, 5)) expect(notes).toContain(file)
    expect(notes).toContain('SHA256SUMS.txt')
  })

  it('tells people how to get past SmartScreen and Gatekeeper', () => {
    expect(notes).toContain('SmartScreen')
    expect(notes).toContain('**Run anyway**')
    expect(notes).toContain('choose **Open**')
    expect(notes).toContain('**Open Anyway**')
  })

  it('gives the deb and rpm install commands', () => {
    expect(notes).toContain('sudo apt install ./avatar-companion-v0.2.0-linux-amd64.deb')
    expect(notes).toContain('sudo dnf install ./avatar-companion-v0.2.0-linux-x86_64.rpm')
  })

  it('explains sideloading and that a differently signed build needs an uninstall first', () => {
    expect(notes).toContain('install unknown apps')
    expect(notes).toContain('throwaway key')
    expect(notes).toContain('uninstall this version first')
    expect(notes).toContain('Signing certificate SHA-256: `AB:CD`')
  })

  it('says what works without a server and what does not', () => {
    expect(notes).toContain('## What the apps do without a server')
    expect(notes).toContain('demo mode')
    expect(notes).toContain('**No language model is built in.**')
    expect(notes).toContain('OLLAMA_ORIGINS=http://tauri.localhost')
    expect(notes).toContain('No WebXR')
    expect(notes).toContain("Android's does not: there the built-in demo plays recorded lines")
    // The voice of a server comes from the proxy in Settings (ttsService.dom.test.ts), so the apps have it.
    expect(notes).not.toContain('No server-side voices')
    expect(notes).toContain('choose **A speech server** as the kind of voice')
  })

  it('carries the licence and the Required Notice', () => {
    expect(notes).toContain('PolyForm Noncommercial License 1.0.0')
    expect(notes).toContain('Required Notice: Copyright LifeScope INC, DBA Companion Intelligence (https://ci.computer)')
    expect(notes).toContain('THIRD-PARTY-NOTICES.txt')
  })

  it('says that an app which can share error codes does so only when somebody turns it on, and what is sent', () => {
    const sharing = releaseNotes({ ...base, files: DESKTOP, errorCodes: true })
    expect(sharing).toContain('no telemetry unless you turn on **Share error codes** in Settings, which is off at first')
    // The same list as beside the switch in the app (ErrorSharing.tsx).
    expect(sharing).toContain('Sentry receives the app version, platform, error category, time, random event ID and network address')
    expect(sharing).toContain('The address the codes go to is built into the apps.')
  })

  it('says that an app without that switch sends no telemetry', () => {
    expect(notes).toContain('The apps send no telemetry. ')
    expect(notes).not.toMatch(/Share error codes|Sentry/)
  })

  it('claims no more about addresses than is true of every build', () => {
    for (const errorCodes of [true, false]) {
      const text = releaseNotes({ ...base, files: DESKTOP, errorCodes })
      // Each has the address of the Companion sign-in in it.
      expect(text).not.toMatch(/no telemetry, and no|or server address is/)
      expect(text).toContain('No API key is built in, and no chat server is set until you pick one.')
    }
  })

  it('writes nothing when it was not told whether the apps can share error codes', () => {
    expect(() => releaseNotes({ ...base, files: DESKTOP, errorCodes: undefined })).toThrow(/error codes/)
  })

  it('names the release key when the APK is keystore-signed', () => {
    const keystore = releaseNotes({
      ...base,
      files: [...DESKTOP, 'avatar-companion-v0.2.0-android-keystore-signed.apk'],
      signing: { mode: 'keystore', cert: 'EF:01' }
    })
    expect(keystore).toContain("signed with the project's release key")
    expect(keystore).not.toContain('throwaway key')
  })

  it('leaves Android out when the release has no APK', () => {
    const desktopOnly = releaseNotes({ ...base, files: DESKTOP })
    expect(desktopOnly).toContain('pre-release** of the desktop apps')
    expect(desktopOnly).not.toContain('Android (sideloading)')
    expect(desktopOnly).not.toContain('Android 7.0')
    expect(desktopOnly).not.toContain("Android's does not")
  })

  it('says which desktop files were signed, and how to open them', () => {
    const signed = releaseNotes({ ...base, files: DESKTOP, desktop: { macos: 'developer-id', windows: 'azure' } })
    expect(signed).toContain('the Windows installers are code-signed, and the macOS app is signed with a Developer ID and notarized')
    expect(signed).toContain('notarized by Apple')
    // The app in the .dmg has not been called Avatar Companion since 0.2.0.
    expect(signed).toContain('drag **Companion Avatar** to Applications')
    expect(signed).not.toContain('Avatar Companion')
    expect(signed).not.toContain('**Open Anyway**')
    expect(signed).not.toContain('are not code-signed')

    const windowsOnly = releaseNotes({ ...base, files: DESKTOP, desktop: { macos: 'adhoc', windows: 'azure' } })
    expect(windowsOnly).toContain('the Windows installers are code-signed; the macOS app is ad-hoc signed')
    expect(windowsOnly).toContain('**Open Anyway**')
  })

  it('reads the signing file the Android job writes', () => {
    expect(parseSigning('mode=keystore\ncert=AA:BB\n')).toEqual({ mode: 'keystore', cert: 'AA:BB' })
  })
})

describe('the notes of the build at hand', () => {
  let dir
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  /** The workflow's two steps: note down what the built web app can do, then write the notes from the same folder. */
  function notesFor(script) {
    dir = mkdtempSync(path.join(tmpdir(), 'native-notes-'))
    for (const folder of ['web/assets', 'notices', 'dist']) mkdirSync(path.join(dir, folder), { recursive: true })
    writeFileSync(path.join(dir, 'web/assets/index-DYNcA1mU.js'), script)
    writeFileSync(path.join(dir, 'notices/web.json'), JSON.stringify(aboutBuild(['web'], path.join(dir, 'web'))))
    const { errorCodes: _errorCodes, ...options } = base
    const args = Object.entries({ dir: 'dist', ...options }).flatMap(([name, value]) => [`--${name}`, value])
    const file = fileURLToPath(new URL('native-release-notes.mjs', import.meta.url))
    const { status, stdout, stderr } = spawnSync(process.execPath, [file, ...args], { cwd: dir, encoding: 'utf8' })
    expect(stderr).toBe('')
    expect(status).toBe(0)
    return stdout
  }

  it('mention the switch when an address for error codes was built in', () => {
    const address = `https://${'0123456789abcdef'.repeat(2)}@o1.ingest.us.sentry.io/2`
    expect(notesFor(`configure("${address}")`)).toContain('**Share error codes**')
  })

  it('do not mention it otherwise', () => {
    expect(notesFor('configure("")')).toContain('The apps send no telemetry. ')
  })

  it('are about the web app only, and only once it is built', () => {
    dir = mkdtempSync(path.join(tmpdir(), 'native-notes-'))
    expect(aboutBuild(['assets'], dir)).toEqual({})
    expect(aboutBuild(['web'], path.join(dir, 'missing'))).toEqual({})
    expect(() => aboutBuild(['web'], dir)).toThrow(/scripts/)
  })
})
