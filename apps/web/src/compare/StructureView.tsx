import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { engine } from '../engine/client'
import type { OpenDoc } from '../store/documents'
import type { ItemStatus, StructDiff } from './structure'

const STATUS_CLASS: Record<ItemStatus, string> = {
  added: 'bg-emerald-500/10',
  removed: 'bg-red-500/10',
  changed: 'bg-amber-500/10',
  same: '',
}

/** Различия свойств, шрифтов, полей, аннотаций, закладок, вложений, слоёв и страниц. */
export function StructureView({ a, b }: { a: OpenDoc; b: OpenDoc }) {
  const { t } = useTranslation()
  const revision = JSON.stringify([a.id, a.version, b.id, b.version])
  const [result, setResult] = useState<{ revision: string; diff: StructDiff }>()
  const [all, setAll] = useState(false)

  useEffect(() => {
    let live = true
    engine().compareStructure(a.id, b.id).then((diff) => live && setResult({ revision, diff }), () => {})
    return () => {
      live = false
    }
  }, [a.id, b.id, revision])

  if (result?.revision !== revision) return <div className="flex flex-1 items-center justify-center"><Loader2 className="animate-spin text-[var(--muted)]" /></div>
  const { diff } = result

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-[var(--bg)] p-4" data-testid="structure-diff">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex items-center gap-3 text-sm">
          <span role="status">{diff.changed ? t('compare.structChanged', { count: diff.changed }) : t('compare.structSame')}</span>
          <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {t('compare.structShowAll')}</label>
        </div>
        {diff.sections.map(({ section, items, changed }) => {
          const shown = all ? items : items.filter((i) => i.status !== 'same')
          if (!shown.length) return null
          return (
            <section key={section} className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)]" aria-label={t(`compare.struct.${section}`)}>
              <h3 className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2 text-sm font-medium">
                {t(`compare.struct.${section}`)}
                {changed > 0 && <span className="rounded-full bg-amber-500/20 px-2 text-xs">{changed}</span>}
              </h3>
              <table className="w-full table-fixed text-sm">
                <thead className="text-left text-xs text-[var(--muted)]">
                  <tr><th className="w-1/4 px-3 py-1 font-normal"></th><th className="px-3 py-1 font-normal">{a.name}</th><th className="px-3 py-1 font-normal">{b.name}</th></tr>
                </thead>
                <tbody>
                  {shown.map((it) => (
                    <tr key={it.key} className={`border-t border-[var(--border)] align-top ${STATUS_CLASS[it.status]}`} data-status={it.status}>
                      <td className="px-3 py-1.5 break-words" title={t(`compare.structStatus.${it.status}`)}>{it.key}</td>
                      <td className="px-3 py-1.5 break-words">{it.a ?? <span className="text-[var(--muted)]">—</span>}</td>
                      <td className="px-3 py-1.5 break-words">{it.b ?? <span className="text-[var(--muted)]">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )
        })}
      </div>
    </div>
  )
}
