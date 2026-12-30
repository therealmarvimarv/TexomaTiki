# Project memory

## Product intent & audience

- Vacation-rental / property-management app (bookings, reservations, properties, guest communication).
- Key actors: guests (transactional emails: booking confirmation, pre-arrival instructions, check-in reminder) and admins.

## Brand personality & voice

- Not yet established; user values thorough, evidence-based analysis and explicit approval before changes (investigation-only requests).

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, lucide-react for icons/logos.
- No additional UI/icon/theme packages unless explicitly requested.

## Decisions, constraints & rationale

- Supabase backend: Postgres with `cron.job` scheduler (15-min tick), Edge Functions, `pg_net` for HTTP, migrations in SQL files.
- Email automations defined per property: trigger type (`before_check_in`, `day_of_check_in`), day offset, send time; templates tracked separately; attempts recorded in `email_automation_sends` (was empty — runner never executed successfully).
- Immediate-send path (e.g. `booking_confirmed_guest/admin`) is separate from the scheduled automation runner.
- Security: cron jobs calling Edge Functions require an Authorization Bearer header; service key stored in a DB setting (`app.service_role_key`) — never read, log, or reproduce secret values. Missing auth header on the live `run_automated_emails` cron caused 401s on every run (root cause of missed emails, Dec 2026 reservation `e4f01969-...`).
- Known gaps awaiting approval (do not implement unprompted):
  - No catch-up logic for overdue pre-arrival emails on late bookings.
  - Hardcoded `TZ_OFFSETS` (Chicago -5) ignores DST; winter sends off by one hour.
- User expects strict investigation-only discipline: no code/DB/config changes, no email sends/resends without explicit approval.

## Open questions & assumptions

- When/why the live cron job lost its Authorization header (no audit trail; original migration included it).
- Whether `app.service_role_key` setting is actually populated (unverified; secrets deliberately not read).
- Direct Edge Function runtime logs unavailable — pg_net response logs used as evidence proxy.
- Property timezone assumed Central (America/Chicago); booking-creation timestamp reported by user (5:04 PM) vs DB (7:04 PM CST) discrepancy unexplained.