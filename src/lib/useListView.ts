import { useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

// Keep only recent history entries in memory. A fresh menu visit gets the defaults.
const recent = new Map<string, { view: unknown; top: number }>()

export function useListView<T extends object>(initial: T, loaded: boolean) {
  const { key } = useLocation()
  const [view, setView] = useState<T>(() => (recent.get(key)?.view as T | undefined) ?? initial)
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (!loaded) return
    if (!restored.current) {
      restored.current = true
      window.scrollTo(0, recent.get(key)?.top ?? 0)
    }
    return () => {
      recent.set(key, { view, top: window.scrollY })
      if (recent.size > 12) recent.delete(recent.keys().next().value!)
    }
  }, [key, loaded, view])
  return [view, (patch: Partial<T>) => setView((prev) => ({ ...prev, ...patch }))] as const
}
