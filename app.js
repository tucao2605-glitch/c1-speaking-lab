/* C1 Speaking Lab – static self-study site for Listening–Speaking C1 (711005) */
(function () {
  "use strict";
  const CFG = window.APP_CONFIG, BANK = window.BANK;
  const $ = (s, el = document) => el.querySelector(s);
  const app = $("#app");
  const DAY = 864e5;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a, n) => shuffle(a).slice(0, n);
  const dstr = d => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 3500); }
  function modal(html) { $("#modalBox").innerHTML = html; $("#modal").classList.remove("hidden"); }
  function closeModal() { $("#modal").classList.add("hidden"); }

  /* ---------- storage ---------- */
  const KEY = "c1lab_v1";
  let S = JSON.parse(localStorage.getItem(KEY) || "null") || { user: null, sessions: [], reflections: [], queue: [], settings: { asr: true } };
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  const online = () => !!CFG.APPS_SCRIPT_URL;

  async function api(action, payload) {
    if (!online()) return { ok: true, demo: true };
    const body = JSON.stringify(Object.assign({ action, studentId: S.user && S.user.studentId, pin: S.user && S.user.pin }, payload));
    const r = await fetch(CFG.APPS_SCRIPT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body });
    return r.json();
  }
  async function flushQueue() {
    if (!online() || !S.queue.length) return;
    const rest = [];
    for (const job of S.queue) {
      try { const r = await api(job.action, job.data); if (!r.ok) rest.push(job); } catch (e) { rest.push(job); }
    }
    S.queue = rest; save();
  }
  function send(action, data) { S.queue.push({ action, data }); save(); flushQueue(); }

  async function researchCode(id) {
    const txt = "c1lab|" + id.trim().toUpperCase();
    try {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
      return "R-" + Array.from(new Uint8Array(buf)).slice(0, 3).map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    } catch (e) { let h = 0; for (const c of txt) h = (h * 31 + c.charCodeAt(0)) >>> 0; return "R-" + h.toString(16).toUpperCase().slice(0, 6); }
  }

  /* ---------- weeks & scoring ---------- */
  const startDate = () => new Date((S.user && S.user.startDate) || CFG.DEFAULT_START + "T00:00:00");
  const nWeeks = () => (S.user && S.user.weeks) || CFG.WEEKS;
  const perWeek = () => (S.user && S.user.perWeek) || CFG.PER_WEEK;
  function weekInfo(w) { const s = startDate().getTime() + (w - 1) * 7 * DAY; return { start: s, end: s + 7 * DAY - 1, due: s + CFG.GRACE_WEEKS * 7 * DAY - 1 }; }
  function currentWeek() { const w = Math.floor((Date.now() - startDate().getTime()) / (7 * DAY)) + 1; return Math.min(Math.max(w, 1), nWeeks()); }
  function assignWeeks() {
    const valid = S.sessions.filter(s => s.valid).sort((a, b) => a.time - b.time);
    const filled = {}; const out = [];
    for (const s of valid) {
      let w = 1; while (w <= nWeeks() && (filled[w] || 0) >= perWeek()) w++;
      if (w > nWeeks()) { out.push({ s, week: null, late: false }); continue; }
      filled[w] = (filled[w] || 0) + 1;
      out.push({ s, week: w, late: s.time > weekInfo(w).due });
    }
    return { list: out, filled };
  }
  function score() { const n = S.sessions.filter(s => s.valid).length; return { n, pts: Math.min(10, 0.5 * n) }; }

  /* ---------- question bank ---------- */
  const poolWeeks = w => BANK.review[w] || [w];
  const items = (part, w) => BANK.items.filter(i => i.part === part && poolWeeks(w).includes(i.week));
  function p3For(card, w, n) {
    let linked = BANK.items.filter(i => i.part === 3 && i.card === card.id);
    let generic = BANK.items.filter(i => i.part === 3 && !i.card && i.week === card.week);
    let pool = linked.length >= n ? linked : linked.concat(shuffle(generic));
    if (pool.length < n) pool = pool.concat(items(3, w));
    return linked.length >= n ? pick(linked, n) : pool.slice(0, n);
  }
  function hintsFor(part, item) {
    const H = BANK.hints, wk = String(item.week);
    if (part === 1) return { vocab: H.p1v[wk] || [], pat: H.p1p || [], skill: "" };
    if (part === 2) return { vocab: H.p2v[item.id] || [], pat: H.p2p || [], skill: "" };
    const p = H.p3p[wk] || { skill: "", items: [] };
    return { vocab: H.p3v[wk] || [], pat: p.items, skill: p.skill };
  }

  /* ---------- speech: recorder + recognition ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  async function startRecording() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream); const chunks = [];
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.start(1000);
    rec = { stream, mr, chunks, t0: Date.now(), active: 0, segStart: Date.now(), finals: [], interim: "", lastResult: 0, pauses: 0, recog: null, running: true, onUpdate: null };
    if (S.settings.asr && SR) startRecog();
    return rec;
  }
  function startRecog() {
    const r = new SR(); r.lang = "en-GB"; r.continuous = true; r.interimResults = true;
    r.onresult = e => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) {
          const now = Date.now();
          if (rec.lastResult && now - rec.lastResult > 3000 + 1500) rec.pauses++;
          rec.lastResult = now; rec.finals.push(res[0].transcript.trim());
        } else interim += res[0].transcript;
      }
      rec.interim = interim; rec.onUpdate && rec.onUpdate();
    };
    r.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { rec.asrError = e.error; } };
    r.onend = () => { if (rec && rec.running && !rec.paused && !rec.asrError) { try { r.start(); } catch (e) { } } };
    try { r.start(); } catch (e) { }
    rec.recog = r;
  }
  function pauseRecording() { if (!rec || rec.paused) return; rec.paused = true; rec.active += Date.now() - rec.segStart; if (rec.mr.state === "recording") rec.mr.pause(); if (rec.recog) try { rec.recog.stop(); } catch (e) { } }
  function resumeRecording() { if (!rec || !rec.paused) return; rec.paused = false; rec.segStart = Date.now(); rec.lastResult = 0; if (rec.mr.state === "paused") rec.mr.resume(); if (rec.recog && !rec.asrError) try { rec.recog.start(); } catch (e) { } }
  function stopRecording() {
    return new Promise(res => {
      if (!rec) return res(null);
      if (!rec.paused) rec.active += Date.now() - rec.segStart;
      rec.running = false; if (rec.recog) try { rec.recog.stop(); } catch (e) { }
      const r = rec;
      r.mr.onstop = () => { r.stream.getTracks().forEach(t => t.stop()); const blob = new Blob(r.chunks, { type: r.mr.mimeType || "audio/webm" }); res({ blob, seconds: r.active / 1000, transcript: (r.finals.join(" ") + " " + r.interim).trim(), pauses: r.pauses, asr: !!(S.settings.asr && SR && !r.asrError) }); };
      if (r.mr.state !== "inactive") r.mr.stop(); else r.mr.onstop();
      rec = null;
    });
  }

  /* ---------- question audio (browser text-to-speech) ---------- */
  const TTS = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  function pickVoice() {
    const v = TTS ? speechSynthesis.getVoices() : [];
    return v.find(x => /en[-_]GB/i.test(x.lang) && /google|natural|online/i.test(x.name)) || v.find(x => /en[-_]GB/i.test(x.lang)) || v.find(x => /^en/i.test(x.lang)) || null;
  }
  if (TTS) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }
  let curAudio = null;
  function stopSay() { if (curAudio) { curAudio.pause(); curAudio = null; } if (TTS) speechSynthesis.cancel(); }
  function say(text, id) {
    if (id) return new Promise(res => {
      stopSay();
      const a = new Audio("audio/q/" + encodeURIComponent(id) + ".mp3"); curAudio = a;
      let done = false; const end = () => { if (!done) { done = true; clearTimeout(safety); res(); } };
      const fail = () => { if (done) return; done = true; clearTimeout(safety); if (curAudio === a) curAudio = null; sayTTS(text).then(res); };
      const safety = setTimeout(end, Math.max(8000, text.split(/\s+/).length * 800 + 4000));
      a.onended = end; a.onerror = fail;
      a.play().catch(fail);
    });
    return sayTTS(text);
  }
  function sayTTS(text) {
    return new Promise(res => {
      if (!TTS) return res();
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); const v = pickVoice();
      if (v) u.voice = v; u.lang = v ? v.lang : "en-GB"; u.rate = 0.92;
      let done = false; const end = () => { if (!done) { done = true; clearTimeout(safety); res(); } };
      const safety = setTimeout(end, Math.max(5000, text.split(/\s+/).length * 650 + 2000));
      u.onend = end; u.onerror = end;
      speechSynthesis.speak(u);
    });
  }

  /* ---------- metrics & rule-based feedback ---------- */
  const FILLERS = ["um", "umm", "uh", "er", "erm", "ah", "hmm", "you know", "i mean", "kind of", "sort of", "like", "actually", "basically"];
  const STOP = new Set("i me my we our you your he she it its they them their a an the and or but so because if then to of in on at for with from by as is are was were be been being have has had do does did not no yes this that these those there here what which who when where why how can could would should will just also very really about up out more some any all one".split(" "));
  const SYN = { very: "extremely / incredibly / remarkably", good: "beneficial / rewarding / impressive", bad: "harmful / disappointing / problematic", important: "crucial / essential / significant", big: "huge / substantial / considerable", many: "numerous / a wide range of", think: "believe / would argue / reckon", really: "genuinely / truly", thing: "aspect / factor / issue", people: "individuals / the public / citizens", nice: "pleasant / enjoyable / delightful", interesting: "fascinating / thought-provoking", problem: "issue / challenge / drawback", get: "obtain / gain / receive", like: "enjoy / be keen on / be fond of" };
  const words = t => (t.toLowerCase().match(/[a-z']+/g) || []);
  function phraseRegex(p) {
    const toks = p.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean).filter(x => !["a", "an", "the"].includes(x));
    const pron = ["my", "your", "someone", "something", "someone's", "their", "his", "her", "our", "one's"];
    const parts = toks.map(t => pron.includes(t) ? "\\w+(?:'s)?" : t.length > 4 ? t.slice(0, t.length - 2) + "\\w*" : t + "\\w*");
    return new RegExp("\\b" + parts.join("\\W+(?:\\w+\\W+)?") + "\\b", "i");
  }
  function analyse(text, seconds, required, hintList) {
    const w = words(text), n = w.length, mins = Math.max(seconds, 1) / 60;
    const lower = " " + w.join(" ") + " ";
    let fill = 0; FILLERS.forEach(f => { const m = lower.match(new RegExp(" " + f + " ", "g")); if (m) fill += m.length; });
    const content = w.filter(x => !STOP.has(x) && x.length > 2);
    const freq = {}; content.forEach(x => freq[x] = (freq[x] || 0) + 1);
    const repeats = Object.entries(freq).filter(([k, v]) => v >= 4 && SYN[k]).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const veryCount = (lower.match(/\bvery\b/g) || []).length; if (veryCount >= 4 && !repeats.find(r => r[0] === "very")) repeats.unshift(["very", veryCount]);
    const used = hintList.filter(h => phraseRegex(h).test(text));
    const sample = w.slice(0, 100);
    return { words: n, wpm: Math.round(n / mins), fillers: fill, fillerRate: n ? +(fill * 100 / n).toFixed(1) : 0, ttr: sample.length ? +(new Set(sample).size / sample.length).toFixed(2) : 0, repeats, used, seconds: Math.round(seconds), required };
  }
  function feedback(m, part, asr, pauses) {
    const fb = [];
    const ratio = m.seconds / m.required;
    if (ratio < CFG.MIN_RATIO) fb.push(["bad", `You spoke for ${fmt(m.seconds)}, which is under ${Math.round(CFG.MIN_RATIO * 100)}% of the target (${fmt(m.required)}). This attempt does not count yet – try to extend each answer with a reason and an example.`]);
    else if (ratio < 0.9) fb.push(["warn", `You spoke for ${fmt(m.seconds)} out of ${fmt(m.required)}. Aim to use the full time: add one more detail, example or personal experience.`]);
    else fb.push(["ok", `Good length: ${fmt(m.seconds)} of speaking.`]);
    if (asr && m.words > 20) {
      if (m.wpm < 100) fb.push(["warn", `Your speed was about ${m.wpm} words per minute. Fluent C1 speakers are usually around 110–160. Try preparing two or three key phrases so you pause less to search for words.`]);
      else if (m.wpm > 180) fb.push(["warn", `Your speed was about ${m.wpm} words per minute, which may be too fast to follow. Slow down at key points and stress the important words.`]);
      else fb.push(["ok", `Your speed (about ${m.wpm} words per minute) is in a natural range.`]);
      if (m.fillerRate > 5) fb.push(["warn", `You used about ${m.fillerRate} fillers per 100 words. Replace "um / like / you know" with a short silent pause or a planning phrase such as "Let me think…" or "That's a tricky question, but…".`]);
      if (pauses >= 3) fb.push(["warn", `There were ${pauses} long pauses. Use linking phrases ("What's more…", "On top of that…", "The reason is…") to keep going.`]);
      m.repeats.forEach(([wd, c]) => fb.push(["warn", `You said "${wd}" ${c} times. Try: ${SYN[wd]}.`]));
      if (m.ttr && m.ttr < 0.5 && m.words >= 80) fb.push(["warn", "Your vocabulary range was quite narrow in the first 100 words. Use the hint phrases and paraphrase instead of repeating the same words."]);
      if (m.used.length) fb.push(["ok", `You used ${m.used.length} hint phrase(s): ${m.used.join("; ")}.`]);
      else fb.push(["warn", "You did not use any of the hint phrases. Next time, choose two and build your answer around them."]);
      if (part === 2) fb.push(["tip", "Part 2 check: did you cover every bullet point and finish with the 'explain' part?"]);
      if (part === 3) fb.push(["tip", "Part 3 check: did you give a clear opinion, a reason, an example and, ideally, the other side of the argument?"]);
    } else if (!asr) fb.push(["tip", "Speech-to-text was off, so only the length was checked. Listen to your recording and compare it with the hint phrases."]);
    else fb.push(["warn", "Very few words were recognised. Check your microphone and speak a little closer to it. (Fluency figures are skipped.)"]);
    fb.push(["tip", "Note: the speech recogniser can mishear Vietnamese accents and often drops 'um/uh', so treat these numbers as a guide, not a mark."]);
    return fb;
  }

  /* ---------- router ---------- */
  function go(view, arg) { window.scrollTo(0, 0); ({ home, history, settings, practice: practiceSetup }[view] || home)(arg); }
  /* browser Back/Forward: each screen gets a history entry */
  let curView = null, popping = false, leavePractice = null;
  function mark(view) {
    curView = view;
    if (popping) return;
    const st = history_.state;
    if (!st || !st.view) history_.replaceState({ view }, "", "#" + view);
    else if (st.view !== view) history_.pushState({ view }, "", "#" + view);
  }
  const history_ = window.history;
  window.addEventListener("popstate", async e => {
    const target = (e.state && e.state.view) || "home";
    if (!S.user) return;
    if (curView === "practice" && leavePractice) {
      if (!confirmBox("Leave this attempt? It will not be saved.")) { history_.pushState({ view: "practice" }, "", "#practice"); return; }
      await leavePractice(); leavePractice = null;
    }
    closeModal();
    popping = true;
    try { go(target === "practice" ? "home" : target); } finally { popping = false; }
    if (target === "practice") history_.replaceState({ view: "home" }, "", "#home");
  });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-go]"); if (b) { if (rec) return toast("Finish or cancel the current attempt first."); go(b.dataset.go); }
  });
  $("#logoutBtn").addEventListener("click", () => { if (rec) return; if (confirmBox("Log out? Your log stays saved on this device.")) { S.user = null; save(); boot(); } });
  function confirmBox(q) { return window.confirm(q); }
  $("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });

  /* ---------- login ---------- */
  function login() {
    $("#nav").classList.add("hidden");
    app.innerHTML = `<div class="card"><h1>Welcome to C1 Speaking Lab</h1>
      <p class="muted">Self-study speaking practice for the final oral exam (Part 1–3). Use <b>Chrome</b> or <b>Edge</b> on a laptop or Android phone and allow the microphone.</p>
      ${online() ? "" : `<div class="warnbox">Demo mode: no Google Sheets link is set, so your log is saved only in this browser.</div>`}
      <label>Student ID</label><input id="sid" autocomplete="username">
      ${online() ? `<label>PIN (from your lecturer)</label><input id="pin" type="password" inputmode="numeric" autocomplete="current-password">`
        : `<label>Class</label><select id="cls">${CFG.DEMO_CLASSES.map(c => `<option>${esc(c)}</option>`).join("")}</select><label>Full name</label><input id="nm">`}
      <button class="btn" id="go">Log in</button><span id="err" class="muted"></span></div>`;
    $("#go").onclick = async () => {
      const sid = $("#sid").value.trim(); if (!sid) return ($("#err").textContent = "Please enter your student ID.");
      let user;
      if (online()) {
        $("#err").textContent = "Checking…";
        const pin = $("#pin").value.trim();
        try {
          const r = await fetch(CFG.APPS_SCRIPT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "login", studentId: sid, pin }) }).then(x => x.json());
          if (!r.ok) return ($("#err").textContent = r.error || "Student ID or PIN is incorrect.");
          user = { studentId: sid, pin, name: r.name, classCode: r.classCode, className: r.className, startDate: r.startDate, weeks: r.weeks, perWeek: r.perWeek };
          if (S.user && S.user.studentId !== sid) { S.sessions = []; S.reflections = []; S.queue = []; }
          if (r.sessions) S.sessions = mergeById(S.sessions, r.sessions);
          if (r.reflections) S.reflections = mergeById(S.reflections, r.reflections);
          if (r.consent != null) user.consent = r.consent;
        } catch (e) { return ($("#err").textContent = "Cannot reach the server. Check your internet connection."); }
      } else {
        if (S.user && S.user.studentId !== sid) { S.sessions = []; S.reflections = []; S.queue = []; }
        user = { studentId: sid, name: $("#nm").value.trim(), classCode: $("#cls").value };
      }
      user.code = await researchCode(sid);
      const prev = S.user && S.user.studentId === sid ? S.user : {};
      S.user = Object.assign({}, prev, user); save();
      if (S.user.consent == null) consentModal(); else home();
    };
  }
  function mergeById(a, b) { const m = new Map(); a.concat(b).forEach(x => m.set(x.id, Object.assign({}, m.get(x.id) || {}, x))); return [...m.values()]; }

  function consentModal(fromSettings) {
    modal(`<h2>Phiếu đồng ý tham gia nghiên cứu</h2>
      <p>Giảng viên học phần đang thực hiện một nghiên cứu về việc tự luyện nói và sự tự tin khi nói tiếng Anh. Nếu em đồng ý, các số liệu luyện tập (số lượt, thời lượng, tốc độ nói, transcript, tự đánh giá, phản tư) sẽ được dùng cho nghiên cứu dưới dạng <b>ẩn danh</b> (mã ${esc(S.user.code)}).</p>
      <ul><li>Đồng ý hay không <b>không ảnh hưởng</b> đến điểm. Em vẫn dùng web bình thường.</li>
      <li>File ghi âm chỉ lưu trên máy em, web không tải lên.</li>
      <li>Khi bật chuyển giọng nói thành chữ, trình duyệt có thể gửi âm thanh tới máy chủ nhận dạng giọng nói của trình duyệt. Em có thể tắt chức năng này trong Settings.</li>
      <li>Em có thể rút lại sự đồng ý bất cứ lúc nào trong Settings.</li></ul>
      <button class="btn" id="cYes">Em đồng ý tham gia</button><button class="btn ghost" id="cNo">Em không tham gia nghiên cứu</button>`);
    const set = v => { S.user.consent = v; save(); send("consent", { consent: v, code: S.user.code, time: Date.now() }); closeModal(); fromSettings ? settings() : home(); };
    $("#cYes").onclick = () => set(true); $("#cNo").onclick = () => set(false);
  }

  /* ---------- home ---------- */
  function home() {
    mark("home"); leavePractice = null;
    $("#nav").classList.remove("hidden");
    const { n, pts } = score(); const cw = currentWeek(); const { list, filled } = assignWeeks();
    const lateWeeks = new Set(list.filter(x => x.late).map(x => x.week));
    let rows = "";
    for (let w = 1; w <= nWeeks(); w++) {
      const wi = weekInfo(w), f = filled[w] || 0, now = Date.now();
      let st;
      if (f >= perWeek()) st = lateWeeks.has(w) ? `<span class="pill late">Done (late)</span>` : `<span class="pill ok">Done</span>`;
      else if (now > wi.due) st = `<span class="pill late">Late · ${f}/${perWeek()}</span>`;
      else if (now >= wi.start) st = `<span class="pill open">${f}/${perWeek()}</span>`;
      else st = `<span class="pill future">${f}/${perWeek()}</span>`;
      const refl = S.reflections.find(r => r.week === w);
      const canRefl = f >= perWeek() || now > wi.end;
      rows += `<tr><td><b>Week ${w}</b><br><span class="muted">${dstr(wi.start)}</span></td><td>${esc(BANK.weeks[w] || "")}</td><td>${st}<br><span class="muted">due ${dstr(wi.due)}</span></td>
        <td>${refl ? `<span class="pill ok">Reflection done</span>` : canRefl ? `<button class="btn small" data-refl="${w}">Write reflection</button>` : `<span class="muted">after 2 attempts</span>`}</td></tr>`;
    }
    const post = CFG.SURVEY_POST_URL && cw >= CFG.SURVEY_POST_FROM_WEEK;
    app.innerHTML = `
      <div class="card"><h1>Hello${S.user.name ? ", " + esc(S.user.name) : ""}</h1>
        <p class="muted">${esc(S.user.className || S.user.classCode || "")} · Week ${cw} of ${nWeeks()}: ${esc(BANK.weeks[cw] || "")} · Research code: <b>${esc(S.user.code)}</b></p>
        ${CFG.SURVEY_PRE_URL || post ? `<div class="okbox">${CFG.SURVEY_PRE_URL ? `<a class="btn small" target="_blank" rel="noopener" href="${esc(CFG.SURVEY_PRE_URL)}">Start-of-course survey</a>` : ""}${post ? `<a class="btn small" target="_blank" rel="noopener" href="${esc(CFG.SURVEY_POST_URL)}">End-of-course survey</a>` : ""} <span class="muted">About 5 minutes. Use the same student ID you log in with.</span></div>` : ""}
        <div class="stats" style="margin-top:12px">
          <div class="stat"><b>${n}/${CFG.TARGET}</b><span>valid attempts</span></div>
          <div class="stat"><b>${pts.toFixed(1)}/10</b><span>self-study score (0.5 per attempt)</span></div>
          <div class="stat"><b>${lateWeeks.size}</b><span>weeks completed late</span></div>
          <div class="stat"><b>${S.reflections.length}</b><span>weekly reflections</span></div>
        </div>
        <div class="progress" style="margin-top:10px"><div style="width:${Math.min(100, n / CFG.TARGET * 100)}%"></div></div>
        ${S.queue.length && online() ? `<p class="muted">${S.queue.length} item(s) waiting to sync. They will be sent when you are online.</p>` : ""}
      </div>
      <div class="card"><h2>Practise now</h2><p class="muted">Each week: ${perWeek()} attempts. You have two weeks before a week counts as late; late attempts still count.</p>
        <label>Topic</label><select id="wk">${Array.from({ length: nWeeks() }, (_, i) => i + 1).map(w => `<option value="${w}" ${w === cw ? "selected" : ""}>Week ${w} – ${esc(BANK.weeks[w])}</option>`).join("")}</select>
        <div class="modes" style="margin-top:12px">
          <button class="mode" data-mode="1"><b>Part 1 · Warm-up</b><span class="muted">3 short questions · about 30–40 s each</span></button>
          <button class="mode" data-mode="2"><b>Part 2 · Long turn</b><span class="muted">1 cue card · 1 min to prepare</span></button>
          <button class="mode" data-mode="3"><b>Part 3 · Discussion</b><span class="muted">2 extended questions · up to 2 min each</span></button>
          <button class="mode" data-mode="full"><b>Full mock test</b><span class="muted">Part 1 + 2 + 3 in one go, as in the final exam</span></button>
        </div>
        <label>Part 2 timing</label><select id="p2mode"><option value="final">Final exam 711005 (1 min prep · 3–5 min talk)</option><option value="ielts">IELTS (1 min prep · 1–2 min talk)</option></select>
      </div>
      <div class="card"><h2>My weekly plan</h2><table class="weeks"><tr><th>Week</th><th>Topic</th><th>Status</th><th>Reflection</th></tr>${rows}</table></div>`;
    app.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => practiceSetup({ mode: b.dataset.mode, week: +$("#wk").value, p2: $("#p2mode").value }));
    app.querySelectorAll("[data-refl]").forEach(b => b.onclick = () => reflectionModal(+b.dataset.refl));
    flushQueue();
  }

  /* ---------- weekly reflection ---------- */
  const RQ = ["What did you practise this week, and what went well?", "What was the most difficult part for you, and why?", "Look at your numbers (length, speed, fillers, hint phrases). What changed compared with last week?", "What will you do differently next week?"];
  function reflectionModal(w) {
    const mine = S.sessions.filter(s => s.valid && assignWeeks().list.find(x => x.s.id === s.id && x.week === w));
    const avg = k => mine.length ? Math.round(mine.reduce((a, s) => a + (s.m[k] || 0), 0) / mine.length * 10) / 10 : "–";
    modal(`<h2>Week ${w} reflection</h2><p class="muted">${esc(BANK.weeks[w])} · ${mine.length} attempt(s) this week · average speed ${avg("wpm")} wpm · fillers ${avg("fillerRate")}/100 words. You may write in English or Vietnamese.</p>
      ${RQ.map((q, i) => `<label>${i + 1}. ${q}</label><textarea id="rq${i}"></textarea>`).join("")}
      <label>How confident do you feel about speaking English this week? (1 = not at all, 5 = very)</label>
      <select id="rconf">${[1, 2, 3, 4, 5].map(x => `<option>${x}</option>`).join("")}</select>
      <p><button class="btn" id="rsave">Save reflection</button><button class="btn ghost" id="rcancel">Cancel</button></p>`);
    $("#rcancel").onclick = closeModal;
    $("#rsave").onclick = () => {
      const ans = RQ.map((_, i) => $("#rq" + i).value.trim());
      if (ans.some(a => a.length < 10)) return toast("Please answer every question (at least one full sentence).");
      const r = { id: "R" + Date.now(), week: w, answers: ans, confidence: +$("#rconf").value, time: Date.now() };
      S.reflections.push(r); save(); send("reflection", Object.assign({}, r, { code: S.user.code })); closeModal(); toast("Reflection saved."); home();
    };
  }

  /* ---------- practice ---------- */
  function practiceSetup(o) {
    const w = o.week; const plan = []; let card = null;
    const p1 = () => pick(items(1, w), 3).forEach(q => plan.push({ part: 1, q, limit: 40, target: 30 }));
    const p2 = () => { card = pick(items(2, w), 1)[0]; plan.push({ part: 2, q: card, prep: 60, limit: o.p2 === "ielts" ? 120 : 300, target: o.p2 === "ielts" ? 120 : 180 }); };
    const p3 = () => { if (!card) card = pick(items(2, w), 1)[0]; p3For(card, w, 2).forEach(q => plan.push({ part: 3, q, limit: 120, target: 90 })); };
    if (o.mode === "1") p1(); else if (o.mode === "2") p2(); else if (o.mode === "3") p3(); else { p1(); p2(); p3(); }
    runPractice({ mode: o.mode, week: w, p2: o.p2, plan, card });
  }

  function runPractice(P) {
    let idx = -1, timer = null, hintsOpened = 0, ideasOpened = 0, notes = "", qShown = 0, tPaused = false;
    const canShow = P.mode !== "full";
    const required = P.plan.reduce((a, s) => a + s.target, 0);
    const allHints = new Set();
    const parts = [...new Set(P.plan.map(s => s.part))];
    app.innerHTML = `<div class="card" id="stage"></div><div class="card"><div class="muted">Live transcript (for self-checking only)</div><div class="live" id="live">${S.settings.asr && SR ? "…" : "Speech-to-text is off or not supported in this browser. Your recording still counts."}</div>
      <p><button class="btn red small" id="cancel">Cancel attempt</button></p></div>`;
    mark("practice");
    leavePractice = async () => { clearInterval(timer); stopSay(); await stopRecording(); };
    $("#cancel").onclick = async () => { if (confirmBox("Cancel this attempt? It will not be saved.")) { clearInterval(timer); stopSay(); await stopRecording(); home(); } };

    const canRedo = P.mode !== "full";
    async function redo() {
      clearInterval(timer); stopSay();
      await stopRecording();
      toast("Starting again with the same questions. Only the attempt you save counts.");
      runPractice(Object.assign({}, P, { retakes: (P.retakes || 0) + 1 }));
    }
    function hintBox(step) {
      const h = hintsFor(step.part, step.part === 3 && P.card ? Object.assign({}, step.q, { week: P.card.week }) : step.q);
      h.vocab.forEach(v => allHints.add(v));
      const ih = ideasHtml(step);
      return `<button class="btn ghost small" id="hbtn">Show vocabulary</button>${ih ? ` <button class="btn ghost small" id="ibtn">💡 Answer ideas</button>` : ""}${ih ? `<div class="hints hidden" id="ibox"><b>Answer ideas</b>${ih}</div>` : ""}<div class="hints hidden" id="hbox">
        <b>Ideas &amp; vocabulary</b><div>${h.vocab.map(v => `<span class="chip">${esc(v)}</span>`).join("")}</div>
        <b>Sentence patterns${h.skill ? " · " + esc(h.skill.replace(/\s*\(U\d\)/, "")) : ""}</b><ul>${h.pat.map(p => `<li>${esc(p)}</li>`).join("")}</ul></div>`;
    }
    function ideasHtml(step) {
      const I = window.IDEAS || {}, id = step.q.id;
      const opt = o => `<li><b>${esc(o[0])}</b> – ${esc(o[1])}${o[2] ? `<br><span class="muted">e.g. ${esc(o[2])}</span>` : ""}</li>`;
      if (step.part === 2) {
        const st = (I.p2 || {})[id]; if (!st) return "";
        const bl = step.q.bullets || [];
        return `<p class="muted">Pick ONE story and make it your own – change the details to fit your life.</p>` + st.map((x, i) => `<div class="idea"><b>Option ${i + 1}: ${esc(x[0])}</b><ul>${x[1].map((t, j) => `<li>${bl[j] ? `<span class="muted">${esc(bl[j].replace(/^and explain /, "explain ").replace(/[.\s]+$/, ""))}:</span> ` : ""}${esc(t)}</li>`).join("")}</ul></div>`).join("") +
          `<p class="muted"><b>Shape your talk:</b> 1) say what/who you will talk about → 2) background (when, where, who) → 3) the main details, with one specific example → 4) feelings and why it matters to you.</p>`;
      }
      const o = (I["p" + step.part] || {})[id]; if (!o) return "";
      return `<p class="muted">Choose one direction, then add a reason and an example from your own life. Use keywords – do not read out sentences.</p><ul>${o.map(opt).join("")}</ul>` +
        (step.part === 3 ? `<p class="muted">Stronger answer: state your view → explain why → give an example → add a contrast or condition (“However, …”, “It depends on …”).</p>` : `<p class="muted">Aim for 2–3 sentences: answer → reason → example.</p>`);
    }
    function bindHint() {
      const b = $("#hbtn"); if (b) b.onclick = () => { $("#hbox").classList.toggle("hidden"); hintsOpened++; };
      const c = $("#ibtn"); if (c) c.onclick = () => { $("#ibox").classList.toggle("hidden"); hintsOpened++; ideasOpened++; };
    }
    function qHtml(step) {
      const q = step.q;
      if (step.part === 2) return `<div class="cue"><div class="question">${esc(q.text)}</div><div>You should say:<ul>${(q.bullets || []).map(b => `<li>${esc(b)}</li>`).join("")}</ul></div></div>`;
      return `<div class="question">${esc(q.text)}</div>`;
    }
    async function next() {
      clearInterval(timer); idx++;
      if (idx >= P.plan.length) return finish();
      const step = P.plan[idx]; const st = $("#stage");
      const label = `Part ${step.part} · ${idx + 1}/${P.plan.length}`;
      if (step.part === 2 && step.prep) {
        if (rec) pauseRecording();
        let left = step.prep;
        st.innerHTML = `<div class="phase">${label} · Preparation</div>${qHtml(step)}<div class="timer" id="tm">${fmt(left)}</div>
          <label>Notes (keywords only)</label><textarea id="notes"></textarea>${P.mode === "full" ? "" : hintBox(step)}<p><button class="btn" id="startTalk">Start speaking now</button></p>`;
        bindHint();
        const startTalk = () => { notes = $("#notes").value; speak(step, label); };
        $("#startTalk").onclick = startTalk;
        timer = setInterval(() => { left--; $("#tm").textContent = fmt(left); if (left <= 0) { clearInterval(timer); startTalk(); } }, 1000);
        return;
      }
      if (!rec || idx === 0) {
        const listenFirst = step.part !== 2 && TTS;
        st.innerHTML = listenFirst
          ? `<div class="phase">${label}</div><div class="qhidden">🎧 You will <b>hear</b> each question instead of reading it, as in a real speaking test.${canShow ? " If you need to, you can show the question on screen after listening." : " In the mock test the questions stay hidden until you finish."}</div>
            <p class="muted">Turn your volume up. Press Start: the question is read aloud, then the microphone turns on and the timer starts. Headphones help stop the question being picked up by the microphone.</p>${P.mode === "full" ? "" : hintBox(step)}<p><button class="btn" id="startTalk">▶ Start</button></p>`
          : `<div class="phase">${label}</div>${qHtml(step)}${P.mode === "full" ? "" : hintBox(step)}<p><button class="btn" id="startTalk">🎙 Start speaking</button></p><p class="muted">The microphone starts when you press the button. Answer as you would in the exam.</p>`;
        bindHint(); $("#startTalk").onclick = () => speak(step, label);
      } else speak(step, label);
    }
    async function speak(step, label) {
      clearInterval(timer);
      const listen = step.part !== 2 && TTS;
      const startMic = async () => { if (!rec) await startRecording(); else resumeRecording(); };
      const micFail = e => { $("#stage").innerHTML = `<div class="warnbox">Microphone not available: ${esc(e.message)}. Please allow microphone access and use Chrome or Edge.</div><button class="btn" data-go="home">Back</button>`; };
      if (listen) { if (rec) pauseRecording(); }
      else { try { await startMic(); } catch (e) { return micFail(e); } }
      let t = 0; tPaused = false;
      const hb = P.mode === "full" ? "" : hintBox(step);
      const qArea = listen
        ? `<div id="qa"><div class="qhidden">🎧 Question ${P.plan.filter((s, i) => i <= idx && s.part === step.part).length} – listen carefully</div></div>
           <p><button class="btn ghost small" id="rep">🔊 Listen again</button> ${canShow ? `<button class="btn ghost small" id="show">👁 Show question</button>` : ""}</p>`
        : qHtml(step);
      $("#stage").innerHTML = `<div class="phase" id="ph">${listen ? "🔊 " + label + " · Listening…" : `<span class="rec-dot"></span>${label} · Speaking`}</div>${qArea}
        ${step.part === 2 && notes ? `<p class="muted">Your notes: ${esc(notes)}</p>` : ""}
        <div class="timer" id="tm">0:00</div><div class="muted">Target ${fmt(step.target)} · maximum ${fmt(step.limit)}</div>${hb}
        <p><button class="btn" id="done">${idx + 1 < P.plan.length ? "Next question →" : "Finish"}</button>${canRedo ? ` <button class="btn ghost small" id="redo">↺ Start again</button>` : ""}</p>`;
      bindHint();
      $("#done").onclick = () => { stopSay(); next(); };
      if ($("#redo")) $("#redo").onclick = () => { if (confirmBox("Discard this attempt and start again with the same questions?")) redo(); };
      const speaking = () => { const ph = $("#ph"); if (ph) ph.innerHTML = `<span class="rec-dot"></span>${label} · Speaking`; };
      const tick = () => { if (tPaused) return; t++; const el = $("#tm"); if (!el) return; el.textContent = fmt(t); el.classList.toggle("warn", t >= step.limit - 10); if (t >= step.limit) next(); };
      if (listen) {
        const rb = $("#rep"), sb = $("#show"), db = $("#done");
        const busy = on => { [rb, sb, db].forEach(x => x && (x.disabled = on)); };
        if (sb) sb.onclick = () => { $("#qa").innerHTML = qHtml(step); qShown++; sb.remove(); };
        busy(true); await say(step.q.text, step.q.id); busy(false);
        if (P.plan[idx] !== step) return;
        try { await startMic(); } catch (e) { return micFail(e); }
        rec.onUpdate = () => { $("#live").textContent = (rec.finals.join(" ") + " " + rec.interim).trim() || "…"; };
        speaking();
        rb.onclick = async () => {
          tPaused = true; pauseRecording(); busy(true); const ph = $("#ph"); if (ph) ph.innerHTML = `🔊 ${label} · Listening again… (timer paused)`;
          await say(step.q.text, step.q.id);
          if (P.plan[idx] !== step) return;
          busy(false); resumeRecording(); speaking(); tPaused = false;
        };
      } else {
        rec.onUpdate = () => { $("#live").textContent = (rec.finals.join(" ") + " " + rec.interim).trim() || "…"; };
      }
      timer = setInterval(tick, 1000);
    }
    async function finish() {
      clearInterval(timer);
      $("#stage").innerHTML = `<div class="phase">Saving…</div>`;
      const r = await stopRecording(); if (!r) return home();
      const audioURL = URL.createObjectURL(r.blob);
      $("#stage").innerHTML = `<h2>Check your transcript</h2><p class="muted">The recogniser may mishear you. Correct obvious mistakes so the feedback is fairer – do not add things you did not say.</p>
        <audio controls src="${audioURL}" style="width:100%"></audio><p><a class="btn ghost small" href="${audioURL}" download="speaking_${esc(S.user.studentId)}_${Date.now()}.webm">Download my recording</a></p>
        <textarea id="tx" style="min-height:140px">${esc(r.transcript)}</textarea><p><button class="btn" id="analyse">See feedback</button>${canRedo ? ` <button class="btn ghost" id="redo2">↺ Try again (same questions)</button>` : ""}</p>
        ${canRedo ? `<p class="muted">Not happy with it? Listen, then try again as many times as you like. Only the attempt you save is logged and counted.</p>` : ""}`;
      $("#live").parentElement.classList.add("hidden");
      $("#analyse").onclick = () => results(r, $("#tx").value.trim(), audioURL);
      if ($("#redo2")) $("#redo2").onclick = () => { toast("Starting again with the same questions."); runPractice(Object.assign({}, P, { retakes: (P.retakes || 0) + 1 })); };
    }
    function results(r, edited, audioURL) {
      const mainPart = P.mode === "full" ? 0 : +P.mode;
      const m = analyse(edited, r.seconds, required, [...allHints]);
      const fb = feedback(m, mainPart, r.asr && edited.length > 0, r.pauses);
      const valid = r.seconds >= CFG.MIN_RATIO * required;
      const hasP2 = P.plan.some(s => s.part === 2);
      const mtxt = hasP2 && P.card && ((window.MODELS || {})[P.card.id] || BANK.modelAnswers[P.card.id]);
      const hlData = hasP2 && P.card && (window.MODEL_HL || {})[P.card.id];
      const markPar = par => {
        if (!hlData) return esc(par);
        const hits = [];
        [["v", hlData.v], ["l", hlData.l], ["g", hlData.g]].forEach(([c, list]) => (list || []).forEach(ph => { const i = par.indexOf(ph); if (i >= 0) hits.push([i, i + ph.length, c]); }));
        hits.sort((x, y) => x[0] - y[0] || (y[1] - y[0]) - (x[1] - x[0]));
        let out = "", pos = 0;
        for (const [a, b, c] of hits) { if (a < pos) continue; out += esc(par.slice(pos, a)) + `<mark class="hl hl-${c}">${esc(par.slice(a, b))}</mark>`; pos = b; }
        return out + esc(par.slice(pos));
      };
      const legend = hlData ? `<div class="hl-legend"><label><input type="checkbox" id="hlOn" checked> Highlight useful language</label>
          <span><mark class="hl hl-v">Vocabulary</mark> less common words &amp; collocations</span>
          <span><mark class="hl hl-l">Linking</mark> organising and connecting ideas</span>
          <span><mark class="hl hl-g">Grammar range</mark> complex structures (relative clauses, conditionals, past perfect, contrast)</span></div>` : "";
      const model = mtxt ? `<p class="muted">Sample answer, about 2–2½ minutes (≈280 words). The personal details are invented. For the 3–5 minute final exam, add a second example or a short reflection.</p>${legend}<div id="modelText">` + String(mtxt).split(/\n\n+/).map(par => `<p>${markPar(par)}</p>`).join("") + `</div>` : "";
      const crit = [["content", "Content", "Answers every part of the question and develops ideas fully"], ["coherence", "Coherence & fluency", "Speaks at length, links ideas logically, little hesitation"], ["pronunciation", "Pronunciation", "Clear, natural stress and intonation; easy to understand"], ["vocabulary", "Vocabulary", "Wide, precise range incl. less common words and collocations"], ["grammar", "Grammar", "Varied complex structures, mostly error-free"]];
      const qList = `<details class="qlist" ${P.mode === "full" ? "open" : ""}><summary><b>${P.mode === "full" ? "The questions in this mock test" : "Questions in this attempt"}</b></summary><ol>${P.plan.map(s => `<li><span class="muted">Part ${s.part}:</span> ${esc(s.q.text)}${s.part === 2 && s.q.bullets ? `<ul>${s.q.bullets.map(b => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}</li>`).join("")}</ol></details>`;
      $("#stage").innerHTML = `<h2>Feedback</h2>${qList}
        <div class="stats"><div class="stat"><b>${fmt(m.seconds)}</b><span>speaking time (target ${fmt(required)})</span></div>
        <div class="stat"><b>${m.words}</b><span>words recognised</span></div><div class="stat"><b>${m.words > 20 ? m.wpm : "–"}</b><span>words per minute</span></div>
        <div class="stat"><b>${m.words > 20 ? m.fillerRate : "–"}</b><span>fillers per 100 words</span></div><div class="stat"><b>${m.used.length}</b><span>hint phrases used</span></div></div>
        <div class="${valid ? "okbox" : "warnbox"}" style="margin-top:10px">${valid ? "This attempt counts towards your 20 attempts." : "This attempt is too short to count, but you can still save it for your own record."}</div>
        <ul class="fb">${fb.map(([k, t]) => `<li>${k === "ok" ? "✅" : k === "bad" ? "⛔" : k === "warn" ? "⚠️" : "💡"} ${esc(t)}</li>`).join("")}</ul>
        ${allHints.size ? `<h3>Hint phrases</h3><div>${[...allHints].map(h => `<span class="chip ${m.used.includes(h) ? "used" : ""}">${esc(h)}</span>`).join("")}</div>` : ""}
        ${hasP2 ? `<h3>Model answer</h3>${model ? `<details><summary>Show a C1 model answer for this cue card (compare it with your transcript)</summary><div class="hints">${model}</div></details>` : `<p class="muted">A model answer for this cue card will be added soon.</p>`}` : ""}
        <h2 style="margin-top:18px">Self-assessment</h2><p class="muted">Score yourself on the five criteria of the final-exam rubric (0–2 each). Listen to your recording first.</p>
        ${crit.map(([k, n, d]) => `<div class="crit"><div><b>${n}</b><small>${d}</small></div><select id="sa_${k}">${["", "0", "0.5", "1", "1.5", "2"].map(v => `<option value="${v}">${v === "" ? "–" : v}</option>`).join("")}</select></div>`).join("")}
        <label>How confident did you feel during this attempt? (1–5)</label><select id="conf"><option value="">–</option>${[1, 2, 3, 4, 5].map(x => `<option>${x}</option>`).join("")}</select>
        <label>One goal for your next attempt</label><input id="goal" placeholder="e.g. Use two hint phrases and give an example for every answer">
        <p><button class="btn" id="saveS">Save to my log</button>${canRedo ? ` <button class="btn ghost" id="redo3">↺ Try again instead (don't save)</button>` : ""}</p>`;
      if ($("#redo3")) $("#redo3").onclick = () => runPractice(Object.assign({}, P, { retakes: (P.retakes || 0) + 1 }));
      if ($("#hlOn")) $("#hlOn").onchange = e => $("#modelText").classList.toggle("hl-off", !e.target.checked);
      $("#saveS").onclick = () => {
        const sa = {}; for (const [k] of crit) { const v = $("#sa_" + k).value; if (v === "") return toast("Please complete all five self-assessment scores."); sa[k] = +v; }
        const conf = $("#conf").value, goal = $("#goal").value.trim();
        if (!conf || goal.length < 5) return toast("Please add your confidence rating and one goal.");
        const sess = { id: "S" + Date.now(), time: Date.now(), week: P.week, mode: P.mode, p2timing: P.plan.some(s => s.part === 2) ? P.p2 : "", items: P.plan.map(s => s.q.id).join(" "), required, seconds: Math.round(r.seconds), valid, asr: r.asr, transcriptRaw: r.transcript, transcript: edited, edited: edited !== r.transcript, hintsOpened, ideasOpened, qShown, m: { words: m.words, wpm: m.wpm, fillers: m.fillers, fillerRate: m.fillerRate, ttr: m.ttr, pauses: r.pauses, hintUsed: m.used.length, hintTotal: allHints.size }, self: sa, confidence: +conf, goal };
        S.sessions.push(sess); save();
        leavePractice = null;
        const aw = assignWeeks().list.find(x => x.s.id === sess.id);
        send("session", Object.assign({}, sess, { assignedWeek: aw ? aw.week : null, late: aw ? aw.late : false, code: S.user.code }));
        toast(valid ? `Saved. ${aw && aw.week ? "Counted for week " + aw.week + (aw.late ? " (late)" : "") : ""}` : "Saved (not counted: too short).");
        home();
      };
    }
    next();
  }

  /* ---------- history ---------- */
  function history() {
    mark("history");
    const ss = S.sessions.slice().sort((a, b) => a.time - b.time);
    const { list } = assignWeeks();
    const chart = series => {
      const pts = ss.filter(s => s.m && s.m.words > 20);
      if (pts.length < 2) return `<p class="muted">The chart appears after two attempts with speech-to-text.</p>`;
      const W = 640, H = 200, pad = 36, xs = i => pad + i * (W - 2 * pad) / (pts.length - 1);
      const lines = series.map(([k, label, col, max]) => {
        const y = v => H - pad - Math.min(v, max) / max * (H - 2 * pad);
        return `<polyline fill="none" stroke="${col}" stroke-width="2" points="${pts.map((s, i) => xs(i) + "," + y(s.m[k])).join(" ")}"/>` + pts.map((s, i) => `<circle cx="${xs(i)}" cy="${y(s.m[k])}" r="3" fill="${col}"/>`).join("") + `<text x="${W - pad}" y="${y(pts[pts.length - 1].m[k]) - 6}" text-anchor="end" font-size="11" fill="${col}">${label}</text>`;
      }).join("");
      return `<svg class="chart" viewBox="0 0 ${W} ${H}"><line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="#ccc"/>${lines}<text x="${pad}" y="${H - 10}" font-size="11" fill="#666">attempt 1</text><text x="${W - pad}" y="${H - 10}" font-size="11" fill="#666" text-anchor="end">attempt ${pts.length}</text></svg>`;
    };
    app.innerHTML = `<div class="card"><h1>My log</h1>
      <h3>Speaking speed (words per minute)</h3>${chart([["wpm", "wpm", "#1f4e79", 200]])}
      <h3>Fillers per 100 words</h3>${chart([["fillerRate", "fillers", "#c62828", 15]])}</div>
      <div class="card"><table class="weeks"><tr><th>Date</th><th>Mode</th><th>Time</th><th>Words · wpm</th><th>Self</th><th>Counted for</th></tr>
      ${ss.slice().reverse().map(s => { const a = list.find(x => x.s.id === s.id); const tot = s.self ? Object.values(s.self).reduce((x, y) => x + y, 0) : "–";
        return `<tr><td>${dstr(s.time)}</td><td>${s.mode === "full" ? "Mock test" : "Part " + esc(s.mode)}<br><span class="muted">${esc(BANK.weeks[s.week])}</span></td><td>${fmt(s.seconds)}</td><td>${s.m.words} · ${s.m.words > 20 ? s.m.wpm : "–"}</td><td>${tot}/10</td>
        <td>${!s.valid ? `<span class="pill future">too short</span>` : a && a.week ? `Week ${a.week} ${a.late ? `<span class="pill late">late</span>` : `<span class="pill ok">on time</span>`}` : `<span class="pill ok">extra</span>`}</td></tr>
        <tr><td colspan="6" class="muted">Goal: ${esc(s.goal)}</td></tr>`; }).join("") || `<tr><td colspan="6" class="muted">No attempts yet.</td></tr>`}</table>
      <p><button class="btn ghost small" id="csv">Download my log (CSV)</button></p></div>`;
    $("#csv").onclick = () => {
      const head = ["date", "week", "mode", "seconds", "valid", "words", "wpm", "fillerRate", "hintUsed", "self_total", "confidence", "goal", "transcript"];
      const lines = [head.join(",")].concat(ss.map(s => [new Date(s.time).toISOString(), s.week, s.mode, s.seconds, s.valid, s.m.words, s.m.wpm, s.m.fillerRate, s.m.hintUsed, Object.values(s.self || {}).reduce((x, y) => x + y, 0), s.confidence, s.goal, s.transcript].map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")));
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv" })); a.download = `speaking_log_${S.user.studentId}.csv`; a.click();
    };
  }

  /* ---------- settings ---------- */
  function settings() {
    mark("settings");
    app.innerHTML = `<div class="card"><h1>Settings</h1>
      <label><input type="checkbox" id="asr" style="width:auto" ${S.settings.asr ? "checked" : ""}> Use speech-to-text (transcript, speed and filler feedback)</label>
      <p class="muted">${SR ? "Supported in this browser." : "Not supported in this browser – please use Chrome or Edge."} When it is on, the browser may send audio to its speech recognition service. Turning it off does not affect your score.</p>
      <h3>Research participation</h3><p>Current choice: <b>${S.user.consent ? "I agree to take part" : "I do not take part"}</b></p><button class="btn ghost small" id="chg">Change my choice</button>
      <h3>Account</h3><p class="muted">Student ID ${esc(S.user.studentId)} · ${esc(S.user.classCode || "")} · research code ${esc(S.user.code)} · ${online() ? "synced with your lecturer's Google Sheet" : "demo mode (this browser only)"}</p></div>`;
    $("#asr").onchange = e => { S.settings.asr = e.target.checked; save(); toast("Saved."); };
    $("#chg").onclick = () => consentModal(true);
  }

  function boot() { if (S.user && online() && !S.user.pin) { S.user = null; S.sessions = []; S.reflections = []; S.queue = []; save(); } if (!S.user) return login(); $("#nav").classList.remove("hidden"); if (S.user.consent == null) consentModal(); else home(); }
  window.addEventListener("online", flushQueue);
  boot();
})();
