// Trusted gateway only. Keep the public guide fixed for the lifetime of a
// presenter and grant. Never pass visitor data or placeholder turns here.
export function createGuidePreparation({ model, requested = model, nodes, publicGuide, postChat }) {
  if (
    !model || !requested || !Array.isArray(nodes) || !nodes.length ||
    typeof postChat !== 'function' || typeof publicGuide !== 'string' ||
    !publicGuide.trim() || publicGuide.length > 4096
  ) throw Error('Missing public guide settings')
  const allowed = new Set(nodes)
  let pending
  return function prepare() {
    if (pending) return pending
    pending = (async () => {
      const response = await postChat({
        model: requested, stream: false, think: false,
        messages: [{ role: 'system', content: publicGuide }],
        options: { num_predict: 1, temperature: 0 },
      }, AbortSignal.timeout(45_000))
      const header = field => response.headers.get('x-hub-pool-' + field)
      if (
        response.status !== 200 || !allowed.has(header('served-by')) ||
        header('backend') !== 'ollama' || header('model') !== model || !header('request-id')
      ) {
        await response.body?.cancel()
        return null
      }
      const result = await response.json()
      if (
        result.error || result.model !== model || result.done !== true ||
        !Number.isSafeInteger(result.prompt_eval_count) || result.prompt_eval_count <= 0 ||
        !Number.isFinite(result.load_duration) || result.load_duration < 0
      ) return null
      // Neither a readiness report nor the conversation receives a generated token.
      return { publicTokens: result.prompt_eval_count, load: Math.round(result.load_duration / 1e6) }
    })().catch(() => null).finally(() => { pending = undefined })
    return pending
  }
}
