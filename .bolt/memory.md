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
- **Scheduler auth fix (completed & verified):** `run_automated_emails()` SECURITY DEFINER reads service key from Vault secret `edge_service_role_key` (value never readable; verified behaviorally); EXECUTE restricted to `postgres`; cron jobid 11 (`*/15` cadence). Verified tick: HTTP 200, no dupes, iCal (jobid 10, 552 Airbnb + 54 VRBO dates) and other jobs unaffected. Do not modify.
- **Timezone issue (investigated, awaiting approval — investigation only):**
  - `send-automated-emails/index.ts` correctly reads IANA tz from `account_settings.timezone` (live value `America/Chicago`) but converts via hardcoded `TZ_OFFSETS` table pinned to DST (summer) offsets, with silent fallback to −7 (Pacific summer) for unlisted zones → emails fire ~1 hour early during standard time; day rolls over at 23:00 local (theoretical midnight-window hazard only; current earliest send_time is 08:00, so nothing is missed).
  - Proposed minimal fix: replace offset table with `Intl.DateTimeFormat`-based `localNow()` helper (any IANA zone, auto-DST, handles `hour === "24"` quirk); rewrite `isDue` head + send_time comparison; pass `tzName` instead of `tzOffsetHours`. ~15 lines in one file; eligibility, dedupe, scheduler, Vault, cron, iCal, catch-up logic untouched.
  - Rollback: single Edge Function redeploy; no DB/schema/credential components.
  - Safe testing: offline Deno logic tests of `localNow`/`isDue`; built-in per-automation test-send path (`{ test: true }` routes to admin only; caveat: with a real booking it writes one cosmetic `notification_logs` row, no tracking writes); passive post-deploy tick observation. No manual triggers or guest emails.
- Strict constraints from user (live production): no changes without final approval; read-only for verification; do not modify the scheduler fix, Edge Function, timezone/catch-up logic, reservations, payments, templates, automation settings, iCal, or cron jobs; report unexpected deliveries before proceeding.
- Known gaps awaiting approval (do not implement unprompted): no catch-up for overdue pre-arrival emails; hardcoded `TZ_OFFSETS` (Chicago −5) ignores DST (fix proposed above).

## Open questions & assumptions

- Multi-tick duplicate prevention and SMTP inbox delivery (spam filtering) previously pending — "sent" means provider accepted; confirm on later ticks.
- When/why the original cron job lost its Authorization header — no audit trail.
- Property timezone assumed Central (America/Chicago, confirmed in `account_settings`); booking-creation timestamp discrepancy (5:04 PM user-reported vs 7:04 PM DB) still unexplained.
- Awaiting user approval to implement the timezone fix; nothing implemented yet.