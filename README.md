# Component Trainer

A phone-and-PC web app to record which components (studs, clips, retainers…) go on which program, with photos,
and — next — to let operators practise it like a quiz game. Plan and decisions: [docs/PLAN.md](docs/PLAN.md).

## Stack

- React + TypeScript + Vite + Tailwind CSS (design B, "Quiz show")
- Supabase: Postgres with row level security, email/password sign-in, private photo storage
- GitHub Pages for the demo (HashRouter, `base: './'`)

## Run locally

```
npm install
copy .env.example .env   # then fill in the Supabase URL and anon/publishable key
npm run dev
```

`npm run dev` listens on the local network too, so a phone on the same Wi-Fi can open the address it prints.

## Database

- Schema, security rules, storage bucket and the default Program → Component structure:
  `supabase/migrations/20261205000000_init.sql`
- Optional sample data (all codes start with `DEMO-`): `supabase/seed_sample.sql`.
  Remove it later from **Settings → Sample data**.

The first account that signs up becomes **admin**. Everyone after that starts as **waiting** and sees nothing until
an admin approves them on the **Users** page (viewer, editor or admin).

## Data model in one paragraph

`entity_types` (Program, Component, …) each have `field_defs` (extra fields such as Type). `relation_types` say which
type holds which (Program → Component, with quantity). Records are `items` with photos in `item_photos` and links in
`links`. New types, fields and levels can be added later without changing the code.

## Deploy

Pushing to `main` builds and publishes to GitHub Pages (`.github/workflows/deploy.yml`). Set the repository
variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and choose **GitHub Actions** as the Pages source.
