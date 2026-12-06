-- Publicly readable homepage copy, writable only by the owner-checked Edge Function.
create table if not exists public.site_settings (
  id smallint primary key check (id = 1),
  ticker_enabled boolean not null default false,
  ticker_direction text not null default 'left' check (ticker_direction in ('left', 'right')),
  ticker_text text not null default '',
  footer_title text not null default 'MlpAPK',
  footer_about text not null default 'Android অ্যাপের বিস্তারিত, রেটিং ও APK ডাউনলোড—এক জায়গায়।',
  contact_email text not null default '',
  developer_name text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.site_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.site_settings enable row level security;
drop policy if exists "Public can read homepage settings" on public.site_settings;
create policy "Public can read homepage settings"
  on public.site_settings for select to anon, authenticated using (true);

revoke all on public.site_settings from anon, authenticated;
grant select (id, ticker_enabled, ticker_direction, ticker_text, footer_title, footer_about, contact_email, developer_name)
  on public.site_settings to anon, authenticated;
grant all on public.site_settings to service_role;

-- Additive, rerunnable migration for the expanded homepage controls.
alter table public.site_settings
  add column if not exists ticker_background_color text not null default '#1b3268',
  add column if not exists ticker_text_color text not null default '#f5f7ff',
  add column if not exists ticker_accent_color text not null default '#83e3c5',
  add column if not exists promo_enabled boolean not null default false,
  add column if not exists promo_title text not null default '',
  add column if not exists promo_body text not null default '',
  add column if not exists promo_image_path text not null default '',
  add column if not exists promo_link_label text not null default '',
  add column if not exists promo_link_url text not null default '',
  add column if not exists footer_image_path text not null default '';

alter table public.site_settings drop constraint if exists site_settings_ticker_text_length_check;
alter table public.site_settings add constraint site_settings_ticker_text_length_check
  check (char_length(ticker_text) <= 12000);
alter table public.site_settings drop constraint if exists site_settings_ticker_colors_check;
alter table public.site_settings add constraint site_settings_ticker_colors_check
  check (ticker_background_color ~ '^#[0-9A-Fa-f]{6}$' and ticker_text_color ~ '^#[0-9A-Fa-f]{6}$' and ticker_accent_color ~ '^#[0-9A-Fa-f]{6}$');

grant select (
  id, ticker_enabled, ticker_direction, ticker_text,
  ticker_background_color, ticker_text_color, ticker_accent_color,
  promo_enabled, promo_title, promo_body, promo_image_path, promo_link_label, promo_link_url,
  footer_title, footer_about, contact_email, developer_name, footer_image_path
)
  on public.site_settings to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-assets', 'site-assets', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "mlpapk_site_assets_public_read" on storage.objects;
create policy "mlpapk_site_assets_public_read"
on storage.objects for select to public
using (bucket_id = 'site-assets');

drop policy if exists "mlpapk_site_assets_admin_upload" on storage.objects;
create policy "mlpapk_site_assets_admin_upload"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'site-assets'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
);

drop policy if exists "mlpapk_site_assets_admin_update" on storage.objects;
create policy "mlpapk_site_assets_admin_update"
on storage.objects for update to authenticated
using (
  bucket_id = 'site-assets'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
)
with check (
  bucket_id = 'site-assets'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
);

drop policy if exists "mlpapk_site_assets_admin_delete" on storage.objects;
create policy "mlpapk_site_assets_admin_delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'site-assets'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
);



-- The owner-checked Edge Function uses the server-only service role for account moderation.
grant select, insert, update, delete on public.profiles, public.apps, public.reviews, public.admin_audit_log to service_role;
grant usage, select on sequence public.reviews_id_seq, public.admin_audit_log_id_seq to service_role;
