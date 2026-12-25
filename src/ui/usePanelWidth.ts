import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

/** Draggable, keyboard-adjustable panel width, remembered per browser. */
export function usePanelWidth(key: string, initial: number, min: number, max: number, direction: 1 | -1) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const [width, setWidth] = useState(() => {
    try { const saved = Number(localStorage.getItem(key)); if (saved) return clamp(saved) } catch { /* storage unavailable */ }
    return initial
  })
  const drag = useRef<{ x: number; width: number } | null>(null)
  const update = (v: number) => {
    const next = clamp(v)
    setWidth(next)
    try { localStorage.setItem(key, String(next)) } catch { /* storage unavailable */ }
  }
  return {
    width,
    reset: () => update(initial),
    handle: {
      role: 'separator',
      tabIndex: 0,
      'aria-orientation': 'vertical' as const,
      'aria-valuenow': width,
      'aria-valuemin': min,
      'aria-valuemax': max,
      onPointerDown: (e: PointerEvent<HTMLElement>) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, width } },
      onPointerMove: (e: PointerEvent<HTMLElement>) => { if (drag.current) update(drag.current.width + (e.clientX - drag.current.x) * direction) },
      onPointerUp: () => { drag.current = null },
      onPointerCancel: () => { drag.current = null },
      onDoubleClick: () => update(initial),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); update(width + (e.key === 'ArrowRight' ? 8 : -8) * direction) }
      },
    },
  }
}
