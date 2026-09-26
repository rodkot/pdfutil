/**
 * Пакетная обработка применяет одну цепочку к нескольким файлам. Локальные шаги используют поля и
 * операции диалогов. Серверные шаги OCR и PDF/A отправляют файл только при явном добавлении в цепочку
 * и запрещены в локальном режиме.
 */
import { engine } from '../../engine/client'
import type { Op } from '../../engine/ops'
import type { OcrLanguages } from '../../ocr/ocr'
import type { OpenResult } from '../../engine/types'
import { runTool } from '../../server/api'
import { usePrivacy } from '../../store/privacy'
import { BLANK_THRESHOLD, deskewItems, dialogById, type DocLike, type FieldDef, type Values } from '../dialogs/specs'
import { parsePageRanges } from '../ranges'

export interface StepDef {
  id: string
  fields: FieldDef[]
  /** Выполняется на сервере и требует доступа к сети. */
  server?: boolean
  /** Шаг должен быть последним, поскольку результат зашифрован. */
  last?: boolean
}

export interface Step {
  tool: string
  values: Values
}

const OP_STEPS = ['watermark', 'pageNumbers', 'bates', 'headerFooter', 'crop', 'resize', 'nup', 'booklet', 'sanitize']

export const STEP_DEFS: StepDef[] = [
  ...OP_STEPS.map((id) => ({ id, fields: dialogById(id)!.fields })),
  {
    id: 'rotateCw',
    fields: [
      { name: 'angle', kind: 'select', default: '90', options: ['90', '180', '270'] },
      { name: 'pages', kind: 'pages', default: '' },
    ],
  },
  { id: 'removeBlank', fields: dialogById('removeBlank')!.fields },
  { id: 'deskew', fields: dialogById('deskew')!.fields },
  { id: 'compress', fields: dialogById('compress')!.fields },
  { id: 'ocr', fields: dialogById('ocr')!.fields },
  { id: 'ocrServer', server: true, fields: [{ name: 'languages', kind: 'text', default: 'rus, eng' }] },
  { id: 'pdfa', server: true, fields: [] },
  { id: 'protect', last: true, fields: dialogById('protect')!.fields },
]

export const stepDef = (id: string) => STEP_DEFS.find((s) => s.id === id)

export function newStep(tool: string): Step {
  const def = stepDef(tool)!
  return { tool, values: Object.fromEntries(def.fields.map((f) => [f.name, f.default])) }
}

export const PRESETS: Record<string, string[]> = {
  archive: ['ocr', 'compress', 'pdfa'],
  publish: ['sanitize', 'watermark', 'pageNumbers', 'protect'],
  print: ['pageNumbers', 'nup'],
}

/** Ошибки цепочки до запуска с ключами batch.err_*. */
export function validate(steps: Step[], localOnly: boolean): string | null {
  if (!steps.length) return 'noSteps'
  const lastIdx = steps.findIndex((s) => stepDef(s.tool)?.last)
  if (lastIdx >= 0 && lastIdx !== steps.length - 1) return 'protectLast'
  if (localOnly && steps.some((s) => stepDef(s.tool)?.server)) return 'localOnly'
  return null
}

const COMPRESS: Record<string, { dpi: number; quality: number }> = {
  low: { dpi: 200, quality: 85 },
  medium: { dpi: 150, quality: 72 },
  high: { dpi: 100, quality: 55 },
}

export interface BatchResult {
  name: string
  data: Uint8Array
}

/** Пропускаем один файл через цепочку. Во время обработки документ существует только в воркере. */
export async function runPipeline(name: string, input: Uint8Array, steps: Step[], onStep?: (i: number) => void): Promise<BatchResult> {
  let info: OpenResult = await engine().open(input.slice().buffer)
  let doc: DocLike = { id: info.id, name, info }
  const reopen = async (bytes: Uint8Array) => {
    await engine().close(doc.id)
    info = await engine().open(bytes.slice().buffer)
    doc = { ...doc, id: info.id, info }
  }
  try {
    if (info.needsPassword) throw new Error('password')
    for (const [i, step] of steps.entries()) {
      onStep?.(i)
      const v = step.values
      switch (step.tool) {
        case 'rotateCw':
          info = await engine().apply(doc.id, { type: 'rotate', pages: parsePageRanges(String(v.pages ?? ''), info.pages.length), delta: Number(v.angle) as 90 | 180 | 270 })
          break
        case 'compress': {
          const r = await engine().compress(doc.id, { ...COMPRESS[String(v.level)], grayscale: !!v.grayscale })
          if (r.bytes.length < r.before) await reopen(r.bytes)
          break
        }
        case 'protect': {
          const perms = ['print', 'printHq', 'copy', 'modify', 'annotate', 'forms', 'assemble', 'accessibility'] as const
          const data = await engine().protect(doc.id, {
            userPassword: String(v.userPassword ?? ''),
            ownerPassword: String(v.ownerPassword ?? ''),
            permissions: Object.fromEntries(perms.map((p) => [p, !!v[`perm_${p}`]])) as Record<(typeof perms)[number], boolean>,
          })
          return { name, data }
        }
        case 'removeBlank': {
          const pages = parsePageRanges(String(v.pages ?? ''), info.pages.length)
          const blank = (await engine().detectBlank(doc.id, pages, BLANK_THRESHOLD[String(v.sensitivity)] ?? BLANK_THRESHOLD.normal)).filter((f) => f.blank).map((f) => f.page)
          if (blank.length && blank.length < info.pages.length) info = await engine().apply(doc.id, { type: 'delete', pages: blank })
          break
        }
        case 'deskew': {
          const pages = parsePageRanges(String(v.pages ?? ''), info.pages.length)
          const items = deskewItems(await engine().detectSkew(doc.id, pages, Number(v.maxAngle)), Number(v.minAngle))
          if (items.length) info = await engine().apply(doc.id, { type: 'deskew', items })
          break
        }
        case 'ocr': {
          const { runOcr } = await import('../../ocr/run')
          const pages = parsePageRanges(String(v.pages ?? ''), info.pages.length)
          const apply = async (op: Op) => (info = await engine().apply(doc.id, op)).pages
          await runOcr(doc.id, pages, info.pages, { langs: v.languages as OcrLanguages, dpi: Number(v.dpi), skipText: !!v.skipText, deskew: !!v.deskew }, apply)
          break
        }
        case 'ocrServer':
        case 'pdfa': {
          if (usePrivacy.getState().localOnly) throw new Error('localOnly')
          const bytes = await engine().save(doc.id)
          const params = step.tool === 'ocrServer' ? { languages: String(v.languages ?? 'rus, eng').split(/[\s,]+/).filter(Boolean) } : {}
          const [result] = await runTool(step.tool === 'ocrServer' ? 'ocr' : step.tool, [{ name, blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }) }], params, () => {})
          await reopen(result.data)
          break
        }
        default: {
          const spec = dialogById(step.tool)
          if (!spec?.op) throw new Error(`Unknown step ${step.tool}`)
          info = await engine().apply(doc.id, spec.op(v, doc))
        }
      }
      doc = { ...doc, info }
    }
    return { name, data: await engine().save(doc.id) }
  } finally {
    await engine().close(doc.id).catch(() => {})
  }
}

