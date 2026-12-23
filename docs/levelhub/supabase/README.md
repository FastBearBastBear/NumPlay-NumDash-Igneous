# Supabase setup for NumDash Level Hub

This is the backend foundation for moving the Level Hub beyond browser-local storage. It is a setup guide and schema, not a live connected service yet.

## 1. Create a Supabase project

1. Create a project in the Supabase dashboard.
2. Open **SQL Editor**.
3. Run the complete `schema.sql` file in this folder.
4. In **Authentication → URL Configuration**, set the site URL to the eventual Level Hub URL and add the local development URL to the redirect allow list if needed.

Do not put a database password, service-role key, or secret key in the repository or browser code.

## 2. Create the first administrator

1. Register your own account through Supabase Auth after the website's sign-in flow is connected.
2. Copy that account's user UUID from **Authentication → Users**.
3. In the SQL Editor, run the following with your real UUID substituted:

```sql
insert into public.app_admins (user_id)
values ('YOUR-AUTH-USER-UUID');
```

The admin roster has no client read/write policy. Only someone with project SQL/dashboard access should add or remove administrators. Do not create an editable `is_admin` profile field.

## 3. Keys and browser configuration

The future static site will need only:
- Supabase project URL
- Supabase publishable key (or legacy anon key)

A publishable/anon key is designed to be present in a browser, but it is safe only when Row Level Security is enabled and policies are correct. The schema enables RLS on the application tables. Never expose a secret key or service-role key to the browser, commit it, or paste it into a public issue.

The Level Hub page now includes an initial browser integration for email/password sign-up and sign-in, pending level submission, published-level browsing/download, and the admin moderation/rating functions. To configure it, copy `docs/levelhub/config.example.js` to `docs/levelhub/config.js`, then replace the placeholder URL and publishable key. The page loads `cloud.js` and the Supabase JavaScript client. Do not commit a real `config.js` if it contains anything other than the public publishable key; never put a secret/service-role key there. No account, upload, or public listing works until the SQL has been applied and the page is configured.

## 4. Data and moderation model

- Every account gets a profile row when its Auth user is created.
- A submission is stored in the private `levels` Storage bucket under `<user-uuid>/<level-uuid>.ndl`.
- The matching `levels` row begins in `pending` status.
- Owners can see their own submissions and edit their own pending/rejected metadata. They cannot edit a published submission.
- Everyone can read published level metadata. Pending/rejected submissions are hidden from other users.
- The browser may set a requested rating from 0–10. Zero means no requested stars.
- Official stars are separate and nullable. Only the `admin_set_level_rating` database function can set or clear them; it records the admin and timestamp. The owner cannot write these fields.
- Only the `admin_review_level` function can publish or reject a submission.
- Imported `.ndhub` packages and `.ndl` file contents are not trusted as evidence of an official rating.

## 5. Important implementation work still required

Before connecting the site, the client and a trusted server-side endpoint still need to be implemented:

1. Add sign-up, sign-in, sign-out, and session handling using Supabase Auth.
2. Validate NDL1–NDL4 file structure and size before upload. The browser's current validation is useful for feedback but is not a security boundary; repeat validation in a trusted server-side upload/moderation path before publishing.
3. Upload to the private bucket using the user's UUID folder and create the pending database row. Use a generated UUID filename; do not accept arbitrary storage paths.
4. Build published-level browsing and owner submission views.
5. The initial administrator-only moderation interface is present in `cloud.js` and calls the protected database functions; it still needs live-project testing and UI refinement.
6. Generate short-lived signed download URLs for published files from a trusted server-side path. The bucket is intentionally private; a public metadata row does not make its file publicly downloadable.
7. Add abuse controls such as upload rate limits, reporting, file-size limits, and moderation/audit procedures. The client currently performs the NDL validation before submission, but server-side binary validation remains required before public launch.

Do not bypass these steps by making the bucket public or allowing clients to update rating/status columns.

## 6. Current status

The SQL schema and first browser integration are committed, but the schema has not been run against a live Supabase project. Database policies, Auth triggers, Storage policies, and RPC functions therefore still need to be applied and tested in a real project. The local browser library remains available alongside the new cloud sections. Do not treat this as production-ready until live security testing and server-side NDL validation are complete.
