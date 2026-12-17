import type * as mupdf from 'mupdf'
import { addField, applyRedactions, createAnnot, deleteAnnot, resetForm, setField, stripMetadata, updateAnnot, type AnnotPatch, type AnnotSpec, type ImageRedaction, type NewField } from './annots'
import { addTextLayer, applyStamp, writeOutline, attachFile, deleteImage, deskewPages, detachFile, impose, insertImage, moveImage, replaceImage, resizePages, setLayers, type AttachSpec, type DeskewItem, type LayerWord, type ImposeSpec, type InsertImageSpec, type ResizeSpec, type StampSpec } from './pageops'
import { applyTextEdit, type TextEdit } from './textedit'
import { sanitize, type SanitizeSpec } from './convert'
import { importXfdf } from './xfdf'
import { removeSignatures } from '../sign/prepare'
import { copyPages, rearrange } from './pageTransfer'
import type { Box, OutlineNode } from './types'

/**
 * Исходные байты и журнал операций воспроизводят текущий документ, обеспечивают отмену и повтор и
 * позволяют серверу применять те же правки. Индексы страниц относятся к состоянию непосредственно
 * перед операцией.
 */
export type Op =
  | { type: 'rotate'; pages: number[]; delta: 90 | 180 | 270 }
  | { type: 'delete'; pages: number[] }
  /**
   * Новый порядок по исходным индексам. Пропуск извлекает подмножество страниц, повтор дублирует
   * страницу.
   */
  | { type: 'rearrange'; order: number[] }
  | { type: 'insertBlank'; at: number; width: number; height: number }
  | { type: 'insertFrom'; at: number; data: Uint8Array; pages?: number[]; sourceName?: string }
  | { type: 'crop'; pages: number[]; box: Box }
  | { type: 'setMeta'; key: string; value: string }
  | { type: 'addAnnot'; page: number; annot: AnnotSpec }
  | { type: 'updateAnnot'; page: number; id: string; patch: AnnotPatch }
  | { type: 'deleteAnnot'; page: number; id: string }
  | { type: 'setField'; name: string; value: string }
  | { type: 'resetForm' }
  | { type: 'addField'; page: number; field: NewField }
  /** Встроить аннотации и поля формы в содержимое страницы. */
  | { type: 'flatten'; annots: boolean; widgets: boolean }
  /** Безвозвратно удалить содержимое под метками на указанных страницах или по умолчанию на всех. */
  | { type: 'applyRedactions'; pages?: number[]; boxes: boolean; images: ImageRedaction }
  | { type: 'stripMetadata' }
  /** Заменить текст области или добавить текст по алгоритму из textedit.ts. */
  | { type: 'editText'; page: number; edit: TextEdit }
  /** Водяные знаки, номера страниц, нумерация Бейтса и колонтитулы. */
  | { type: 'stamp'; spec: StampSpec }
  | { type: 'insertImage'; spec: InsertImageSpec }
  /** Заменить оглавление с закладками. */
  | { type: 'setOutline'; outline: OutlineNode[] }
  /** Невидимый слой OCR со словами в экранных координатах. */
  | { type: 'ocrText'; page: number; words: LayerWord[] }
  /** Выравниваем страницы по заранее найденным углам для точного повтора. */
  | { type: 'deskew'; items: DeskewItem[] }
  /** Факсимиле подписи или печати в одинаковом месте нескольких страниц. */
  | { type: 'facsimile'; pages: number[]; data: Uint8Array; rect: Box; opacity?: number }
  /** Компоновка страниц по несколько на листе или в буклет. */
  | { type: 'impose'; spec: ImposeSpec }
  | { type: 'resize'; spec: ResizeSpec }
  | { type: 'setLayers'; visible: boolean[] }
  | { type: 'attach'; spec: AttachSpec }
  | { type: 'detach'; name: string }
  /** Удалить выбранные сценарии, метаданные, вложения, ссылки и комментарии. */
  | { type: 'sanitize'; spec: SanitizeSpec }
  /** Аннотации и значения полей из файла XFDF. */
  | { type: 'importXfdf'; xml: string }
  | { type: 'replaceImage'; ref: number; data: Uint8Array }
  | { type: 'deleteImage'; page: number; bbox: Box }
  | { type: 'moveImage'; page: number; ref: number; bbox: Box; dx: number; dy: number }
  /** Несколько операций за один шаг истории, например импорт данных формы. */
  | { type: 'batch'; label: string; ops: Op[] }

export type OpenBytes = (bytes: Uint8Array) => mupdf.PDFDocument

/** Для операций нужны модуль mupdf и способ открывать другие PDF. */
export interface OpContext {
  open: OpenBytes
  /**
   * Пароль активного документа используем только при открытии собственного снимка, никогда для
   * внешнего файла.
   */
  openSnapshot?: OpenBytes
  lib: typeof mupdf
}

export function applyOp(doc: mupdf.PDFDocument, op: Op, ctx: OpContext): void {
  const open = ctx.open
  switch (op.type) {
    case 'rotate':
      for (const i of op.pages) {
        const page = doc.findPage(i)
        const current = page.getInheritable('Rotate').asNumber() || 0
        page.put('Rotate', (((current + op.delta) % 360) + 360) % 360)
      }
      break
    case 'delete':
      for (const i of [...new Set(op.pages)].sort((a, b) => b - a)) doc.deletePage(i)
      break
    case 'rearrange':
      rearrange(doc, op.order, ctx.openSnapshot ?? open)
      break
    case 'insertBlank': {
      const page = doc.addPage([0, 0, op.width, op.height], 0, {}, '')
      doc.insertPage(op.at, page)
      break
    }
    case 'insertFrom': {
      const src = open(op.data)
      try {
        if (src.needsPassword()) throw new Error('The source PDF is locked')
        const pages = op.pages ?? Array.from({ length: src.countPages() }, (_, i) => i)
        copyPages(doc, src, pages, op.at, op.sourceName)
      } finally {
        src.destroy()
      }
      break
    }
    case 'crop':
      for (const i of op.pages) {
        const page = doc.loadPage(i)
        page.setPageBox('CropBox', op.box)
        page.destroy()
      }
      break
    case 'setMeta':
      doc.setMetaData(op.key, op.value)
      break
    case 'addAnnot':
    case 'updateAnnot':
    case 'deleteAnnot':
    case 'addField': {
      const page = doc.loadPage(op.page)
      try {
        if (op.type === 'addAnnot') createAnnot(doc, page, op.annot)
        else if (op.type === 'updateAnnot') updateAnnot(page, op.id, op.patch)
        else if (op.type === 'deleteAnnot') deleteAnnot(page, op.id)
        else addField(doc, page, op.field)
      } finally {
        page.destroy()
      }
      break
    }
    case 'setField':
      setField(doc, op.name, op.value)
      break
    case 'resetForm':
      resetForm(doc)
      break
    case 'flatten':
      doc.bake(op.annots, op.widgets)
      break
    case 'editText':
      applyTextEdit(ctx.lib, doc, op.page, op.edit)
      break
    case 'applyRedactions':
      applyRedactions(doc, op.pages, { boxes: op.boxes, images: op.images })
      removeSignatures(doc)
      break
    case 'stripMetadata':
      stripMetadata(doc)
      break
    case 'stamp':
      applyStamp(ctx.lib, doc, op.spec)
      break
    case 'insertImage':
      insertImage(ctx.lib, doc, op.spec)
      break
    case 'deskew':
      deskewPages(ctx.lib, doc, op.items)
      break
    case 'ocrText':
      addTextLayer(ctx.lib, doc, op.page, op.words)
      break
    case 'setOutline':
      writeOutline(doc, op.outline)
      break
    case 'facsimile':
      for (const page of op.pages) insertImage(ctx.lib, doc, { page, data: op.data, rect: op.rect, opacity: op.opacity })
      break
    case 'impose':
      impose(doc, op.spec)
      break
    case 'resize':
      resizePages(doc, op.spec)
      break
    case 'setLayers':
      setLayers(doc, op.visible)
      break
    case 'attach':
      attachFile(doc, op.spec)
      break
    case 'detach':
      detachFile(doc, op.name)
      break
    case 'sanitize':
      sanitize(doc, op.spec)
      break
    case 'importXfdf':
      importXfdf(doc, op.xml)
      break
    case 'replaceImage':
      replaceImage(ctx.lib, doc, op.ref, op.data)
      break
    case 'deleteImage':
      deleteImage(doc, op.page, op.bbox)
      break
    case 'moveImage':
      moveImage(ctx.lib, doc, op.page, op.ref, op.bbox, op.dx, op.dy)
      break
    case 'batch':
      for (const o of op.ops) applyOp(doc, o, ctx)
      break
  }
}

/** Короткая подпись шага в истории. */
export function describeOp(op: Op): string {
  switch (op.type) {
    case 'rotate':
      return `Rotate ${op.pages.length} page(s) by ${op.delta}°`
    case 'delete':
      return `Delete ${op.pages.length} page(s)`
    case 'rearrange':
      return 'Reorder pages'
    case 'insertBlank':
      return 'Insert blank page'
    case 'insertFrom':
      return 'Insert pages from file'
    case 'crop':
      return `Crop ${op.pages.length} page(s)`
    case 'setMeta':
      return `Set ${op.key}`
    case 'addAnnot':
      return `Add ${op.annot.kind}`
    case 'updateAnnot':
      return 'Edit annotation'
    case 'deleteAnnot':
      return 'Delete annotation'
    case 'setField':
      return `Fill ${op.name}`
    case 'resetForm':
      return 'Reset form'
    case 'addField':
      return `Add field ${op.field.name}`
    case 'flatten':
      return 'Flatten'
    case 'editText':
      return op.edit.region ? 'Edit text' : 'Add text'
    case 'applyRedactions':
      return 'Apply redactions'
    case 'stripMetadata':
      return 'Remove metadata'
    case 'stamp':
      return 'Stamp pages'
    case 'insertImage':
      return 'Insert image'
    case 'deskew':
      return 'Deskew'
    case 'ocrText':
      return 'OCR'
    case 'setOutline':
      return 'Bookmarks'
    case 'facsimile':
      return 'Facsimile'
    case 'impose':
      return op.spec.booklet ? 'Booklet' : 'N-up'
    case 'resize':
      return 'Resize pages'
    case 'setLayers':
      return 'Layers'
    case 'attach':
      return `Attach ${op.spec.name}`
    case 'detach':
      return `Remove attachment ${op.name}`
    case 'sanitize':
      return 'Sanitize'
    case 'importXfdf':
      return 'Import XFDF'
    case 'replaceImage':
      return 'Replace image'
    case 'deleteImage':
      return 'Delete image'
    case 'moveImage':
      return 'Move image'
    case 'batch':
      return op.label
  }
}
