import { memo, useEffect, useRef } from 'react'
import { renderPage } from '../engine/client'
import type { PageInfo } from '../engine/types'

interface Props {
  docId: string
  version: number
  index: number
  page: PageInfo
  /** Целевая ширина в пикселях CSS. */
  width: number
}

export const Thumbnail = memo(function Thumbnail({ docId, version, index, page, width }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const scale = width / page.width
  const height = page.height * scale

  useEffect(() => {
    let cancelled = false
    renderPage(docId, version, index, scale * (window.devicePixelRatio || 1), true, (bmp) => {
      const c = ref.current
      if (cancelled || !c) return
      c.width = bmp.width
      c.height = bmp.height
      c.getContext('2d')!.drawImage(bmp, 0, 0)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [docId, version, index, scale])

  return <canvas ref={ref} className="page-raster block bg-white" style={{ width, height }} />
})
