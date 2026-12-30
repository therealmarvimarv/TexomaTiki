# Project memory

## Product intent & audience

- Vacation-rental / property-management app (bookings, reservations, properties, guest communication).
- Key actors: guests (transactional emails: booking confirmation, pre-arrival instructions, check-in reminder, check-out reminder) and admins.

## Brand personality & voice

- Not yet established; user values thorough, evidence-based analysis and explicit approval before any change.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, lucide-react for icons/logos.
- No additional UI/icon/theme packages unless explicitly requested.

## Decisions, constraints & rationale

- Supabase backend: Postgres with `cron.job` scheduler (15-min tick), Edge Functions, `pg_net`, migrations in SQL files.
- Email automations per property (trigger type, day offset, send time); tracking in `email_automation_sends` (unique on automation+booking, upsert conflict handling); notifications also logged in `notification_logs`. Immediate-send path is separate from the scheduled runner.
- Root cause of missed emails: live cron `run_automated_emails` lacked the Authorization header → 401 every run.
- Approved fix (SQL drafted, NOT yet implemented; awaiting user's final approval):
  - New `run_automated_emails()` SECURITY DEFINER function reading service key from Vault secret `edge_service_role_key` (secret name verified behaviorally via iCal 200s; value never read).
  - EXECUTE granted to `postgres` only (both cron jobs run as `postgres`); revoked from PUBLIC/anon/authenticated/service_role.
  - Project URL must be hardcoded (existing pattern of working `run_ical_import`); `scheduler_config` table no longer exists and `app.supabase_url` setting is unset — no dynamic retrieval mechanism available.
  - Cron job rescheduled with same `*/15 * * * *` cadence; rollback restores the exact prior unauthenticated command and drops the new function (verified against live config).
- Concurrency/duplicate-delivery risk assessed: negligible (seconds-long runtime vs 15-min cadence; pg_cron serializes identical job names; tracking-table constraint covers retries). Full fix would need Edge Function advisory locks — prohibited from modifying.
- Refreshed eligibility: exactly one email will send — Check-In Reminder to Charles T Simpson (approved). Eligibility is date-driven; deferring past check-out (Jan 1) would turn it into a missed email. Check-Out Reminder becomes eligible later on its own schedule (normal, not caused by the fix).
- Strict constraints from user (live production): no changes without final approval; do not modify Edge Function, timezone logic, catch-up logic, reservations, templates, or automation settings; report any unexpected email deliveries before proceeding.
- Known gaps awaiting approval (do not implement unprompted): no catch-up for overdue pre-arrival emails; hardcoded `TZ_OFFSETS` (Chicago -5) ignores DST.
- iCal sync (`run_ical_import`, jobid 10) and all other cron jobs are untouched by the fix; its EXECUTE grants are broader than necessary but out of scope.

## Open questions & assumptions

- When/why the live cron job lost its Authorization header (no audit trail; original migration included it).
- Vault secret's actual value unverified (decryption permission-denied by design); SMTP-level delivery (spam filtering) unverifiable — "sent" means provider accepted.
- Property timezone assumed Central (America/Chicago); booking-creation timestamp discrepancy (5:04 PM user-reported vs 7:04 PM DB) unexplained.
- Sub-tick concurrency timing not directly measurable (assessed negligible).