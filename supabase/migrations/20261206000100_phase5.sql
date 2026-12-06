-- Phase 5: exam results and reports. Both stay switched off until an admin turns them on in Settings.
--
-- Operators never sign in. The supervisor's signed-in device runs the exam and types the operator's
-- name (and badge number if there is one). Results are saved only through save_attempt(), and only
-- admins can read them.

insert into public.settings (key, value) values ('exam_pass_mark', '80'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Operators
-- ---------------------------------------------------------------------------
create table public.operators (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  badge text,
  created_at timestamptz not null default now()
);
create unique index operators_badge_uq on public.operators (lower(badge)) where badge is not null;
create index operators_name_idx on public.operators (lower(name));

alter table public.operators enable row level security;
-- Supervisors pick from the list when they start an exam.
create policy "operators: members read" on public.operators
  for select to authenticated using (public.can_view());
create policy "operators: admins change" on public.operators
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "operators: admins delete" on public.operators
  for delete to authenticated using (public.is_admin());
grant select, update, delete on public.operators to authenticated;

-- ---------------------------------------------------------------------------
-- One finished round (exam, or practice when reports are on and an operator was named)
-- ---------------------------------------------------------------------------
create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  mode text not null check (mode in ('exam', 'practice')),
  operator_id uuid not null references public.operators (id) on delete cascade,
  run_by uuid references public.profiles (id) on delete set null,
  scope uuid[] not null default '{}',
  scope_label text,
  seconds int,
  correct int not null,
  total int not null,
  pass_mark int,
  passed boolean,
  started_at timestamptz,
  finished_at timestamptz not null default now()
);
create index attempts_operator_idx on public.attempts (operator_id);
create index attempts_finished_idx on public.attempts (finished_at desc);

create table public.attempt_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  seq int not null,
  kind text not null,
  question text not null,
  parent_id uuid references public.items (id) on delete set null,
  subject_id uuid references public.items (id) on delete set null,
  correct_id uuid references public.items (id) on delete set null,
  picked_id uuid references public.items (id) on delete set null,
  parent_label text,
  correct_label text,
  picked_label text,
  is_right boolean not null,
  ms int
);
create index attempt_answers_attempt_idx on public.attempt_answers (attempt_id);
create index attempt_answers_parent_idx on public.attempt_answers (parent_id);
create index attempt_answers_subject_idx on public.attempt_answers (subject_id);
create index attempt_answers_correct_idx on public.attempt_answers (correct_id);
create index attempt_answers_picked_idx on public.attempt_answers (picked_id);

alter table public.attempts enable row level security;
alter table public.attempt_answers enable row level security;
create policy "attempts: admins read" on public.attempts
  for select to authenticated using (public.is_admin());
create policy "attempts: admins delete" on public.attempts
  for delete to authenticated using (public.is_admin());
create policy "attempt_answers: admins read" on public.attempt_answers
  for select to authenticated using (public.is_admin());
grant select, delete on public.attempts to authenticated;
grant select on public.attempt_answers to authenticated;

-- ---------------------------------------------------------------------------
-- Saves a finished round in one go. Finds the operator by badge number (or by name when there is no
-- badge) and adds them when new. Item ids that no longer exist are stored as empty.
--
-- p: { mode, operator: {name, badge}, scope: [uuid], scope_label, seconds, started_at,
--      answers: [{ seq, kind, question, parent_id, subject_id, correct_id, picked_id,
--                  parent_label, correct_label, picked_label, is_right, ms }] }
-- ---------------------------------------------------------------------------
create or replace function public.save_attempt(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text := p ->> 'mode';
  v_name text := nullif(trim(coalesce(p -> 'operator' ->> 'name', '')), '');
  v_badge text := nullif(trim(coalesce(p -> 'operator' ->> 'badge', '')), '');
  v_op uuid;
  v_attempt uuid;
  v_total int;
  v_correct int;
  v_mark int;
  v_passed boolean;
  a jsonb;
begin
  if not public.can_view() then
    raise exception 'Your account is not allowed to save results.' using errcode = '42501';
  end if;
  if v_mode = 'exam' then
    if coalesce((select value from public.settings where key = 'exam_enabled'), 'false'::jsonb) <> 'true'::jsonb then
      raise exception 'Exams are switched off.';
    end if;
  elsif v_mode = 'practice' then
    if coalesce((select value from public.settings where key = 'reports_enabled'), 'false'::jsonb) <> 'true'::jsonb then
      raise exception 'Reports are switched off, so practice is not saved.';
    end if;
  else
    raise exception 'Unknown mode.';
  end if;
  if v_name is null and v_badge is null then
    raise exception 'Type the operator''s name.';
  end if;
  if jsonb_typeof(p -> 'answers') <> 'array' or jsonb_array_length(p -> 'answers') = 0 then
    raise exception 'There are no answers to save.';
  end if;
  if jsonb_array_length(p -> 'answers') > 200 then
    raise exception 'Too many answers.';
  end if;

  -- Find or add the operator.
  if v_badge is not null then
    select id into v_op from public.operators where lower(badge) = lower(v_badge);
    if v_op is null then
      insert into public.operators (name, badge) values (coalesce(v_name, v_badge), v_badge) returning id into v_op;
    end if;
  else
    select id into v_op from public.operators
      where lower(name) = lower(v_name) and badge is null
      order by created_at
      limit 1;
    if v_op is null then
      insert into public.operators (name) values (v_name) returning id into v_op;
    end if;
  end if;

  select count(*), count(*) filter (where (x ->> 'is_right')::boolean)
    into v_total, v_correct
    from jsonb_array_elements(p -> 'answers') x;
  if v_mode = 'exam' then
    v_mark := coalesce((select (value #>> '{}')::int from public.settings where key = 'exam_pass_mark'), 80);
    v_passed := v_correct * 100 >= v_mark * v_total;
  end if;

  insert into public.attempts (mode, operator_id, run_by, scope, scope_label, seconds, correct, total, pass_mark, passed, started_at)
  values (
    v_mode,
    v_op,
    auth.uid(),
    coalesce((select array_agg(s::uuid) from jsonb_array_elements_text(coalesce(p -> 'scope', '[]'::jsonb)) s), '{}'),
    nullif(left(trim(coalesce(p ->> 'scope_label', '')), 500), ''),
    nullif((p ->> 'seconds')::int, 0),
    v_correct,
    v_total,
    v_mark,
    v_passed,
    coalesce((p ->> 'started_at')::timestamptz, now())
  )
  returning id into v_attempt;

  for a in select * from jsonb_array_elements(p -> 'answers') loop
    insert into public.attempt_answers (
      attempt_id, seq, kind, question, parent_id, subject_id, correct_id, picked_id,
      parent_label, correct_label, picked_label, is_right, ms
    ) values (
      v_attempt,
      coalesce((a ->> 'seq')::int, 0),
      left(coalesce(a ->> 'kind', ''), 40),
      left(coalesce(a ->> 'question', ''), 500),
      (select id from public.items where id = nullif(a ->> 'parent_id', '')::uuid),
      (select id from public.items where id = nullif(a ->> 'subject_id', '')::uuid),
      (select id from public.items where id = nullif(a ->> 'correct_id', '')::uuid),
      (select id from public.items where id = nullif(a ->> 'picked_id', '')::uuid),
      left(a ->> 'parent_label', 200),
      left(a ->> 'correct_label', 200),
      left(a ->> 'picked_label', 200),
      coalesce((a ->> 'is_right')::boolean, false),
      nullif(a ->> 'ms', '')::int
    );
  end loop;

  return jsonb_build_object('id', v_attempt, 'correct', v_correct, 'total', v_total, 'pass_mark', v_mark, 'passed', v_passed);
end
$$;

revoke execute on function public.save_attempt(jsonb) from public, anon;
grant execute on function public.save_attempt(jsonb) to authenticated;
