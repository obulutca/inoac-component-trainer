import type { Item } from './types'

/** What a record is called: its name (required). Older records without one fall back to the code. */
export function displayName(item: Pick<Item, 'code' | 'name'>): string {
  return item.name?.trim() || item.code?.trim() || 'No name'
}

/** The code / part number when it adds something to the name, otherwise null. */
export function codeHint(item: Pick<Item, 'code' | 'name'>): string | null {
  const code = item.code?.trim()
  return code && code.toLowerCase() !== item.name?.trim().toLowerCase() ? code : null
}

export function byName(a: Pick<Item, 'code' | 'name'>, b: Pick<Item, 'code' | 'name'>): number {
  return displayName(a).localeCompare(displayName(b), undefined, { numeric: true, sensitivity: 'base' })
}
