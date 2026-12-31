// Isolated verification of the DateRangePicker formatDate fix (no DB, no network,
// no bookings, no emails). Runs the exact original and fixed implementations
// against grid-cell Dates under forced timezones.

const ORIGINAL = (d) => d.toISOString().split('T')[0];
const FIXED = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const d2 = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${d2}`;
};

const ZONES = [
  'America/Los_Angeles',
  'America/Chicago',
  'America/New_York',
  'Europe/Paris',
  'Asia/Manila',
  'Australia/Sydney',
];

// Grid cells: the picker builds cells as new Date(year, month, day) — local
// midnight. Noon variants included as a sanity set. DST transition days included.
const CASES = [
  ['Dec 28 2026 (midnight cell)', 2026, 11, 28, 0, '2026-12-28'],
  ['Dec 28 2026 (noon cell)', 2026, 11, 28, 12, '2026-12-28'],
  ['Dec 31 2026 (midnight cell)', 2026, 11, 31, 0, '2026-12-31'],
  ['Jan 1 2027 (midnight cell)', 2027, 0, 1, 0, '2027-01-01'],
  ['Jun 30 2027 (midnight cell)', 2027, 5, 30, 0, '2027-06-30'],
  ['Spring-forward 2026-03-08 (midnight cell)', 2026, 2, 8, 0, '2026-03-08'],
  ['Spring-forward 2026-03-08 (noon cell)', 2026, 2, 8, 12, '2026-03-08'],
  ['Fall-back 2026-11-01 (midnight cell)', 2026, 10, 1, 0, '2026-11-01'],
  ['Fall-back 2026-11-01 (ambiguous 01:30 cell)', 2026, 10, 1, 1, '2026-11-01'],
  ['Fall-back 2026-11-01 (noon cell)', 2026, 10, 1, 12, '2026-11-01'],
];

let pass = 0;
let fail = 0;
const failures = [];
const defectEvidence = [];

for (const tz of ZONES) {
  process.env.TZ = tz;
  for (const [label, y, m, d, hr, expected] of CASES) {
    const cell = new Date(y, m, d, hr, 0, 0);
    const got = FIXED(cell);
    const oldGot = ORIGINAL(cell);
    if (got === expected) {
      pass++;
    } else {
      fail++;
      failures.push(`[${tz}] ${label}: FIXED produced ${got}, expected ${expected}`);
    }
    if (oldGot !== expected) {
      defectEvidence.push(`[${tz}] ${label}: OLD implementation produced ${oldGot}, expected ${expected}`);
    }
  }

  // Blocked-date matching: the picker's handleDayClick does
  // `const str = formatDate(day); if (blockedDates?.has(str)) return;`
  // The blocked set comes from stored dates ('YYYY-MM-DD' strings).
  process.env.TZ = tz;
  const blocked = new Set(['2026-12-29', '2027-01-01', '2026-03-08']);
  for (const [dayLabel, y, m, d, hr] of [
    ['blocked Dec 29 click', 2026, 11, 29, 0],
    ['blocked Jan 1 click', 2027, 0, 1, 0],
    ['blocked Mar 8 click', 2026, 2, 8, 0],
    ['open Dec 28 click', 2026, 11, 28, 0],
  ]) {
    const cell = new Date(y, m, d, hr, 0, 0);
    const str = FIXED(cell);
    const matches = blocked.has(str);
    const shouldMatch = dayLabel.startsWith('blocked');
    if (matches === shouldMatch) {
      pass++;
    } else {
      fail++;
      failures.push(`[${tz}] blocked-date check, ${dayLabel}: formatDate gave "${str}", match=${matches}, expected match=${shouldMatch}`);
    }
  }
}

console.log(`FIXED implementation: ${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:');
  for (const f of failures) console.log('  ' + f);
}
console.log(`\nOLD implementation defect reproductions: ${defectEvidence.length} cases`);
for (const e of defectEvidence.slice(0, 12)) console.log('  ' + e);
console.log(defectEvidence.length ? '\n(Confirms the old code was defective east of UTC; the fix addresses it.)' : '\n(Old implementation produced no mismatches in these zones/cases.)');
process.exit(fail === 0 ? 0 : 1);
