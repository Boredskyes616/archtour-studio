import { useEffect, useLayoutEffect, useRef, useState } from 'react'

type Tip = { text: string; keys?: string; rect: DOMRect }

/** One delegated tooltip for every element carrying `data-tip`. */
export default function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const node = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer = 0, current: HTMLElement | null = null
    const hide = () => { window.clearTimeout(timer); current = null; setTip(null) }
    const show = (event: Event, delay: number) => {
      const target = (event.target as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null
      if (target === current) return
      hide()
      if (!target) return
      current = target
      timer = window.setTimeout(() => { if (target.isConnected && target.dataset.tip) setTip({ text: target.dataset.tip, keys: target.dataset.key, rect: target.getBoundingClientRect() }) }, delay)
    }
    const over = (e: Event) => show(e, 350)
    const focus = (e: Event) => { if ((e.target as Element).matches(':focus-visible')) show(e, 0) }
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', hide)
    document.addEventListener('pointerdown', hide)
    document.addEventListener('keydown', hide)
    window.addEventListener('scroll', hide, true)
    return () => { hide(); document.removeEventListener('pointerover', over); document.removeEventListener('focusin', focus); document.removeEventListener('focusout', hide); document.removeEventListener('pointerdown', hide); document.removeEventListener('keydown', hide); window.removeEventListener('scroll', hide, true) }
  }, [])
  useLayoutEffect(() => {
    const el = node.current
    if (!el || !tip) return
    const { offsetWidth: w, offsetHeight: h } = el, r = tip.rect
    el.style.left = `${Math.min(window.innerWidth - w - 6, Math.max(6, r.left + r.width / 2 - w / 2))}px`
    el.style.top = `${r.bottom + 7 + h > window.innerHeight ? r.top - h - 7 : r.bottom + 7}px`
  }, [tip])
  return tip ? <div ref={node} className="tooltip" role="tooltip">{tip.text}{tip.keys && <kbd>{tip.keys}</kbd>}</div> : null
}
