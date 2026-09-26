export type DocId = string

export interface PageInfo {
  /** Размеры в пунктах PDF с учётом поворота. */
  width: number
  height: number
  /** Верхний левый угол границ страницы. Рамки текста и поиска заданы в тех же координатах. */
  x: number
  y: number
  label: string
}

export interface OutlineNode {
  title: string
  page: number | null
  /** Внешний URL для закладки, не привязанной к странице. */
  uri?: string
  children: OutlineNode[]
}

export interface DocMeta {
  title?: string
  author?: string
  subject?: string
  keywords?: string
  creator?: string
  producer?: string
  format?: string
  encryption?: string
}

export interface OpenResult {
  id: DocId
  needsPassword: boolean
  pages: PageInfo[]
  meta: DocMeta
  outline: OutlineNode[]
}

/** Ссылка со страницы на другую страницу документа или внешний URI. */
export interface PageLink {
  bbox: Box
  page?: number
  uri?: string
}

/** Прямоугольник вдоль осей в пунктах PDF [x0, y0, x1, y1]. */
export type Box = [number, number, number, number]

export interface TextSpan {
  text: string
  bbox: Box
  font: string
  size: number
}

export interface TextLine {
  bbox: Box
  spans: TextSpan[]
}

export interface SearchHit {
  page: number
  /** Одно совпадение может занимать несколько строк и рамок. */
  boxes: Box[]
  /** Строка текста с совпадением для списка результатов. */
  context: string
}
