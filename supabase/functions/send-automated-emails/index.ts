import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PROPERTY_ID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// ── Types ─────────────────────────────────────────────────────────────────────

interface Automation {
  id: string;
  property_id: string;
  name: string;
  template_id: string | null;
  template_key: string | null;
  recipient_type: "guest" | "admin" | "both";
  trigger_type: string;
  offset_days: number;
  send_time: string | null;
  is_active: boolean;
}

interface Booking {
  id: string;
  property_id: string;
  guest_name: string;
  guest_email: string;
  guest_phone: string | null;
  check_in: string;
  check_out: string;
  guests: number;
  pets: number | null;
  adults: number | null;
  children: number | null;
  infants: number | null;
  total_price: number;
  amount_total: number | null;
  amount_subtotal: number | null;
  amount_fees: number | null;
  payment_status: string | null;
  confirmation_code: string | null;
  special_requests: string | null;
  status: string;
}

interface EmailConfig {
  provider: string;
  fromEmail: string;
  adminEmail: string;
  resendApiKey: string;
  smtpHostname: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUsername: string;
  smtpPassword: string;
  smtpFrom: string;
  propertyTitle: string;
}

// ── Email config ──────────────────────────────────────────────────────────────

async function loadEmailConfig(): Promise<EmailConfig> {
  let propertyTitle = "Tiki Cottage";
  try {
    const { data } = await supabase.from("properties").select("title").eq("id", PROPERTY_ID).limit(1);
    propertyTitle = (data as { title?: string }[])?.[0]?.title ?? propertyTitle;
  } catch { /* best-effort */ }

  const { data: s } = await supabase
    .from("email_settings")
    .select("email_provider,smtp_host,smtp_port,smtp_secure,smtp_from,admin_email")
    .eq("property_id", PROPERTY_ID)
    .maybeSingle();

  let vaultUsername = "";
  let vaultPassword = "";
  try {
    const { data } = await supabase.rpc("email_settings_get_secret", {
      p_name: `email_smtp_username_${PROPERTY_ID}`,
    });
    vaultUsername = data ?? "";
  } catch { /* ok */ }
  try {
    const { data } = await supabase.rpc("email_settings_get_secret", {
      p_name: `email_smtp_password_${PROPERTY_ID}`,
    });
    vaultPassword = data ?? "";
  } catch { /* ok */ }

  const provider = s?.email_provider ?? Deno.env.get("EMAIL_PROVIDER") ?? "disabled";

  return {
    provider,
    fromEmail: s?.smtp_from ?? Deno.env.get("FROM_EMAIL") ?? "",
    adminEmail: s?.admin_email ?? Deno.env.get("ADMIN_EMAIL") ?? "",
    resendApiKey: Deno.env.get("RESEND_API_KEY") ?? "",
    smtpHostname: s?.smtp_host ?? Deno.env.get("SMTP_HOSTNAME") ?? "",
    smtpPort: s?.smtp_port ?? parseInt(Deno.env.get("SMTP_PORT") ?? "587", 10),
    smtpSecure: s?.smtp_secure ?? (Deno.env.get("SMTP_SECURE") === "true"),
    smtpUsername: vaultUsername || Deno.env.get("SMTP_USERNAME") || "",
    smtpPassword: vaultPassword || Deno.env.get("SMTP_PASSWORD") || "",
    smtpFrom: s?.smtp_from ?? Deno.env.get("SMTP_FROM") ?? "",
    propertyTitle,
  };
}

// ── Template rendering ────────────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-z_]+)\}\}/g, (_, key) =>
    key in vars ? escapeHtml(vars[key]) : `{{${key}}}`
  );
}

function fmtDate(dateStr: string): string {
  const d = new Date(dateStr.split("T")[0] + "T00:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function fmtMoney(cents: number | null, dollars?: number): string {
  if (cents != null && cents > 0) return `$${(cents / 100).toFixed(2)}`;
  if (dollars != null) return `$${Number(dollars).toFixed(2)}`;
  return "";
}

function buildVars(
  booking: Booking,
  cfg: EmailConfig,
  account: Record<string, string>,
): Record<string, string> {
  const checkIn = booking.check_in.split("T")[0];
  const checkOut = booking.check_out.split("T")[0];
  const msIn = new Date(checkIn).getTime();
  const msOut = new Date(checkOut).getTime();
  const nights = Math.round((msOut - msIn) / 86400000);
  const total = fmtMoney(booking.amount_total, booking.total_price);
  const confirmCode = booking.confirmation_code ?? booking.id.slice(0, 8).toUpperCase();

  const guestDetailsParts: string[] = [];
  if (booking.adults != null && booking.adults > 0) guestDetailsParts.push(`${booking.adults} Adult${booking.adults !== 1 ? "s" : ""}`);
  if (booking.children != null && booking.children > 0) guestDetailsParts.push(`${booking.children} Child${booking.children !== 1 ? "ren" : ""}`);
  if (booking.infants != null && booking.infants > 0) guestDetailsParts.push(`${booking.infants} Infant${booking.infants !== 1 ? "s" : ""}`);
  if (booking.pets != null && booking.pets > 0) guestDetailsParts.push(`${booking.pets} Pet${booking.pets !== 1 ? "s" : ""}`);
  const guestDetails = guestDetailsParts.join(", ");

  return {
    // Property / Listing
    listing_name: account.listing_name ?? "",
    listing_address: account.listing_address ?? "",
    listing_city: account.listing_city ?? "",
    listing_state: account.listing_state ?? "",
    listing_zip: account.listing_zip ?? "",
    listing_country: account.listing_country ?? "",
    check_in_time: account.check_in_time ?? "",
    check_out_time: account.check_out_time ?? "",
    suggested_door_code: account.suggested_door_code ?? "",
    // Listing Contact
    listing_manager_name: account.listing_manager_name ?? "",
    listing_manager_role: account.listing_manager_role ?? "",
    manager_email: account.manager_email ?? "",
    manager_phone: account.manager_phone ?? "",
    primary_guest_contact_name: account.primary_guest_contact_name ?? "",
    primary_guest_contact_email: account.primary_guest_contact_email ?? "",
    primary_guest_contact_phone: account.primary_guest_contact_phone ?? "",
    // Guest
    guest_name: booking.guest_name,
    guest_email: booking.guest_email,
    guest_phone: booking.guest_phone ?? "",
    guest_city: "",
    guest_county: "",
    // Booking
    check_in: fmtDate(checkIn),
    check_out: fmtDate(checkOut),
    nights: String(nights),
    guests: String(booking.guests),
    booking_number: confirmCode,
    guest_details: guestDetails,
    confirmation_code: confirmCode,
    average_nightly_price: fmtMoney(booking.amount_subtotal, booking.total_price / Math.max(nights, 1)),
    total_trip_price: total,
    cleaning_fee: fmtMoney(booking.amount_fees),
    payment_status: booking.payment_status ?? "",
    booking_status: booking.status,
    special_requests: booking.special_requests ?? "",
    inquiry_message: "",
    // Owner / Business
    owner_name: account.owner_name ?? "",
    owner_email: account.owner_email ?? "",
    owner_phone: account.owner_phone ?? "",
    business_name: account.business_name ?? "",
    business_address: account.business_address ?? "",
    support_email: account.support_email ?? "",
    // Other
    current_date: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
  };
}

// ── Send email ────────────────────────────────────────────────────────────────

async function sendEmail(
  cfg: EmailConfig,
  to: string,
  subject: string,
  html: string,
  bookingId: string | null,
  templateKey: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!to) return { ok: false, error: "No recipient" };
  if (!cfg.provider || cfg.provider === "disabled") {
    await logSend(bookingId, templateKey, to, "skipped", subject, "Email provider disabled");
    return { ok: false, error: "disabled" };
  }

  if (cfg.provider === "resend") {
    if (!cfg.resendApiKey || !cfg.fromEmail) {
      await logSend(bookingId, templateKey, to, "skipped", subject, "Resend not configured");
      return { ok: false, error: "Resend not configured" };
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.resendApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: cfg.fromEmail, to, subject, html }),
    });
    if (!res.ok) {
      const err = await res.text();
      await logSend(bookingId, templateKey, to, "failed", subject, err.slice(0, 200));
      return { ok: false, error: err };
    }
    await logSend(bookingId, templateKey, to, "sent", subject);
    return { ok: true };
  }

  if (cfg.provider === "smtp") {
    const missing = [
      !cfg.smtpHostname && "smtp_host",
      !cfg.smtpUsername && "smtp_username",
      !cfg.smtpPassword && "smtp_password",
    ].filter(Boolean).join(", ");
    if (missing) {
      await logSend(bookingId, templateKey, to, "skipped", subject, `Missing: ${missing}`);
      return { ok: false, error: `Missing SMTP config: ${missing}` };
    }
    try {
      const nodemailer = await import("npm:nodemailer@6");
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHostname, port: cfg.smtpPort, secure: cfg.smtpSecure,
        auth: { user: cfg.smtpUsername, pass: cfg.smtpPassword },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
      });
      await transporter.sendMail({ from: cfg.smtpFrom || cfg.smtpUsername, to, subject, html });
      await logSend(bookingId, templateKey, to, "sent", subject);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await logSend(bookingId, templateKey, to, "failed", subject, msg);
      return { ok: false, error: msg };
    }
  }

  return { ok: false, error: `Unknown provider: ${cfg.provider}` };
}

async function logSend(
  bookingId: string | null,
  templateKey: string,
  recipient: string,
  status: string,
  subject: string,
  errorMessage?: string,
) {
  if (!bookingId) return;
  try {
    await supabase.from("notification_logs").insert({
      related_type: "booking",
      related_id: bookingId,
      channel: "email",
      provider: "automated",
      recipient,
      subject: subject || null,
      status,
      template_key: templateKey || null,
      error_message: errorMessage ?? null,
    });
  } catch { /* best-effort */ }
}

// ── Determine if an automation is due for a booking ───────────────────────────

function isDue(automation: Automation, booking: Booking, nowUtc: Date, timeZone: string): boolean {
  // "Now" in property-local time (DST-correct for any IANA zone)
  const { date: todayLocal, minutes: nowMinutes } = localNow(nowUtc, timeZone);

  const checkInDate = booking.check_in.split("T")[0];
  const checkOutDate = booking.check_out.split("T")[0];

  let targetDate: string;

  switch (automation.trigger_type) {
    case "booking_confirmed":
      // Due immediately; handled separately — here always false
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

  // Not yet due
  if (targetDate > todayLocal) return false;

  // Target day: honor the configured send time
  if (targetDate === todayLocal) {
    if (automation.send_time) {
      const [hh, mm] = automation.send_time.split(":").map(Number);
      return nowMinutes >= hh * 60 + mm;
    }
    return true;
  }

  // Target date has passed. Late-booking catch-up applies only to
  // before-check-in automations (e.g. Pre-Arrival Instructions): if the
  // booking exists now and the stay has not begun, deliver on the next
  // natural scheduler run. All other trigger types stay exact-date only.
  if (automation.trigger_type === "before_check_in" && todayLocal <= checkInDate) {
    return true;
  }
  return false;
}

// ── Resolve "now" in a property's IANA timezone ──────────────────────────────

// DST-correct conversion via Intl; hourCycle "h23" keeps midnight at hour 00.
function localNow(nowUtc: Date, timeZone: string): { date: string; minutes: number } {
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

// ── Resolve template ──────────────────────────────────────────────────────────

async function resolveTemplate(
  automation: Automation,
  vars: Record<string, string>,
): Promise<{ subject: string; html: string } | null> {
  const key = automation.template_key;
  const id = automation.template_id;

  let tpl: { subject: string; html_body: string; is_active: boolean } | null = null;

  if (id) {
    const { data } = await supabase
      .from("email_templates")
      .select("subject,html_body,is_active")
      .eq("id", id)
      .maybeSingle();
    tpl = data as typeof tpl;
  } else if (key) {
    const { data } = await supabase
      .from("email_templates")
      .select("subject,html_body,is_active")
      .eq("property_id", PROPERTY_ID)
      .eq("template_key", key)
      .maybeSingle();
    tpl = data as typeof tpl;
  }

  if (!tpl || !tpl.is_active) return null;

  return {
    subject: tpl.subject.replace(/\{\{([a-z_]+)\}\}/g, (_, k) => vars[k] ?? ""),
    html: renderTemplate(tpl.html_body, vars),
  };
}

// ── Main runner ───────────────────────────────────────────────────────────────

async function run(isTest: boolean, testAdminEmail?: string): Promise<{
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
  errors: string[];
}> {
  const result = { processed: 0, sent: 0, skipped: 0, failed: 0, errors: [] as string[] };

  const cfg = await loadEmailConfig();

  // Load account settings for variable enrichment
  let account: Record<string, string> = {};
  try {
    const { data } = await supabase
      .from("account_settings")
      .select("owner_name,owner_email,owner_phone,business_name,business_address,support_email,timezone,property_address,check_in_time,check_out_time,suggested_door_code,listing_name,listing_address,listing_city,listing_state,listing_zip,listing_country,listing_manager_name,listing_manager_role,manager_email,manager_phone,primary_guest_contact_name,primary_guest_contact_email,primary_guest_contact_phone")
      .eq("property_id", PROPERTY_ID)
      .maybeSingle();
    if (data) account = data as Record<string, string>;
  } catch { /* ok */ }

  // Property timezone: IANA name with automatic DST handling.
  // Default preserved for missing value; invalid value fails closed (no sends).
  const tzName = account.timezone || "America/Los_Angeles";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tzName });
  } catch {
    result.errors.push(`Invalid property timezone "${tzName}" — run aborted, no emails sent`);
    return result;
  }

  // Load active automations only — disabled automations never send, including in test mode
  const { data: automations, error: autoErr } = await supabase
    .from("email_automations")
    .select("*")
    .eq("property_id", PROPERTY_ID)
    .eq("is_active", true);

  if (autoErr || !automations?.length) {
    if (!automations?.length) {
      result.errors.push("No active automations found");
    }
    return result;
  }

  // Load eligible confirmed bookings
  const { data: bookings, error: bookErr } = await supabase
    .from("bookings")
    .select("id,property_id,guest_name,guest_email,guest_phone,check_in,check_out,guests,pets,adults,children,infants,total_price,amount_total,amount_subtotal,amount_fees,payment_status,special_requests,status")
    .eq("property_id", PROPERTY_ID)
    .eq("status", "confirmed")
    .is("archived_at", null)
    .not("guest_email", "is", null);

  if (bookErr) {
    result.errors.push(`Booking query failed: ${bookErr.message ?? String(bookErr)}`);
    return result;
  }
  if (!bookings?.length) return result;

  const nowUtc = new Date();

  for (const automation of automations as Automation[]) {
    for (const booking of bookings as Booking[]) {
      result.processed++;

      // Check for existing send record
      const { data: existing } = await supabase
        .from("email_automation_sends")
        .select("id,status")
        .eq("automation_id", automation.id)
        .eq("booking_id", booking.id)
        .maybeSingle();

      if (existing && (existing.status === "sent" || existing.status === "pending")) {
        result.skipped++;
        continue;
      }

      // Check if due
      const due = isTest || isDue(automation, booking, nowUtc, tzName);
      if (!due) {
        result.skipped++;
        continue;
      }

      const vars = buildVars(booking, cfg, account);
      const tpl = await resolveTemplate(automation, vars);

      if (!tpl) {
        result.skipped++;
        await supabase.from("email_automation_sends").upsert({
          property_id: PROPERTY_ID,
          automation_id: automation.id,
          booking_id: booking.id,
          status: "skipped",
          recipient_email: booking.guest_email,
          error_message: "Template not found or inactive",
          updated_at: new Date().toISOString(),
        }, { onConflict: "automation_id,booking_id" });
        continue;
      }

      // Determine recipients
      const recipients: string[] = [];
      const actualAdminEmail = testAdminEmail || cfg.adminEmail;

      if (isTest) {
        if (actualAdminEmail) recipients.push(actualAdminEmail);
      } else {
        if (automation.recipient_type === "guest" || automation.recipient_type === "both") {
          recipients.push(booking.guest_email);
        }
        if ((automation.recipient_type === "admin" || automation.recipient_type === "both") && cfg.adminEmail) {
          recipients.push(cfg.adminEmail);
        }
      }

      if (recipients.length === 0) {
        result.skipped++;
        continue;
      }

      let allOk = true;
      for (const to of recipients) {
        if (cfg.provider === "smtp" && recipients.indexOf(to) > 0) {
          await new Promise(r => setTimeout(r, 600));
        }
        const res = await sendEmail(cfg, to, tpl.subject, tpl.html, booking.id, automation.template_key ?? "automation");
      if (!res.ok && res.error !== "disabled") allOk = false;
      }

      if (!isTest) {
        await supabase.from("email_automation_sends").upsert({
          property_id: PROPERTY_ID,
          automation_id: automation.id,
          booking_id: booking.id,
          status: allOk ? "sent" : "failed",
          recipient_email: recipients[0],
          sent_at: allOk ? new Date().toISOString() : null,
          error_message: allOk ? null : "Send failed",
          updated_at: new Date().toISOString(),
        }, { onConflict: "automation_id,booking_id" });
      }

      if (allOk) result.sent++;
      else result.failed++;
    }
  }

  return result;
}

// ── Test runner (per-automation) ─────────────────────────────────────────────

async function runTest(automationId: string): Promise<{
  ok: boolean;
  sent: number;
  automation_name?: string;
  error?: string;
}> {
  const { data: autoRow, error: autoErr } = await supabase
    .from("email_automations")
    .select("id,property_id,name,template_id,template_key,recipient_type,trigger_type,offset_days,send_time,is_active")
    .eq("id", automationId)
    .maybeSingle();

  if (autoErr || !autoRow) {
    return { ok: false, sent: 0, error: "Automation not found." };
  }

  const automation = autoRow as Automation;

  const cfg = await loadEmailConfig();

  if (!cfg.adminEmail) {
    return { ok: false, sent: 0, error: "No admin email configured. Set the admin email in Email Settings." };
  }
  if (!cfg.provider || cfg.provider === "disabled") {
    return { ok: false, sent: 0, error: "Email provider is disabled. Configure SMTP or Resend in Email Settings." };
  }

  let account: Record<string, string> = {};
  try {
    const { data } = await supabase
      .from("account_settings")
      .select("owner_name,owner_email,owner_phone,business_name,business_address,support_email,timezone,property_address,check_in_time,check_out_time,suggested_door_code,listing_name,listing_address,listing_city,listing_state,listing_zip,listing_country,listing_manager_name,listing_manager_role,manager_email,manager_phone,primary_guest_contact_name,primary_guest_contact_email,primary_guest_contact_phone")
      .eq("property_id", PROPERTY_ID)
      .maybeSingle();
    if (data) account = data as Record<string, string>;
  } catch { /* ok */ }

  const { data: bookings, error: bookErr } = await supabase
    .from("bookings")
    .select("id,property_id,guest_name,guest_email,guest_phone,check_in,check_out,guests,adults,children,infants,pets,total_price,amount_total,amount_subtotal,amount_fees,payment_status,special_requests,status")
    .eq("property_id", PROPERTY_ID)
    .eq("status", "confirmed")
    .is("archived_at", null)
    .not("guest_email", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);

  let booking: Booking;
  let bookingIdForLog: string | null;

  if (bookErr || !bookings?.length) {
    const now = new Date();
    const checkInDate = new Date(now);
    checkInDate.setDate(checkInDate.getDate() + 14);
    const checkOutDate = new Date(checkInDate);
    checkOutDate.setDate(checkOutDate.getDate() + 5);

    booking = {
      id: "TEST-BOOKING",
      property_id: PROPERTY_ID,
      guest_name: "Test Guest",
      guest_email: "test@example.com",
      guest_phone: "(555) 555-0100",
      check_in: checkInDate.toISOString().split("T")[0],
      check_out: checkOutDate.toISOString().split("T")[0],
      guests: 2,
      adults: 2,
      children: 0,
      infants: 0,
      pets: 0,
      total_price: 1000,
      amount_total: 100000,
      amount_subtotal: 80000,
      amount_fees: 20000,
      payment_status: "paid",
      confirmation_code: "TEST-BOOKING",
      special_requests: "",
      status: "confirmed",
    };
    bookingIdForLog = null;
  } else {
    booking = bookings[0] as Booking;
    bookingIdForLog = booking.id;
  }

  const vars = buildVars(booking, cfg, account);
  const tpl = await resolveTemplate(automation, vars);

  if (!tpl) {
    return { ok: false, sent: 0, error: "Assigned template not found or inactive. Assign an active template to this automation." };
  }

  const res = await sendEmail(cfg, cfg.adminEmail, tpl.subject, tpl.html, bookingIdForLog, automation.template_key ?? "automation_test");

  if (!res.ok) {
    const reason = res.error === "disabled"
      ? "Email provider is disabled."
      : res.error ?? "Email send failed.";
    return { ok: false, sent: 0, error: reason };
  }

  return { ok: true, sent: 1, automation_name: automation.name };
}

// ── Handler ───────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return json({ error: "Unauthorized" }, 401);
  }

  const token = authHeader.replace("Bearer ", "");
  const isScheduled = token === SUPABASE_SERVICE_ROLE_KEY;

  let isTest = false;
  let testAdminEmail: string | undefined;
  let testAutomationId: string | undefined;

  try {
    const body = await req.json().catch(() => ({}));
    isTest = body?.test === true;
    testAdminEmail = body?.admin_email;
    testAutomationId = body?.automation_id;
  } catch { /* ok */ }

  if (!isScheduled) {
    try {
      const anonClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
      const { data, error } = await anonClient.auth.getUser(token);
      if (error || !data?.user) return json({ error: "Unauthorized" }, 401);
    } catch {
      return json({ error: "Unauthorized" }, 401);
    }
  }

  if (isTest && testAutomationId) {
    try {
      const result = await runTest(testAutomationId);
      return json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[send-automated-emails] test error:", msg);
      return json({ ok: false, sent: 0, error: msg }, 500);
    }
  }

  try {
    const result = await run(isTest, testAdminEmail);
    return json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[send-automated-emails] error:", msg);
    return json({ ok: false, error: msg }, 500);
  }
});
