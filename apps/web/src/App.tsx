import { X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useActiveDoc, useDocuments } from './store/documents'
import { startSession } from './store/session'
import { useToolShortcuts } from './tools/shortcuts'
import { ServerToolDialog } from './server/ServerToolDialog'
import { useClientTool } from './tools/dialogs/store'
import { useBatch } from './tools/batch/store'
import { CommandPalette } from './ui/CommandPalette'
import { isPdf } from './ui/files'
import { openFromClipboard, payloadOf, typingTarget } from './ui/clipboard'
import { Home } from './ui/Home'
import { PasswordPrompt } from './ui/PasswordPrompt'
import { PrivacyDialog } from './ui/PrivacyDialog'
import { checkWhatsNew } from './store/whatsNew'
import { WhatsNewDialog } from './ui/WhatsNew'
import { Tour } from './ui/Tour'
import { Toolbar } from './ui/Toolbar'
import { PagesGrid } from './viewer/PagesGrid'
import { Sidebar } from './viewer/Sidebar'
import { ReadingView } from './viewer/PageTools'
import { WorkspaceBar } from './ui/WorkspaceBar'
import { useWorkspace } from './store/workspace'
import { Presentation } from './viewer/Presentation'

const WorkspaceDialog = lazy(() => import('./ui/WorkspaceDialog'))

// Тяжёлые режимы загружаются при первом обращении, чтобы уменьшить начальную загрузку.
const AnnotateView = lazy(() => import('./annotate/AnnotateView').then((m) => ({ default: m.AnnotateView })))
const FormsView = lazy(() => import('./forms/FormsView').then((m) => ({ default: m.FormsView })))
const CompareView = lazy(() => import('./compare/CompareView').then((m) => ({ default: m.CompareView })))
const EditView = lazy(() => import('./edit/EditView').then((m) => ({ default: m.EditView })))
const FacsimileView = lazy(() => import('./facsimile/FacsimileView').then((m) => ({ default: m.FacsimileView })))
const RedactView = lazy(() => import('./redact/RedactView').then((m) => ({ default: m.RedactView })))
const SignView = lazy(() => import('./sign/SignView').then((m) => ({ default: m.SignView })))
// Диалоги инструментов тоже загружаются по запросу.
const ClientToolDialog = lazy(() => import('./tools/dialogs/ClientToolDialog'))
const BatchDialog = lazy(() => import('./tools/batch/BatchDialog'))
const InspectView = lazy(() => import('./inspect/InspectView').then((m) => ({ default: m.InspectView })))

// Переменная на уровне модуля исключает повторное восстановление при двойном запуске эффектов в
// StrictMode.
let restoring: Promise<void> | null = null

export default function App() {
  const { t } = useTranslation()
  const doc = useActiveDoc()
  const mode = useDocuments((s) => s.mode)
  const error = useDocuments((s) => s.error)
  const setError = useDocuments((s) => s.setError)
  const openFiles = useDocuments((s) => s.openFiles)
  const [palette, setPalette] = useState(false)
  const toolOpen = useClientTool((s) => s.id !== null)
  const panel = useWorkspace((s) => s.panel)
  const batchOpen = useBatch((s) => s.open)
  const [dragOver, setDragOver] = useState(false)
  const togglePalette = useCallback(() => setPalette((p) => !p), [])
  useToolShortcuts(togglePalette)

  // Восстанавливаем документы текущей вкладки и удаляем данные закрытых вкладок.
  useEffect(() => {
    restoring ??= useDocuments.getState().restore()
    checkWhatsNew()
    return startSession()
  }, [])

  // PDF можно перетащить в любую часть окна.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      setDragOver(true)
    }
    const leave = (e: DragEvent) => e.relatedTarget === null && setDragOver(false)
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return
      e.preventDefault()
      setDragOver(false)
      const files = [...e.dataTransfer.files].filter(isPdf)
      if (files.length) void openFiles(files)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [openFiles])

  // Вне полей ввода Ctrl+V вставляет PDF, изображения или текст Base64.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (typingTarget(e.target) || document.querySelector('[role="dialog"]')) return
      const payload = payloadOf(e)
      if (!payload.files.length && !payload.text.trim()) return
      e.preventDefault()
      openFromClipboard(payload).catch((err: Error) => setError(err.message))
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [setError])

  // Предупреждаем о возможной потере несохранённых правок.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (useDocuments.getState().docs.some((d) => d.history.length !== d.savedAt)) e.preventDefault()
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [])

  return (
    <div className="flex h-dvh flex-col">
      <Toolbar onPalette={togglePalette} />
      <WorkspaceBar onPalette={togglePalette} />
      <main className="flex min-h-0 flex-1">
        <Suspense fallback={<div className="flex-1" />}>
        {!doc && <div className="flex-1"><Home /></div>}
        {doc && doc.info.needsPassword && mode !== 'compare' && <div className="flex-1"><PasswordPrompt doc={doc} /></div>}
        {doc && !doc.info.needsPassword && mode === 'view' && (
          <>
            <div className="hidden md:block"><Sidebar doc={doc} /></div>
            <div className="min-w-0 flex-1 bg-[var(--canvas)]"><ReadingView doc={doc} /></div>
          </>
        )}
        {doc && mode === 'compare' && (
          <div className="min-w-0 flex-1"><CompareView /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'annotate' && (
          <div className="min-w-0 flex-1"><AnnotateView doc={doc} /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'forms' && (
          <div className="min-w-0 flex-1"><FormsView doc={doc} /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'edit' && (
          <div className="min-w-0 flex-1"><EditView doc={doc} /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'redact' && (
          <div className="min-w-0 flex-1"><RedactView doc={doc} /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'sign' && (
          <div className="min-w-0 flex-1"><SignView doc={doc} /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'facsimile' && (
          <div className="min-w-0 flex-1"><FacsimileView doc={doc} /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'inspect' && (
          <div className="min-w-0 flex-1 bg-[var(--bg)]"><InspectView doc={doc} /></div>
        )}
        {doc && !doc.info.needsPassword && mode === 'pages' && (
          <div className="min-w-0 flex-1 bg-[var(--canvas)]"><PagesGrid doc={doc} /></div>
        )}
        </Suspense>
      </main>

      <footer className="shrink-0 border-t border-[var(--border)] bg-[var(--panel)] px-3 py-1 text-right text-xs text-[var(--muted)]">
        {t('app.version')} <span data-testid="app-version" className="select-text font-mono">{import.meta.env.VITE_APP_VERSION || 'dev'}</span>
      </footer>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <ServerToolDialog />
      <Suspense fallback={null}>
        {panel && doc && !doc.info.needsPassword && <WorkspaceDialog key={doc.id + ':' + doc.version + ':' + panel} doc={doc} panel={panel} />}
        {toolOpen && <ClientToolDialog />}
        {batchOpen && <BatchDialog />}
      </Suspense>
      <PrivacyDialog />
      <WhatsNewDialog />
      <Tour />
      <Presentation />

      {dragOver && (
        <div className="pointer-events-none fixed inset-3 z-40 flex items-center justify-center rounded-2xl border-4 border-dashed border-[var(--accent)] bg-[var(--accent)]/10 text-xl font-medium">
          {t('home.drop')}
        </div>
      )}

      {error && (
        <div role="alert" className="fixed bottom-4 left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-3 rounded-lg bg-red-600 px-4 py-2.5 text-sm text-white shadow-lg">
          <span><b>{t('err.title')}:</b> {error}</span>
          <button onClick={() => setError(null)} aria-label="close"><X size={16} /></button>
        </div>
      )}
    </div>
  )
}
