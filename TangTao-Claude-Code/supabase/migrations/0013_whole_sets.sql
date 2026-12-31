-- A set is priced per person, or at one price for the whole set however many people eat it.
-- For a whole set, grams_per_person holds the meat in one set.
alter table public.menus add column price_per text not null default 'person' check (price_per in ('person', 'set'));
alter table public.menus add constraint menus_price_per check (kind = 'set' or price_per = 'person');
-- An order counts people or sets, never both.
alter table public.orders alter column diners drop not null;
alter table public.orders add column sets int check (sets between 1 and 12);
alter table public.orders add constraint orders_people_or_sets check (num_nonnulls(diners, sets) = 1);
-- Pork and beef get their own shelves; "meat" stays for chicken, offal and anything mixed.
alter table public.menus drop constraint menus_section_check;
alter table public.menus add constraint menus_section_check check (section in ('pork', 'beef', 'meat', 'seafood', 'vegetable', 'noodle', 'sauce', 'drink', 'other'));
update public.menus set section = case when name ~ 'หมู|สามชั้น|เบคอน' then 'pork' else 'beef' end where section = 'meat' and name ~ 'หมู|สามชั้น|เบคอน|วัว|เนื้อ';
