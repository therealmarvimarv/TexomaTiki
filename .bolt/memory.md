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
- **Fix implemented and verified (Dec 30 2026):**
  - New `run_automated_emails()` SECURITY DEFINER reads service key from Vault secret `edge_service_role_key` (value never readable; verified behaviorally). EXECUTE granted to `postgres` only; revoked elsewhere. Project URL hardcoded (same pattern as `run_ical_import`). Cron job (now jobid 11, same `*/15 * * * *` cadence).
  - First tick 01:15 UTC succeeded: HTTP 200, `processed:17, sent:1, skipped:16, failed:0`. Approved Check-In Reminder (Charles T Simpson, booking e4f01969…) sent — exactly one tracking row and one `notification_logs` row (`check_in_day_guest`, status sent).
  - iCal import (jobid 10, 552 Airbnb + 54 VRBO dates) and other jobs (cleanup-expired-pending-payments, auto-archive-old-bookings, cleanup-old-inquiries) unaffected; all schedules/commands match pre-fix config.
  - Two pre-fix manual `check_in_day_guest` sends to host address (Dec 29 22:12) confirmed unrelated to the scheduler.
- Concurrency/duplicate-delivery risk assessed: negligible; unique tracking constraint + upsert prevents re-sends.
- Strict constraints from user (live production): no changes without final approval; read-only for verification; do not modify Edge Function, timezone/catch-up logic, reservations, templates, automation settings; report unexpected deliveries before proceeding.
- Known gaps awaiting approval (do not implement unprompted): no catch-up for overdue pre-arrival emails; hardcoded `TZ_OFFSETS` (Chicago -5) ignores DST.

## Open questions & assumptions

- **Pending verification:** multi-tick duplicate prevention (confirm on next ticks that tracking stays at one row, `sent:0`); SMTP inbox delivery (spam filtering) — "sent" means provider accepted; Vault secret value unreadable by design (behaviorally verified only).
- When/why the original cron job lost its Authorization header — no audit trail.
- Property timezone assumed Central (America/Chicago); booking-creation timestamp discrepancy (5:04 PM user-reported vs 7:04 PM DB) unexplained.