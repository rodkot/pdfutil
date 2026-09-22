import { Lock } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocuments, type OpenDoc } from '../store/documents'

export function PasswordPrompt({ doc }: { doc: OpenDoc }) {
  const { t } = useTranslation()
  const unlock = useDocuments((s) => s.unlock)
  const [password, setPassword] = useState('')
  return (
    <form
      className="mx-auto mt-24 flex max-w-sm flex-col items-center gap-4 px-4"
      onSubmit={(e) => {
        e.preventDefault()
        void unlock(doc.id, password)
      }}
    >
      <Lock size={36} className="text-[var(--accent)]" />
      <h2 className="text-center text-lg font-medium">{t('password.title')}</h2>
      <input autoFocus type="password" className="input w-full" placeholder={t('password.placeholder')} value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="btn-primary w-full" type="submit">{t('password.submit')}</button>
    </form>
  )
}
