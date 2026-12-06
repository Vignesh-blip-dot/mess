-- Update ingredient units and replace Capsicum Sauce with Chilli Sauce to match the live mess workflow.
-- Execute once in the Supabase SQL Editor. Entire script is transactional.
begin;

update public.ingredients
set unit = 'tin'
where lower(trim(name)) in ('cooking oil', 'freedom oil');

update public.ingredients
set unit = 'bag'
where lower(trim(name)) in ('rice', 'tamarind', 'crystal salt', 'salt', 'dried red chillies');

update public.ingredients
set unit = 'bottle'
where lower(trim(name)) = 'tomato sauce';

do $$
begin
  if exists (select 1 from public.ingredients where lower(trim(name)) = 'chilli sauce') then
    update public.ingredients
    set name_telugu = coalesce(nullif(trim(name_telugu), ''), 'చిల్లీ సాస్'),
        unit = 'bottle',
        tracks_usage = true,
        active = true
    where lower(trim(name)) = 'chilli sauce';

    update public.ingredients
    set active = false
    where lower(trim(name)) = 'capsicum sauce';
  elsif exists (select 1 from public.ingredients where lower(trim(name)) = 'capsicum sauce') then
    update public.ingredients
    set name = 'Chilli Sauce',
        name_telugu = 'చిల్లీ సాస్',
        unit = 'bottle',
        tracks_usage = true,
        active = true
    where lower(trim(name)) = 'capsicum sauce';
  else
    insert into public.ingredients (name, name_telugu, category, unit, tracks_usage, active, current_price)
    values ('Chilli Sauce', 'చిల్లీ సాస్', 'provisions', 'bottle', true, true, 0);
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
