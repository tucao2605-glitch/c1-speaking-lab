/**
 * C1 Speaking Lab – Google Apps Script backend (Google Sheets)
 * Tabs: classes, roster, sessions, reflections, consent, summary
 * Setup: xem HUONG_DAN_CAI_DAT.md
 */
const SHEETS = {
  classes: ["classCode", "className", "startDate (yyyy-mm-dd)", "weeks", "perWeek"],
  roster: ["studentId", "fullName", "classCode", "pin"],
  sessions: ["receivedAt", "studentId", "classCode", "researchCode", "sessionId", "time", "week(topic)", "assignedWeek", "late", "mode", "p2timing", "items", "requiredSec", "seconds", "valid", "asr", "words", "wpm", "fillers", "fillerRate", "ttr", "longPauses", "hintsOpened", "questionsShown", "hintUsed", "hintTotal", "self_content", "self_coherence", "self_pronunciation", "self_vocabulary", "self_grammar", "self_total", "confidence", "goal", "transcriptEdited", "transcriptRaw", "transcript", "lecturerNote"],
  reflections: ["receivedAt", "studentId", "classCode", "researchCode", "reflectionId", "week", "q1_wentWell", "q2_difficult", "q3_numbers", "q4_nextWeek", "confidence", "time", "lecturerNote"],
  consent: ["receivedAt", "studentId", "classCode", "researchCode", "consent", "time"],
  summary: ["studentId", "fullName", "classCode", "validAttempts", "score(/10)", "lateWeeks", "reflections", "totalMinutes", "avgWpm", "avgFillerRate", "lastActivity", "consent"]
};

function onOpen() {
  SpreadsheetApp.getUi().createMenu("Speaking Lab")
    .addItem("1. Tạo các tab (chạy 1 lần)", "setup")
    .addItem("2. Tạo PIN cho SV chưa có PIN", "generatePins")
    .addItem("3. Cập nhật tab summary", "refreshSummary")
    .addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) { sh.appendRow(SHEETS[name]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, SHEETS[name].length).setFontWeight("bold"); }
  });
  const cl = ss.getSheetByName("classes");
  if (cl.getLastRow() === 1) cl.appendRow(["NNC1-01", "Nghe-Nói C1 – Lớp 1", "2026-12-21", 10, 2]);
  cl.getRange("C:C").setNumberFormat("@");
  ss.getSheetByName("roster").getRange("A:A").setNumberFormat("@");
  ss.getSheetByName("roster").getRange("D:D").setNumberFormat("@");
}

function generatePins() {
  const sh = SpreadsheetApp.getActive().getSheetByName("roster");
  const n = sh.getLastRow() - 1; if (n < 1) return;
  const rng = sh.getRange(2, 4, n, 1), vals = rng.getValues();
  for (let i = 0; i < n; i++) if (!String(vals[i][0]).trim()) vals[i][0] = String(Math.floor(1000 + Math.random() * 9000));
  rng.setValues(vals);
}

function rows_(name) { const sh = SpreadsheetApp.getActive().getSheetByName(name); const v = sh.getDataRange().getValues(); v.shift(); return v; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fmtDate_(d) { return d instanceof Date ? Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd") : String(d).trim(); }

function auth_(sid, pin) {
  sid = String(sid || "").trim().toUpperCase(); pin = String(pin || "").trim();
  const r = rows_("roster").find(x => String(x[0]).trim().toUpperCase() === sid);
  if (!r || String(r[3]).trim() !== pin || !pin) return null;
  const c = rows_("classes").find(x => String(x[0]).trim() === String(r[2]).trim());
  return { studentId: String(r[0]).trim(), name: r[1], classCode: String(r[2]).trim(), className: c ? c[1] : "", startDate: c ? fmtDate_(c[2]) : "2026-12-21", weeks: c ? Number(c[3]) || 10 : 10, perWeek: c ? Number(c[4]) || 2 : 2 };
}

function doGet() { return json_({ ok: true, service: "C1 Speaking Lab" }); }

function doPost(e) {
  let b; try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: "Bad request" }); }
  const u = auth_(b.studentId, b.pin);
  if (!u) return json_({ ok: false, error: "Student ID or PIN is incorrect." });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActive(), now = new Date();
    if (b.action === "login") {
      const mine = rows_("sessions").filter(r => String(r[1]) === u.studentId);
      const sessions = mine.map(r => ({ id: r[4], time: Number(r[5]), week: Number(r[6]), mode: String(r[9]), seconds: Number(r[13]), required: Number(r[12]), valid: r[14] === true || r[14] === "TRUE", asr: r[15] === true, m: { words: Number(r[16]), wpm: Number(r[17]), fillers: Number(r[18]), fillerRate: Number(r[19]), ttr: Number(r[20]), pauses: Number(r[21]), hintUsed: Number(r[23]), hintTotal: Number(r[24]) }, self: { content: r[25], coherence: r[26], pronunciation: r[27], vocabulary: r[28], grammar: r[29] }, confidence: r[31], goal: r[32], transcript: r[35] }));
      const reflections = rows_("reflections").filter(r => String(r[1]) === u.studentId).map(r => ({ id: r[4], week: Number(r[5]), answers: [r[6], r[7], r[8], r[9]], confidence: r[10], time: Number(r[11]) }));
      const cons = rows_("consent").filter(r => String(r[1]) === u.studentId);
      return json_(Object.assign({ ok: true, sessions, reflections, consent: cons.length ? (cons[cons.length - 1][4] === true || cons[cons.length - 1][4] === "TRUE") : null }, u));
    }
    if (b.action === "session") {
      const ex = rows_("sessions").some(r => r[4] === b.id); if (ex) return json_({ ok: true, dup: true });
      const s = b.self || {}, m = b.m || {};
      const tot = ["content", "coherence", "pronunciation", "vocabulary", "grammar"].reduce((a, k) => a + (Number(s[k]) || 0), 0);
      ss.getSheetByName("sessions").appendRow([now, u.studentId, u.classCode, b.code, b.id, b.time, b.week, b.assignedWeek, b.late, b.mode, b.p2timing, b.items, b.required, b.seconds, b.valid, b.asr, m.words, m.wpm, m.fillers, m.fillerRate, m.ttr, m.pauses, b.hintsOpened, b.qShown, m.hintUsed, m.hintTotal, s.content, s.coherence, s.pronunciation, s.vocabulary, s.grammar, tot, b.confidence, b.goal, b.edited, b.transcriptRaw, b.transcript, ""]);
      return json_({ ok: true });
    }
    if (b.action === "reflection") {
      const ex = rows_("reflections").some(r => r[4] === b.id); if (ex) return json_({ ok: true, dup: true });
      const a = b.answers || [];
      ss.getSheetByName("reflections").appendRow([now, u.studentId, u.classCode, b.code, b.id, b.week, a[0], a[1], a[2], a[3], b.confidence, b.time, ""]);
      return json_({ ok: true });
    }
    if (b.action === "consent") {
      ss.getSheetByName("consent").appendRow([now, u.studentId, u.classCode, b.code, b.consent, b.time]);
      return json_({ ok: true });
    }
    return json_({ ok: false, error: "Unknown action" });
  } finally { lock.releaseLock(); }
}

/** Tổng hợp mỗi SV một dòng. Chạy từ menu Speaking Lab > 3, hoặc đặt trigger chạy mỗi giờ. */
function refreshSummary() {
  const ss = SpreadsheetApp.getActive();
  const roster = rows_("roster"), sess = rows_("sessions"), refl = rows_("reflections"), cons = rows_("consent");
  const out = roster.filter(r => String(r[0]).trim()).map(r => {
    const id = String(r[0]).trim();
    const mine = sess.filter(s => String(s[1]) === id && (s[14] === true || s[14] === "TRUE"));
    const n = mine.length;
    const lateWeeks = new Set(mine.filter(s => s[8] === true || s[8] === "TRUE").map(s => s[7])).size;
    const withAsr = mine.filter(s => Number(s[16]) > 20);
    const avg = k => withAsr.length ? Math.round(withAsr.reduce((a, s) => a + Number(s[k]), 0) / withAsr.length * 10) / 10 : "";
    const c = cons.filter(x => String(x[1]) === id);
    const last = sess.filter(s => String(s[1]) === id).map(s => s[0]).sort().pop() || "";
    return [id, r[1], r[2], n, Math.min(10, 0.5 * n), lateWeeks, refl.filter(x => String(x[1]) === id).length, Math.round(mine.reduce((a, s) => a + Number(s[13]), 0) / 60), avg(17), avg(19), last, c.length ? c[c.length - 1][4] : ""];
  });
  const sh = ss.getSheetByName("summary");
  sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), SHEETS.summary.length).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, SHEETS.summary.length).setValues(out);
  if (!sh.getFilter()) sh.getRange(1, 1, Math.max(out.length + 1, 2), SHEETS.summary.length).createFilter();
}
