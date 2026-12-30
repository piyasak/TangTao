-- Where to deliver, as a point on a map, and who carries it. Both are personal data, so they live with the
-- contact: only the customer, the store and the founder can read that row.
alter table public.order_contacts
  add column lat double precision, add column lng double precision,
  add column carrier text check (carrier in ('own', 'lalamove', 'grab', 'lineman', 'skootar', 'other')),
  add column tracking_url text check (tracking_url ~ '^https://' and length(tracking_url) <= 500), add column dispatched_at timestamptz,
  add constraint order_contacts_pin check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180),
  add constraint order_contacts_carrier check ((carrier is null) = (dispatched_at is null) and (tracking_url is null or carrier is not null));
alter table public.branches
  add column lat double precision, add column lng double precision,
  add column delivery_radius_m int not null default 10000 check (delivery_radius_m between 500 and 100000),
  add constraint branches_pin check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180);
-- Only where the map opens when neither the customer nor the store has a pin yet.
alter table public.areas
  add column lat double precision, add column lng double precision,
  add constraint areas_pin check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180);
update public.areas set lat = 13.9890, lng = 100.6177 where slug = 'rangsit';
