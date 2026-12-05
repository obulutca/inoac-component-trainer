import { IconPlay } from '../components/icons'

/** Placeholder until the practice engine (phase 3) is built. */
export function Practice() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 py-10 text-center">
      <div className="grid h-28 w-28 grid-cols-2 gap-1.5 rounded-3xl bg-white p-2.5" aria-hidden="true">
        <span className="rounded-lg bg-coral" />
        <span className="rounded-lg bg-azure" />
        <span className="rounded-lg bg-sun" />
        <span className="flex items-center justify-center rounded-lg bg-jade text-white">
          <IconPlay size={22} />
        </span>
      </div>
      <h1 className="text-[32px] leading-tight font-extrabold">Practice is coming next</h1>
      <p className="text-lg text-mute">
        Questions will be made automatically from the programs and parts entered here. Only verified records are used, so
        keep adding photos and checking records in the meantime.
      </p>
    </div>
  )
}
