import { supabase } from './supabase'
import { uid, type PreparedImage } from './image'
import type { Photo } from './types'

const BUCKET = 'photos'
const cache = new Map<string, { url: string; expires: number }>()
let queue: string[] = []
let waiters: Array<() => void> = []
let timer: number | null = null

/** Sample records point at drawings shipped with the app: "sample:stud" -> sample/stud.svg */
function sampleUrl(path: string): string {
  return `${import.meta.env.BASE_URL}sample/${path.slice('sample:'.length)}.svg`
}

export function cachedUrl(path: string): string | null {
  if (path.startsWith('sample:')) return sampleUrl(path)
  const hit = cache.get(path)
  return hit && hit.expires > Date.now() ? hit.url : null
}

async function flush() {
  timer = null
  const paths = Array.from(new Set(queue))
  const done = waiters
  queue = []
  waiters = []
  try {
    if (paths.length) {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600)
      const expires = Date.now() + 50 * 60 * 1000
      for (const row of data ?? []) {
        if (row.signedUrl && row.path) cache.set(row.path, { url: row.signedUrl, expires })
      }
    }
  } finally {
    done.forEach((fn) => fn())
  }
}

/** Photos live in a private bucket; many requests in the same moment share one signed-URL call. */
export function resolveUrl(path: string): Promise<string | null> {
  const now = cachedUrl(path)
  if (now) return Promise.resolve(now)
  return new Promise((resolve) => {
    queue.push(path)
    waiters.push(() => resolve(cachedUrl(path)))
    if (timer === null) timer = window.setTimeout(flush, 15)
  })
}

export async function uploadPhoto(itemId: string, image: PreparedImage, sort: number): Promise<void> {
  const id = uid()
  const path = `items/${itemId}/${id}.jpg`
  const thumbPath = `items/${itemId}/${id}_t.jpg`
  const storage = supabase.storage.from(BUCKET)
  const full = await storage.upload(path, image.full, { contentType: 'image/jpeg' })
  if (full.error) throw full.error
  const thumb = await storage.upload(thumbPath, image.thumb, { contentType: 'image/jpeg' })
  if (thumb.error) throw thumb.error
  const { error } = await supabase.from('item_photos').insert({ item_id: itemId, path, thumb_path: thumbPath, sort })
  if (error) throw error
}

export async function deletePhoto(photo: Photo): Promise<void> {
  const files = [photo.path, photo.thumb_path].filter((p): p is string => !!p && !p.startsWith('sample:'))
  if (files.length) await supabase.storage.from(BUCKET).remove(files)
  const { error } = await supabase.from('item_photos').delete().eq('id', photo.id)
  if (error) throw error
}

export async function removeStoredFiles(photos: Photo[]): Promise<void> {
  const files = photos
    .flatMap((p) => [p.path, p.thumb_path])
    .filter((p): p is string => !!p && !p.startsWith('sample:'))
  if (files.length) await supabase.storage.from(BUCKET).remove(files)
}
