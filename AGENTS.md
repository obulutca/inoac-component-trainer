# Rules for Codex (Component Trainer)

Claude Code runs this project and decides; you (Codex) are an experienced assistant and a second pair of eyes. Osman has the last word.

- **Read only the files the task names.** Write only where the task says. Never read or print `.env`, `.env.*` or anything with keys or passwords.
- **Do not:** run `git commit`/`git push`, install or add packages (`npm install`, new dependencies), change `package.json`, `supabase/migrations/`, or files the task does not name. No third-party code: the project deliberately uses none for Excel or images (K-17 in docs/PLAN.md).
- Stack: React 19 + TypeScript (strict) + Vite + Tailwind v4. Colours and fonts come from the tokens in `src/styles.css` (`bg-ground`, `bg-deep`, `bg-panel`, `bg-panel2`, `bg-azure`, `text-mute`, `bg-sun`, `bg-jade`, `bg-rose`…); reuse `src/components/ui.tsx` and `src/components/icons.tsx`.
- Screen text is **English** (operators read it); short, plain words. Big touch targets (at least 44 px) — it is used on phones on the shop floor.
- Check your work with `npx tsc --noEmit` (do not run `tsc -b`).
- Reports and notes for Claude: short, in English or Turkish. When done, write the report file the task asks for and reply "DONE".
