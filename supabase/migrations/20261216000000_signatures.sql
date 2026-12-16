create table public.attempt_signatures (
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  role text not null check (role in ('operator', 'trainer')),
  image text not null check (image like 'data:image/png;base64,%' and length(image) < 300000),
  signer_name text not null check (signer_name = btrim(signer_name) and length(signer_name) between 1 and 120),
  signed_at timestamptz not null default now(),
  signed_by uuid references public.profiles (id) on delete set null default auth.uid(),
  primary key (attempt_id, role)
);

alter table public.attempt_signatures enable row level security;
create policy "attempt_signatures: admins read" on public.attempt_signatures
  for select to authenticated using (public.is_admin());
create policy "attempt_signatures: admins add" on public.attempt_signatures
  for insert to authenticated with check (public.is_admin());
create policy "attempt_signatures: admins delete" on public.attempt_signatures
  for delete to authenticated using (public.is_admin());

revoke all on public.attempt_signatures from public, anon, authenticated;
grant select, delete on public.attempt_signatures to authenticated;
grant insert (attempt_id, role, image, signer_name) on public.attempt_signatures to authenticated;
