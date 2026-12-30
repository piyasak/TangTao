-- Items sold one by one are grouped the way a menu is read. Sets have no section.
alter table public.menus add column section text check (section in ('meat', 'seafood', 'vegetable', 'noodle', 'sauce', 'drink', 'other'));
update public.menus set section = case when name like '%น้ำจิ้ม%' then 'sauce' else 'other' end where kind = 'addon';
alter table public.menus add constraint menus_section check ((kind = 'addon') = (section is not null));
