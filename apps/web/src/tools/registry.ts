import type { LucideIcon } from 'lucide-react'
import {
  Camera, Ruler, History, ChartPie, Files, FileDown, ArrowDownUp, Combine, Copy, Download, FileDiff, FileInput, FileLock2, FileOutput, FileSearch, FileText,
  FileType, FilePlus2, Hash, Highlighter, ImageDown, KeyRound, Minimize2, PenLine, Redo2, RotateCcw, RotateCw,
  ScanText, Scissors, Signature, SquareDashedMousePointer, Stamp, Trash2, Undo2, Wrench, ZoomIn,
  ZoomOut, ClipboardList, FileBadge, Gauge, FileCode2, Images, Eraser, ScanSearch, Crop, Scaling, LayoutPanelLeft,
  BookOpen, PanelTop, Barcode, ImageUp, ClipboardPaste, Presentation, MoonStar, Columns2, Accessibility, Workflow, FileSpreadsheet, Sparkles, GraduationCap, ScanLine, FileX2, ArrowRightLeft, CornerUpLeft, CornerUpRight,
} from 'lucide-react'
import { useWorkspace } from '../store/workspace'
import { useCompare } from '../compare/store'
import { engine } from '../engine/client'
import { useDocuments, type Mode } from '../store/documents'
import { useServerTool } from '../server/store'
import i18n from '../i18n'
import { pickFiles } from '../ui/files'
import { openFromClipboard, readClipboard } from '../ui/clipboard'
import { useClientTool } from './dialogs/store'
import { useView } from '../viewer/viewSettings'
import { goBack, goForward } from '../viewer/navigation'
import { downloadXfdf, importXfdfFile } from '../annotate/xfdfFiles'
import { useBatch } from './batch/store'
import { useWhatsNew } from '../store/whatsNew'
import { useTour } from '../store/tour'

export type Category =
  | 'file' | 'view' | 'pages' | 'annotate' | 'edit' | 'forms' | 'compare' | 'inspect' | 'convert' | 'ocr' | 'optimize' | 'security'

export interface ToolDefinition {
  id: string
  category: Category
  icon: LucideIcon
  /** Место обработки. Серверные инструменты требуют работающего API и помечены значком. */
  runsOn: 'client' | 'server' | 'both'
  /** Сочетание клавиш для подсказки и обработчика клавиатуры, например Mod+Z. */
  shortcut?: string
  needsDoc?: boolean
  /** Показывать на главном экране. */
  featured?: boolean
  /** В каталоге ещё не реализованные возможности помечены «Скоро». */
  soon?: boolean
  run?: () => void | Promise<void>
}

const store = () => useDocuments.getState()

/** Операция применяется к выделению или к текущей странице при его отсутствии. */
function targetPages(): number[] {
  const { selection, currentPage } = store()
  return selection.length ? [...selection].sort((a, b) => a - b) : [currentPage]
}

function pageCount(): number {
  const s = store()
  return s.docs.find((d) => d.id === s.activeId)?.info.pages.length ?? 0
}

const switchMode = (mode: Mode) => () => store().setMode(mode)
const server = (id: string) => () => useServerTool.getState().open(id)
const dialog = (id: string) => () => useClientTool.getState().open(id)

export const tools: ToolDefinition[] = [
  // Файл
  { id: 'open', category: 'file', icon: FileInput, runsOn: 'client', shortcut: 'Mod+O',
    run: async () => store().openFiles(await pickFiles({ accept: 'application/pdf', multiple: true })) },
  { id: 'openClipboard', category: 'file', icon: ClipboardPaste, runsOn: 'client', shortcut: 'Mod+Shift+V', featured: true,
    run: async () => {
      try {
        await openFromClipboard(await readClipboard())
      } catch (e) {
        const msg = (e as Error).message
        store().setError(/denied|permission|not allowed|NotAllowed/i.test(msg) ? i18n.t('clipboard.denied') : msg)
      }
    } },
  { id: 'rename', category: 'file', icon: PenLine, runsOn: 'client', shortcut: 'F2', needsDoc: true, run: () => store().setRenaming(store().activeId) },
  { id: 'download', category: 'file', icon: Download, runsOn: 'client', shortcut: 'Mod+S', needsDoc: true,
    run: () => store().download() },
  { id: 'navBack', category: 'view', icon: CornerUpLeft, runsOn: 'client', shortcut: 'Alt+ArrowLeft', needsDoc: true, run: goBack },
  { id: 'navForward', category: 'view', icon: CornerUpRight, runsOn: 'client', shortcut: 'Alt+ArrowRight', needsDoc: true, run: goForward },
  { id: 'tour', category: 'file', icon: GraduationCap, runsOn: 'client', run: () => useTour.getState().start() },
  { id: 'whatsNew', category: 'file', icon: Sparkles, runsOn: 'client', run: () => useWhatsNew.getState().show() },
  { id: 'batch', category: 'file', icon: Workflow, runsOn: 'client', featured: true, run: () => useBatch.getState().show() },
  { id: 'undo', category: 'file', icon: Undo2, runsOn: 'client', shortcut: 'Mod+Z', needsDoc: true, run: () => store().undo() },
  { id: 'redo', category: 'file', icon: Redo2, runsOn: 'client', shortcut: 'Mod+Shift+Z', needsDoc: true, run: () => store().redo() },

  // Вид
  { id: 'zoomIn', category: 'view', icon: ZoomIn, runsOn: 'client', shortcut: 'Mod+=', needsDoc: true,
    run: () => store().setZoom(store().zoom * 1.25) },
  { id: 'zoomOut', category: 'view', icon: ZoomOut, runsOn: 'client', shortcut: 'Mod+-', needsDoc: true,
    run: () => store().setZoom(store().zoom / 1.25) },
  { id: 'present', category: 'view', icon: Presentation, runsOn: 'client', shortcut: 'F5', needsDoc: true,
    run: () => useView.getState().setPresenting(true) },
  { id: 'nightMode', category: 'view', icon: MoonStar, runsOn: 'client', needsDoc: true, run: () => useView.getState().toggleNight() },
  { id: 'twoPages', category: 'view', icon: Columns2, runsOn: 'client', needsDoc: true,
    run: () => useView.getState().setLayout(useView.getState().layout === 'single' ? 'book' : 'single') },
  { id: 'search', category: 'view', icon: FileSearch, runsOn: 'client', shortcut: 'Mod+F', needsDoc: true,
    run: () => window.dispatchEvent(new CustomEvent('pdfutil:focus-search')) },

  // Страницы
  { id: 'merge', category: 'pages', icon: Combine, runsOn: 'client', featured: true,
    run: async () => {
      const files = await pickFiles({ accept: 'application/pdf', multiple: true })
      if (!files.length) return
      if (!store().activeId) {
        await store().openFiles([files[0]])
        files.shift()
      }
      for (const f of files) await store().apply({ type: 'insertFrom', at: pageCount(), data: new Uint8Array(await f.arrayBuffer()) })
      store().setMode('pages')
    } },
  { id: 'insertPages', category: 'pages', icon: FileInput, runsOn: 'client', needsDoc: true, run: dialog('insertPages') },
  { id: 'sendPages', category: 'pages', icon: ArrowRightLeft, runsOn: 'client', needsDoc: true, run: dialog('sendPages') },
  { id: 'split', category: 'pages', icon: Scissors, runsOn: 'client', featured: true, needsDoc: true, run: dialog('split') },
  { id: 'crop', category: 'pages', icon: Crop, runsOn: 'client', needsDoc: true, run: dialog('crop') },
  { id: 'resize', category: 'pages', icon: Scaling, runsOn: 'client', needsDoc: true, run: dialog('resize') },
  { id: 'nup', category: 'pages', icon: LayoutPanelLeft, runsOn: 'client', needsDoc: true, run: dialog('nup') },
  { id: 'booklet', category: 'pages', icon: BookOpen, runsOn: 'client', needsDoc: true, run: dialog('booklet') },
  { id: 'extractImages', category: 'edit', icon: ImageUp, runsOn: 'client', needsDoc: true, run: dialog('extractImages') },
  { id: 'rotateCw', category: 'pages', icon: RotateCw, runsOn: 'client', shortcut: 'R', needsDoc: true, featured: true,
    run: () => store().apply({ type: 'rotate', pages: targetPages(), delta: 90 }) },
  { id: 'rotateCcw', category: 'pages', icon: RotateCcw, runsOn: 'client', shortcut: 'Shift+R', needsDoc: true,
    run: () => store().apply({ type: 'rotate', pages: targetPages(), delta: 270 }) },
  { id: 'delete', category: 'pages', icon: Trash2, runsOn: 'client', shortcut: 'Delete', needsDoc: true, featured: true,
    run: () => {
      const pages = targetPages()
      if (pages.length >= pageCount()) return // В PDF должна остаться хотя бы одна страница.
      return store().apply({ type: 'delete', pages }).then(() => store().setSelection([]))
    } },
  { id: 'extract', category: 'pages', icon: FileOutput, runsOn: 'client', needsDoc: true, featured: true,
    run: async () => {
      const s = store()
      const doc = s.docs.find((d) => d.id === s.activeId)
      if (!doc) return
      const bytes = await engine().save(doc.id)
      const base = doc.name.replace(/\.pdf$/i, '')
      await s.openBytes(`${base}-extract.pdf`, bytes, [{ type: 'rearrange', order: targetPages() }])
    } },
  { id: 'duplicate', category: 'pages', icon: Copy, runsOn: 'client', shortcut: 'Mod+D', needsDoc: true,
    run: () => {
      const pages = targetPages()
      const order: number[] = []
      for (let i = 0; i < pageCount(); i++) order.push(...(pages.includes(i) ? [i, i] : [i]))
      return store().apply({ type: 'rearrange', order })
    } },
  { id: 'insertBlank', category: 'pages', icon: FilePlus2, runsOn: 'client', needsDoc: true,
    run: () => {
      const s = store()
      const info = s.docs.find((d) => d.id === s.activeId)!.info
      const ref = info.pages[s.currentPage]
      return s.apply({ type: 'insertBlank', at: s.currentPage + 1, width: ref.width, height: ref.height })
    } },
  { id: 'reverse', category: 'pages', icon: ArrowDownUp, runsOn: 'client', needsDoc: true,
    run: () => store().apply({ type: 'rearrange', order: Array.from({ length: pageCount() }, (_, i) => pageCount() - 1 - i) }) },

  // Режимы, запланированные на следующие этапы
  { id: 'annotate', category: 'annotate', icon: Highlighter, runsOn: 'client', featured: true, needsDoc: true, run: switchMode('annotate') },
  { id: 'exportXfdf', category: 'annotate', icon: FileOutput, runsOn: 'client', needsDoc: true, run: downloadXfdf },
  { id: 'importXfdf', category: 'annotate', icon: FileInput, runsOn: 'client', needsDoc: true, run: importXfdfFile },
  { id: 'editText', category: 'edit', icon: PenLine, runsOn: 'client', featured: true, needsDoc: true, run: switchMode('edit') },
  { id: 'fillForm', category: 'forms', icon: ClipboardList, runsOn: 'client', featured: true, needsDoc: true, run: switchMode('forms') },
  { id: 'compare', category: 'compare', icon: FileDiff, runsOn: 'client', featured: true, shortcut: 'Mod+Shift+C',
    run: async () => {
      // Если открыто меньше двух документов, сразу запрашиваем недостающие файлы.
      const missing = 2 - store().docs.length
      if (missing > 0) {
        const files = await pickFiles({ accept: 'application/pdf', multiple: true })
        if (files.length) await store().openFiles(files.slice(0, Math.max(missing, 1)))
      }
      store().setMode('compare')
    } },
  { id: 'accessibility', category: 'inspect', icon: Accessibility, runsOn: 'client', needsDoc: true, run: dialog('accessibility') },
  { id: 'inspect', category: 'inspect', icon: ScanSearch, runsOn: 'client', featured: true, needsDoc: true, shortcut: 'Mod+I', run: switchMode('inspect') },

  // Диалог серверного инструмента отправляет текущий документ или выбранные файлы на обработку.
  { id: 'ocr', category: 'ocr', icon: ScanText, runsOn: 'client', featured: true, needsDoc: true, run: dialog('ocr') },
  { id: 'ocrServer', category: 'ocr', icon: ScanText, runsOn: 'server', run: server('ocr') },
  { id: 'removeBlank', category: 'pages', icon: FileX2, runsOn: 'client', needsDoc: true, run: dialog('removeBlank') },
  { id: 'deskew', category: 'optimize', icon: ScanLine, runsOn: 'client', featured: true, needsDoc: true, run: dialog('deskew') },
  { id: 'compress', category: 'optimize', icon: Minimize2, runsOn: 'client', featured: true, needsDoc: true, run: dialog('compress') },
  { id: 'compressServer', category: 'optimize', icon: Minimize2, runsOn: 'server', run: server('compress') },
  { id: 'repair', category: 'optimize', icon: Wrench, runsOn: 'client', needsDoc: true, run: dialog('repair') },
  { id: 'linearize', category: 'optimize', icon: Gauge, runsOn: 'server', run: server('linearize') },
  { id: 'toWord', category: 'convert', icon: FileText, runsOn: 'client', featured: true, needsDoc: true, run: dialog('toWord') },
  { id: 'toWordServer', category: 'convert', icon: FileText, runsOn: 'server', run: server('toWord') },
  { id: 'toPowerPoint', category: 'convert', icon: Presentation, runsOn: 'client', needsDoc: true, run: dialog('toPowerPoint') },
  { id: 'toExcel', category: 'convert', icon: FileSpreadsheet, runsOn: 'server', run: server('toExcel') },
  { id: 'toImages', category: 'convert', icon: ImageDown, runsOn: 'client', featured: true, needsDoc: true, run: dialog('toImages') },
  { id: 'toText', category: 'convert', icon: FileCode2, runsOn: 'client', needsDoc: true, run: dialog('toText') },
  { id: 'fromOffice', category: 'convert', icon: FileType, runsOn: 'server', featured: true, run: server('fromOffice') },
  { id: 'fromHtml', category: 'convert', icon: FileCode2, runsOn: 'client', featured: true, run: dialog('fromHtml') },
  { id: 'fromImages', category: 'convert', icon: Images, runsOn: 'client', featured: true, run: dialog('fromImages') },
  { id: 'pdfa', category: 'convert', icon: FileBadge, runsOn: 'server', run: server('pdfa') },
  { id: 'protect', category: 'security', icon: FileLock2, runsOn: 'client', featured: true, needsDoc: true, run: dialog('protect') },
  { id: 'unlock', category: 'security', icon: KeyRound, runsOn: 'client', needsDoc: true, run: dialog('unlock') },
  { id: 'sanitize', category: 'security', icon: Eraser, runsOn: 'client', needsDoc: true, run: dialog('sanitize') },
  { id: 'redact', category: 'security', icon: SquareDashedMousePointer, runsOn: 'client', featured: true, needsDoc: true, run: switchMode('redact') },
  { id: 'sign', category: 'security', icon: Signature, runsOn: 'client', featured: true, needsDoc: true, run: switchMode('sign') },
  { id: 'facsimile', category: 'security', icon: Stamp, runsOn: 'client', featured: true, needsDoc: true, run: switchMode('facsimile') },
  { id: 'watermark', category: 'security', icon: Stamp, runsOn: 'client', featured: true, needsDoc: true, run: dialog('watermark') },
  { id: 'pageNumbers', category: 'pages', icon: Hash, runsOn: 'client', featured: true, needsDoc: true, run: dialog('pageNumbers') },
  { id: 'headerFooter', category: 'pages', icon: PanelTop, runsOn: 'client', needsDoc: true, run: dialog('headerFooter') },
  { id: 'bates', category: 'security', icon: Barcode, runsOn: 'client', needsDoc: true, run: dialog('bates') },
  { id: 'snapshot', category: 'view', icon: Camera, runsOn: 'client', needsDoc: true, run: () => useWorkspace.getState().start('snapshot') },
  { id: 'measure', category: 'view', icon: Ruler, runsOn: 'client', needsDoc: true, run: () => useWorkspace.getState().start('measure') },
  { id: 'revisions', category: 'file', icon: History, runsOn: 'client', needsDoc: true, run: () => useWorkspace.getState().open('revisions') },
  { id: 'compareOriginal', category: 'compare', icon: FileDiff, runsOn: 'client', needsDoc: true, run: () => useCompare.getState().compareOriginal() },
  { id: 'duplicates', category: 'pages', icon: Files, runsOn: 'client', needsDoc: true, run: () => useWorkspace.getState().open('duplicates') },
  { id: 'sizeReport', category: 'inspect', icon: ChartPie, runsOn: 'client', needsDoc: true, run: () => useWorkspace.getState().open('sizeReport') },
  { id: 'targetSize', category: 'optimize', icon: FileDown, runsOn: 'client', needsDoc: true, run: () => useWorkspace.getState().open('targetSize') },
]

export const toolById = (id: string) => tools.find((t) => t.id === id)
