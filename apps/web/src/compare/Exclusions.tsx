import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { OpenDoc } from '../store/documents'
import { DragArea, Rectangle } from '../viewer/DragArea'
import { Thumbnail } from '../viewer/Thumbnail'
import { useCompare } from './store'

export function Exclusions({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const [open, show] = useState(false)
  const [index, select] = useState(0)
  const { regions, set, status } = useCompare()
  const n = Math.min(index, doc.info.pages.length - 1)
  const page = doc.info.pages[n]
  if (!page) return null
  const width = Math.max(30, Math.min(440, 400 * page.width / page.height))
  return <details className="mt-4 text-sm" onToggle={(e) => show(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">{t('workspace.exclusions')} ({regions.length})</summary>
    {open && <div className="mt-2 rounded-xl bg-[var(--hover)] p-3">
      <p>{t('workspace.excludeHint')}</p>
      <div className="my-2 flex flex-wrap items-center gap-2">
        <label>{t('workspace.preview')} <input className="input w-20" type="number" min={1} max={doc.info.pages.length} value={n + 1}
          onChange={(e) => select(Math.max(0, Math.floor(Number(e.target.value)) - 1))} /></label>
        {regions.map((_, i) => <button key={i} className="btn" disabled={status === 'running'} onClick={() => set({ regions: regions.filter((_, k) => k !== i) })}>{t('workspace.removeRegion')} {i + 1} ×</button>)}
      </div>
      <div className="overflow-auto">
        <div className="relative mx-auto bg-white shadow-sm" style={{ width }}>
          <Thumbnail docId={doc.id} version={doc.version} index={n} page={page} width={width} />
          {regions.map((box, i) => <Rectangle key={i} box={box} />)}
          {status !== 'running' && <DragArea onSelect={(box) => set({ regions: [...regions, box] })} />}
        </div>
      </div>
    </div>}
  </details>
}
