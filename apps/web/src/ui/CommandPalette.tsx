import { Command } from 'cmdk'
import { useTranslation } from 'react-i18next'
import { useDocuments } from '../store/documents'
import { usePrivacy } from '../store/privacy'
import { tools, type Category } from '../tools/registry'
import { formatShortcut } from '../tools/shortcuts'
import { toolFilter } from './filter'

const ORDER: Category[] = ['file', 'view', 'pages', 'annotate', 'edit', 'forms', 'compare', 'inspect', 'convert', 'ocr', 'optimize', 'security']

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const hasDoc = useDocuments((s) => !!s.activeId)
  const localOnly = usePrivacy((s) => s.localOnly)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[15vh]" onClick={onClose}>
      <Command
        label={t('toolbar.palette')}
        filter={toolFilter}
        className="palette w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <Command.Input autoFocus placeholder={t('home.search')} className="w-full border-b border-[var(--border)] bg-transparent px-4 py-3 outline-none" />
        <Command.List className="max-h-[50vh] overflow-auto p-2">
          <Command.Empty className="p-4 text-sm text-[var(--muted)]">{t('search.none')}</Command.Empty>
          {ORDER.map((cat) => {
            const items = tools.filter((tool) => tool.category === cat)
            if (!items.length) return null
            return (
              <Command.Group key={cat} heading={t(`cat.${cat}`)}>
                {items.map((tool) => {
                  const disabled = tool.soon || (tool.needsDoc && !hasDoc) || (localOnly && tool.runsOn === 'server')
                  return (
                    <Command.Item
                      key={tool.id}
                      value={t(`tool.${tool.id}`)}
                      keywords={[tool.id, t(`cat.${tool.category}`)]}
                      disabled={disabled}
                      onSelect={() => {
                        onClose()
                        void tool.run?.()
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm data-[disabled=true]:cursor-default data-[disabled=true]:opacity-40 data-[selected=true]:bg-[var(--hover)]"
                    >
                      <tool.icon size={16} className="text-[var(--muted)]" />
                      <span className="flex-1">{t(`tool.${tool.id}`)}</span>
                      {tool.soon && <span className="text-xs text-[var(--muted)]">{t('home.soon')}</span>}
                      {tool.shortcut && <kbd className="text-xs text-[var(--muted)]">{formatShortcut(tool.shortcut)}</kbd>}
                    </Command.Item>
                  )
                })}
              </Command.Group>
            )
          })}
        </Command.List>
      </Command>
    </div>
  )
}
