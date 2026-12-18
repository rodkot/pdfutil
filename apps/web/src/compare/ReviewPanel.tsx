import { ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Change } from './diff'
import { describeShift } from './report'
import { clusterMarkers, groupChanges, pending, STATUSES, type Marker, type Status } from './review'
import { useCompare } from './store'

export function ReviewEditor({ id, total }: { id: number; total: number }) {
  const { t } = useTranslation()
  const reviews = useCompare((s) => s.reviews)
  const review = useCompare((s) => s.review)
  const current = reviews[id] ?? pending
  const done = Object.values(reviews).filter((r) => r.status !== 'pending').length
  return (
    <section className="space-y-2 border-t border-[var(--border)] p-3 text-xs" aria-label={t('compare.review')}>
      <div className="flex items-center justify-between">
        <strong>{t('compare.review')} #{id + 1}</strong>
        <span className="text-[var(--muted)]">{done} / {total}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-[var(--hover)]">
        <div className="h-full bg-[var(--accent)]" style={{ width: (100 * done / total) + '%' }} />
      </div>
      <select className="input w-full" value={current.status} aria-label={t('compare.status')}
        onChange={(e) => review(id, { status: e.target.value as Status })}>
        {STATUSES.map((value) => <option key={value} value={value}>{t('compare.statuses.' + value)}</option>)}
      </select>
      <textarea key={id} rows={2} className="input block max-h-40 w-full resize-y" value={current.comment}
        placeholder={t('compare.comment')} aria-label={t('compare.comment')} onChange={(e) => review(id, { comment: e.target.value })} />
      <p className="text-[11px] text-[var(--muted)]">{t('compare.reviewHint')}</p>
    </section>
  )
}

function ChangeGroup({ group, children }: { group: Change[]; children: ReactNode }) {
  const { t } = useTranslation()
  const active = useCompare((s) => s.active)
  const open = group.some((ch) => ch.id === active)
  const ch = group[0]
  return (
    <li>
      <details open={open} className="group">
        <summary className="btn w-full cursor-pointer bg-[var(--hover)] text-xs">
          <ChevronRight className="group-open:rotate-90" size={14} />{t('compare.kind.' + ch.kind)} {describeShift(ch.shift)}
          <span className="ml-auto">× {group.length}</span>
        </summary>
        <ul>{children}</ul>
      </details>
    </li>
  )
}

export function GroupedChanges({ changes, grouped, render }: { changes: Change[]; grouped: boolean; render: (ch: Change) => ReactNode }) {
  const groups = useMemo(() => groupChanges(changes, grouped), [changes, grouped])
  return groups.map((group) => group.length === 1 ? render(group[0]) :
    <ChangeGroup key={group[0].id} group={group}>{group.map(render)}</ChangeGroup>)
}

export function ChangeMap({ markers, total, jump }: {
  markers: Marker[]; total: number; jump: (id: number) => void
}) {
  const { t } = useTranslation()
  const active = useCompare((s) => s.active)
  const ref = useRef<HTMLElement>(null)
  const [height, setHeight] = useState(500)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  const groups = useMemo(() => clusterMarkers(markers, total, height), [markers, total, height])
  return (
    <nav ref={ref} aria-label={t('compare.map')} className="relative my-2 w-5 shrink-0 bg-[var(--hover)]">
      {groups.map(({ changes, position }) => {
        const index = changes.findIndex((ch) => ch.id === active)
        const next = changes[(index + 1) % changes.length]
        const label = '#' + (next.id + 1) + ' · ' + t('compare.kind.' + next.kind) + (changes.length > 1 ? '  × ' + changes.length : '')
        const kinds = [...new Set(changes.map((ch) => ch.kind))]
        return <button key={changes[0].id} title={label} aria-label={label} aria-current={index >= 0}
          className="absolute left-0 h-2.5 w-full -translate-y-1/2 px-0.5 hover:z-10 focus:z-10"
          style={{ top: (100 * position) + '%' }} onClick={() => jump(next.id)}>
          <span className={'flex overflow-hidden rounded-sm ' + (index >= 0 ? 'h-1.5 ring-1 ring-[var(--text)]' : 'h-1')}>
            {kinds.map((kind) => <span key={kind} className="flex-1" style={{ background: 'rgb(var(--k-' + kind + '))' }} />)}
          </span>
        </button>
      })}
    </nav>
  )
}
