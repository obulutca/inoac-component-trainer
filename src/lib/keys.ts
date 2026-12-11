const TR: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u' }

/** "Brake light?" -> "brake_light"; adds _2, _3 … when the key is taken. */
export function makeKey(label: string, taken: Iterable<string>, sep = '_', fallback = 'field'): string {
  const base =
    label
      .replace(/[çğıİöşü]/gi, (c) => TR[c.toLowerCase()] ?? TR[c] ?? c)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, sep)
      .replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '')
      .slice(0, 40) || fallback
  const used = new Set(taken)
  let key = base
  for (let n = 2; used.has(key); n++) key = `${base}${sep}${n}`
  return key
}
