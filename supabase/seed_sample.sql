-- Sample data for the demo. Every record starts with DEMO- and has is_sample = true.
-- Delete it any time from Settings > Sample data (or: select public.delete_sample_data(); as admin).
-- Part families come from common rear-spoiler mounting hardware: M6 studs and nuts, push nuts,
-- trunk grommets, double-sided foam tape, W-clips, push retainers and U-nuts.

insert into public.items (type_id, code, name, data, status, is_sample)
select t.id, v.code, v.name, jsonb_build_object('kind', v.kind), 'verified', true
from public.entity_types t
cross join (values
  ('DEMO-910', 'Rear spoiler', 'Spoiler'),
  ('DEMO-220', 'Rear spoiler with brake light', 'Spoiler'),
  ('DEMO-922', 'Rear wing', 'Wing')
) as v (code, name, kind)
where t.key = 'program';

insert into public.items (type_id, code, name, data, status, is_sample)
select t.id, v.code, nullif(v.name, ''), jsonb_build_object('kind', v.kind), 'verified', true
from public.entity_types t
cross join (values
  ('DEMO-ST-M6', 'Stud M6 x 20', 'Stud'),
  ('DEMO-NT-M6', 'Flange nut M6', 'Nut'),
  ('DEMO-PN-M6', 'Push nut M6', 'Nut'),
  ('DEMO-UN-M5', 'U-nut M5', 'Nut'),
  ('DEMO-CL-W18', 'W-clip 18 mm', 'Clip'),
  ('DEMO-CL-W20', 'W-clip 20 mm', 'Clip'),
  ('DEMO-CL-4490', '', 'Clip'),
  ('DEMO-RT-P8', 'Push retainer 8 mm', 'Retainer'),
  ('DEMO-GR-20', 'Trunk grommet 20 mm', 'Grommet'),
  ('DEMO-TP-12', 'Foam tape 12 mm', 'Tape')
) as v (code, name, kind)
where t.key = 'component';

-- Sample photos are drawings shipped with the app (public/sample/*.svg).
insert into public.item_photos (item_id, path, sort)
select i.id, 'sample:' || v.pic, 0
from public.items i
join (values
  ('DEMO-910', 'spoiler'), ('DEMO-220', 'spoiler-light'), ('DEMO-922', 'wing'),
  ('DEMO-ST-M6', 'stud'), ('DEMO-NT-M6', 'nut'), ('DEMO-PN-M6', 'pushnut'), ('DEMO-UN-M5', 'unut'),
  ('DEMO-CL-W18', 'wclip'), ('DEMO-CL-W20', 'wclip'), ('DEMO-CL-4490', 'wclip'),
  ('DEMO-RT-P8', 'retainer'), ('DEMO-GR-20', 'grommet'), ('DEMO-TP-12', 'tape')
) as v (code, pic) on v.code = i.code
where i.is_sample;

insert into public.links (relation_type_id, parent_id, child_id, qty)
select r.id, p.id, c.id, v.qty
from (values
  ('DEMO-910', 'DEMO-ST-M6', 4), ('DEMO-910', 'DEMO-NT-M6', 4), ('DEMO-910', 'DEMO-CL-W18', 6),
  ('DEMO-910', 'DEMO-TP-12', 2), ('DEMO-910', 'DEMO-GR-20', 2),
  ('DEMO-220', 'DEMO-UN-M5', 4), ('DEMO-220', 'DEMO-RT-P8', 6), ('DEMO-220', 'DEMO-CL-W20', 4),
  ('DEMO-220', 'DEMO-TP-12', 2),
  ('DEMO-922', 'DEMO-ST-M6', 2), ('DEMO-922', 'DEMO-PN-M6', 2), ('DEMO-922', 'DEMO-RT-P8', 4),
  ('DEMO-922', 'DEMO-CL-4490', 2)
) as v (parent_code, child_code, qty)
join public.items p on p.code = v.parent_code and p.is_sample
join public.items c on c.code = v.child_code and c.is_sample
join public.relation_types r on r.parent_type_id = p.type_id and r.child_type_id = c.type_id;
