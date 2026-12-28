# Slides vs. code checklist

Source: `River_Life_Project_Presentation_Final.pptx` (9 slides, dated Nov 2026).
Checked against the repo on 2026-12-28 (branch `nook`). Evidence is read from the code; nothing here was exercised in a browser unless noted.

Legend: `[x]` matches the code · `[~]` partly true or true only for one flow · `[ ]` not in the code · **Slide is out of date** = the code does more or something different.

Two booking systems live side by side. The slides describe the older **zone** flow in places, while the live customer flow is the newer **cruise** flow (sailings, tables, individual chairs):

- Legacy "zone" flow: `apps/api/internal/service/booking.go`, `/api/v1/bookings`, `/dashboard/sales`.
- Cruise flow: `apps/api/internal/service/cruises.go`, `cruise_operations.go`, `/api/v1/cruises`, `/cruise-*`.

---

## Slide 2 / 3 — Customer journey

- [x] **Sailing details page** (date, pier, inclusions, demo limits): `/concert` → `apps/web/src/components/page/EventDetail.tsx`. Route in `data/navigation.ts:5`.
- [~] **"Choose seats" button works from `/concert`**: button is `disabled={!event.sailing_id}` (`EventDetail.tsx:132`). It is dead until a sailing exists and is open. No message explains this.
- [x] **Choose deck, table and number of guests**: `TablePreview.tsx` and `LiveCruiseBooking.tsx`.
- [~] **Server holds the seats and computes the total**: yes for both flows.
  - Cruise: total from `sailing_tables` price plus extras; the client's `ExpectedTotal` must match or the API returns a conflict (`cruises.go:466-508`).
  - Legacy: `price*quantity` inside the insert (`booking.go:188`).
- [~] **"Demo confirms with an attached image, then issues per-person tickets"**: true for the **legacy** flow only (`POST /bookings/:id/attachment`, `booking_routes.go:127`, demo-only). The **cruise** flow confirms by admin "confirm payment" (manual) or by Omise PromptPay; per-seat tickets are created on confirmation (`cruise_operations.go:150-193`). **Slide is out of date.**
- [x] **QR ticket per person**: ID `RLC1.` + random token, one row per seat (`cruise_operations.go:187,277`).

## Slide 4 — 3D table plan

- [x] **Choose deck and table on a 3D model**: `/table-preview` → `VesselWorkspace.tsx`, `VesselScene.tsx`, `vesselModel.ts` (Three.js).
- [x] **Change guest count immediately**: handled in `TablePreview.tsx`.
- [x] **"Current plan is a proposal awaiting operator approval"**: UI labels the stage "Proposed layout / แบบเสนอ" (`PreviewDeckMap.tsx:251`, `VesselScene.tsx:408`). The docs also state it is not a measured plan (`docs/table-booking-3d.md`).
- [~] **3D seats**: the `.glb` boat files contain **no tables or chairs**. They are generated in code from the sailing's inventory (`vesselModel.ts`; `assets/unicorn/README.md`). There is no separate seat model.
- [ ] **3D view in the admin**: nothing in `CruiseAdmin.tsx`, `AdminDashboard.tsx` or `components/staff/*` uses it.
- [ ] `checklist.md:93` ("Deck plan / 3D view; chair selection; unavailable seats blocked") is still unticked, so this has not been signed off.

## Slide 5 — Staff workspaces

- [x] **Sales: create for customers, see only own bookings**: `requireRoles(sales, admin)` groups (`cruise_routes.go:12-23`, `staff_routes.go:11-26`); list filtered by `sales_user_id` (`schema.sql:210`).
- [x] **Operator: passenger list and one-time QR check-in**: `staff_routes.go:55-64`; cruise check-in `cruise_routes.go:180-198`. Single use: `checked_in_at` set under `FOR UPDATE` (`cruise_operations.go:294-321`).
- [x] **Check-in is refused** if not confirmed, before boarding, after departure, or refund pending (`cruise_operations.go:301-320`). Not on the slides.
- [~] **Admin: roles, prices, quotas, demo programme data**:
  - Roles: `PATCH users/:id/role` (`staff_routes.go:100`) and the owner/admin management group (`admin_management.go`).
  - Zone prices and quotas, programme: `PATCH zones`, `GET/PUT program` (`staff_routes.go:79-123`). These belong to the **legacy** zone model.
  - Cruise prices: set when creating a sailing (`CruiseAdmin.tsx`).
- [x] **"Permissions are checked at the API every time"**: `requireRoles` reads the user's role from the database on each request (`middleware.go:53-65`), not from the session alone.
- [~] **Role names**: slides list Sales / Operator / Admin. The code also has `owner` (refunds, admin management). Note the DB `CHECK` constraint at `schema.sql:27` lists only user, sales, operator, admin, but the later `owner` migration adds it.

## Slide 6 — Architecture

- [x] **React + TypeScript** (`apps/web`, Vite). **Go Gin API** (`apps/api`). **PostgreSQL 17**.
- [x] **Redis for sessions and rate limiting**: sessions `riverlife:user-session:` (`session.go:40,65`, 7-day TTL); rate limiter and login counters (`middleware.go:12`, `auth_routes.go:106`). Also holds OTP challenges.
- [x] **Docker Compose runs web, API and DB locally**: `compose.yaml` (postgres, redis, api, web).
- [~] **Local-only**: there is also a NAS deployment (`deploy/nas/`: compose, `ship.sh`, nginx template, Cloudflare tunnel, nightly backup). Not on the slides.

## Slide 7 — Booking correctness

- [x] **15-minute hold**: cruise `LEAST(now()+15 minutes, departure)` (`cruises.go:523`); legacy `now()+interval '15 minutes'` (`booking.go:188`). Hard-coded in two places, no shared constant.
- [~] **Expired holds give seats back**: yes, but **at read time**. Queries filter `status='held' AND expires_at>now()` (`cruises.go:152,170,205,512`). No background job flips them to "expired". The Go test sets `expires_at` in the past and a new hold succeeds (`cruise_seats_test.go`).
- [~] Legacy Stripe path can extend a hold to Stripe session expiry + 5 minutes (`payments.go:70,108`), which exceeds 15 minutes.
- [x] **Row locking prevents overselling**: cruise reserve locks the sailing row `FOR UPDATE` (`cruises.go:426`), plus a per-user advisory lock (`:409`) and an overlap check (`:512`). Legacy locks the zone row (`booking.go:164-169`).
- [x] **Proven by tests**: `table_booking_test.go:73` (12 concurrent requests, legacy), `cruise_seats_test.go:69` (two accounts racing one chair, exactly one wins). Not run in this check; they need `TEST_DATABASE_URL` and `TEST_REDIS_URL` per the README.
- [x] **Idempotency key**: required, 16-100 characters (`cruise_routes.go:95`); `UNIQUE(user_id, request_key)` (`schema.sql:44`); same key with a different payload returns a conflict (`cruises.go:413-419`).
- [x] **Per-ticket unique QR, no repeat check-in**: see slide 5.

## Slide 8 — Live demo order

- [x] `localhost:3000` (web container) · [x] `/table-preview` · [x] `/concert` · [x] `/sales` · [x] `/operator`: all in `pagePaths` (`navigation.ts`).
- [~] **Local login caveat**: the API only accepts requests whose `Origin` equals `WEB_ORIGIN` (`middleware.go:81-105`). The root `.env` currently points at the public demo host, so local login fails unless `WEB_ORIGIN` is overridden (we set `http://localhost:5173` for the dev server). `localhost:3000` needs `WEB_ORIGIN=http://localhost:3000`.
- [~] Step 3 depends on an open sailing existing (see slide 3 note).

## Slide 9 — Status and to-do before real sales

Slide says "ready for local demo":
- [x] Web and API via Docker Compose.
- [x] Booking path, QR tickets, check-in.
- [x] Sales, Operator and Admin areas.
- [~] **"Stripe Checkout works with a test key"**: only for the **legacy** flow, and only when `PAYMENT_PROVIDER=stripe` and `STRIPE_SECRET_KEY` are set; test keys only (`main.go:123-125`; `payments.go:70-91`). The cruise flow uses **Omise PromptPay** (sandbox) instead (`service/omise.go`, `server/omise.go`). **Slide is out of date.**

Slide says "to do before real sales", with the current state:
- [~] **Real payment and reconciliation**: Omise sandbox charge, webhook and "reconcile payment" exist (`omise.go`, `CruiseOperations.tsx`). Live keys are refused (`DEMO_MODE` must stay on). Not ready for real money.
- [~] **Refund / cancel**: code exists. Customers can cancel a held reservation (`cruises.go:586`). The **owner** can fully refund a confirmed Omise sandbox payment (`cruise_refunds.go`, owner-only route). No refund *policy* is defined; that is a business decision.
- [~] **TLS**: provided by the Cloudflare tunnel in `deploy/nas/compose.yaml:108`, not by the app. Needs a real domain decision.
- [~] **Backups**: `deploy/nas/backup.sh` does a verified nightly `pg_dump`, keeping 14 days. `checklist.md` says the NAS schedule is not confirmed yet.
- [ ] **Confirm event date, prices, table plan with the vessel operator**: business item, cannot be seen in code.

---

## In the code but not on the slides

- [x] Email OTP sign-up, login, password reset (`auth_routes.go`, `password_reset.go`); **Confirm password field on sign-up** added in `Auth.tsx` today (uncommitted).
- [x] Google sign-in (`auth_routes.go:182-206`, `docs/google-login.md`).
- [x] Omise PromptPay (QR) and multi-method payments, webhook, review/reconcile.
- [x] Individual chair reservations, not only whole tables.
- [x] Food and wine **extras** with stock, plus an inline catalogue-change review in booking.
- [x] Email queues for booking and ticket messages (SMTP, retry, "delivery stopped" status).
- [x] Customer order history and ticket wallet (`/orders`, `/tickets`).
- [x] Owner role: refunds, user suspension, force logout, audit history, sales report CSV (`admin_management.go`, `docs/admin-owner-management.md`).
- [x] Thai/English UI, contact form, help pages, landmark guides and photo galleries.
- [x] Test suite: 48 Playwright specs in `tests/`, 35 Go test files under `apps/api/internal`. Not run for this document.
- [x] NAS deployment kit (`deploy/nas/`).

## Mentioned in docs but not built

- [ ] **Ticket marketplace**: `docs/ticket-marketplace-flow.md` exists, but there is no API code for it. The only code hit is a CSS mention in `styles.css`.

## Suggested slide updates

1. Slide 3 step 4 and slide 9: payment is now **Omise PromptPay (sandbox)** for cruises, and image-attachment confirmation applies only to the older zone flow.
2. Slide 5: add the **Owner** role.
3. Slide 6: add the NAS deployment and Cloudflare tunnel; note Redis also holds OTP challenges.
4. Slide 9: the "to do" list should separate *code exists* (refund, cancel, backup) from *decisions still open* (policy, live payment, domain).
