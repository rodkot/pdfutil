import { engine } from '../engine/client'
import i18n from '../i18n'
import { useDocuments } from '../store/documents'
import { pickFiles, saveBytes } from '../ui/files'

const active = () => {
  const s = useDocuments.getState()
  return s.docs.find((d) => d.id === s.activeId)
}

/** Скачивает комментарии и значения полей активного документа в формате .xfdf. */
export async function downloadXfdf() {
  const doc = active()
  if (!doc) return
  const xml = await engine().exportXfdf(doc.id, doc.name)
  saveBytes(`${doc.name.replace(/\.pdf$/i, '')}.xfdf`, new TextEncoder().encode(xml), 'application/vnd.adobe.xfdf')
}

/** Импортирует аннотации и значения полей из .xfdf за один шаг истории. */
export async function importXfdfFile() {
  if (!active()) return
  const [file] = await pickFiles({ accept: '.xfdf,application/vnd.adobe.xfdf,application/xml,text/xml' })
  if (!file) return
  const xml = await file.text()
  if (!/<xfdf[\s>]/.test(xml)) {
    useDocuments.getState().setError(i18n.t('annot.notXfdf', { name: file.name }))
    return
  }
  await useDocuments.getState().apply({ type: 'importXfdf', xml })
}
