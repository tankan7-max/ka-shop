-- Push notification to your phone when a customer sends an order (via ntfy.sh).
-- One-time set-up, run in the Supabase SQL Editor. The private topic name is generated here and kept in the
-- database vault (never in this repository). Read it with:  select decrypted_secret from vault.decrypted_secrets where name = 'ntfy_topic';
-- In the ntfy app, subscribe to that topic. Anyone who knows the topic name can read the notifications, so keep it private.
create extension if not exists pg_net with schema extensions;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'ntfy_topic') then
    perform vault.create_secret('ka-shop-' || encode(extensions.gen_random_bytes(12), 'hex'), 'ntfy_topic', 'ntfy.sh topic for new-order notifications');
  end if;
end $$;

create or replace function public.notify_order_sent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_topic text; v_items text; v_n int; v_title text; v_body text;
begin
  if not ((new.status = 'sent' and old.status is distinct from 'sent') or (new.status = 'sent' and new.paid_claimed and not old.paid_claimed)) then return new; end if;
  begin
    select decrypted_secret into v_topic from vault.decrypted_secrets where name = 'ntfy_topic';
    if v_topic is null then return new; end if;
    select coalesce(sum(qty), 0), coalesce(string_agg(qty || ' x ' || name, ', ' order by name), '') into v_n, v_items from public.order_items where order_id = new.id;
    v_title := case when old.status is distinct from 'sent' then 'New order ' else 'Payment ticked: ' end || new.ref;
    v_body := 'S$' || to_char(new.total, 'FM999990.00') || ', ' || v_n || ' item' || case when v_n = 1 then '' else 's' end || case when new.paid_claimed then ', customer says PAID' else ', not paid yet' end || E'\n' || left(v_items, 500);
    perform net.http_post(url := 'https://ntfy.sh/', body := jsonb_build_object('topic', v_topic, 'title', v_title, 'message', v_body, 'tags', jsonb_build_array('shopping_cart'), 'priority', 4));
  exception when others then
    null;   -- a notification problem must never block the customer's order
  end;
  return new;
end $$;

revoke all on function public.notify_order_sent() from public, anon, authenticated;

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify after update on public.orders for each row execute function public.notify_order_sent();

-- ---------------------------------------------------------------------------------------------------------------
-- Thrift orders (thrift.html). They only ever go out as a WhatsApp message, so the page tells the database when
-- a customer sends one. The function checks the items against thrift_items (names and prices come from the
-- database, not the page), sends no personal details, ignores repeats of the same bag within 10 minutes and
-- allows at most 20 notices an hour so nobody can flood your phone.
create table if not exists public.thrift_notice_log (id bigserial primary key, at timestamptz not null default now(), bag text not null);
alter table public.thrift_notice_log enable row level security;
revoke all on public.thrift_notice_log from anon, authenticated;

drop function if exists public.thrift_order_notice(jsonb);
create or replace function public.thrift_order_notice(p_items jsonb, p_paid boolean default false, p_ref text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_topic text; v_ids text[]; v_bag text; v_n int; v_total numeric; v_names text; v_ref text; v_paid boolean := coalesce(p_paid, false);
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30
     or exists (select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 80) then return false; end if;
  v_ref := case when p_ref ~ '^PLC-[0-9]{6}-[0-9]{5}$' then p_ref else null end;
  select array_agg(distinct x #>> '{}') into v_ids from jsonb_array_elements(p_items) x;
  select count(*), coalesce(sum(price_sgd), 0), coalesce(string_agg(name, ', ' order by name), '') into v_n, v_total, v_names
    from public.thrift_items where id = any(v_ids) and active and status = 'available';
  if v_n = 0 then return false; end if;
  v_bag := md5(array_to_string((select array_agg(id order by id) from public.thrift_items where id = any(v_ids) and active and status = 'available'), ',') || '|' || v_paid::text);
  if exists (select 1 from public.thrift_notice_log where bag = v_bag and at > now() - interval '10 minutes') then return true; end if;
  if (select count(*) from public.thrift_notice_log where at > now() - interval '1 hour') >= 20 then return false; end if;
  delete from public.thrift_notice_log where at < now() - interval '2 days';
  insert into public.thrift_notice_log (bag) values (v_bag);
  begin
    select decrypted_secret into v_topic from vault.decrypted_secrets where name = 'ntfy_topic';
    if v_topic is null then return false; end if;
    perform net.http_post(url := 'https://ntfy.sh/', body := jsonb_build_object('topic', v_topic,
      'title', 'New thrift order' || coalesce(' ' || v_ref, ''),
      'message', 'S$' || to_char(v_total, 'FM999990.00') || ', ' || v_n || ' item' || case when v_n = 1 then '' else 's' end || case when v_paid then ', customer says PAID' else ', not paid yet' end || E'\n' || left(v_names, 500),
      'tags', jsonb_build_array('shopping_bags'), 'priority', 4));
  exception when others then return false; end;
  return true;
end $$;
revoke all on function public.thrift_order_notice(jsonb, boolean, text) from public;
grant execute on function public.thrift_order_notice(jsonb, boolean, text) to anon, authenticated;
