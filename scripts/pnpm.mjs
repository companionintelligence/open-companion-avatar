import { spawnSync } from 'node:child_process'

/** An argument in quotes, as cmd.exe and then the program itself take it apart: a quote in it is written twice. */
const quoted = (arg) => `"${arg.replace(/(\\*)"/g, '$1$1""').replace(/\\+$/, '$&$&')}"`

/**
 * Runs pnpm and waits for it, with the options and the result of spawnSync. On Windows pnpm is a .cmd file, which only
 * cmd.exe can start. That takes one line of text, where an argument with a space in it needs quotes to stay whole.
 */
export function runPnpm(args, options) {
  if (process.platform !== 'win32') return spawnSync('pnpm', args, options)
  return spawnSync(['pnpm', ...args.map(quoted)].join(' '), { ...options, shell: true })
}
