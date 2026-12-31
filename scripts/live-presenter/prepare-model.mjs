// This runs in the trusted presenter gateway, never in browser code. Bind
// postGenerate to the authenticated pool origin and scope one instance per grant.
export function createModelPreparation({ model, requested = model, nodes, postGenerate }) {
  if (!model || !Array.isArray(nodes) || !nodes.length || typeof postGenerate !== 'function')
    throw Error('Missing model preparation settings')
  const allowed = new Set(nodes)
  let pending
  return function prepare() {
    if (pending) return pending
    // Only submit the model ID. Never include a prompt, visitor data, a
    // keep-alive override or a request to unload another client’s model.
    pending = (async () => {
      const response = await postGenerate({ model: requested, stream: false }, AbortSignal.timeout(45_000))
      const get = (key) => response.headers.get('x-hub-pool-' + key)
      if (
        response.status !== 200 ||
        !allowed.has(get('served-by')) ||
        get('backend') !== 'ollama' ||
        get('model') !== model ||
        !get('request-id')
      ) {
        await response.body?.cancel()
        return false
      }
      const result = await response.json()
      return (
        result.model === model &&
        result.done === true &&
        result.done_reason === 'load' &&
        result.response === '' &&
        !result.error
      )
    })()
      .catch(() => false)
      .finally(() => { pending = undefined })
    return pending
  }
}
