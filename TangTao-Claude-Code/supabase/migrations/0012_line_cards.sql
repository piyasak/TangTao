-- What a LINE card shows, as plain facts. The layout is made when the message is sent, and "body" stays as the
-- text for the phone's notification and for anywhere a card cannot be shown.
alter table public.outbox add column card jsonb,
  add constraint outbox_card_check check (card is null or (jsonb_typeof(card) = 'object' and channel <> 'in_app'));
