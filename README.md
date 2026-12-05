# MlpAPK

Public site: https://mlpapkin.github.io/

The public home page contains the app carousel, app catalog, downloads, ratings, and reviews. Customer sign-in and registration are at /account.html. The owner-only app and review workspace is at /admin.html.

## One-time Supabase setup

Before using logo uploads and customer ratings, run supabase/upgrade.sql once in the SQL Editor for the existing Supabase project. It adds the optional logo_path column, creates the public app-logos bucket, and creates a reviews table with row-level rules:

- Anyone can read reviews for published apps.
- A signed-in customer can create, change, or remove only their own review.
- Only the configured admin account can moderate any review.
- Only the configured admin account can upload, replace, or remove app logos.

Customer accounts use Supabase Auth with email and password. If email confirmation is enabled for the project, customers must confirm their address before signing in.

## Admin

Open https://mlpapkin.github.io/admin.html and use the existing administrator account. Only that account can publish or remove APKs and logos. APKs must be under 50 MB; logos can be PNG, JPG, or WebP up to 2 MB.

## Hosting

GitHub Pages publishes this repository's main branch from its root. The repository is public, so the website source is visible. APK files remain in the public Supabase apks bucket.
