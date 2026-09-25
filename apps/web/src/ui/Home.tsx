import { FileUp, Server, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { tools, type ToolDefinition } from '../tools/registry'
import { useDocuments } from '../store/documents'
import { pickFiles } from './files'
import { toolFilter } from './filter'
import { usePrivacy } from '../store/privacy'
import { usePrivacyDialog } from './PrivacyDialog'
import { useWhatsNew } from './WhatsNew'
import { useTour } from './Tour'

/** Начальный экран с областью загрузки и поиском по всем инструментам. */
export function Home() {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const openFiles = useDocuments((s) => s.openFiles)
  const setMode = useDocuments((s) => s.setMode)
  const showPrivacy = usePrivacyDialog((s) => s.show)
  const localOnly = usePrivacy((s) => s.localOnly)
  const blocked = (tool: ToolDefinition) => !!tool.soon || (localOnly && tool.runsOn === 'server')

  const featured = tools.filter((tool) => tool.featured)
  const shown = featured
    .map((tool) => ({ tool, score: toolFilter(t(`tool.${tool.id}`), q, [tool.id, t(`cat.${tool.category}`)]) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.tool)

  const launch = async (tool: ToolDefinition) => {
    if (blocked(tool)) return
    if (tool.needsDoc && tool.runsOn !== 'server') {
      const files = await pickFiles({ accept: 'application/pdf' })
      if (!files.length) return
      await openFiles(files)
      if (tool.category === 'pages') setMode('pages')
      await tool.run?.()
      return
    }
    await tool.run?.()
  }

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:py-16">
        <h1 className="text-center text-3xl font-semibold tracking-tight sm:text-4xl">{t('app.tagline')}</h1>
        <button
          onClick={async () => openFiles(await pickFiles({ accept: 'application/pdf', multiple: true }))}
          data-tour="drop"
          className="dropzone mx-auto mt-8 flex w-full max-w-2xl flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--border)] px-6 py-12 hover:border-[var(--accent)]"
        >
          <FileUp size={40} className="text-[var(--accent)]" />
          <span className="text-lg font-medium">{t('home.drop')}</span>
          <span className="text-sm text-[var(--muted)]">
            {t('home.or')} <span className="text-[var(--accent)] underline">{t('home.choose')}</span>
          </span>
          <span className="text-xs text-[var(--muted)]">{t('home.paste')}</span>
        </button>
        <button className="mx-auto mt-3 flex items-center justify-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)]" onClick={showPrivacy}>
          <ShieldCheck size={14} /> {t('app.local')} · <span className="underline">{t('privacy.more')}</span>
        </button>
        <p className="mt-1 text-center text-xs text-[var(--muted)]">
          <button className="underline hover:text-[var(--text)]" onClick={() => useWhatsNew.getState().show()}>{t('whatsNew.link')}</button>
          {' · '}
          <button className="underline hover:text-[var(--text)]" onClick={() => useTour.getState().start()}>{t('tour.link')}</button>
        </p>

        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('home.search')}
          className="input mx-auto mt-12 block w-full max-w-md"
        />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-tour="tools">
          {shown.map((tool) => (
            <button
              key={tool.id}
              onClick={() => void launch(tool)}
              disabled={blocked(tool)}
              title={localOnly && tool.runsOn === 'server' ? t('privacy.blocked') : undefined}
              className="tool-card flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 text-left hover:border-[var(--accent)] disabled:hover:border-[var(--border)]"
            >
              <tool.icon size={22} className={blocked(tool) ? 'text-[var(--muted)]' : 'text-[var(--accent)]'} />
              <span className="flex flex-col">
                <span className={`text-sm font-medium ${blocked(tool) ? 'text-[var(--muted)]' : ''}`}>{t(`tool.${tool.id}`)}</span>
                <span className="text-xs text-[var(--muted)]">
                  {t(`cat.${tool.category}`)}
                  {tool.soon && ` · ${t('home.soon')}`}
                  {tool.runsOn === 'server' && <span className="ml-1 inline-flex items-center gap-0.5 text-amber-600"> · <Server size={10} /> {t('server.badge')}</span>}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
