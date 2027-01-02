/** Asks the app around this page for a file that the app carries already. The app answers in studio/Workshop.tsx. */
export function hostFile(file: string) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      port1.close()
      if (data instanceof ArrayBuffer) resolve(data)
      else reject(Error('Missing ' + file))
    }
    window.parent.postMessage({ type: 'workshop-file', file }, location.origin, [port2])
  })
}
