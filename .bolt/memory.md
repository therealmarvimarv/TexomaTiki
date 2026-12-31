# Project memory

## Product intent & audience

- Vacation-rental / property-management app (bookings, reservations, properties, guest communication).
- Key actors: guests (transactional emails: booking confirmation, pre-arrival instructions, check-in/check-out reminders) and admins.

## Brand personality & voice

- Not yet established; user values rigorous, evidence-based analysis, explicit approval before any change (especially on production), and precise incident classification.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, lucide-react for icons/logos.
- No additional UI/icon/theme packages unless explicitly requested.

## Decisions, constraints & rationale

- Supabase backend: Postgres with `cron.job` scheduler (15-min tick), Edge Functions, `pg_net`, SQL migrations.
- Email automations per property (trigger type, day offset, send time); tracking in `email_automation_sends` (unique on automation+booking, upsert); notifications logged in `notification_logs`. Immediate-send path separate from scheduled runner.
- **Scheduler auth fix (completed & verified):** `run_automated_emails()` SECURITY DEFINER reads service key from Vault secret `edge_service_role_key` (value never exposed); EXECUTE restricted to `postgres`; cron jobid 11 (`*/15`), iCal jobid 10. Do not modify.
- **Timezone fix — deployed (user approved):** `supabase/functions/send-automated-emails/index.ts` only; IANA zone validation from `account_settings.timezone` (fails closed), `localNow` helper (Intl, h23, DST-aware), `isDue` rewrite. Missing tz defaults to `America/Los_Angeles`. Verified via `scripts/timezone-logic-test.mjs` (26/26). Rollback: byte-identical backup `index.ts.pre-timezone-fix.bak` + Supabase deployment history.
- **Date picker fix — implemented, tested (user approved):** `src/components/DateRangePicker.tsx` `formatDate` no longer converts through UTC; builds zero-padded local YYYY-MM-DD from date components. Only change; backup at `backups/date-fix/DateRangePicker.tsx.bak`. Verified via isolated offline suite: 504 assertions across America/Los_Angeles, America/Chicago, America/New_York, Europe/Paris, Asia/Manila, Australia/Sydney — all pass; old code repro'd one-day-**early** shifts east of UTC (20 cases/zone) incl. DST transition days and ambiguous hour; blocked-date matching confirmed correct in all zones. Build passes; typecheck errors are pre-existing `ImportMeta.env` class in untouched files.
- **Incident classification (user-mandated, distinct defects):** Simpson reservation stored one day **later** than displayed — resolved earlier via evidence-based record correction + display fix. Picker defect shifts one day **earlier** (east-of-UTC entry). Do not conflate or claim either resolves the other without supporting evidence.
- Strict live-production constraints: read-only verification by default; no changes, deploys, test emails, function invocations, or actual reservations without explicit approval; do not modify scheduler, Vault, cron, DB, reservations, automation settings, templates, catch-up/dedupe logic, BookingCard.tsx, or iCal.
- Known gaps awaiting approval (do not implement unprompted): no catch-up for overdue pre-arrival emails; optional hardening around target-date math.

## Open questions & assumptions

- Pending: passive production verification of the Dec 31, 18:00 Central Check-Out Reminder (Simpson booking, check-out Jan 1) — function deployed ACTIVE but not invoked; expecting `sent: 0` summaries until then.
- Real-browser date-picker submission from a non-US timezone unverified (no browser available); offline suite is closest achievable evidence.
- SMTP inbox delivery / spam filtering still unconfirmed — "sent" means provider accepted.
- Why the original cron job lost its Authorization header — no audit trail.
- Booking-creation timestamp discrepancy (user-reported 5:04 PM vs DB 7:04 PM) unexplained.