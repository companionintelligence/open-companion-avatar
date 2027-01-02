import { useSimpleStore } from '@hexafield/simple-store/react'
import { LOCUS_SCENES, type LocusId } from '../../../gallery/locusScenes'
import { LocusLoad } from './loadState'

export function LocusStatus({ id }: { id: LocusId }) {
  const [load] = useSimpleStore(LocusLoad)
  const status = id === load.id ? load.status : 'loading'
  const title = LOCUS_SCENES.find(item => item.id === id)?.title
  return (
    <div role="status" data-locus-status={status} className="locus-status">
      {status === 'loading' && <>Loading {title}… {load.progress ? <span aria-hidden>{load.progress}%</span> : null}</>}
      {status === 'failed' && (
        <>
          <span>Couldn’t load the scenery for {title}.</span>
          <button type="button" onClick={() => location.reload()}>Retry</button>
          <a href="?gallery=locus">Gallery</a>
        </>
      )}
    </div>
  )
}
