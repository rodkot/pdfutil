/**
 * Чтение заголовка и основных тегов профиля ICC.1 версий 2 и 4. Собираем цветовые пространства ICC и
 * устройств, условия вывода и плашечные цвета PDF.
 */
import type * as M from 'mupdf'

export interface IccProfile {
  size: number
  version: string
  /**
   * Классы профилей — mntr для экрана, prtr для вывода, scnr для ввода, spac для цветового
   * пространства, а также link, abst и nmcl.
   */
  deviceClass: string
  /** Цветовое пространство данных — RGB, CMYK, GRAY, Lab и другие. */
  colorSpace: string
  /** Пространство связи профилей — XYZ или Lab. */
  pcs: string
  created: Date | null
  platform: string
  manufacturer: string
  model: string
  renderingIntent: string
  cmm: string
  creator: string
  description: string
  copyright: string
  deviceManufacturer?: string
  deviceModel?: string
  /** Точка белого носителя в XYZ. */
  whitePoint?: [number, number, number]
  /** Основные цвета RGB в виде столбцов XYZ для матричных профилей с TRC. */
  primaries?: { r: [number, number, number]; g: [number, number, number]; b: [number, number, number] }
  /** Описание тоновой кривой канала, например «γ 2.2» или «кривая на 1024 точки». */
  trc?: string[]
  /** Есть табличные преобразования LUT (A2B/B2A). */
  lut: boolean
  /** Сигнатуры тегов профиля. */
  tags: string[]
  /** Данные, которые не удалось разобрать. */
  warning?: string
}

const DEVICE_CLASS: Record<string, string> = { scnr: 'input', mntr: 'display', prtr: 'output', link: 'device link', spac: 'colour space', abst: 'abstract', nmcl: 'named colour' }
const INTENTS = ['perceptual', 'relative colorimetric', 'saturation', 'absolute colorimetric']
const PLATFORMS: Record<string, string> = { APPL: 'Apple', MSFT: 'Microsoft', SGI: 'SGI', SUNW: 'Sun', TGNT: 'Taligent' }

const ascii = (u: Uint8Array, at: number, n: number) => String.fromCharCode(...u.subarray(at, at + n)).replace(/\0+$/g, '').trim()
const u32 = (v: DataView, at: number) => v.getUint32(at)
const s15 = (v: DataView, at: number) => v.getInt32(at) / 65536

/** Текст тегов desc (textDescriptionType в версии 2), mluc (версия 4) или text. */
function tagText(u: Uint8Array, v: DataView, at: number, size: number): string {
  const type = ascii(u, at, 4)
  if (type === 'desc') {
    const n = u32(v, at + 8)
    return ascii(u, at + 12, Math.min(n, size - 12))
  }
  if (type === 'text') return ascii(u, at + 8, size - 8)
  if (type === 'mluc') {
    const records = u32(v, at + 8)
    const recSize = u32(v, at + 12)
    let best: { text: string; en: boolean } | null = null
    for (let i = 0; i < records; i++) {
      const r = at + 16 + i * recSize
      if (r + 12 > at + size) break
      const lang = ascii(u, r, 2)
      const len = u32(v, r + 4)
      const off = u32(v, r + 8)
      const bytes = u.subarray(at + off, at + off + len)
      let text = ''
      for (let k = 0; k + 1 < bytes.length; k += 2) text += String.fromCharCode((bytes[k] << 8) | bytes[k + 1])
      text = text.replace(/\0+$/g, '')
      if (!best || (lang === 'en' && !best.en)) best = { text, en: lang === 'en' }
    }
    return best?.text ?? ''
  }
  return ''
}

function xyz(v: DataView, at: number): [number, number, number] {
  return [s15(v, at + 8), s15(v, at + 12), s15(v, at + 16)]
}

function curve(u: Uint8Array, v: DataView, at: number): string {
  const type = ascii(u, at, 4)
  if (type === 'curv') {
    const n = u32(v, at + 8)
    if (n === 0) return 'linear'
    if (n === 1) return `γ ${(v.getUint16(at + 12) / 256).toFixed(2)}`
    return `curve (${n} points)`
  }
  if (type === 'para') {
    const fn = v.getUint16(at + 8)
    const g = s15(v, at + 12)
    return fn === 0 ? `γ ${g.toFixed(2)}` : `parametric (type ${fn}, γ ${g.toFixed(2)})`
  }
  return type
}

export function parseIcc(data: Uint8Array): IccProfile {
  const u = data
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength)
  if (u.length < 132 || ascii(u, 36, 4) !== 'acsp') throw new Error('Not an ICC profile')
  const major = u[8]
  const minor = u[9] >> 4
  const dc = ascii(u, 12, 4)
  const y = v.getUint16(24)
  const created = y > 1900 ? new Date(Date.UTC(y, v.getUint16(26) - 1, v.getUint16(28), v.getUint16(30), v.getUint16(32), v.getUint16(34))) : null
  const platform = ascii(u, 40, 4)
  const intent = u32(v, 64)
  const profile: IccProfile = {
    size: u32(v, 0),
    version: `${major}.${minor}`,
    deviceClass: DEVICE_CLASS[dc] ?? dc,
    colorSpace: ascii(u, 16, 4),
    pcs: ascii(u, 20, 4),
    created,
    platform: PLATFORMS[platform] ?? platform,
    manufacturer: ascii(u, 48, 4),
    model: ascii(u, 52, 4),
    renderingIntent: INTENTS[intent] ?? String(intent),
    cmm: ascii(u, 4, 4),
    creator: ascii(u, 80, 4),
    description: '',
    copyright: '',
    lut: false,
    tags: [],
  }
  const count = u32(v, 128)
  const trc: string[] = []
  const prim: Partial<NonNullable<IccProfile['primaries']>> = {}
  for (let i = 0; i < count && 132 + i * 12 + 12 <= u.length; i++) {
    const at = 132 + i * 12
    const sig = ascii(u, at, 4)
    const off = u32(v, at + 4)
    const size = u32(v, at + 8)
    if (off + size > u.length) {
      profile.warning = `tag ${sig} lies outside the profile`
      continue
    }
    profile.tags.push(sig)
    try {
      switch (sig) {
        case 'desc': profile.description = tagText(u, v, off, size); break
        case 'cprt': profile.copyright = tagText(u, v, off, size); break
        case 'dmnd': profile.deviceManufacturer = tagText(u, v, off, size); break
        case 'dmdd': profile.deviceModel = tagText(u, v, off, size); break
        case 'wtpt': profile.whitePoint = xyz(v, off); break
        case 'rXYZ': prim.r = xyz(v, off); break
        case 'gXYZ': prim.g = xyz(v, off); break
        case 'bXYZ': prim.b = xyz(v, off); break
        case 'rTRC': case 'gTRC': case 'bTRC': case 'kTRC': trc.push(`${sig[0].toUpperCase()}: ${curve(u, v, off)}`); break
        case 'A2B0': case 'A2B1': case 'A2B2': case 'B2A0': case 'B2A1': case 'B2A2': profile.lut = true; break
      }
    } catch {
      profile.warning = `tag ${sig} could not be read`
    }
  }
  if (prim.r && prim.g && prim.b) profile.primaries = prim as IccProfile['primaries']
  if (trc.length) profile.trc = trc
  return profile
}

// ---------------------------------------------------------------------------------------
// Список цветовых ресурсов документа.

export interface IccUse {
  /** Номер объекта потока ICC. */
  ref: number
  /** Количество компонентов по записи /N в PDF. */
  n: number
  alternate: string
  profile: IccProfile | null
  error?: string
  /**
   * Индексы страниц с использующими профиль изображениями или цветовыми пространствами, начиная с
   * нуля.
   */
  pages: number[]
  images: number
  /** Имена ресурса при регистрации. */
  names: string[]
  outputIntent: boolean
}

export interface OutputIntentInfo {
  subtype: string
  identifier: string
  condition: string
  info: string
  registry: string
  profileRef: number | null
}

export interface SpotColour {
  name: string
  kind: 'Separation' | 'DeviceN'
  alternate: string
  pages: number[]
}

export interface ColourInventory {
  profiles: IccUse[]
  outputIntents: OutputIntentInfo[]
  spots: SpotColour[]
  /** Используемые пространства устройств и CIE с указанием страниц. */
  spaces: { name: string; pages: number[] }[]
}

const nameOf = (o: M.PDFObject | null | undefined) => (o && o.isName() ? o.asName() : '')
const str = (o: M.PDFObject | null | undefined) => (o && o.isString() ? o.asString() : '')
const refOf = (o: M.PDFObject | null | undefined) => (o && o.isIndirect() ? o.asIndirect() : null)

export function colourInventory(doc: M.PDFDocument): ColourInventory {
  const profiles = new Map<number, IccUse>()
  const spots = new Map<string, SpotColour>()
  const spaces = new Map<string, Set<number>>()
  const touch = (name: string, page: number) => {
    if (!spaces.has(name)) spaces.set(name, new Set())
    spaces.get(name)!.add(page)
  }
  const icc = (streamRef: M.PDFObject, page: number, opts: { name?: string; image?: boolean; intent?: boolean }): void => {
    const ref = refOf(streamRef)
    if (ref === null) return
    let use = profiles.get(ref)
    if (!use) {
      const s = streamRef.resolve()
      const n = s.get('N')
      use = { ref, n: n.isNumber() ? n.asNumber() : 0, alternate: describeSpace(s.get('Alternate'), page, () => {}), profile: null, pages: [], images: 0, names: [], outputIntent: false }
      try {
        const buf = streamRef.readStream()
        use.profile = parseIcc(buf.asUint8Array())
        buf.destroy()
      } catch (e) {
        use.error = (e as Error).message
      }
      profiles.set(ref, use)
    }
    if (page >= 0 && !use.pages.includes(page)) use.pages.push(page)
    if (opts.image) use.images++
    if (opts.name && !use.names.includes(opts.name)) use.names.push(opts.name)
    if (opts.intent) use.outputIntent = true
  }
  /** Регистрирует объект цветового пространства и возвращает его имя для отображения. */
  const describeSpace = (cs: M.PDFObject, page: number, register: (name: string) => void, resName?: string, image = false): string => {
    if (cs.isName()) {
      const n = cs.asName()
      if (['DeviceRGB', 'DeviceCMYK', 'DeviceGray', 'Pattern', 'CalRGB', 'CalGray', 'Lab', 'Indexed', 'ICCBased'].includes(n) || n.startsWith('Device')) touch(n, page)
      register(n)
      return n
    }
    if (!cs.isArray() || cs.length === 0) return '—'
    const family = nameOf(cs.get(0))
    switch (family) {
      case 'ICCBased': {
        icc(cs.get(1), page, { name: resName, image })
        const n = cs.get(1).resolve().get('N')
        return `ICCBased (${n.isNumber() ? n.asNumber() : '?'})`
      }
      case 'Separation': {
        const name = nameOf(cs.get(1)) || '?'
        const alt = describeSpace(cs.get(2), page, () => {})
        const key = `Separation:${name}`
        const s = spots.get(key) ?? { name, kind: 'Separation' as const, alternate: alt, pages: [] }
        if (!s.pages.includes(page)) s.pages.push(page)
        spots.set(key, s)
        return `Separation ${name}`
      }
      case 'DeviceN': {
        const namesArr = cs.get(1)
        const names = namesArr.isArray() ? Array.from({ length: namesArr.length }, (_, i) => nameOf(namesArr.get(i))) : []
        const alt = describeSpace(cs.get(2), page, () => {})
        const key = `DeviceN:${names.join(',')}`
        const s = spots.get(key) ?? { name: names.join(', '), kind: 'DeviceN' as const, alternate: alt, pages: [] }
        if (!s.pages.includes(page)) s.pages.push(page)
        spots.set(key, s)
        return `DeviceN (${names.join(', ')})`
      }
      case 'Indexed': {
        const base = describeSpace(cs.get(1), page, () => {}, resName, image)
        return `Indexed → ${base}`
      }
      case 'CalRGB': case 'CalGray': case 'Lab':
        touch(family, page)
        return family
      case 'Pattern':
        return cs.length > 1 ? `Pattern → ${describeSpace(cs.get(1), page, () => {})}` : 'Pattern'
      default:
        return family || '—'
    }
  }

  const n = doc.countPages()
  for (let p = 0; p < n; p++) {
    const page = doc.findPage(p)
    const seen = new Set<number>()
    const visit = (res: M.PDFObject) => {
      if (!res.isDictionary()) return
      const csDict = res.get('ColorSpace')
      if (csDict.isDictionary()) {
        csDict.forEach((v, k) => {
          describeSpace(v, p, () => {}, String(k))
        })
      }
      const xo = res.get('XObject')
      if (xo.isDictionary()) {
        xo.forEach((v) => {
          const r = refOf(v)
          if (r !== null) {
            if (seen.has(r)) return
            seen.add(r)
          }
          const x = v.resolve()
          const sub = nameOf(x.get('Subtype'))
          if (sub === 'Image') {
            const cs = x.get('ColorSpace')
            if (!cs.isNull()) describeSpace(cs, p, () => {}, undefined, true)
          } else if (sub === 'Form') {
            visit(x.get('Resources'))
          }
        })
      }
      const sh = res.get('Shading')
      if (sh.isDictionary()) sh.forEach((v) => describeSpace(v.resolve().get('ColorSpace'), p, () => {}))
    }
    try {
      visit(page.getInheritable('Resources'))
    } catch {
      /* Повреждённые ресурсы страницы */
    }
  }

  const outputIntents: OutputIntentInfo[] = []
  const oi = doc.getTrailer().get('Root').get('OutputIntents')
  if (oi.isArray()) {
    for (let i = 0; i < oi.length; i++) {
      const d = oi.get(i).resolve()
      if (!d.isDictionary()) continue
      const profileRef = refOf(d.get('DestOutputProfile'))
      if (profileRef !== null) icc(d.get('DestOutputProfile'), -1, { intent: true })
      outputIntents.push({
        subtype: nameOf(d.get('S')),
        identifier: str(d.get('OutputConditionIdentifier')),
        condition: str(d.get('OutputCondition')),
        info: str(d.get('Info')),
        registry: str(d.get('RegistryName')),
        profileRef,
      })
    }
  }

  return {
    profiles: [...profiles.values()],
    outputIntents,
    spots: [...spots.values()],
    spaces: [...spaces].map(([name, pages]) => ({ name, pages: [...pages].sort((a, b) => a - b) })),
  }
}

/** Байты потока ICC для скачивания. */
export function iccBytes(doc: M.PDFDocument, ref: number): Uint8Array {
  const buf = doc.newIndirect(ref).readStream()
  try {
    return buf.asUint8Array().slice()
  } finally {
    buf.destroy()
  }
}
