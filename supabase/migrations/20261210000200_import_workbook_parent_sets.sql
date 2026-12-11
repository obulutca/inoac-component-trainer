-- import_workbook: a parent column may list several parents ("A; B"); 'only' replaces 'exclusive'.
create or replace function public.import_workbook(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  st public.item_status := 'needs_check';
  f jsonb;
  o jsonb;
  r jsonb;
  l jsonb;
  rel public.relation_types;
  v_name text;
  v_code text;
  v_parent uuid;
  v_child uuid;
  q int;
  old_q int;
  n int;
  c_fields int := 0;
  c_options int := 0;
  c_new int := 0;
  c_updated int := 0;
  c_links int := 0;
  c_qty int := 0;
  c_removed int := 0;
begin
  if not public.can_edit() then
    raise exception 'Your account is not allowed to import.' using errcode = '42501';
  end if;
  if coalesce((p ->> 'verify')::boolean, false) and public.is_admin() then
    st := 'verified';
  end if;
  if (jsonb_array_length(coalesce(p -> 'fields', '[]')) + jsonb_array_length(coalesce(p -> 'options', '[]'))) > 0
     and not public.is_admin() then
    raise exception 'Only an admin can add new columns or new choices.' using errcode = '42501';
  end if;

  for f in select * from jsonb_array_elements(coalesce(p -> 'fields', '[]')) loop
    insert into public.field_defs (entity_type_id, key, label, kind, options, sort)
    values (
      (f ->> 'type_id')::uuid,
      f ->> 'key',
      btrim(f ->> 'label'),
      case when f ->> 'kind' in ('text', 'number', 'yesno') then f ->> 'kind' else 'text' end,
      '[]'::jsonb,
      coalesce((select max(sort) + 1 from public.field_defs where entity_type_id = (f ->> 'type_id')::uuid), 1)
    )
    on conflict (entity_type_id, key) do nothing;
    if found then c_fields := c_fields + 1; end if;
  end loop;

  for o in select * from jsonb_array_elements(coalesce(p -> 'options', '[]')) loop
    update public.field_defs
    set options = options || jsonb_build_array(btrim(o ->> 'option'))
    where id = (o ->> 'field_id')::uuid
      and kind = 'choice'
      and not exists (select 1 from jsonb_array_elements_text(options) x where lower(x) = lower(btrim(o ->> 'option')));
    if found then c_options := c_options + 1; end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'records', '[]')) loop
    v_name := nullif(btrim(coalesce(r ->> 'name', '')), '');
    v_code := nullif(btrim(coalesce(r ->> 'code', '')), '');
    if v_name is null then
      raise exception 'Every row needs a name.';
    end if;
    if nullif(r ->> 'match_id', '') is null then
      insert into public.items (type_id, code, name, data, status)
      values ((r ->> 'type_id')::uuid, v_code, v_name, coalesce(r -> 'data', '{}'::jsonb), st);
      c_new := c_new + 1;
    else
      update public.items i
      set name = v_name,
          code = coalesce(v_code, i.code),
          data = i.data || coalesce(r -> 'data', '{}'::jsonb)
      where i.id = (r ->> 'match_id')::uuid
        and (
          i.name is distinct from v_name
          or (v_code is not null and i.code is distinct from v_code)
          or not (i.data @> coalesce(r -> 'data', '{}'::jsonb))
        );
      if found then c_updated := c_updated + 1; end if;
    end if;
  end loop;

  for l in select * from jsonb_array_elements(coalesce(p -> 'links', '[]')) loop
    select * into rel from public.relation_types where id = (l ->> 'relation_id')::uuid;
    if not found then
      raise exception 'Unknown link type.';
    end if;
    select id into v_parent from public.items where type_id = rel.parent_type_id and lower(name) = lower(btrim(l ->> 'parent'));
    select id into v_child from public.items where type_id = rel.child_type_id and lower(name) = lower(btrim(l ->> 'child'));
    if v_parent is null then
      raise exception '"%" was not found.', l ->> 'parent';
    end if;
    if v_child is null then
      raise exception '"%" was not found.', l ->> 'child';
    end if;
    q := case when rel.has_qty and (l ->> 'qty') ~ '^\d+$' then (l ->> 'qty')::int else null end;
    if jsonb_typeof(l -> 'only') = 'array' then
      delete from public.links k
      using public.items pi
      where k.relation_type_id = rel.id and k.child_id = v_child and pi.id = k.parent_id
        and lower(pi.name) not in (select lower(btrim(x)) from jsonb_array_elements_text(l -> 'only') x);
      get diagnostics n = row_count;
      c_removed := c_removed + n;
    end if;
    select qty into old_q from public.links where relation_type_id = rel.id and parent_id = v_parent and child_id = v_child;
    if not found then
      insert into public.links (relation_type_id, parent_id, child_id, qty) values (rel.id, v_parent, v_child, q);
      c_links := c_links + 1;
    elsif q is not null and old_q is distinct from q then
      update public.links set qty = q where relation_type_id = rel.id and parent_id = v_parent and child_id = v_child;
      c_qty := c_qty + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'new_fields', c_fields,
    'new_options', c_options,
    'new_records', c_new,
    'updated_records', c_updated,
    'new_links', c_links,
    'updated_links', c_qty,
    'removed_links', c_removed
  );
end
$$;
