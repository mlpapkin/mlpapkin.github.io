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

