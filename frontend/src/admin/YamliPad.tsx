import { useEffect, useRef } from 'react'

/**
 * Types Arabic with Latin letters, using Yamli. All of Yamli runs in /yamli.html, inside a
 * sandboxed iframe that cannot reach this page or the admin key. Never add
 * allow-same-origin to the sandbox: that would give Yamli's code both.
 */
export default function YamliPad({ onInsert }: { onInsert: (text: string) => void }) {
  const frameRef = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return
      if (e.data?.type === 'yamli-insert' && typeof e.data.text === 'string') onInsert(e.data.text)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [onInsert])

  // Yamli adds a hidden advert frame on the first key press, and the browser then moves the
  // focus from its text box to this page's body, losing every further key. Give it back,
  // unless the focus moved because of a click.
  useEffect(() => {
    let wasInFrame = false
    let lastClick = 0
    const clicked = () => { lastClick = Date.now() }
    const left = () => setTimeout(() => { wasInFrame = document.activeElement === frameRef.current })
    const returned = () => {
      if (wasInFrame && document.activeElement === document.body && Date.now() - lastClick > 500) {
        frameRef.current?.focus()
        frameRef.current?.contentWindow?.postMessage('yamli-focus', '*') // '*': a sandboxed page has no origin to name
      }
      wasInFrame = false
    }
    window.addEventListener('pointerdown', clicked, true)
    window.addEventListener('blur', left)
    window.addEventListener('focus', returned)
    return () => {
      window.removeEventListener('pointerdown', clicked, true)
      window.removeEventListener('blur', left)
      window.removeEventListener('focus', returned)
    }
  }, [])

  return (
    <div dir="ltr" lang="en" className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <p className="mb-2 text-sm text-gray-600">
        Type a word as it sounds, such as <i>alhajj</i>, then press space to turn it into Arabic. Insert puts the text where
        your cursor last was. The words you type here are sent to Yamli.
      </p>
      <iframe
        ref={frameRef}
        src="/yamli.html"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        title="Type Arabic with Latin letters"
        className="block h-72 w-full"
      />
    </div>
  )
}
