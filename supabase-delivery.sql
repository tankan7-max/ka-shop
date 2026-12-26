-- Packing and delivery (delivery.html). One-time set-up, run in the Supabase SQL Editor (already applied to the live database).
-- One row per order that you have started to handle: how far it is, and where it goes. Orders themselves stay in public.orders;
-- the two are matched by the order reference. Orders added by hand (thrift, or taken in a chat) exist only here.
-- Only the shop owner can read or change this table: it holds customers' names and addresses.
create table if not exists public.deliveries (
  id bigint generated always as identity primary key,
  ref text not null unique check (char_length(ref) between 3 and 40),
  stage text not null default 'pack' check (stage in ('pay', 'pack', 'ready', 'out', 'done')),
  by_hand boolean not null default false,
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),   -- only for orders added by hand
  total numeric(10,2),
  picked text[] not null default '{}',
  name text not null default '' check (char_length(name) <= 200),
  address text not null default '' check (char_length(address) <= 1000),
  note text not null default '' check (char_length(note) <= 2000),
  deliver_on date,
  created_at timestamptz not null default now(),
  stage_at timestamptz not null default now()
);
alter table public.deliveries enable row level security;
revoke all on public.deliveries from anon, authenticated;
grant select, insert, update, delete on public.deliveries to authenticated;
drop policy if exists "owner manages deliveries" on public.deliveries;
create policy "owner manages deliveries" on public.deliveries for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
