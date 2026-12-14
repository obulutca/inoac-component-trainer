import { useState } from 'react'
import { codeHint, displayName } from '../lib/names'
import type { Item } from '../lib/types'
import { Thumb } from './Thumb'
import { Button, Confirm } from './ui'

export function LinkedItem({ item }: { item: Item }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <Thumb photo={item.photos[0]} className="h-12 w-16 shrink-0" />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="font-extrabold">{displayName(item)}</div>
        {codeHint(item) && <div className="text-mute">{codeHint(item)}</div>}
      </div>
    </div>
  )
}

export function Unlink({ item, onConfirm }: { item: Item; onConfirm: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="ghost" className="ml-auto px-3 text-rose" onClick={() => setOpen(true)}>
        Unlink
      </Button>
      {open && (
        <Confirm
          title="Unlink this record?"
          body={<span className="[overflow-wrap:anywhere]">{displayName(item)} {codeHint(item)} will be unlinked. Both records stay.</span>}
          confirmLabel="Unlink"
          onClose={() => setOpen(false)}
          onConfirm={() => {
            setOpen(false)
            onConfirm()
          }}
        />
      )}
    </>
  )
}
