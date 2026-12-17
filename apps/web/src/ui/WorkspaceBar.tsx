import { Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useActiveDoc, useDocuments } from '../store/documents'
import { usePrivacy } from '../store/privacy'
import { useWorkspace } from '../store/workspace'
import { toolById } from '../tools/registry'

const quick = ['revisions', 'snapshot', 'measure', 'compareOriginal', 'duplicates', 'sizeReport', 'targetSize']

export function WorkspaceBar({ onPalette }: { onPalette: () => void }) {
  const { t } = useTranslation()
  const doc = useActiveDoc()
  const mode = useDocuments((s) => s.mode)
  const { favorites, interaction } = useWorkspace()
  const local = usePrivacy((s) => s.localOnly)
  const ready = doc && !doc.info.needsPassword
  const showTools = ready && mode === 'view'
  if (!showTools && !favorites.length) return null
  const action = (id: string) => {
    const tool = toolById(id)
    if (!tool || tool.soon) return null
    const disabled = (tool.needsDoc && !ready) || (local && tool.runsOn === 'server')
    return <button key={id} className="btn shrink-0 gap-1.5 px-2 py-1 text-xs disabled:opacity-40 aria-pressed:bg-[var(--hover)] aria-pressed:text-[var(--accent)]"
      disabled={disabled} aria-pressed={id === 'snapshot' || id === 'measure' ? interaction === id : undefined}
      onClick={() => void tool.run?.()} title={t('tool.' + id)}>
      <tool.icon size={15} /> {t('tool.' + id)}
    </button>
  }
  return <div role="toolbar" aria-label={t('workspace.quick')} className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--panel)] px-3 py-1 whitespace-nowrap">
    <button className="icon-btn shrink-0" aria-label={t('workspace.favoriteHint')} title={t('workspace.favoriteHint')} onClick={onPalette}>
      <Star size={16} className="text-amber-500" fill={favorites.length ? 'currentColor' : 'none'} />
    </button>
    {favorites.map(action)}
    {showTools && <><span className="sep" />{quick.filter((id) => !favorites.includes(id)).map(action)}</>}
  </div>
}
