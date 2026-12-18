import type { Reviews, Status } from './review'
import type { Change, CompareResult } from './diff'

export interface ReportLabels {
  title: string
  base: string
  revised: string
  generated: string
  total: string
  kind: Record<Change['kind'], string>
  page: string
  noChanges: string
  was: string
  now: string
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

/** Стрелки показывают направление от исходного текста к его новому положению. */
export function describeShift([dx, dy]: NonNullable<Change['shift']> = [0, 0]): string {
  return [
    dx && `${dx > 0 ? '→' : '←'} ${Math.abs(dx)} pt`,
    dy && `${dy > 0 ? '↓' : '↑'} ${Math.abs(dy)} pt`,
  ].filter(Boolean).join(' · ')
}

function describeFormat(c: Change): string {
  const f = c.format ?? {}
  const parts: string[] = []
  if (f.font) parts.push(`${esc(f.font[0])} → ${esc(f.font[1])}`)
  if (f.size) parts.push(`${f.size[0]} pt → ${f.size[1]} pt`)
  if (f.color) parts.push(`<span class="sw" style="background:${hex(f.color[0])}"></span> → <span class="sw" style="background:${hex(f.color[1])}"></span>`)
  return parts.join(', ')
}

/** Самодостаточный HTML-отчёт о сравнении без внешних ресурсов. */
export function buildReport(
  result: CompareResult,
  names: { a: string; b: string },
  labels: ReportLabels,
  pageLabel: (side: 'a' | 'b', page: number) => string,
  opts: { date?: Date; lang?: string; reviews?: Reviews; statuses?: Record<Status, string> } = {},
): string {
  const date = opts.date ?? new Date()
  const counts = new Map<Change['kind'], number>()
  for (const c of result.changes) counts.set(c.kind, (counts.get(c.kind) ?? 0) + 1)
  const where = (c: Change) => {
    const a = c.a.map((s) => pageLabel('a', s.page)).join(', ')
    const b = c.b.map((s) => pageLabel('b', s.page)).join(', ')
    return `${a || '—'} → ${b || '—'}`
  }
  const body = (c: Change) => {
    switch (c.kind) {
      case 'insert':
        return `<ins>${esc(c.bText)}</ins>`
      case 'delete':
        return `<del>${esc(c.aText)}</del>`
      case 'replace':
        return `<div><small>${esc(labels.was)}</small> <del>${esc(c.aText)}</del></div><div><small>${esc(labels.now)}</small> <ins>${esc(c.bText)}</ins></div>`
      case 'format':
        return `${esc(c.bText)}<div><small>${describeFormat(c)}</small></div>`
      case 'layout':
        return `${esc(c.bText)}<div><small>${describeShift(c.shift)}</small></div>`
      case 'visual':
        return describeShift(c.shift)
    }
  }
  const note = (id: number) => {
    const review = opts.reviews?.[id]
    return review && opts.statuses ? `<div><strong>${esc(opts.statuses[review.status])}</strong> ${esc(review.comment)}</div>` : ''
  }
  const rows = result.changes
    .map((c) => `<tr><td>${c.id + 1}</td><td><span class="k k-${c.kind}">${esc(labels.kind[c.kind])}</span></td><td class="nw">${esc(where(c))}</td><td>${body(c)}${note(c.id)}</td></tr>`)
    .join('\n')
  const summary = [...counts].map(([k, n]) => `<li><span class="k k-${k}">${esc(labels.kind[k])}</span> ${n}</li>`).join('')
  return `<!doctype html>
<html lang="${esc(opts.lang ?? 'ru')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(labels.title)}: ${esc(names.a)} ↔ ${esc(names.b)}</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;color:#1b1c20;max-width:960px;margin:2rem auto;padding:0 1rem}
h1{font-size:1.4rem}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e2e3e8;padding:.5rem;text-align:left;vertical-align:top}
th{font-size:12px;color:#6b6f7a;text-transform:uppercase}ins{background:#d6f5e3;text-decoration:none}del{background:#fde0e0}
.nw{white-space:nowrap}small{color:#6b6f7a}.k{display:inline-block;border-radius:4px;padding:0 .4rem;font-size:12px;font-weight:600}
.k-insert{background:#d6f5e3}.k-delete{background:#fde0e0}.k-replace{background:#fdf0cc}.k-format{background:#dde8fd}.k-layout{background:#c9f3f4}.k-visual{background:#efe2fd}
.sw{display:inline-block;width:.9em;height:.9em;border-radius:2px;vertical-align:middle;border:1px solid #0002}
ul{list-style:none;padding:0;display:flex;gap:1rem;flex-wrap:wrap}dl{display:grid;grid-template-columns:auto 1fr;gap:.2rem 1rem}dt{color:#6b6f7a}
</style></head><body>
<h1>${esc(labels.title)}</h1>
<dl><dt>${esc(labels.base)}</dt><dd>${esc(names.a)}</dd><dt>${esc(labels.revised)}</dt><dd>${esc(names.b)}</dd><dt>${esc(labels.generated)}</dt><dd>${esc(date.toLocaleString())}</dd><dt>${esc(labels.total)}</dt><dd>${result.changes.length}</dd></dl>
<ul>${summary}</ul>
${result.changes.length ? `<table><thead><tr><th>#</th><th></th><th>${esc(labels.page)}</th><th></th></tr></thead><tbody>\n${rows}\n</tbody></table>` : `<p>${esc(labels.noChanges)}</p>`}
</body></html>
`
}
