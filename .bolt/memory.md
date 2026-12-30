# Project memory

## Product intent & audience

- Vacation-rental / property-management app (bookings, reservations, properties, guest communication).
- Key actors: guests (transactional emails: booking confirmation, pre-arrival instructions, check-in reminder, check-out reminder) and admins.

## Brand personality & voice

- Not yet established; user values rigorous, evidence-based analysis and explicit approval before any change (especially on production).

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, lucide-react for icons/logos.
- No additional UI/icon/theme packages unless explicitly requested.

## Decisions, constraints & rationale

- Supabase backend: Postgres with `cron.job` scheduler (15-min tick), Edge Functions, `pg_net`, SQL migrations.
- Email automations per property (trigger type, day offset, send time); tracking in `email_automation_sends` (unique on automation+booking, upsert); notifications logged in `notification_logs`. Immediate-send path separate from scheduled runner.
- **Scheduler auth fix (completed & verified):** `run_automated_emails()` SECURITY DEFINER reads service key from Vault secret `edge_service_role_key` (verified behaviorally; value never exposed); EXECUTE restricted to `postgres`; cron jobid 11 (`*/15`), iCal jobid 10 (552 Airbnb + 54 VRBO dates). Do not modify.
- **Timezone fix — proposal finalized per user requirements, awaiting explicit approval; nothing implemented/deployed:**
  - Scope: single file `supabase/functions/send-automated-emails/index.ts`, ~4 touch points (replace `TZ_OFFSETS` table; add `localNow` helper using `Intl.DateTimeFormat` with `hourCycle: "h23"`; rewrite `isDue` head + send-time comparison; pass `tzName` at call site).
  - Required behaviors (user-specified): IANA zone from `account_settings.timezone` with automatic DST; missing value defaults to `America/Los_Angeles`; **invalid zone fails closed** — clear error, run aborted, zero sends (no UTC/fixed-offset fallback). No property-specific hardcoded values; portable across all zones incl. fractional offsets (+5:30, +5:45) and no-DST zones.
  - Testing (approved approach): pure-logic offline script (Deno/Node, same ICU) exercising the actual proposed code — Chicago CST/CDT, spring-forward/fall-back transitions, midnight rollover & calendar boundaries, before/at/after send_time, 0- and 1-day offsets, fractional zones, missing/invalid tz, target-date independence from runtime tz (Edge Functions run UTC — verified, leave unchanged).
  - Production eligibility (refreshed, read-only): one relevant booking (check-in Dec 29, check-out Jan 1). Check-Out Reminder (`before_check_out`, offset 1, send_time 18:00) targets Dec 31; buggy code fires ~17:00 Central (1h early), fixed code fires first tick ≥ 18:00 Central. No other sends due.
  - Rollback: prior source preserved in project file and Supabase deployment history; redeploy is atomic, effective next tick; no DB/credential/cron components; no duplicate-send risk (tracking rows persist).
- Strict live-production constraints: read-only verification only; no changes, deploys, test emails, or function invocations without explicit approval; do not modify scheduler, Vault, cron, DB, reservations, automation settings, templates, catch-up or dedupe logic, or interfere with iCal.
- Known gaps awaiting approval (do not implement unprompted): no catch-up for overdue pre-arrival emails; target-date math relies on UTC runtime clock (optional hardening later).

## Open questions & assumptions

- SMTP inbox delivery / spam filtering still unconfirmed — "sent" means provider accepted.
- Why the original cron job lost its Authorization header — no audit trail.
- Booking-creation timestamp discrepancy (user-reported 5:04 PM vs DB 7:04 PM) unexplained.
- Awaiting explicit user approval to implement the finalized timezone fix.