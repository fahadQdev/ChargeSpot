const PDFDocument = require('pdfkit');
const db = require('../db');

const TZ = 'Asia/Riyadh';

/** ADM-01: headline numbers for the admin dashboard (today = Riyadh local day). */
async function dashboard() {
  const { rows } = await db.query(`
    WITH today AS (SELECT (now() AT TIME ZONE '${TZ}')::date AS d)
    SELECT
      (SELECT COUNT(*)::int FROM stations WHERE is_deleted=false) AS active_stations,
      (SELECT COUNT(*)::int FROM chargers WHERE is_deleted=false) AS total_chargers,
      (SELECT COUNT(*)::int FROM charging_sessions, today WHERE (started_at AT TIME ZONE '${TZ}')::date = today.d) AS sessions_today,
      (SELECT COUNT(*)::int FROM charging_sessions WHERE status='Active') AS active_sessions,
      (SELECT COALESCE(SUM(energy_kwh),0) FROM charging_sessions, today WHERE (started_at AT TIME ZONE '${TZ}')::date = today.d) AS energy_today,
      (SELECT COALESCE(SUM(amount),0) FROM payments, today WHERE status='Paid' AND (created_at AT TIME ZONE '${TZ}')::date = today.d) AS revenue_today,
      (SELECT COALESCE(SUM(amount),0) FROM payments WHERE status='Paid' AND created_at > now() - interval '30 days') AS revenue_30d,
      (SELECT COUNT(*)::int FROM reservations WHERE status='Confirmed' AND start_time > now()) AS upcoming_reservations,
      (SELECT COUNT(*)::int FROM charger_alerts WHERE status='Open') AS open_alerts,
      (SELECT COUNT(*)::int FROM users WHERE role='driver' AND status='active') AS active_drivers`);
  const status = await db.query(
    `SELECT status, COUNT(*)::int AS n FROM chargers WHERE is_deleted=false GROUP BY status`);
  const byStatus = { Available: 0, Reserved: 0, Occupied: 0, 'Out of Service': 0 };
  status.rows.forEach((r) => { byStatus[r.status] = r.n; });
  const inService = rows[0].total_chargers - byStatus['Out of Service'];
  return {
    ...rows[0],
    chargers_by_status: byStatus,
    occupancy_pct: inService ? Math.round(((byStatus.Occupied + byStatus.Reserved) / inService) * 100) : 0,
  };
}

/** ADM-02: daily trend of reservations, cancellations, sessions and revenue, plus busiest chargers. */
async function trends(days = 14) {
  const { rows } = await db.query(`
    WITH d AS (
      SELECT generate_series((now() AT TIME ZONE '${TZ}')::date - ($1::int - 1), (now() AT TIME ZONE '${TZ}')::date, interval '1 day')::date AS day
    )
    SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
      (SELECT COUNT(*)::int FROM reservations r WHERE (r.created_at AT TIME ZONE '${TZ}')::date = d.day) AS reservations,
      (SELECT COUNT(*)::int FROM reservations r WHERE r.status='Cancelled' AND (r.start_time AT TIME ZONE '${TZ}')::date = d.day) AS cancellations,
      (SELECT COUNT(*)::int FROM reservations r WHERE r.status='Expired' AND (r.start_time AT TIME ZONE '${TZ}')::date = d.day) AS no_shows,
      (SELECT COUNT(*)::int FROM charging_sessions s WHERE (s.started_at AT TIME ZONE '${TZ}')::date = d.day) AS sessions,
      (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.status='Paid' AND (p.created_at AT TIME ZONE '${TZ}')::date = d.day) AS revenue
    FROM d ORDER BY d.day`, [days]);
  const top = await db.query(`
    SELECT c.id, c.label, s.name AS station_name, COUNT(cs.id)::int AS sessions, COALESCE(SUM(cs.energy_kwh),0) AS energy_kwh
    FROM chargers c JOIN stations s ON s.id=c.station_id
    LEFT JOIN charging_sessions cs ON cs.charger_id=c.id AND cs.started_at > now() - ($1 || ' days')::interval
    WHERE c.is_deleted=false GROUP BY c.id, s.name ORDER BY sessions DESC, c.id LIMIT 5`, [String(days)]);
  return { days: rows, top_chargers: top.rows };
}

const PERIOD = {
  daily: { unit: 'day', defaultBack: "13 days", fmt: 'YYYY-MM-DD' },
  weekly: { unit: 'week', defaultBack: "11 weeks", fmt: 'IYYY-"W"IW' },
  monthly: { unit: 'month', defaultBack: "5 months", fmt: 'YYYY-MM' },
};

/** RPT-01: usage and revenue grouped by day, week or month (Riyadh time). */
async function usageReport(period = 'daily', from, to) {
  const p = PERIOD[period];
  const { rows } = await db.query(`
    WITH bounds AS (
      SELECT date_trunc('${p.unit}', COALESCE($1::date, (now() AT TIME ZONE '${TZ}')::date - interval '${p.defaultBack}'))::date AS f,
             COALESCE($2::date, (now() AT TIME ZONE '${TZ}')::date) AS t
    ), buckets AS (
      SELECT generate_series(bounds.f, bounds.t, interval '1 ${p.unit}')::date AS b FROM bounds
    ), sess AS (
      SELECT date_trunc('${p.unit}', (started_at AT TIME ZONE '${TZ}'))::date AS b,
             COUNT(*) AS sessions, SUM(energy_kwh) AS energy
      FROM charging_sessions WHERE status='Completed' GROUP BY 1
    ), pay AS (
      SELECT date_trunc('${p.unit}', (created_at AT TIME ZONE '${TZ}'))::date AS b, SUM(amount) AS revenue
      FROM payments WHERE status='Paid' GROUP BY 1
    ), res AS (
      SELECT date_trunc('${p.unit}', (start_time AT TIME ZONE '${TZ}'))::date AS b,
             COUNT(*) AS reservations,
             COUNT(*) FILTER (WHERE status='Cancelled') AS cancelled,
             COUNT(*) FILTER (WHERE status='Expired') AS no_shows
      FROM reservations GROUP BY 1
    )
    SELECT to_char(buckets.b, '${p.fmt}') AS period_label, buckets.b AS period_start,
      COALESCE(res.reservations,0)::int AS reservations, COALESCE(res.cancelled,0)::int AS cancelled,
      COALESCE(res.no_shows,0)::int AS no_shows, COALESCE(sess.sessions,0)::int AS sessions,
      ROUND(COALESCE(sess.energy,0)::numeric, 2) AS energy_kwh, ROUND(COALESCE(pay.revenue,0)::numeric, 2) AS revenue_sar
    FROM buckets LEFT JOIN sess ON sess.b=buckets.b LEFT JOIN pay ON pay.b=buckets.b LEFT JOIN res ON res.b=buckets.b
    ORDER BY buckets.b`, [from || null, to || null]);
  const totals = rows.reduce((t, r) => ({
    reservations: t.reservations + r.reservations, cancelled: t.cancelled + r.cancelled, no_shows: t.no_shows + r.no_shows,
    sessions: t.sessions + r.sessions, energy_kwh: +(t.energy_kwh + r.energy_kwh).toFixed(2),
    revenue_sar: +(t.revenue_sar + r.revenue_sar).toFixed(2),
  }), { reservations: 0, cancelled: 0, no_shows: 0, sessions: 0, energy_kwh: 0, revenue_sar: 0 });
  return { period, generated_at: new Date().toISOString(), rows, totals };
}

const COLUMNS = ['period_label', 'reservations', 'cancelled', 'no_shows', 'sessions', 'energy_kwh', 'revenue_sar'];
const HEADERS = ['Period', 'Reservations', 'Cancelled', 'No-shows', 'Sessions', 'Energy (kWh)', 'Revenue (SAR)'];

/** RPT-02: CSV export */
function toCsv(report) {
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [HEADERS.join(',')];
  report.rows.forEach((r) => lines.push(COLUMNS.map((c) => esc(r[c])).join(',')));
  lines.push(['TOTAL', ...COLUMNS.slice(1).map((c) => report.totals[c])].join(','));
  return lines.join('\n') + '\n';
}

/** RPT-02: PDF export */
function toPdf(report, stream) {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.pipe(stream);
  doc.fontSize(18).font('Helvetica-Bold').text('ChargeSpot Usage and Revenue Report');
  doc.moveDown(0.3).fontSize(10).font('Helvetica')
    .text(`Period: ${report.period}    Generated: ${new Date(report.generated_at).toLocaleString('en-GB', { timeZone: TZ })} (Riyadh)`);
  doc.moveDown();
  const widths = [90, 70, 60, 60, 60, 75, 85];
  const drawRow = (cells, bold, y) => {
    let x = 40;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    cells.forEach((c, i) => { doc.text(String(c), x, y, { width: widths[i] - 4, align: i ? 'right' : 'left' }); x += widths[i]; });
  };
  let y = doc.y;
  drawRow(HEADERS, true, y);
  y += 16;
  doc.moveTo(40, y - 3).lineTo(540, y - 3).stroke();
  report.rows.forEach((r) => {
    if (y > 770) { doc.addPage(); y = 40; }
    drawRow(COLUMNS.map((c) => (typeof r[c] === 'number' && c.endsWith('sar') ? r[c].toFixed(2) : r[c])), false, y);
    y += 14;
  });
  doc.moveTo(40, y).lineTo(540, y).stroke();
  drawRow(['TOTAL', ...COLUMNS.slice(1).map((c) => report.totals[c])], true, y + 4);
  doc.end();
}

module.exports = { dashboard, trends, usageReport, toCsv, toPdf };
