import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { connect, createServer, type AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

const folder = fileURLToPath(new URL('..', import.meta.url))

/** This computer's own address on a network, as another device would call it. */
const network = Object.values(networkInterfaces())
  .flat()
  .find((address) => address?.family === 'IPv4' && !address.internal)?.address

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })

const answers = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const done = (answered: boolean) => {
      socket.destroy()
      resolve(answered)
    }
    const socket = connect(port, host, () => done(true))
    socket.once('error', () => done(false))
    socket.setTimeout(2000, () => done(false))
  })

let proxy: ChildProcess | undefined
afterEach(() => void proxy?.kill())

/** Starts the proxy as `pnpm start` does and waits until this computer reaches it. */
async function start(env: NodeJS.ProcessEnv): Promise<number> {
  const port = await freePort()
  const { APP_LISTEN_HOST: _host, SENTRY_DSN: _dsn, ...rest } = process.env
  proxy = spawn(process.execPath, ['--import', 'tsx/esm', 'src/server.ts'], {
    cwd: folder,
    env: { ...rest, ...env, PORT: String(port) },
    stdio: 'ignore'
  })
  await expect.poll(() => answers('127.0.0.1', port), { timeout: 60_000, interval: 200 }).toBe(true)
  return port
}

// The BFF has no sign-in, and the upstream behind it can cost money.
describe('where the proxy can be reached', { timeout: 90_000 }, () => {
  it.runIf(network)('is this computer only, by default', async () => {
    const port = await start({})
    expect(await answers(network!, port)).toBe(false)
  })

  it.runIf(network)('is the network as well with APP_LISTEN_HOST=0.0.0.0', async () => {
    const port = await start({ APP_LISTEN_HOST: '0.0.0.0' })
    expect(await answers(network!, port)).toBe(true)
  })

  it('is other containers and a published port in the container image', () => {
    const [, runtime] = readFileSync(`${folder}/Dockerfile`, 'utf8').split(' AS runtime')
    expect(runtime).toMatch(/^ENV APP_LISTEN_HOST=0\.0\.0\.0$/m)
  })
})
