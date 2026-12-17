import { ChevronLeft, ChevronRight, Command, Download, FileInput, Languages, Moon, MoonStar, Presentation, Redo2, ShieldCheck, ShieldOff, Sun, Undo2, X, ZoomIn, ZoomOut, CornerUpLeft, CornerUpRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { setLanguage } from '../i18n'
import { useActiveDoc, useDocuments, type Mode } from '../store/documents'
import { toolById } from '../tools/registry'
import { formatShortcut } from '../tools/shortcuts'
import { fitZoom } from '../viewer/layout'
import { goBack, goForward, gotoPage } from '../viewer/navigation'
import { canGoBack, canGoForward, useHistory } from '../viewer/history'
import { usePrivacy } from '../store/privacy'
import { usePrivacyDialog } from './PrivacyDialog'
import { useTheme } from './theme'
import { useView, type PageLayout } from '../viewer/viewSettings'

const MODES: { id: Mode; ready: boolean }[] = [
  { id: 'view', ready: true },
  { id: 'pages', ready: true },
  { id: 'annotate', ready: true },
  { id: 'edit', ready: true },
  { id: 'forms', ready: true },
  { id: 'redact', ready: true },
  { id: 'sign', ready: true },
  { id: 'facsimile', ready: true },
  { id: 'compare', ready: true },
  { id: 'inspect', ready: true },
]

function IconButton({ label, shortcut, onClick, disabled, children }: {
  label: string; shortcut?: string; onClick: () => void; disabled?: boolean; children: React.ReactNode
}) {
  return (
    <button className="icon-btn" onClick={onClick} disabled={disabled} title={shortcut ? `${label} (${formatShortcut(shortcut)})` : label} aria-label={label}>
      {children}
    </button>
  )
}

export function Toolbar({ onPalette }: { onPalette: () => void }) {
  const { t, i18n } = useTranslation()
  const doc = useActiveDoc()
  const { docs, activeId, mode, zoom, currentPage, activate, close, setMode, setZoom, undo, redo, renamingId, setRenaming } = useDocuments()
  const history = useHistory((s) => s.docs)
  const { theme, toggle } = useTheme()
  const run = (id: string) => void toolById(id)?.run?.()
  const localOnly = usePrivacy((p) => p.localOnly)
  const showPrivacy = usePrivacyDialog((p) => p.show)
  const view = useView()

  return (
    <header className="toolbar flex flex-col border-b border-[var(--border)] bg-[var(--panel)]">
      <div className="flex h-12 items-center gap-2 px-3">
        <span className="mr-2 font-semibold tracking-tight">
          PDF<span className="text-[var(--accent)]">Util</span>
        </span>
        <IconButton label={t('toolbar.open')} shortcut="Mod+O" onClick={() => run('open')}>
          <FileInput size={18} />
        </IconButton>
        {doc && (
          <>
            <IconButton label={t('toolbar.save')} shortcut="Mod+S" onClick={() => run('download')}>
              <Download size={18} />
            </IconButton>
            <span className="sep" />
            <IconButton label={t('toolbar.undo')} shortcut="Mod+Z" onClick={undo} disabled={!doc.history.length}>
              <Undo2 size={18} />
            </IconButton>
            <IconButton label={t('toolbar.redo')} shortcut="Mod+Shift+Z" onClick={redo} disabled={!doc.future.length}>
              <Redo2 size={18} />
            </IconButton>
            <span className="sep" />
            <IconButton label={t('toolbar.back')} shortcut="Alt+ArrowLeft" onClick={goBack} disabled={!canGoBack(history, activeId)}>
              <CornerUpLeft size={18} />
            </IconButton>
            <IconButton label={t('toolbar.forward')} shortcut="Alt+ArrowRight" onClick={goForward} disabled={!canGoForward(history, activeId)}>
              <CornerUpRight size={18} />
            </IconButton>
          </>
        )}

        {/* Вкладки документов */}
        <nav className="ml-2 flex min-w-0 flex-1 gap-1 overflow-x-auto" aria-label="Documents">
          {docs.map((d) => (
            <div
              key={d.id}
              className={`group flex max-w-52 shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm ${d.id === activeId ? 'bg-[var(--hover)] font-medium' : 'text-[var(--muted)] hover:bg-[var(--hover)]'}`}
            >
              {renamingId === d.id ? (
                <RenameInput name={d.name} onDone={(name) => { setRenaming(null); if (name !== null) useDocuments.getState().rename(d.id, name) }} />
              ) : (
                <button className="truncate" onClick={() => activate(d.id)} onDoubleClick={() => setRenaming(d.id)} title={`${d.name} · ${t('toolbar.renameHint')}`}>
                  {d.history.length !== d.savedAt && <span className="mr-1 text-[var(--accent)]">●</span>}
                  {d.name}
                </button>
              )}
              <button className="opacity-50 hover:opacity-100" onClick={() => close(d.id)} aria-label={t('toolbar.close')}>
                <X size={14} />
              </button>
            </div>
          ))}
        </nav>

        <button className="btn hidden text-[var(--muted)] sm:flex" onClick={onPalette} title={t('toolbar.palette')} data-tour="palette">
          <Command size={14} /> <span className="text-xs">{formatShortcut('Mod+K')}</span>
        </button>
        <button
          className={`btn text-xs ${localOnly ? 'text-emerald-600' : 'text-[var(--muted)]'}`}
          onClick={showPrivacy}
          data-tour="privacy"
          title={t('privacy.title')}
          aria-label={t('privacy.title')}
        >
          {localOnly ? <ShieldCheck size={16} /> : <ShieldOff size={16} />}
          <span className="hidden lg:inline">{localOnly ? t('privacy.badgeLocal') : t('privacy.badgeHybrid')}</span>
        </button>
        <IconButton label={t('toolbar.language')} onClick={() => setLanguage(i18n.language === 'ru' ? 'en' : 'ru')}>
          <Languages size={18} />
        </IconButton>
        <IconButton label={t('toolbar.theme')} onClick={toggle}>
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </IconButton>
      </div>

      {doc && !doc.info.needsPassword && (
        <div className="flex h-10 items-center gap-2 border-t border-[var(--border)] px-3">
          <div role="tablist" className="flex gap-0.5 overflow-x-auto">
            {MODES.map((m) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={mode === m.id}
                disabled={!m.ready}
                onClick={() => setMode(m.id)}
                title={m.ready ? undefined : t('home.soon')}
                className={`rounded-md px-3 py-1 text-sm whitespace-nowrap disabled:opacity-40 ${mode === m.id ? 'bg-[var(--accent)] text-white' : 'hover:bg-[var(--hover)]'}`}
              >
                {t(`mode.${m.id}`)}
              </button>
            ))}
          </div>
          {(mode === 'view' || mode === 'annotate' || mode === 'forms' || mode === 'edit' || mode === 'redact' || mode === 'sign' || mode === 'facsimile' || mode === 'inspect') && (
            <div className="ml-auto flex items-center gap-1">
              <IconButton label={t('toolbar.prev')} onClick={() => gotoPage({ page: currentPage - 1 })} disabled={currentPage === 0}>
                <ChevronLeft size={18} />
              </IconButton>
              <PageInput key={currentPage} current={currentPage} total={doc.info.pages.length} />
              <IconButton label={t('toolbar.next')} onClick={() => gotoPage({ page: currentPage + 1 })} disabled={currentPage >= doc.info.pages.length - 1}>
                <ChevronRight size={18} />
              </IconButton>
              <span className="sep" />
              <IconButton label={t('toolbar.zoomOut')} shortcut="Mod+-" onClick={() => setZoom(zoom / 1.25)}>
                <ZoomOut size={18} />
              </IconButton>
              <select
                className="input w-24 py-0.5 text-sm"
                value=""
                onChange={(e) => {
                  const v = e.target.value
                  setZoom(v === 'width' || v === 'page' ? fitZoom(doc, v) : Number(v))
                }}
                aria-label="Zoom"
              >
                <option value="" hidden>{Math.round(zoom * 100)}%</option>
                <option value="width">{t('toolbar.fitWidth')}</option>
                <option value="page">{t('toolbar.fitPage')}</option>
                {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((z) => (
                  <option key={z} value={z}>{z * 100}%</option>
                ))}
              </select>
              <IconButton label={t('toolbar.zoomIn')} shortcut="Mod+=" onClick={() => setZoom(zoom * 1.25)}>
                <ZoomIn size={18} />
              </IconButton>
              <span className="sep" />
              <select className="input hidden w-32 py-0.5 text-sm lg:block" aria-label={t('view.layout')} value={view.layout} onChange={(e) => view.setLayout(e.target.value as PageLayout)}>
                {(['single', 'spread', 'book'] as const).map((l) => <option key={l} value={l}>{t(`view.layouts.${l}`)}</option>)}
              </select>
              <button className={`icon-btn ${view.night ? 'bg-[var(--hover)] text-[var(--accent)]' : ''}`} onClick={view.toggleNight} title={t('tool.nightMode')} aria-label={t('tool.nightMode')} aria-pressed={view.night}>
                <MoonStar size={18} />
              </button>
              <IconButton label={t('tool.present')} shortcut="F5" onClick={() => view.setPresenting(true)}>
                <Presentation size={18} />
              </IconButton>
            </div>
          )}
        </div>
      )}
    </header>
  )
}

function PageInput({ current, total }: { current: number; total: number }) {
  const [value, setValue] = useState(String(current + 1))
  return (
    <span className="flex items-center gap-1 text-sm">
      <input
        className="input w-12 py-0.5 text-center"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          const n = parseInt(value, 10)
          if (n >= 1 && n <= total) gotoPage({ page: n - 1 })
          else setValue(String(current + 1))
        }}
        aria-label="Page number"
      />
      <span className="whitespace-nowrap text-[var(--muted)]">/ {total}</span>
    </span>
  )
}

/**
 * Редактор имени вкладки. Enter и потеря фокуса применяют имя, Esc отменяет ввод. Расширение
 * сохраняется.
 */
function RenameInput({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(name.replace(/\.pdf$/i, ''))
  const done = useRef(false)
  const finish = (v: string | null) => {
    if (done.current) return
    done.current = true
    onDone(v)
  }
  return (
    <input
      className="input w-44 py-0.5 text-sm"
      aria-label={t('toolbar.rename')}
      value={value}
      autoFocus
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(value)
        else if (e.key === 'Escape') finish(null)
        e.stopPropagation()
      }}
    />
  )
}
