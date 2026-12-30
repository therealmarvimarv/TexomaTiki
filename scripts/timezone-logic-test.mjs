// Pure-logic tests for the send-automated-emails timezone fix.
// localNow and isDue below are the EXACT proposed code (types stripped for .mjs).
// Run under two runtime timezones (TZ=UTC and TZ=America/New_York); identical
// SUMMARY blocks across both runs prove the logic ignores the runtime clock.
// Usage: node scripts/timezone-logic-test.mjs

// ── Proposed code under test (verbatim logic) ────────────────────────────────

function localNow(nowUtc, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit",
    }).formatToParts(nowUtc).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function isDue(automation, booking, nowUtc, timeZone) {
  const { date: todayLocal, minutes: nowMinutes } = localNow(nowUtc, timeZone);

  const checkInDate = booking.check_in.split("T")[0];
  const checkOutDate = booking.check_out.split("T")[0];

  let targetDate;

  switch (automation.trigger_type) {
    case "booking_confirmed":
      return false;
    case "before_check_in": {
      const d = new Date(checkInDate + "T00:00:00");
      d.setDate(d.getDate() - automation.offset_days);
      targetDate = d.toISOString().split("T")[0];
      break;
    }
    case "day_of_check_in":
      targetDate = checkInDate;
      break;
    case "after_check_in": {
      const d = new Date(checkInDate + "T00:00:00");
      d.setDate(d.getDate() + automation.offset_days);
      targetDate = d.toISOString().split("T")[0];
      break;
    }
    case "before_check_out": {
      const d = new Date(checkOutDate + "T00:00:00");
      d.setDate(d.getDate() - automation.offset_days);
      targetDate = d.toISOString().split("T")[0];
      break;
    }
    case "day_of_check_out":
      targetDate = checkOutDate;
      break;
    case "after_check_out": {
      const d = new Date(checkOutDate + "T00:00:00");
      d.setDate(d.getDate() + automation.offset_days);
      targetDate = d.toISOString().split("T")[0];
      break;
    }
    default:
      return false;
  }

  if (targetDate !== todayLocal) return false;

  if (automation.send_time) {
    const [hh, mm] = automation.send_time.split(":").map(Number);
    return nowMinutes >= hh * 60 + mm;
  }
  return true;
}

// The proposed run() timezone-validation guard (fail-closed)
function validateTimezone(tzName) {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tzName });
    return null;
  } catch {
    return `Invalid property timezone "${tzName}" — run aborted, no emails sent`;
  }
}

// ── Test harness ─────────────────────────────────────────────────────────────

let pass = 0, fail = 0;
const failures = [];
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; failures.push(name); console.log(`FAIL  ${name}\n      expected ${e}\n      actual   ${a}`); }
}

const UTC = (s) => new Date(s);

// ── localNow vectors ─────────────────────────────────────────────────────────

console.log("\n── localNow ──");
check("Chicago winter (CST): 14:00Z -> 08:00",
  localNow(UTC("2026-12-30T14:00:00Z"), "America/Chicago"),
  { date: "2026-12-30", minutes: 480 });
check("Chicago summer (CDT): 14:30Z -> 09:30",
  localNow(UTC("2026-07-15T14:30:00Z"), "America/Chicago"),
  { date: "2026-07-15", minutes: 570 });

console.log("  spring-forward 2027-03-14 (02:00->03:00 gap):");
check("  07:30Z -> 01:30 CST (before gap)",
  localNow(UTC("2027-03-14T07:30:00Z"), "America/Chicago"),
  { date: "2027-03-14", minutes: 90 });
check("  08:30Z -> 03:30 CDT (gap skipped, no 02:xx)",
  localNow(UTC("2027-03-14T08:30:00Z"), "America/Chicago"),
  { date: "2027-03-14", minutes: 210 });
{
  const { minutes } = localNow(UTC("2027-03-14T08:30:00Z"), "America/Chicago");
  check("  gap minute value not in 120..179 (02:00-02:59 never produced)",
    minutes >= 120 && minutes <= 179, false);
}

console.log("  fall-back 2027-11-07 (corrected vectors):");
check("  06:00Z -> 01:00 CDT (minutes 60)",
  localNow(UTC("2027-11-07T06:00:00Z"), "America/Chicago"),
  { date: "2027-11-07", minutes: 60 });
check("  07:00Z -> 01:00 CST (minutes 60)",
  localNow(UTC("2027-11-07T07:00:00Z"), "America/Chicago"),
  { date: "2027-11-07", minutes: 60 });
check("  08:00Z -> 02:00 CST (minutes 120)",
  localNow(UTC("2027-11-07T08:00:00Z"), "America/Chicago"),
  { date: "2027-11-07", minutes: 120 });

console.log("  midnight / calendar boundaries (Chicago, CST = UTC-6):");
check("  05:59Z -> previous day, minute 1439",
  localNow(UTC("2026-12-30T05:59:00Z"), "America/Chicago"),
  { date: "2026-12-29", minutes: 1439 });
check("  06:00Z -> new day, hour 00 (h23, never 24), minute 0",
  localNow(UTC("2026-12-30T06:00:00Z"), "America/Chicago"),
  { date: "2026-12-30", minutes: 0 });

console.log("  other zones:");
check("  Asia/Kolkata (+5:30): 14:00Z -> 19:30",
  localNow(UTC("2026-12-30T14:00:00Z"), "Asia/Kolkata"),
  { date: "2026-12-30", minutes: 1170 });
check("  Asia/Kathmandu (+5:45): 14:00Z -> 19:45",
  localNow(UTC("2026-12-30T14:00:00Z"), "Asia/Kathmandu"),
  { date: "2026-12-30", minutes: 1185 });
check("  America/Phoenix (no DST): 14:00Z -> 07:00",
  localNow(UTC("2026-12-30T14:00:00Z"), "America/Phoenix"),
  { date: "2026-12-30", minutes: 420 });

// ── isDue vectors ────────────────────────────────────────────────────────────

console.log("\n── isDue ──");
const bk = (ci, co) => ({ check_in: ci, check_out: co });

// Chicago CST: local time = UTC-6. 14:00Z = 08:00 local; 13:59Z = 07:59; 14:01Z = 08:01.
check("send_time 08:00, now 07:59 -> false",
  isDue({ trigger_type: "day_of_check_in", offset_days: 0, send_time: "08:00" },
    bk("2026-12-30", "2027-01-02"), UTC("2026-12-30T13:59:00Z"), "America/Chicago"), false);
check("send_time 08:00, now exactly 08:00 -> true",
  isDue({ trigger_type: "day_of_check_in", offset_days: 0, send_time: "08:00" },
    bk("2026-12-30", "2027-01-02"), UTC("2026-12-30T14:00:00Z"), "America/Chicago"), true);
check("send_time 08:00, now 08:01 -> true",
  isDue({ trigger_type: "day_of_check_in", offset_days: 0, send_time: "08:00" },
    bk("2026-12-30", "2027-01-02"), UTC("2026-12-30T14:01:00Z"), "America/Chicago"), true);
check("send_time null -> true at any minute",
  isDue({ trigger_type: "day_of_check_in", offset_days: 0, send_time: null },
    bk("2026-12-30", "2027-01-02"), UTC("2026-12-30T13:00:00Z"), "America/Chicago"), true);

check("day_of_check_in (0-day offset), check-in today -> true",
  isDue({ trigger_type: "day_of_check_in", offset_days: 0, send_time: null },
    bk("2026-12-30", "2027-01-02"), UTC("2026-12-30T14:00:00Z"), "America/Chicago"), true);
check("before_check_in offset 1, check-in tomorrow -> true",
  isDue({ trigger_type: "before_check_in", offset_days: 1, send_time: null },
    bk("2026-12-31", "2027-01-03"), UTC("2026-12-30T14:00:00Z"), "America/Chicago"), true);
check("before_check_in offset 1, check-in today (target passed) -> false",
  isDue({ trigger_type: "before_check_in", offset_days: 1, send_time: null },
    bk("2026-12-30", "2027-01-02"), UTC("2026-12-30T14:00:00Z"), "America/Chicago"), false);
check("Simpson case: before_check_out offset 1, check-out Jan 1, now 18:00 CST -> true",
  isDue({ trigger_type: "before_check_out", offset_days: 1, send_time: "18:00" },
    bk("2026-12-29", "2027-01-01"), UTC("2027-01-01T00:00:00Z"), "America/Chicago"), true);
check("Simpson case one tick earlier (17:45 CST = 23:45Z Dec 31) -> false",
  isDue({ trigger_type: "before_check_out", offset_days: 1, send_time: "18:00" },
    bk("2026-12-29", "2027-01-01"), UTC("2026-12-31T23:45:00Z"), "America/Chicago"), false);
check("booking_confirmed always false in scheduled path",
  isDue({ trigger_type: "booking_confirmed", offset_days: 0, send_time: null },
    bk("2026-12-30", "2027-01-02"), UTC("2026-12-30T14:00:00Z"), "America/Chicago"), false);

// ── Missing / invalid timezone ───────────────────────────────────────────────

console.log("\n── missing / invalid timezone ──");
check("missing timezone defaults to America/Los_Angeles and validates",
  validateTimezone("" || "America/Los_Angeles"), null);
check("missing timezone default produces valid localNow (06:00 PST, UTC-8 in December)",
  localNow(UTC("2026-12-30T14:00:00Z"), "" || "America/Los_Angeles"),
  { date: "2026-12-30", minutes: 360 });
check("invalid timezone -> clear error message",
  validateTimezone("Not/AZone"),
  'Invalid property timezone "Not/AZone" — run aborted, no emails sent');

// ── Runtime-timezone independence ────────────────────────────────────────────

console.log("\n── runtime timezone independence ──");
const r1 = localNow(UTC("2026-12-30T14:00:00Z"), "America/Chicago");
console.log(`INFO  runtime TZ=${process.env.TZ || "unset (UTC)"}: ` +
  `${r1.date} ${String(Math.floor(r1.minutes / 60)).padStart(2, "0")}:${String(r1.minutes % 60).padStart(2, "0")}`);

console.log(`\nSUMMARY ${JSON.stringify({ pass, fail, failures, runtimeTZ: process.env.TZ || "UTC" })}`);
if (fail > 0) process.exit(1);
