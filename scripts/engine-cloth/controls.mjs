/* global document, Option */
// Identical controls make it possible to compare the hosts on the same file.
export function demo({ stage, view, load }) {
  const $ = (id) => document.getElementById(id)
  const embeddedTake = $('embedded').hasAttribute('data-avatar')
  let session,
    paused = false

  function play() {
    session.play(session.clips[$('motion').selectedIndex])
    paused = false
    $('toggle').textContent = 'Pause'
  }

  async function open(file) {
    $('choose').disabled = $('sample').disabled = true
    $('status').textContent = ''
    try {
      if (file?.size > 96 * 1024 * 1024) throw new Error('Select a GLB up to 96 MiB.')
      const bytes = file
        ? await file.arrayBuffer()
        : Uint8Array.from(atob($('embedded').textContent), (ch) => ch.charCodeAt(0)).buffer
      if (bytes.byteLength < 28 || new DataView(bytes).getUint32(0, true) !== 0x46546c67)
        throw new Error('Select a binary Studio GLB.')
      session = await load(bytes)
      $('motion').replaceChildren(...session.clips.map((clip) => new Option(clip?.name || 'Hold pose')))
      $('motion').selectedIndex = file || embeddedTake ? 0 : session.clips.length - 3
      $('fabric').value = session.cloth.settings.fabric
      $('wind').value = session.cloth.settings.breeze
      $('level').value = $('wind').value + '%'
      $('sample').hidden = !file
      $('name').textContent = file?.name || (embeddedTake ? 'Embedded avatar' : 'Example avatar with cape')
      document.querySelector('fieldset').disabled = false
      view(!file && !embeddedTake)
      play()
    } catch (error) {
      $('status').textContent = error.message
    } finally {
      $('choose').disabled = $('sample').disabled = false
      $('file').value = ''
    }
  }

  $('toggle').onclick = () => {
    paused = !paused
    session.pause(paused)
    $('toggle').textContent = paused ? 'Play' : 'Pause'
  }
  $('restart').onclick = play
  $('motion').onchange = play
  $('fabric').onchange = () => session.cloth.setFabric($('fabric').value)
  $('wind').oninput = () => {
    $('level').value = $('wind').value + '%'
    session.cloth.setBreeze(Number($('wind').value))
  }
  $('choose').onclick = () => $('file').click()
  $('file').onchange = () => {
    if ($('file').files[0]) open($('file').files[0])
  }
  $('sample').onclick = () => open()
  $('front').onclick = () => view(false)
  $('back').onclick = () => view(true)
  try {
    stage()
    open()
  } catch (error) {
    $('status').textContent = 'This example requires WebGL 2. ' + error.message
    for (const id of ['choose', 'front', 'back']) $(id).disabled = true
  }
}
