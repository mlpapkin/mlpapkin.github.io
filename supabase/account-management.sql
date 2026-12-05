-- MlpAPK account plans, customer uploads, owner moderation, and audit history.
-- Run after upgrade.sql in the MlpAPK Supabase project.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  phone text,
  account_status text not null default 'active'
    check (account_status in ('active', 'suspended')),
  plan_status text not null default 'free'
    check (plan_status in ('free', 'paid')),
  monthly_upload_limit integer not null default 1
    check (monthly_upload_limit between 0 and 100),
  trial_ends_at timestamptz not null default (now() + interval '30 days'),
  paid_until timestamptz,
  free_app_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.profiles (id, email, display_name, phone, created_at, trial_ends_at)
select
  u.id,
  coalesce(u.email, ''),
  coalesce(u.raw_user_meta_data ->> 'display_name', ''),
  nullif(u.raw_user_meta_data ->> 'phone', ''),
  u.created_at,
  u.created_at + interval '30 days'
from auth.users as u
on conflict (id) do nothing;

create or replace function public.mlpapk_create_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (
    id, email, display_name, phone, created_at, trial_ends_at
  )
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    new.created_at,
    new.created_at + interval '30 days'
  )
  on conflict (id) do update
  set email = excluded.email,
      display_name = case when profiles.display_name = '' then excluded.display_name else profiles.display_name end,
      phone = coalesce(profiles.phone, excluded.phone),
      updated_at = now();
  return new;
end;
$$;

drop trigger if exists mlpapk_profile_on_signup on auth.users;
create trigger mlpapk_profile_on_signup
after insert on auth.users
for each row execute function public.mlpapk_create_profile();

create or replace function public.mlpapk_sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = coalesce(new.email, ''), updated_at = now()
    where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists mlpapk_profile_email_sync on auth.users;
create trigger mlpapk_profile_email_sync
after update of email on auth.users
for each row execute function public.mlpapk_sync_profile_email();

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, phone) on public.profiles to authenticated;

drop policy if exists mlpapk_profile_self_read on public.profiles;
create policy mlpapk_profile_self_read
on public.profiles for select to authenticated
using (id = auth.uid());

drop policy if exists mlpapk_profile_admin_read on public.profiles;
create policy mlpapk_profile_admin_read
on public.profiles for select to authenticated
using (auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid);

drop policy if exists mlpapk_profile_self_edit on public.profiles;
create policy mlpapk_profile_self_edit
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

alter table public.apps
  add column if not exists owner_id uuid references public.profiles(id) on delete set null,
  add column if not exists review_status text not null default 'approved',
  add column if not exists approved_at timestamptz,
  add column if not exists expires_at timestamptz;

alter table public.apps drop constraint if exists mlpapk_apps_review_status_check;
alter table public.apps add constraint mlpapk_apps_review_status_check
  check (review_status in ('pending', 'approved', 'rejected', 'hidden'));

update public.apps
set review_status = 'approved',
    approved_at = coalesce(approved_at, created_at)
where is_published = true
  and (review_status is distinct from 'approved' or approved_at is null);

update public.apps
set review_status = 'hidden'
where is_published = false and review_status = 'approved';

create index if not exists mlpapk_apps_owner_created_idx
  on public.apps (owner_id, created_at desc);
create index if not exists mlpapk_apps_public_expiry_idx
  on public.apps (is_published, review_status, expires_at);

create or replace function public.mlpapk_guard_customer_app_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_used integer;
begin
  if auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
     or auth.role() = 'service_role' then
    if new.owner_id is null then
      new.review_status := 'approved';
      new.is_published := true;
      new.approved_at := coalesce(new.approved_at, now());
      new.expires_at := null;
    end if;
    return new;
  end if;

  if auth.uid() is null then
    raise exception 'Sign in is required to submit an app.';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid()
  for update;

  if not found or v_profile.account_status <> 'active' then
    raise exception 'This account cannot submit apps.';
  end if;

  new.owner_id := auth.uid();
  new.review_status := 'pending';
  new.is_published := false;
  new.approved_at := null;
  new.expires_at := null;

  if v_profile.plan_status = 'free' then
    if v_profile.free_app_used_at is not null then
      raise exception 'The one free app has already been used.';
    end if;
    update public.profiles
    set free_app_used_at = now(), updated_at = now()
    where id = auth.uid();
  else
    if v_profile.paid_until is null or v_profile.paid_until <= now() then
      raise exception 'Your paid plan has expired.';
    end if;
    select count(*) into v_used
    from public.apps
    where owner_id = auth.uid()
      and created_at >= date_trunc('month', now())
      and review_status <> 'rejected';
    if v_used >= v_profile.monthly_upload_limit then
      raise exception 'Monthly upload limit reached.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists mlpapk_customer_app_insert_guard on public.apps;
create trigger mlpapk_customer_app_insert_guard
before insert on public.apps
for each row execute function public.mlpapk_guard_customer_app_insert();

create or replace function public.mlpapk_guard_app_moderation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan text;
  v_paid_until timestamptz;
begin
  if auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
     or auth.role() = 'service_role' then
    if new.review_status = 'approved' then
      if old.review_status is distinct from 'approved' then
        new.approved_at := now();
        if new.owner_id is not null and (new.expires_at is null or new.expires_at <= now()) then
          select plan_status, paid_until into v_plan, v_paid_until
          from public.profiles where id = new.owner_id;
          if v_plan = 'paid' and v_paid_until > now() then
            new.expires_at := v_paid_until;
          else
            new.expires_at := now() + interval '30 days';
          end if;
        end if;
      end if;
      new.is_published := new.expires_at is null or new.expires_at > now();
    else
      new.is_published := false;
    end if;
    return new;
  end if;

  raise exception 'Only the site administrator can edit or moderate apps.';
end;
$$;

drop trigger if exists mlpapk_app_moderation_guard on public.apps;
create trigger mlpapk_app_moderation_guard
before update on public.apps
for each row execute function public.mlpapk_guard_app_moderation();

create table if not exists public.admin_audit_log (
  id bigint generated by default as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  subject_user_id uuid references auth.users(id) on delete set null,
  app_id uuid references public.apps(id) on delete set null,
  event text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists mlpapk_audit_created_idx
  on public.admin_audit_log (created_at desc);

alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon, authenticated;
grant select on public.admin_audit_log to authenticated;

drop policy if exists mlpapk_audit_admin_read on public.admin_audit_log;
create policy mlpapk_audit_admin_read
on public.admin_audit_log for select to authenticated
using (auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid);

create or replace function public.mlpapk_log_app_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.apps%rowtype;
  v_event text;
  v_before jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' then
    v_app := old;
    v_event := 'app.deleted';
  elsif tg_op = 'INSERT' then
    v_app := new;
    v_event := 'app.submitted';
  else
    v_app := new;
    if old.review_status is distinct from new.review_status then
      v_event := 'app.status_changed';
    else
      v_event := 'app.edited';
    end if;
    v_before := jsonb_build_object(
      'name', old.name,
      'description', old.description,
      'version', old.version,
      'category', old.category,
      'review_status', old.review_status,
      'expires_at', old.expires_at
    );
  end if;
  insert into public.admin_audit_log (actor_id, subject_user_id, app_id, event, details)
  values (
    auth.uid(),
    v_app.owner_id,
    v_app.id,
    v_event,
    jsonb_build_object(
      'name', v_app.name,
      'description', v_app.description,
      'version', v_app.version,
      'category', v_app.category,
      'status', v_app.review_status,
      'expires_at', v_app.expires_at,
      'before', v_before,
      'created_at', v_app.created_at
    )
  );
  return null;
end;
$$;

drop trigger if exists mlpapk_apps_audit on public.apps;
create trigger mlpapk_apps_audit
after insert or update or delete on public.apps
for each row execute function public.mlpapk_log_app_change();

-- Replace app policies as a set so an older permissive rule cannot bypass review/expiry.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'apps'
  loop
    execute format('drop policy %I on public.apps', p.policyname);
  end loop;
end;
$$;

alter table public.apps enable row level security;
revoke all on public.apps from anon, authenticated;
grant select on public.apps to anon, authenticated;
grant insert, update, delete on public.apps to authenticated;

create policy mlpapk_apps_public_read
on public.apps for select to anon, authenticated
using (
  is_published = true
  and review_status = 'approved'
  and (expires_at is null or expires_at > now())
);

create policy mlpapk_apps_customer_read
on public.apps for select to authenticated
using (owner_id = auth.uid());

create policy mlpapk_apps_admin_all
on public.apps for all to authenticated
using (auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid)
with check (auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid);

create policy mlpapk_apps_customer_insert
on public.apps for insert to authenticated
with check (
  owner_id = auth.uid()
  and review_status = 'pending'
  and is_published = false
);

-- Keep reviews attached only to approved, currently available apps.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'reviews'
  loop
    execute format('drop policy %I on public.reviews', p.policyname);
  end loop;
end;
$$;

alter table public.reviews enable row level security;
revoke all on public.reviews from anon, authenticated;
grant select on public.reviews to anon, authenticated;
grant insert, update, delete on public.reviews to authenticated;
grant usage, select on sequence public.reviews_id_seq to authenticated;

create policy mlpapk_reviews_public_read
on public.reviews for select to anon, authenticated
using (
  exists (
    select 1 from public.apps a
    where a.id = reviews.app_id
      and a.is_published = true
      and a.review_status = 'approved'
      and (a.expires_at is null or a.expires_at > now())
  )
);

create policy mlpapk_reviews_admin_read
on public.reviews for select to authenticated
using (auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid);

create policy mlpapk_reviews_self_write
on public.reviews for all to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.apps a
    where a.id = reviews.app_id
      and a.is_published = true
      and a.review_status = 'approved'
      and (a.expires_at is null or a.expires_at > now())
  )
);

create policy mlpapk_reviews_admin_delete
on public.reviews for delete to authenticated
using (auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid);

create or replace function public.mlpapk_log_review_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.admin_audit_log (actor_id, subject_user_id, app_id, event, details)
  values (
    auth.uid(), old.user_id, old.app_id, 'review.deleted',
    jsonb_build_object('rating', old.rating, 'comment', old.comment, 'author_name', old.author_name)
  );
  return old;
end;
$$;

drop trigger if exists mlpapk_review_delete_audit on public.reviews;
create trigger mlpapk_review_delete_audit
after delete on public.reviews
for each row execute function public.mlpapk_log_review_delete();

-- Customer files are stored under their auth UUID; only the owner can upload there.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['application/vnd.android.package-archive', 'application/octet-stream']
where id = 'apks';

update storage.buckets
set file_size_limit = 2097152,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
where id = 'app-logos';

drop policy if exists mlpapk_customer_apk_upload on storage.objects;
create policy mlpapk_customer_apk_upload
on storage.objects for insert to authenticated
with check (
  bucket_id = 'apks'
  and split_part(name, '/', 1) = auth.uid()::text
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.account_status = 'active'
  )
);

drop policy if exists mlpapk_customer_logo_upload on storage.objects;
create policy mlpapk_customer_logo_upload
on storage.objects for insert to authenticated
with check (
  bucket_id = 'app-logos'
  and split_part(name, '/', 1) = auth.uid()::text
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.account_status = 'active'
  )
);

-- Preserve the owner's existing admin upload/edit/delete workflow for APK files.
drop policy if exists mlpapk_apk_admin_upload on storage.objects;
create policy mlpapk_apk_admin_upload
on storage.objects for insert to authenticated
with check (
  bucket_id = 'apks'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
);

drop policy if exists mlpapk_apk_admin_update on storage.objects;
create policy mlpapk_apk_admin_update
on storage.objects for update to authenticated
using (
  bucket_id = 'apks'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
)
with check (
  bucket_id = 'apks'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
);

drop policy if exists mlpapk_apk_admin_delete on storage.objects;
create policy mlpapk_apk_admin_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'apks'
  and auth.uid() = '52b996a8-c9e8-4c6d-a5ac-a224d87665ad'::uuid
);
