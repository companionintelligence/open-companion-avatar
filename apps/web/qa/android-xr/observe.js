;(() => {
  const tag = new URLSearchParams(location.search).get('qa') || ''
  const out = (event, detail = '') => console.log('XRQ|' + event + '|' + detail)
  // Read this only after the host has acknowledged a drawn Android frame.
  // Keep resources local, omit query strings, and avoid network logging.
  window.xrTrialTimeline = () => {
    const marks = performance
      .getEntriesByType('mark')
      .filter((e) => /^studio:portrait-[a-z-]+$/.test(e.name))
      .map((e) => [e.name, Math.round(e.startTime)])
      .slice(0, 14)
    const resources = performance
      .getEntriesByType('resource')
      .filter((e) => e.name.startsWith(location.origin + '/assets/'))
      .flatMap((e) => {
        const file = new URL(e.name).pathname.split('/').pop()
        if (!/^[a-zA-Z0-9_.-]{1,85}$/.test(file)) return []
        if (!/\.glb$|^machineReflections-|^(index|vendor-|Studio|pack-|Panel)/i.test(file)) return []
        return [[file, Math.round(e.startTime), Math.round(e.responseEnd), e.decodedBodySize]]
      })
      .slice(0, 19)
    return {
      marks,
      resources,
      androidXR: /Android XR/i.test(navigator.userAgent),
      memoryGB: navigator.deviceMemory,
      preloads: document.querySelectorAll('link[rel=preload][as=fetch]').length
    }
  }
  const once = new PerformanceObserver((list) => {
    for (const item of list.getEntries()) {
      if (item.name !== 'studio:portrait-drawn') continue
      once.disconnect()
      out('drawn', String(Math.round(item.startTime)))
      return
    }
  })
  once.observe({ type: 'mark', buffered: true })
  const find = (s) => document.querySelector(s)
  const waitFor = async (f) => {
    const began = performance.now()
    while (!f()) {
      if (find('.as-foundry [role=alert]')) throw Error('portrait error')
      if (performance.now() - began > 360000) throw Error('setup timeout')
      await new Promise((r) => setTimeout(r, 80))
    }
    return f()
  }
  const setup = async () => {
    const intro = () =>
      [...document.querySelectorAll('button')].find((b) => /^Continue/.test(b.textContent.trim()))
    await waitFor(() => intro() || find('[data-foundry-open]') || find('[data-portrait-pinned]'))
    if (find('[data-portrait-pinned]')) throw Error('already saved')
    intro()?.click()
    ;(await waitFor(() => find('[data-foundry-open]'))).click()
    await waitFor(() => find('[data-use-june]') || find('[data-portrait-rights]'))
    find('[data-use-june]')?.click()
    const rights = await waitFor(() => find('[data-portrait-rights]'))
    if (!rights.checked) rights.click()
    await waitFor(() => find('[data-portrait-input]:enabled'))
    out('progress', 'picker enabled')
    const files = await Promise.all(
      __XR_FIXTURE_NAMES__.map(async (file, i) => {
        const response = await fetch('/fixture/' + file, { cache: 'no-store' })
        if (!response.ok) throw Error('missing QA file')
        const bytes = await response.arrayBuffer()
        if (!bytes.byteLength) throw Error('empty QA file')
        out('progress', 'file ' + i + ' read')
        return new File([bytes], file)
      })
    )
    const dt = new DataTransfer()
    for (const file of files) dt.items.add(file)
    const input = await waitFor(() => find('[data-portrait-input]:enabled'))
    input.files = dt.files
    if (input.files.length !== files.length) throw Error('incomplete file transfer')
    input.dispatchEvent(new Event('change', { bubbles: true }))
    out('progress', 'picker change sent')
    await waitFor(() => find('[data-portrait-status]')?.textContent === 'Attached')
    ;(await waitFor(() => find('[data-portrait-pin]'))).click()
    await waitFor(() => find('[data-portrait-pinned]'))
    out('pinned')
  }
  if (tag.startsWith('pin-')) setup().catch(() => out('failed', 'fixture import failed'))
})()
