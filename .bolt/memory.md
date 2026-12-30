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
- **Scheduler auth fix (completed & verified):** `run_automated_emails()` SECURITY DEFINER reads service key from Vault secret `edge_service_role_key` (value never exposed); EXECUTE restricted to `postgres`; cron jobid 11 (`*/15`), iCal jobid 10 (552 Airbnb + 54 VRBO dates). Do not modify.
- **Timezone fix — implemented, tested, and deployed (user approved):**
  - Only `supabase/functions/send-automated-emails/index.ts` changed; four touch points: IANA zone validation from `account_settings.timezone` (fails closed — clear error, run aborted, zero sends; no UTC/fixed-offset fallback), `localNow` helper (Intl, `hourCycle: "h23"`, automatic DST), `isDue` rewrite, call site passes `tzName`. Diff-verified nothing else touched (dedupe, catch-up, scheduler, templates, recipients unchanged). Missing tz defaults to `America/Los_Angeles`; portable across fractional offsets (+5:30/+5:45) and no-DST zones.
  - Verified via pure-logic test suite (`scripts/timezone-logic-test.mjs`, kept for reuse): 26/26 passing under two runtime clocks (UTC and America/New_York), proving runtime-clock independence. Coverage: CST/CDT, spring-forward/fall-back, midnight rollover, before/at/after send time, 0/1-day offsets, fractional & no-DST zones, missing/invalid tz.
  - Rollback: prior source preserved byte-identical as `index.ts.pre-timezone-fix.bak` (verified intact post-deploy) plus Supabase deployment history; rollback is a one-step redeploy, effective next 15-min tick. No DB/credential/cron components; no duplicate-send risk (tracking rows persist).
- Strict live-production constraints: read-only verification by default; no changes, deploys, test emails, or function invocations without explicit approval; do not modify scheduler, Vault, cron, DB, reservations, automation settings, templates, catch-up or dedupe logic, or interfere with iCal.
- Post-deploy build passes; two warnings (outdated browser data, one large JS bundle) are pre-existing and out of scope.
- Known gaps awaiting approval (do not implement unprompted): no catch-up for overdue pre-arrival emails; optional hardening around target-date math.

## Open questions & assumptions

- Pending: passive production verification of the Dec 31, 18:00 Central Check-Out Reminder (Simpson booking, check-out Jan 1) — function deployed ACTIVE but not invoked; expecting `sent: 0` summaries until then.
- SMTP inbox delivery / spam filtering still unconfirmed — "sent" means provider accepted.
- Why the original cron job lost its Authorization header — no audit trail.
- Booking-creation timestamp discrepancy (user-reported 5:04 PM vs DB 7:04 PM) unexplained.