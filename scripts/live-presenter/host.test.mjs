import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { run } from './host.mjs'

test('rejects non-loopback or inconsistent supplied hosts before reading files', () => {
  const host = '127.0.0.1:53859',
    origin = 'http://' + host
  for (const options of [
    { host, origin: 'https://invalid.example', port: 53859 },
    { host, origin, port: 53857 },
    { host: 'localhost:53859', origin: 'http://localhost:53859', port: 53859 },
  ]) {
    assert.throws(() => run(options), /loopback/)
  }
})

for (const inference of [undefined, 'dedicated']) {
  test('local presenter build and socket boundary ' + (inference ?? 'pool'), { timeout: 15000 }, (t) =>
    checkHost(t, inference),
  )
}

async function checkHost(t, inference) {
  const tmp = mkdtempSync(join(tmpdir(), 'avatar-host-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const dir = join(tmp, 'dist')
  mkdirSync(join(dir, 'assets'), { recursive: true })
  const index =
    '<html><head><title>Avatar</title><script>window.app=true</script></head><body>✓</body></html>'
  writeFileSync(join(dir, 'index.html'), index)
  if (inference) writeFileSync(join(dir, 'presenter.html'), index.replace('Avatar', 'Fast'))
  writeFileSync(join(dir, 'assets', 'main.js'), 'export default true')
  writeFileSync(join(dir, 'assets', 'model.glb'), Buffer.from([0, 1, 2, 255]))
  writeFileSync(join(tmp, 'outside'), 'private')
  symlinkSync(join(tmp, 'outside'), join(dir, 'escape'))
  writeFileSync(join(dir, '.env'), 'private')
  writeFileSync(join(dir, 'main.js.map'), 'private')
  const addr = '127.0.0.1'
  const reserve = createServer().listen(0, addr)
  await once(reserve, 'listening')
  const { port } = reserve.address()
  await new Promise((resolve) => reserve.close(resolve))
  const host = addr + ':' + port,
    origin = 'http://' + host
  const upgrades = []
  const wss = {
    handleUpgrade(req, socket, head, accept) {
      accept({ socket, head })
    },
    emit(event, device, req) {
      upgrades.push([event, req.url, device.head.toString()])
      device.socket.end('accepted')
    },
  }
  assert.throws(() => run({ origin, host, port, wss, inference: 'unknown' }, dir), /route/)
  assert.throws(() => run({ origin, host, port, wss, recognition: 'other' }, dir), /recognition/)
  const recognition = inference ? 'private-worker' : 'local'
  const server = run({ origin, host, port, wss, inference, recognition }, dir)
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const get = (path, headers = {}, method = 'GET') =>
    new Promise((resolve, reject) => {
      request({ host: addr, port, path, headers, method, agent: false }, (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        )
      })
        .on('error', reject)
        .end()
    })
  await t.test('selects the optional voice entry only for an explicit presenter', async () => {
    for (const path of ['/', '/?presenter=', '/?other=presenter', '/studio?actor=john']) {
      assert.match((await get(path)).body.toString(), /<title>Avatar<\/title>/)
    }
    const { headers, body } = await get('/?presenter=john')
    assert.ok(body.toString().includes(inference ? '<title>Fast</title>' : '<title>Avatar</title>'))
    assert.ok(body.toString().includes('avatar-live-presenter'))
    assert.equal(
      body.toString().includes('<meta name="avatar-recognition" content="private-worker">'),
      recognition === 'private-worker',
    )
    const [, nonce] = body.toString().match(/<script nonce="([^"]+)">/)
    assert.ok(headers['content-security-policy'].includes("'nonce-" + nonce + "'"))
    assert.equal((await get('/presenter.html')).status, 404)
  })
  await t.test('marks the in-memory index only, preserving built files', async () => {
    for (const path of ['/', '/index.html', '/studio?actor=john']) {
      const { body, headers, status } = await get(path)
      assert.equal(status, 200)
      assert.equal(
        body.toString().includes('<meta name="avatar-inference" content="dedicated">'),
        inference === 'dedicated',
      )
      assert.match(body.toString(), /<head><meta name="avatar-live-presenter" content="enabled">/)
      assert.equal(headers['cache-control'], 'no-store')
      assert.equal(headers['cross-origin-resource-policy'], 'same-origin')
      assert.equal(headers['content-length'], String(body.length))
      const [, nonce] = body.toString().match(/<script nonce="([^"]+)">/)
      assert.ok(headers['content-security-policy'].includes("'nonce-" + nonce + "'"))
      assert.equal(headers['x-frame-options'], 'DENY')
    }
    assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), index)
  })
  await t.test('serves modules and binary assets with GET and HEAD', async () => {
    const js = await get('/assets/main.js?v=2', { Origin: origin })
    assert.equal(js.headers['content-type'], 'text/javascript')
    assert.equal(js.body.toString(), 'export default true')
    const model = await get('/assets/model.glb')
    assert.deepEqual(model.body, Buffer.from([0, 1, 2, 255]))
    const head = await get('/assets/model.glb', {}, 'HEAD')
    assert.equal(head.headers['content-length'], '4')
    assert.equal(head.body.length, 0)
  })
  await t.test('rejects off-origin requests, unsupported methods and escapes', async () => {
    assert.equal((await get('/', { Host: 'elsewhere.invalid' })).status, 403)
    assert.equal((await get('/', { Origin: 'null' })).status, 403)
    assert.equal((await get('/', { Origin: [origin, origin] })).status, 403)
    assert.equal((await get('/', {}, 'POST')).status, 405)
    for (const path of [
      '/session',
      '//outside',
      '/../outside',
      '/%2e%2e%2foutside',
      '/%5coutside',
      '/escape',
      '/.env',
      '/main.js.map',
      '/%00bad',
      '/%1fcontrol',
      '/bad%',
      '/missing',
    ]) {
      const response = await get(path)
      assert.ok([403, 404].includes(response.status), path)
      assert.equal(response.body.length, 0)
    }
  })
  await t.test('hands only an exact same-origin /session upgrade to wss', async () => {
    const upgrade = (path, from, authority = host) =>
      new Promise((resolve, reject) => {
        const socket = connect(port, addr, () => {
          socket.write(
            'GET ' +
              path +
              ' HTTP/1.1\r\nHost: ' +
              authority +
              '\r\n' +
              (from ? 'Origin: ' + from + '\r\n' : '') +
              'Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
          )
        })
        let data = ''
        socket.on('data', (chunk) => (data += chunk))
        socket.on('close', () => resolve(data))
        socket.on('error', (error) => {
          if (error.code !== 'ECONNRESET') reject(error)
        })
      })
    for (const args of [
      ['/session'],
      ['/session', 'https://elsewhere.invalid'],
      ['/session', origin, 'wrong.invalid'],
      ['/session?x', origin],
      ['/other', origin],
    ]) {
      assert.equal(await upgrade(...args), '')
    }
    assert.equal(await upgrade('/session', origin), 'accepted')
    assert.deepEqual(upgrades, [['connection', '/session', '']])
  })
}

test('the Halo SSH socket serves the marked presenter only to its loopback host', async (t) => {
  if (process.platform === 'win32') return t.skip('Unix socket transport')
  const dir = mkdtempSync(join(tmpdir(), 'halo-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const socket = join(dir, 'studio.sock')
  const host = '127.0.0.1:54747'
  const options = { port: 54747, host, origin: 'http://' + host, strixHalo: true, neural: true, socket }
  assert.throws(() => run(options, dir), /local inference/)
  assert.throws(() => run({ ...options, inference: 'pool' }, dir), /private Hub/)
  assert.throws(
    () => run({ ...options, socket: undefined, inference: 'pool', recognition: 'private-worker' }, dir),
    /private Hub/,
  )
  writeFileSync(join(dir, 'index.html'), '<head></head>home')
  writeFileSync(join(dir, 'presenter.html'), '<head></head>studio')
  const server = run({ ...options, inference: 'dedicated', recognition: 'private-worker' }, dir)
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  assert.equal(server.address(), socket)
  const read = (name) => new Promise((resolve, reject) => {
    request({
      socketPath: socket, path: '/?presenter=sasha&latency=voice',
      headers: { Host: name }, agent: false,
    }, (res) => {
      let html = ''
      res.on('data', (data) => { html += data })
      res.on('end', () => resolve({ code: res.statusCode, html }))
      res.on('error', reject)
    }).on('error', reject).end()
  })
  const { code, html } = await read(host)
  assert.equal(code, 200)
  assert.match(html, /avatar-neural" content="rocm"/)
  assert.match(html, /avatar-strix-halo" content="sasha"/)
  assert.match(html, /avatar-recognition" content="private-worker"/)
  assert.match(html, /avatar-inference" content="dedicated"/)
  assert.match(html, /studio$/)
  const script = Buffer.from('const room = true;'.repeat(7000))
  mkdirSync(join(dir, 'assets', 'presenter'), { recursive: true })
  writeFileSync(join(dir, 'assets', 'presenter', 'room.js'), script)
  const bundle = (coding, method = 'GET') => new Promise((resolve, reject) => {
    request({
      socketPath: socket, path: '/assets/presenter/room.js', method,
      headers: { Host: host, 'Accept-Encoding': coding }, agent: false,
    }, (res) => {
      const chunks = []
      res.on('data', (part) => chunks.push(part))
      res.on('end', () => resolve({ headers: res.headers, data: Buffer.concat(chunks) }))
      res.on('error', reject)
    }).on('error', reject).end()
  })
  const zipped = await bundle('br, gzip, deflate')
  assert.equal(zipped.headers['content-encoding'], 'gzip')
  assert.equal(zipped.headers.vary, 'Accept-Encoding')
  assert.ok(zipped.data.length < script.length)
  assert.deepEqual(gunzipSync(zipped.data), script)
  const head = await bundle('gzip', 'HEAD')
  assert.equal(head.headers['content-length'], undefined)
  assert.equal(head.data.length, 0)
  for (const coding of ['identity', 'gzip;q=0, br']) {
    const plain = await bundle(coding)
    assert.deepEqual(plain.data, script)
    assert.equal(plain.headers['content-encoding'], undefined)
    assert.equal(Number(plain.headers['content-length']), script.length)
  }
  assert.equal((await read('remote.invalid')).code, 403)
})
