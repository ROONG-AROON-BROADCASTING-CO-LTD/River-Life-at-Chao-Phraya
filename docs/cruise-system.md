# Unicorn Cruise reservations, extras and tickets

## Current boundary

The existing homepage remains. `/booking` reads verified, published Unicorn sailings from PostgreSQL. When there are no published sailings, it directly renders the existing booking preview (tables, date, extras and review) with its not-on-sale label; there is no intermediate unavailable-sailing screen or extra preview button. API failures remain errors and do not silently switch into preview. `/booking-preview` is explicitly separate and does not create reservations. The vessel catalogue retains older records for compatibility; customer booking and the management form use Unicorn only. New sailings default to drafts. A draft can be saved with just a vessel and title.

Log in as a member whose role is `admin`, open `/dashboard`, and use **จัดการเรือและรอบเดินทาง**. Set departure/boarding in Bangkok time, pier and verified table IDs/decks/seats/whole-table prices. The API stores money in satang and timestamps with time zone. Publishing requires complete future departure, boarding no later than departure, a pier, unique table IDs, positive prices and seats. Saving uses optimistic revisions; stale edits fail rather than overwrite another administrator. Closing a sailing prevents new reservations without changing existing terms. Every save/close records the actor in `cruise_admin_audit`.

**Payment Gateway is not connected.** A reservation is an unpaid 15-minute hold. Only an authenticated administrator can record an independently verified bank transaction with a unique reference and the exact server-calculated total. Confirmation atomically records payment, retains inventory, issues one QR ticket per guest and queues two emails: booking details and tickets. An unpaid/expired hold cannot become a boarding ticket. The legacy demo payment system is separate; never send a `cruise_reservations` ID to legacy payment endpoints. Earlier/demo interfaces are grouped separately in the UI.

## Administration before launch

1. In `/dashboard`, create a draft and enter confirmed departure/boarding times, pier and table IDs/decks/capacities/prices. Money is stored as integer satang. The management form displays baht.
2. Enter each table's centre in the schematic's 1000 × 580 coordinate space: X 200–800, Y 110–470. Compare the table positions with the actual approved plan. The drawn hull, stairs, stage and buffet are schematic; this is not an engineering deck plan. Do not certify an unverified layout.
3. Add optional food or wine with its actual name, description, price and available quantity. Upload JPEG/PNG/WebP up to 5 MiB. Disabled products stay hidden. Buffet is included; these products are additional charges. Cake/celebration/decoration/other enquiries remain explicitly unpriced and pending staff agreement.
4. Check the data-verification checkbox only after the operator confirms the round, prices, layout and menu. Publishing without it is rejected server-side. The current user has no verified sale data, so leave rounds as drafts.
5. Staff payment verification is in the same dashboard. Enter the real bank reference and actual amount; affirm that funds were received. References cannot be reused. Do not use this action to simulate paid orders in the customer database. A hold that has expired must be resolved with the customer; do not silently confirm or reassign its tables.

## Table layout editor and templates

The sailing editor's 2D/3D plan snaps tables to a grid. Cell sizes are 10, 20 (default), 30, 40, 50 and 60 units, measured from the corner of the allowed area (X 200–800, Y 110–470). "Show grid" only hides the lines; snapping stays on. Turning "Snap tables to grid" off allows free placement in 1-unit steps and locks the size and show controls. Arrow keys move the selected table one cell, Shift moves five. Grid settings are kept in the browser's localStorage. "Snap all tables to grid" realigns an existing layout.

Admins can save a layout as a template and load it into another sailing (`table_layout_templates`, admin only). A template stores each table's id, deck, seats, price, extra-seat price, extra-seat limit, x and y, and is validated with the same limits as a published sailing. Loading asks for confirmation and replaces the sailing's tables in the editor only; nothing is saved until the sailing is saved. Routes: `GET`/`POST /api/v1/dashboard/admin/table-templates`, `DELETE /api/v1/dashboard/admin/table-templates/:id`. A duplicate name returns 409, an invalid layout 400.

## Experience types: cruise experience and concert

The business sells two kinds of sailing, and an admin picks exactly one when creating a sailing for a given day:

| Experience type | Seating | `booking_mode` in code |
| --- | --- | --- |
| **Cruise experience** (normal) | Fixed seats. Customers pick their own table or chair, as described above. | `fixed` |
| **Concert** | Adjustable to the passengers. Customers give a party size and preferred area, and the system assigns a table. | `dynamic` |

"Cruise experience mode" and "concert mode" are the names to use in the admin screen and in conversation. The database column and API still call them `fixed` and `dynamic`; renaming them in code, and having the admin form show the new names, has not been done yet.

**Concert zones.** A concert sailing has **eight zones: two on the lower deck and six on the upper deck**. The zone names, positions and seat counts are not yet confirmed with the operator, so the sailing editor must not be pre-filled with invented numbers. Admins enter each zone's seat budget and price per seat for the sailing. The earlier four-zone example (upper/lower by port/starboard) in the client presentation is superseded by this split.

**Normal seating plan.** The repository has no operator-approved fixed seating plan. The sample tables in `apps/web/src/data/bookingPreviewPlan.ts` are illustrative only, and the supplied deck photos in `apps/web/public/images/boat/` are not measured drawings. Until the operator confirms the real layout, cruise experience sailings use tables entered by an admin, optionally saved as a layout template.

## Concert booking (dynamic mode)

Each sailing has a `booking_mode`: `fixed` (cruise experience, customers pick a table, as above) or `dynamic` (concert). Switching mode in step 2 of the sailing editor asks before discarding the other mode's data.

A concert (dynamic) sailing is defined by **sections** (deck, side, view). Each section has a seat budget, a price per seat, a maximum party size and a table-size rule. The default rule is "even sizes only": a party of 3 is given a 4-seat table, uses 4 seats of the budget and pays for 3. Section capacities are provisional until the client confirms them. Sections are locked once the sailing has any reservation.

Customer flow: enter the party size and preferred deck/side/view; `POST /api/v1/cruise-dynamic/proposal` reports whether it fits and which position would be given; the customer confirms the position and the 15-minute hold is created through `POST /cruise-reservations` with `section_id` and `expected_table`. The server rechecks capacity, price and table inside the sailing lock. Payment, QR tickets and check-in reuse the fixed-table flow. Tests: `TestDynamicSectionBooking` and `tests/dynamic-booking.spec.ts`.

## Upcoming cruises calendar

`/upcoming-cruises` lists upcoming Unicorn sailings (the only vessel the booking flow handles) with a month calendar in Bangkok time. Days with an open sailing are green, fully sold-out days red, other days grey and not clickable. Availability refreshes every 60 seconds. "Book this sailing" opens `/booking?sailing=<id>`. The concert page (`/concert`) shows the next three other sailings and a "show more" button that opens this page. The calendar is also in the main menu. Tests: `tests/upcoming-cruises.spec.ts`.

## Delivery and boarding

`/orders` and `/tickets` show the signed-in owner's reservation details, itemised table/extras totals, email delivery states and QR tickets. Other customers cannot read the booking or QR codes. Confirmation records the agreed sailing, product and price snapshot.

With `BOOKING_EMAIL_MODE=smtp` and valid SMTP settings, the outbox sends two separate messages. Tickets include individual QR PNG attachments. Failures retry with backoff up to eight attempts; exhausted delivery is shown as stopped. Queued is not proof of inbox delivery. Do not log SMTP secrets. Disabling email leaves jobs queued for later configuration.

Each ticket is shown as a boarding pass (sailing, date, boarding and departure time, pier, table/seat, guest, booking reference) with a QR code and a Code 128 barcode. The barcode encodes a random 12-digit ticket number (`cruise_tickets.number`, unique, regenerated together with the QR when a booking is moved) rather than the 69-character QR code, so it stays scannable on a phone screen or printout. The email shows the same number. The QR code remains the full secret; the number only works for authenticated operators on the matching sailing and passes the same checks.

**Demo payment button.** With `DEMO_MODE=true` **and** `DEMO_PAYMENT_BYPASS=true`, a held reservation shows "Complete payment (demo)" in the booking and My reservations pages. It confirms the signed-in owner's own hold through the normal confirmation path (tickets, emails, inventory), records the payment as provider `demo` and marks the tickets and emails as test. `DEMO_PAYMENT_BYPASS` defaults to false in every compose file, the route is not registered when it is off, and the API refuses to start if it is set without `DEMO_MODE`. Never enable it on a live site.

`/operator` supports camera/image QR reading, barcode scanner or 12-digit ticket number entry, and code entry for a selected sailing. Admission requires the operator/admin role, the matching sailing and a confirmed unused ticket, between boarding and scheduled departure. Successful admission is recorded atomically and audited; duplicate scans fail. Confirm this boarding-window policy with operations before opening sales.

Outstanding launch work: verified sailing/table/menu data, a selected payment gateway and its authenticated settlement/refund integration, and a controlled delivery test to an agreed real mailbox. No gateway settlement or real customer inbox delivery is claimed by the automated tests. Automatic refunds, rescheduling and an administrator resend workflow are not implemented.

## Persistence and concurrency

- Idempotent bootstrap adds `vessels`, `sailings`, `sailing_tables`, `cruise_reservations`, `cruise_admin_audit`. Existing data is retained. No actual sailings are automatically published.
- A transaction locks the sailing before checking occupancy/price/capacity. Competing holds on the same table serialize. Table inventory is scoped by sailing, not global table number.
- The server derives total and capacity from its own priced table rows. Client expected total is a stale-price guard, never authoritative.
- Idempotency is scoped to user and request key and binds the complete normalized request. Changed payloads conflict; exact retries return the existing reservation, including its current status.
- Users list/cancel only their own reservations. Expired holds are excluded from occupancy without needing a background expiry worker.
- Once any reservation exists, editing that sailing's terms is blocked. A dedicated close action remains available. For changed dates/prices create another sailing.
- Food/wine stock is checked under the same sailing lock as table inventory. Held unexpired and confirmed quantities count against stock. Reservation items retain their name, quantity and price snapshots. The client total is never trusted.
- Payment records, guest tickets and both outbox jobs commit together. Exact payment retries return the same tickets. Paid reservations cannot use the unpaid-hold cancellation action.

## Verification

`go test ./...` runs unit/route tests; database tests skip unless `TEST_DATABASE_URL` is set. `TestCruiseDraftPublishReserveAndOwnership` uses its own temporary schema on a **test-only** PostgreSQL database. It checks draft persistence/visibility, publishing, 12 competing reservations, ownership, cancellation, exact retries, changed retries and expiry. Never point full integration tests at customer data.

`tests/seating-grid-templates.spec.ts` covers grid snapping and template save/load.

`TEST_BASE_URL=http://localhost:3100 npx playwright test tests/cruise-explorer.spec.ts --workers=1` verifies hidden drafts, authenticated request bodies/prices, unavailable seats, capacity validation, and draft management using API fixtures.

`TestCruiseSalesExtrasPaymentTicketsAndEmails` uses an isolated PostgreSQL schema to verify table/extras totals, concurrent scarce-stock requests, ownership, manual payment authorisation, amount/reference validation, expiry, idempotent confirmation, QR issuance, boarding restrictions, duplicate scans and both email jobs/retries. Email payloads/attachments are captured locally, not sent externally.

`tests/cruise-sales-live.spec.ts` is an opt-in real browser/API/PostgreSQL/Redis test. It requires a disposable Compose project named `riverlife-sales-qa`, web on `http://127.0.0.1:3310`, PostgreSQL service/user/database `postgres/qa/qa`, Redis service `redis`, and `BOOKING_EMAIL_MODE=disabled`. Set `CRUISE_E2E_ORIGIN=http://127.0.0.1:3310` and `CRUISE_QA_COMPOSE` to that isolated stack's Compose file. It seeds test accounts/sessions, saves a draft through the UI, publishes a test round, uploads an image, reserves a table plus wine, verifies test payment through the staff UI, reads three QR tickets and checks one in. Test-only database edits move boarding time into the open window. Never point it at customer data. The port/project guards intentionally prevent accidental execution against the main stack.

## Run

Use the existing `docker compose up -d --build` when Docker is healthy; this migrates the existing configured database on API startup. Do not use `down -v`. If Docker fails before starting its engine, repair that environment first. The Vite development preview alone cannot save drafts without the API and PostgreSQL/Redis services.
