-- The single-sheet import was replaced by import_workbook (applied after the new app went live).
drop function if exists public.import_rows(uuid, jsonb, boolean, boolean);
