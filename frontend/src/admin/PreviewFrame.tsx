import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Locale } from '../i18n/translations'

const HEIGHT = 640

interface Props {
  /** Screen width to imitate, in CSS pixels. */
  width: number
  locale: Locale
  children: ReactNode
}

/**
 * Shows its children as they look on a screen `width` pixels wide, scaled down to fit.
 * It is an iframe because the site's styles depend on the viewport width (media
 * queries, vw units), which a narrow box in the admin page would not change.
 */
export default function PreviewFrame({ width, locale, children }: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [body, setBody] = useState<HTMLElement | null>(null)
  const [available, setAvailable] = useState(width)

  useEffect(() => {
    const doc = frameRef.current?.contentDocument
    if (!doc) return
    doc.open()
    doc.write('<!doctype html><html><head></head><body></body></html>') // a blank frame would be in quirks mode
    doc.close()
    document.head
      .querySelectorAll('style, link[rel="stylesheet"]')
      .forEach((node) => doc.head.appendChild(node.cloneNode(true)))
    setBody(doc.body)
  }, [])

  // The site sets these on <html>; its Arabic fonts depend on them.
  useEffect(() => {
    const html = body?.ownerDocument.documentElement
    if (!html) return
    html.lang = locale
    html.dir = locale === 'ar' ? 'rtl' : 'ltr'
  }, [body, locale])

  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const measure = () => box.clientWidth > 0 && setAvailable(box.clientWidth)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // Links to other sites open in a new tab; anything else would load inside the preview.
  const keepInPlace = (e: MouseEvent) => {
    const link = (e.target as Element).closest('a')
    if (link && link.target !== '_blank') e.preventDefault()
  }

  const scale = Math.min(1, available / width)

  return (
    <div ref={boxRef} dir="ltr" className="overflow-hidden" style={{ height: HEIGHT }}>
      <iframe
        ref={frameRef}
        title="Article preview"
        className="block bg-white"
        style={{
          width,
          height: HEIGHT / scale,
          maxWidth: 'none',
          marginLeft: Math.max(0, (available - width * scale) / 2),
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        }}
      />
      {body && createPortal(<div onClick={keepInPlace}>{children}</div>, body)}
    </div>
  )
}
