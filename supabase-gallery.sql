-- "Picture of the week" wall and the cashier model (gallery-admin.html, virtual-snack-shop.html).
-- One-time set-up in the Supabase SQL Editor; safe to run again. Needs the owner login (table "admins") from the other owner pages.
--
--   potw_pictures   the picture library: pictures you upload, and pictures customers send at checkout (waiting for your OK).
--                   One of them can be "featured": that one hangs on the shop wall.
--   cashier_models  .glb files for the cashier. One can be active; none active = the built-in cashier.
--   wall_config()   what the public shop may read: the featured picture and the active cashier model, nothing else.
--   potw_submit()   called by the checkout after a customer uploaded a picture. It only adds a PENDING row; nothing reaches the wall until you approve.
--   Storage: customers upload into the private bucket "potw-submissions" (3 MB, JPEG/PNG/WebP, write-only for the public).
--            Approved and owner pictures and cashier models live in the public bucket "product-files" under potw/ and cashier/.

create table if not exists public.potw_pictures (
  id          uuid primary key default gen_random_uuid(),
  title       text not null default '' check (char_length(title) <= 120),
  caption     text not null default '' check (char_length(caption) <= 400),
  credit      text not null default '' check (char_length(credit) <= 80),
  bucket      text not null default 'product-files' check (bucket in ('product-files', 'potw-submissions')),
  path        text not null check (char_length(path) <= 200),
  source      text not null default 'owner' check (source in ('owner', 'customer')),
  status      text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  order_ref   text check (order_ref is null or order_ref ~ '^VSS-[0-9]{6}-[0-9]{5}$'),
  ip          text,
  featured    boolean not null default false,
  featured_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists potw_one_featured on public.potw_pictures (featured) where featured;
create index if not exists potw_status_idx on public.potw_pictures (status, created_at desc);

create table if not exists public.cashier_models (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default 'Cashier' check (char_length(name) between 1 and 80),
  path       text not null check (char_length(path) <= 200),
  rotate_y   numeric not null default 0 check (rotate_y between -360 and 360),   -- degrees, to turn a model that faces the wrong way
  height_m   numeric not null default 1.6 check (height_m between 0.5 and 3),
  active     boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists cashier_one_active on public.cashier_models (active) where active;

alter table public.potw_pictures enable row level security;
alter table public.cashier_models enable row level security;
revoke all on public.potw_pictures, public.cashier_models from anon;
grant select, insert, update, delete on public.potw_pictures, public.cashier_models to authenticated;
drop policy if exists "owner manages pictures" on public.potw_pictures;
create policy "owner manages pictures" on public.potw_pictures for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
drop policy if exists "owner manages cashier models" on public.cashier_models;
create policy "owner manages cashier models" on public.cashier_models for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- What the public shop sees.
create or replace function public.wall_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'potw', (select jsonb_build_object('id', p.id, 'title', p.title, 'caption', p.caption, 'credit', p.credit, 'path', p.path)
             from public.potw_pictures p where p.featured and p.status = 'approved' and p.bucket = 'product-files' limit 1),
    'cashier', (select jsonb_build_object('id', c.id, 'name', c.name, 'path', c.path, 'rotate_y', c.rotate_y, 'height_m', c.height_m)
                from public.cashier_models c where c.active limit 1));
$$;
revoke all on function public.wall_config() from public;
grant execute on function public.wall_config() to anon, authenticated;

-- Owner only: make one picture the featured one (null = nothing featured), or one model the active cashier (null = the built-in cashier).
create or replace function public.potw_feature(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_admin()) then raise exception 'Only the shop owner can do this'; end if;
  update public.potw_pictures set featured = false where featured;
  if p_id is not null then
    update public.potw_pictures set featured = true, featured_at = now() where id = p_id and status = 'approved' and bucket = 'product-files';
    return found;
  end if;
  return true;
end $$;
create or replace function public.cashier_activate(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_admin()) then raise exception 'Only the shop owner can do this'; end if;
  update public.cashier_models set active = false where active;
  if p_id is not null then update public.cashier_models set active = true where id = p_id; return found; end if;
  return true;
end $$;
revoke all on function public.potw_feature(uuid), public.cashier_activate(uuid) from public;
grant execute on function public.potw_feature(uuid), public.cashier_activate(uuid) to authenticated;

-- Storage: the write-only inbox for customer pictures.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('potw-submissions', 'potw-submissions', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "customers add a picture" on storage.objects;
create policy "customers add a picture" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'potw-submissions' and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$');
drop policy if exists "owner reads submitted pictures" on storage.objects;
create policy "owner reads submitted pictures" on storage.objects for select to authenticated
  using (bucket_id = 'potw-submissions' and (select private.is_admin()));
drop policy if exists "owner removes submitted pictures" on storage.objects;
create policy "owner removes submitted pictures" on storage.objects for delete to authenticated
  using (bucket_id = 'potw-submissions' and (select private.is_admin()));

-- Called by the checkout after the upload. Adds a pending row only; at most 5 an hour per visitor address and 40 an hour in all.
create or replace function public.potw_submit(p_path text, p_caption text, p_credit text, p_ref text, p_consent boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_ip text := trim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1));
  v_topic text;
begin
  if not coalesce(p_consent, false) then return jsonb_build_object('ok', false, 'reason', 'consent'); end if;
  if p_path is null or p_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$' then return jsonb_build_object('ok', false, 'reason', 'bad_request'); end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'potw-submissions' and o.name = p_path and o.created_at > now() - interval '15 minutes') then return jsonb_build_object('ok', false, 'reason', 'no_file'); end if;
  if exists (select 1 from public.potw_pictures where path = p_path) then return jsonb_build_object('ok', true); end if;
  if v_ip <> '' and (select count(*) from public.potw_pictures where source = 'customer' and ip = v_ip and created_at > now() - interval '1 hour') >= 5 then return jsonb_build_object('ok', false, 'reason', 'busy'); end if;
  if (select count(*) from public.potw_pictures where source = 'customer' and created_at > now() - interval '1 hour') >= 40 then return jsonb_build_object('ok', false, 'reason', 'busy'); end if;
  insert into public.potw_pictures (bucket, path, source, status, caption, credit, order_ref, ip)
  values ('potw-submissions', p_path, 'customer', 'pending', left(coalesce(trim(p_caption), ''), 200), left(coalesce(trim(p_credit), ''), 60),
          case when p_ref ~ '^VSS-[0-9]{6}-[0-9]{5}$' then p_ref end, nullif(v_ip, ''));
  -- Tell the owner (same private ntfy topic as the order notifications, see supabase-order-notify.sql). Never blocks the upload.
  begin
    select decrypted_secret into v_topic from vault.decrypted_secrets where name = 'ntfy_topic';
    if v_topic is not null then
      perform net.http_post(url := 'https://ntfy.sh/', body := jsonb_build_object('topic', v_topic, 'title', 'Picture waiting for your OK',
        'message', 'A customer sent a picture' || case when p_ref ~ '^VSS-[0-9]{6}-[0-9]{5}$' then ' with order ' || p_ref else '' end || '. Open gallery-admin.html to look at it.',
        'tags', jsonb_build_array('frame_with_picture'), 'priority', 3));
    end if;
  exception when others then null; end;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.potw_submit(text, text, text, text, boolean) from public;
grant execute on function public.potw_submit(text, text, text, text, boolean) to anon, authenticated;
