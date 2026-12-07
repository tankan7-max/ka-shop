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
