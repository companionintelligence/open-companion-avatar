// The fixtures are probe.sh output from real machines.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { DESTINATION, detectHost, parse } from './hardware.mjs'

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8')

it('reads an NVIDIA laptop', () => {
  expect(parse(fixture('linux-rtx-4080-laptop'))).toMatchObject({
    os: 'linux',
    gpus: [{ accelerator: 'cuda', name: 'NVIDIA GeForce RTX 4080 Laptop GPU', memoryMB: 12282, shared: false, ready: true }],
  })
})
it('counts the memory a Ryzen AI chip borrows, but not what other programs hold', () => {
  const { gpus, freeMB } = parse(fixture('linux-radeon-8060s'))
  expect(gpus).toMatchObject([{ accelerator: 'rocm', name: 'Radeon 8060S (gfx1151)', memoryMB: 114123, shared: true, ready: true }])
  expect(gpus[0].freeMB).toBeLessThanOrEqual(freeMB)
})
it('gives a Mac three quarters of its memory for graphics', () => {
  const { os, memoryMB, gpus } = parse(fixture('mac-m2-max'))
  expect([os, memoryMB]).toEqual(['mac', 98304])
  expect(gpus).toMatchObject([{ accelerator: 'metal', name: 'Apple M2 Max', memoryMB: 73728 }])
})
it('uses main memory for a card that reports none of its own', () => {
  const spark = fixture('linux-rtx-4080-laptop').replace(/NVIDIA GeForce.*/, 'NVIDIA GB10, 580.95, [N/A], [N/A]')
  const { gpus, memoryMB } = parse(spark)
  expect(gpus).toMatchObject([{ name: 'NVIDIA GB10', memoryMB, shared: true }])
})
it('notices an AMD chip without ROCm', () => {
  expect(parse(fixture('linux-radeon-8060s').replace('\nkfd\nlib', '')).gpus[0].ready).toBe(false)
})
it('rejects a check that was cut short', () => {
  expect(() => parse('@@system\nLinux x86_64\n')).toThrow('stopped early')
})
it('never lets a destination pass for an SSH option', () => {
  for (const bad of ['-oProxyCommand=x', 'a b', 'a@-b', 'a;b', '']) expect(DESTINATION.test(bad), bad).toBe(false)
  expect(DESTINATION.test('me@gpu-box.local')).toBe(true)
  expect(() => detectHost('-oProxyCommand=x')).toThrow('SSH destination')
})

it('keeps identical discrete Radeons separate and pairs memory rows with their own render devices', () => {
  const memory = '25753026560 4294967296 268435456000 0'
  const { gpus } = parse(fixture('linux-radeon-8060s')
    .replace('AMD RYZEN AI MAX+ 395 w/ Radeon 8060S', 'AMD Ryzen Threadripper')
    .replace('2147483648 2116943872 117519155200 47959347200', [
      memory + ' 110000 AMD Radeon RX 7900 XTX',
      memory + ' 110000 AMD Radeon RX 7900 XTX',
      '12884901888 2147483648 268435456000 0 100300',
    ].join('\n')))
  expect(gpus).toEqual([
    ...Array(2).fill({ accelerator: 'rocm', name: 'AMD Radeon RX 7900 XTX (gfx1100)', memoryMB: 24560, freeMB: 20464, shared: false, ready: true }),
    { accelerator: 'rocm', name: 'AMD graphics (gfx1030)', memoryMB: 12288, freeMB: 10240, shared: false, ready: true },
  ])
})
