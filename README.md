# INTRAHELP DINE — Restaurant Operating System (Spice Garden)

Developed and powered by **INTRAHELP**. A single-restaurant digital dining, Kitchen Display System (KDS), Counter POS, and operations suite built for **Spice Garden** (Pune, Maharashtra, India · Currency: INR) with centralized **Supabase PostgreSQL + Supabase Realtime + Supabase Auth + Supabase Edge Functions + Supabase Storage** synchronization across all devices.

## Strictly 3 Staff Roles & Connected Interfaces

| Interface | Route | Access & Role |
| :--- | :--- | :--- |
| Product Showcase & Pricing | `/` | Public |
| Guest Digital Menu & Table Bill | `/r/spice-garden` or `/r/spice-garden?table=T01` | Public (QR scan, no login required) |
| Live Customer Order Tracker | `/track` and `/track/:orderId` | Public (Order-ID scoped) |
| Kitchen Display System (KDS) | `/kitchen` | **KITCHEN** — Server-verified 6-Digit PIN |
| Counter POS & Table Billing | `/counter` | **COUNTER** — Server-verified 6-Digit PIN |
| Owner Management Console | `/admin` | **OWNER** — Supabase Auth (Email + Password) |

> **Note:** Manager login and Waiter (`/staff`) terminal routes have been completely removed. Zero passwords or PINs are hardcoded anywhere in the application or SQL files.

## Pay-at-Counter Dining & Order Status Workflow

1. **Customer Checkout (`Pay at Counter` + `Order through WhatsApp`)**:
   - Guests scan the table QR code, browse the menu, add dishes, and place their order directly to the kitchen without any online payment gateway or simulated payment.
   - Guests may optionally send their order summary via **Order through WhatsApp** (WhatsApp handoff never marks an order as paid).
2. **Exact Order Status Workflow**:
   - `NEW` → `ACCEPTED` → `PREPARING` → `READY` → `SERVED` (with `REJECTED` in Kitchen or `CANCELLED` with reason by Counter/Owner).
   - **Kitchen (`/kitchen`)** transitions orders from `NEW` → `ACCEPTED` → `PREPARING` → `READY` (or `REJECTED`). Kitchen does not mark orders `SERVED`.
   - **Counter (`/counter`)** and **Owner (`/admin`)** mark `READY` orders as `SERVED`.
3. **Table-Wise Billing & Counter Payment Collection**:
   - All active orders in a table session consolidate into one table bill showing Table Number, Session ID, itemized dishes, subtotal, GST, optional service charge, grand total, paid amount, and balance due (`UNPAID`, `PARTIALLY_PAID`, `PAID`).
   - Counter records **Cash**, **UPI**, or **Card** payments (including split/partial payments) with a mandatory manual receipt confirmation checkbox before closing the table session.
   - Owner dashboard sales KPIs calculate strictly from real, confirmed `PAID` payment records.

## Supabase Deployment & Setup Steps

1. **Apply Migrations in Order**:
   - In your existing Supabase project's **SQL Editor**, ensure `/supabase/schema.sql`, `/supabase/migrations/20261128_v3_auth_staff_credentials_pay_at_counter.sql`, `/supabase/migrations/20261128_v4_single_owner_auth.sql`, and `/supabase/migrations/20261128_v5_staff_pin_auth_fix.sql` have been applied, then run:
     `/supabase/migrations/20261128_v6_owner_auth_and_recovery_hardening.sql`
   - Migration v6 explicitly grants RLS-scoped `SELECT` on `public.owner_profiles` to `authenticated` (revoking all `anon` access), removes `owner_profiles` from Realtime, synchronizes `owner_profiles.email` with `auth.users.email`, and adds the `service_role`-only `rpc_get_owner_auth_record` lookup RPC.
2. **Seed Spice Garden Menu & Tables (Idempotent, Zero Hardcoded Credentials)**:
   - Run `/supabase/seed_spice_garden.sql` in the SQL Editor (`ON CONFLICT DO NOTHING`) if seeding fresh Spice Garden menu/table data.
3. **Deploy Supabase Edge Functions (configured in `/supabase/config.toml`)**:
   ```bash
   supabase functions deploy owner-auth --no-verify-jwt
   supabase functions deploy staff-pin-login --no-verify-jwt
   supabase functions deploy manage-staff-credentials --no-verify-jwt
   ```
   - `owner-auth` handles atomic single-owner registration (`signup`), server-side Owner ID lookup + Supabase Auth login (`signin`), boolean-only registration status (`status`), and real Supabase Auth password recovery (`forgot_password`).
   - `staff-pin-login` verifies hashed Kitchen/Counter 6-digit PINs server-side with brute-force rate-limiting and issues, validates, and revokes 8-hour scoped terminal sessions.
   - `manage-staff-credentials` verifies the Owner's Supabase Auth Bearer JWT via `adminClient.auth.getUser(jwt)` and handles listing status, setting/changing 6-digit PINs, resetting PINs, enabling/disabling terminal access, and revoking active sessions.
4. **Configure Supabase Auth Redirect URLs & Custom SMTP (Required for Password Recovery)**:
   - In **Supabase Dashboard → Authentication → URL Configuration**:
     - Set **Site URL** to your deployed application origin.
     - Add `<YOUR_APP_ORIGIN>/admin/reset-password` to **Redirect URLs**.
   - In **Supabase Dashboard → Authentication → SMTP Settings**:
     - Enable and configure a custom SMTP provider (e.g. Resend, Postmark, SendGrid, AWS SES) for reliable password recovery emails.
5. **Register the Primary Owner Account & Configure Staff PINs**:
   - Open `/admin/signup` (or `/admin/login`) and complete **Create Owner Account** with Full Name, unique **Owner ID**, Email Address, and strong password.
   - Once registered, public Owner Sign Up closes automatically; the Owner is guided directly to **Staff Access** to set separate 6-digit PINs for **Kitchen Display (`/kitchen`)** and **Counter POS (`/counter`)**.
   - *(Optional — Migrating a pre-existing Supabase Auth Owner)*: If you already created an Owner user in Supabase Auth prior to v4, run in SQL Editor:
     ```sql
     select public.rpc_link_existing_owner_account(
       '<EXISTING_OWNER_EMAIL>',
       '<CHOSEN_OWNER_ID>',
       '<OWNER_FULL_NAME>',
       'spice-garden'
     );
     ```
6. **Client Environment Variables** (never expose `service_role` in frontend env vars):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
