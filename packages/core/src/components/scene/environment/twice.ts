/** Milliseconds until what did not come is asked for once more. A phone on the move often has a connection again by then. */
const pause = 1500

/** Loads something, and tries once more if it does not come. */
export const twice = <T>(load: () => Promise<T>): Promise<T> =>
  load().catch(() => new Promise((go) => setTimeout(go, pause)).then(load))
