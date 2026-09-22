import { useEffect } from 'react'
import { useDocuments } from '../store/documents'
import { tools } from './registry'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Показывает Mod+Shift+Z как ⌘⇧Z в macOS и Ctrl+Shift+Z в остальных системах. */
export function formatShortcut(s: string): string {
  if (!isMac) return s.replace('Mod', 'Ctrl')
  return s.replace('Mod+', '⌘').replace('Shift+', '⇧').replace('Alt+', '⌥')
}

function matches(e: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.split('+')
  const key = parts.pop()!
  const want = new Set(parts)
  const mod = isMac ? e.metaKey : e.ctrlKey
  if (want.has('Mod') !== mod || want.has('Shift') !== e.shiftKey || want.has('Alt') !== e.altKey) return false
  const pressed = e.key.toUpperCase()
  // С зажатой Shift вместо «=» приходит «+», поэтому проверяем и физическую клавишу.
  return pressed === key.toUpperCase() || (key === '=' && (e.key === '+' || e.code === 'Equal')) || (key === '-' && e.code === 'Minus')
}

function typingInField(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/** Общие сочетания клавиш из реестра инструментов. */
export function useToolShortcuts(onPalette: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matches(e, 'Mod+K')) {
        e.preventDefault()
        onPalette()
        return
      }
      const hasModifier = e.ctrlKey || e.metaKey
      if (typingInField(e) && !hasModifier) return
      const hasDoc = !!useDocuments.getState().activeId
      for (const tool of tools) {
        if (!tool.shortcut || !tool.run || tool.soon || (tool.needsDoc && !hasDoc)) continue
        if (matches(e, tool.shortcut)) {
          e.preventDefault()
          void tool.run()
          return
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onPalette])
}
