alter table public.items add column first_verified_at timestamptz;

update public.items
set first_verified_at = verified_at
where verified_at is not null;

create or replace function public.items_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.name := nullif(btrim(coalesce(new.name, '')), '');
  new.code := nullif(btrim(coalesce(new.code, '')), '');
  new.updated_at := now();
  -- Only the trigger can set this history, even when status later changes.
  new.first_verified_at := case when tg_op = 'UPDATE' then old.first_verified_at end;
  if tg_op = 'UPDATE' and old.status = 'verified' and new.first_verified_at is null then
    new.first_verified_at := coalesce(old.verified_at, now());
  end if;
  if auth.uid() is null then
    null; -- SQL editor, migrations, seed scripts keep their supplied status
  elsif public.is_admin() then
    if new.status = 'verified' and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
      new.verified_by := auth.uid();
      new.verified_at := now();
    elsif new.status = 'needs_check' then
      new.verified_by := null;
      new.verified_at := null;
    end if;
  else
    new.status := 'needs_check';
    new.verified_by := null;
    new.verified_at := null;
  end if;
  if new.status = 'verified' and new.first_verified_at is null then
    new.first_verified_at := coalesce(new.verified_at, now());
  end if;
  return new;
end
$$;
revoke execute on function public.items_guard() from public, anon, authenticated;
