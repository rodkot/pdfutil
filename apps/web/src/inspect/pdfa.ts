export const PDFA_PROFILES = ['1a', '1b', '2a', '2b', '2u', '3a', '3b', '3u', '4', '4e', '4f'] as const
interface Violation {
  specification: string; clause: string; testNumber: string; description: string; object: string
  failedChecks: number; truncated: boolean; checks: { context: string; message: string }[]
}
export interface ValidationReport {
  schemaVersion: 1; profile: string; validatorVersion: string | null
  status: 'compliant' | 'noncompliant' | 'incomplete'; reason: string | null
  counts: { passedRules: number; failedRules: number; passedChecks: number; failedChecks: number } | null
  violations: Violation[]; truncated: boolean
}

// Название категории дополняет точный текст правила и не предписывает конкретное исправление.
export function reasonCategory(v: Pick<Violation, 'object' | 'description'>): string | null {
  const text = `${v.object} ${v.description}`
  if (/shall contain the Metadata key/i.test(text)) return 'metadataMissing'
  if (/DeviceGray shall only be used/i.test(text)) return 'grayProfile'
  if (/CIDToGIDMap entry/i.test(text)) return 'cidMap'
  if (/all.*font.*shall be embedded/i.test(text)) return 'embeddedFont'
  if (/unicode|ToUnicode/i.test(text)) return 'unicode'
  if (/font|CIDToGID/i.test(text)) return 'font'
  if (/metadata|XMP/i.test(text)) return 'metadata'
  if (/colou?r|OutputIntent|ICC/i.test(text)) return 'colour'
  if (/StructTree|Marked|structure|tagged/i.test(text)) return 'structure'
  return null
}

