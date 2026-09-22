import { create } from 'zustand'
import type { Point } from '../engine/annots'
import type { Box } from '../engine/types'

/**
 * Рукописная подпись хранит ширину, высоту и координаты штрихов от 0 до 1 относительно границ
 * рисунка.
 */
export interface Handwriting {
  strokes: Point[][]
  aspect: number
}

/** Подпись требует той же защиты, что документы. Храним её только в памяти. */
export const useHandwriting = create<{ value: Handwriting | null; set(v: Handwriting | null): void }>((set) => ({
  value: null,
  set: (value) => set({ value }),
}))

/** Обрезает штрихи по границам и нормирует координаты независимо от исходных единиц. */
export function normalise(raw: Point[][]): Handwriting | null {
  const pts = raw.flat()
  if (pts.length < 2) return null
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  const w = Math.max(x1 - x0, 1)
  const h = Math.max(y1 - y0, 1)
  return {
    strokes: raw.filter((s) => s.length > 0).map((s) => s.map(([x, y]) => [(x - x0) / w, (y - y0) / h] as Point)),
    aspect: w / h,
  }
}

/** Центрируем штрихи в экранной рамке с осью y вниз и сохраняем пропорции. */
export function fitStrokes(hw: Handwriting, box: Box, pad = 0): Point[][] {
  const [bx0, by0, bx1, by1] = [box[0] + pad, box[1] + pad, box[2] - pad, box[3] - pad]
  const [bw, bh] = [Math.max(bx1 - bx0, 1), Math.max(by1 - by0, 1)]
  const w = Math.min(bw, bh * hw.aspect)
  const h = w / hw.aspect
  const [x, y] = [bx0 + (bw - w) / 2, by0 + (bh - h) / 2]
  return hw.strokes.map((s) => s.map(([u, v]) => [x + u * w, y + v * h] as Point))
}
