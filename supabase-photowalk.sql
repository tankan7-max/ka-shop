-- Profile Photo Walk: sign-ups and feedback, for photowalk.html and photowalk-feedback.html.
-- Run this ONCE in the Supabase dashboard: SQL Editor -> New query -> paste -> Run. It is safe to run again.
--
-- Who can see what:
--   * The public pages never read or write the tables directly. They call three functions:
--       photowalk_status(event)  -> event details + spots left (no names)
--       photowalk_signup(...)    -> adds a sign-up if there is room
--       photowalk_feedback(...)  -> adds one feedback answer
--   * Only the shop owner (a row in "admins", the same login as products.html) can read sign-ups and feedback
--     and change a sign-up's status (confirm after checking PayNow, mark refunded). Until there is an owner page,
--     use Supabase -> Table Editor -> photowalk_signups.

create table if not exists public.photowalk_events (
  id          text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title       text not null,
  starts_at   timestamptz not null,
  meet_point  text not null default '',
  capacity    integer not null default 8 check (capacity between 1 and 100),
  fee_sgd     numeric(6,2) not null default 5 check (fee_sgd >= 0),
  refund_sgd  numeric(6,2) not null default 4 check (refund_sgd >= 0),
  open        boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.photowalk_signups (
  id          uuid primary key default gen_random_uuid(),
  event_id    text not null references public.photowalk_events(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  telegram    text not null check (telegram ~ '^[A-Za-z0-9_]{5,32}$'),   -- stored without the @
  age         integer not null check (age between 18 and 99),
  gender      text not null check (gender in ('Male', 'Female', 'Non-binary', 'Prefer not to say')),
  paynow_ref  text not null check (char_length(paynow_ref) between 3 and 60),
  consent     boolean not null check (consent),
  status      text not null default 'pending' check (status in ('pending', 'confirmed', 'refunded', 'cancelled')),
  notes       text not null default '' check (char_length(notes) <= 500),
  created_at  timestamptz not null default now(),
  unique (event_id, telegram)
);

create table if not exists public.photowalk_feedback (
  id          uuid primary key default gen_random_uuid(),
  event_id    text not null references public.photowalk_events(id) on delete cascade,
  got_photo   text not null check (got_photo in ('Yes', 'Maybe', 'No')),
  improve     text not null default '' check (char_length(improve) <= 2000),
  come_again  text not null check (come_again in ('Yes', 'Maybe', 'No')),
  telegram    text not null default '' check (char_length(telegram) <= 33),
  created_at  timestamptz not null default now()
);

alter table public.photowalk_events  enable row level security;
alter table public.photowalk_signups enable row level security;
alter table public.photowalk_feedback enable row level security;

drop policy if exists "owner manages photowalk events" on public.photowalk_events;
create policy "owner manages photowalk events" on public.photowalk_events for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));
drop policy if exists "owner manages photowalk signups" on public.photowalk_signups;
create policy "owner manages photowalk signups" on public.photowalk_signups for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));
drop policy if exists "owner manages photowalk feedback" on public.photowalk_feedback;
create policy "owner manages photowalk feedback" on public.photowalk_feedback for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));

revoke all on public.photowalk_events, public.photowalk_signups, public.photowalk_feedback from anon;
grant select, insert, update, delete on public.photowalk_events, public.photowalk_signups, public.photowalk_feedback to authenticated;

-- Public: event details and spots left. Cancelled sign-ups free their spot.
create or replace function public.photowalk_status(p_event text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when e.id is null then null else jsonb_build_object(
    'id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'meet_point', e.meet_point,
    'capacity', e.capacity, 'fee', e.fee_sgd, 'refund', e.refund_sgd, 'open', e.open,
    'spots_left', greatest(e.capacity - (select count(*) from public.photowalk_signups s
                                          where s.event_id = e.id and s.status <> 'cancelled'), 0)
  ) end
  from (select 1) one left join public.photowalk_events e on e.id = p_event;
$$;

-- Public: sign up. Locks the event row so two people can't take the last spot at once.
create or replace function public.photowalk_signup(
  p_event text, p_name text, p_telegram text, p_age integer, p_gender text, p_paynow_ref text, p_consent boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare e public.photowalk_events; taken integer; tg text := regexp_replace(trim(coalesce(p_telegram, '')), '^@', '');
begin
  select * into e from public.photowalk_events where id = p_event for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_event'); end if;
  if not e.open or e.starts_at < now() then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if coalesce(p_consent, false) is not true then return jsonb_build_object('ok', false, 'error', 'consent'); end if;
  if exists (select 1 from public.photowalk_signups where event_id = e.id and lower(telegram) = lower(tg) and status <> 'cancelled') then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
  end if;
  select count(*) into taken from public.photowalk_signups where event_id = e.id and status <> 'cancelled';
  if taken >= e.capacity then return jsonb_build_object('ok', false, 'error', 'full'); end if;
  delete from public.photowalk_signups where event_id = e.id and lower(telegram) = lower(tg) and status = 'cancelled';
  insert into public.photowalk_signups (event_id, name, telegram, age, gender, paynow_ref, consent)
  values (e.id, trim(p_name), tg, p_age, p_gender, trim(p_paynow_ref), true);
  return jsonb_build_object('ok', true, 'spots_left', e.capacity - taken - 1);
exception when check_violation or not_null_violation then
  return jsonb_build_object('ok', false, 'error', 'invalid');
end;
$$;

-- Public: one feedback answer.
create or replace function public.photowalk_feedback(
  p_event text, p_got_photo text, p_improve text, p_come_again text, p_telegram text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.photowalk_events where id = p_event) then
    return jsonb_build_object('ok', false, 'error', 'no_event');
  end if;
  insert into public.photowalk_feedback (event_id, got_photo, improve, come_again, telegram)
  values (p_event, p_got_photo, trim(coalesce(p_improve, '')), p_come_again,
          regexp_replace(trim(coalesce(p_telegram, '')), '^@', ''));
  return jsonb_build_object('ok', true);
exception when check_violation or not_null_violation then
  return jsonb_build_object('ok', false, 'error', 'invalid');
end;
$$;

revoke all on function public.photowalk_status(text) from public;
revoke all on function public.photowalk_signup(text, text, text, integer, text, text, boolean) from public;
revoke all on function public.photowalk_feedback(text, text, text, text, text) from public;
grant execute on function public.photowalk_status(text) to anon, authenticated;
grant execute on function public.photowalk_signup(text, text, text, integer, text, text, boolean) to anon, authenticated;
grant execute on function public.photowalk_feedback(text, text, text, text, text) to anon, authenticated;

-- The first walk. Add rows in Table Editor -> photowalk_events for later walks; link them as photowalk.html?event=<id>.
insert into public.photowalk_events (id, title, starts_at, meet_point, capacity, fee_sgd, refund_sgd)
values ('tiong-bahru-2026-12-20', 'Profile Photo Walk — Tiong Bahru', '2026-12-20 17:00:00+08',
        'Tiong Bahru MRT (EW17), Exit A', 8, 5, 4)
on conflict (id) do nothing;
