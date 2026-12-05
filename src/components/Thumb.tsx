import { useEffect, useState } from 'react'
import { cachedUrl, resolveUrl } from '../lib/photos'
import type { Photo } from '../lib/types'
import { IconPart } from './icons'

/** A photo on a white card, as in design B. Falls back to a part icon when there is no photo. */
export function Thumb({ photo, large = false, className = '' }: { photo?: Photo; large?: boolean; className?: string }) {
  const path = photo ? (large ? photo.path : (photo.thumb_path ?? photo.path)) : null
  const [url, setUrl] = useState<string | null>(path ? cachedUrl(path) : null)

  useEffect(() => {
    if (!path) {
      setUrl(null)
      return
    }
    const hit = cachedUrl(path)
    if (hit) {
      setUrl(hit)
      return
    }
    let alive = true
    resolveUrl(path).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [path])

  return (
    <div className={`flex items-center justify-center overflow-hidden rounded-xl bg-white ${className}`}>
      {url ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full object-contain" />
      ) : (
        <IconPart size={28} className="text-[#9aa3d6]" />
      )}
    </div>
  )
}
