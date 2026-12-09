const SUBJECTS = ["DSA", "OOPS", "Operating System", "Computer Networks", "LLD", "DBMS"];
const PALETTE = ["#1A73E8", "#9334E6", "#00897B", "#F9AB00", "#E53935", "#3949AB"];
const PAGE_SIZE = 50;

let allItems = [];
let freeUrlMap = {};
let activeSubject = "ALL";
let activeTab = "dashboard";
let currentPage = 1;
let charts = {};
let spreadsheetUrl = "";

const storageKey = "study_personal_os_config_v1";
const localStateKey = "study_personal_os_local_v1";
const queueKey = "study_personal_os_sync_queue_v1";

function getConfig() {
  const params = new URLSearchParams(window.location.search);
  const apiParam = params.get("api");
  if (apiParam) {
    const cfg = { url: apiParam };
    localStorage.setItem(storageKey, JSON.stringify(cfg));
    return cfg;
  }
  try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); }
  catch { return {}; }
}
function saveConfig(cfg) { localStorage.setItem(storageKey, JSON.stringify(cfg)); }

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2600);
}

function parseDurationMins(s) {
  if (!s) return 0;
  const h = (s.match(/(\d+)\s*h/) || [])[1] || 0;
  const m = (s.match(/(\d+)\s*m/) || [])[1] || 0;
  return Number(h) * 60 + Number(m);
}

function parseGvizCsv(csvText) {
  const lines = [];
  let row = [], val = "", inQuotes = false;
  for (let i = 0; i < csvText.length; i++) {
    const c = csvText[i], n = csvText[i + 1];
    if (c === '"' && inQuotes && n === '"') { val += '"'; i++; }
    else if (c === '"') { inQuotes = !inQuotes; }
    else if (c === ',' && !inQuotes) { row.push(val); val = ""; }
    else if ((c === '\n' || c === '\r') && !inQuotes) {
      if (val !== "" || row.length) { row.push(val); lines.push(row); row = []; val = ""; }
    } else { val += c; }
  }
  if (val !== "" || row.length) { row.push(val); lines.push(row); }
  return lines.slice(1).filter(r => r[0]).map((r, idx) => ({
    row: idx + 2,
    topic: r[0],
    day: r[1],
    subject: r[2],
    duration: r[3],
    status: String(r[4]).toUpperCase() === "TRUE",
    notes: r[5] || "",
    access: r[6] || "Free",
    mins: parseDurationMins(r[3]),
    link: ""
  }));
}

async function flushQueue() {
  const cfg = getConfig();
  if (!cfg.url || !cfg.url.includes("script.google.com")) return;
  const q = JSON.parse(localStorage.getItem(queueKey) || "[]");
  if (!q.length) return;
  const remaining = [];
  for (const job of q) {
    try {
      await fetch(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(job)
      });
    } catch {
      remaining.push(job);
    }
  }
  localStorage.setItem(queueKey, JSON.stringify(remaining));
}

function updateOpenSheetBtn(url) {
  const btn = document.getElementById("openSheetBtn");
  if (url) {
    btn.href = url;
    btn.classList.remove("hidden");
  } else {
    btn.classList.add("hidden");
  }
}

async function ensureFreeUrlMap() {
  if (Object.keys(freeUrlMap).length) return;
  try {
    const res = await fetch("curriculum.json");
    const base = await res.json();
    base.items.forEach(it => { if (it.freeUrl) freeUrlMap[it.row] = it.freeUrl; });
  } catch {}
}

async function loadData(silent = false) {
  await flushQueue();
  await ensureFreeUrlMap();
  const cfg = getConfig();
  const badge = document.getElementById("syncBadge");

  if (cfg.url && cfg.url.includes("script.google.com")) {
    try {
      if (!silent) badge.textContent = "Syncing from Google Sheet...";
      const sep = cfg.url.includes("?") ? "&" : "?";
      const res = await fetch(`${cfg.url}${sep}mode=json`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.items)) {
        allItems = data.items.map(it => ({ ...it, freeUrl: it.freeUrl || freeUrlMap[it.row] || "" }));
        spreadsheetUrl = data.spreadsheetUrl || "";
        updateOpenSheetBtn(spreadsheetUrl);
        badge.textContent = `Live 2-way Sync • ${allItems.length} topics • Auto-syncing`;
        renderAll();
        return;
      }
    } catch (err) {
      console.error(err);
      if (!silent) showToast("Apps Script sync failed — using local fallback");
    }
  } else if (cfg.url && cfg.url.includes("docs.google.com/spreadsheets/d/")) {
    try {
      const m = cfg.url.match(/\/d\/([a-zA-Z0-9-_]+)/);
      if (m) {
        updateOpenSheetBtn(cfg.url);
        if (!silent) badge.textContent = "Syncing from Google Sheet...";
        const csvUrl = `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv&sheet=Tracker`;
        const res = await fetch(csvUrl);
        const text = await res.text();
        allItems = parseGvizCsv(text).map(it => ({ ...it, freeUrl: freeUrlMap[it.row] || "" }));
        badge.textContent = `Read-only Sheet Sync • ${allItems.length} topics`;
        renderAll();
        return;
      }
    } catch (err) {
      console.error(err);
      if (!silent) showToast("Public Sheet sync failed — using local fallback");
    }
  }

  updateOpenSheetBtn("");
  const res = await fetch("curriculum.json");
  const base = await res.json();
  const saved = JSON.parse(localStorage.getItem(localStateKey) || "{}");
  allItems = base.items.map(it => ({
    ...it,
    status: saved[it.row]?.status ?? it.status,
    notes: saved[it.row]?.notes ?? it.notes
  }));
  badge.textContent = `Local Mode (${allItems.length} topics) • Click "Connect Sheet" for live sync`;
  renderAll();
}

async function persistChange(item, patch, quiet = false) {
  Object.assign(item, patch);
  const cfg = getConfig();

  if (cfg.url && cfg.url.includes("script.google.com")) {
    const job = { row: item.row, ...patch };
    try {
      await fetch(cfg.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(job)
      });
      if (!quiet) showToast("Synced to Google Sheet");
    } catch {
      const q = JSON.parse(localStorage.getItem(queueKey) || "[]");
      q.push(job);
      localStorage.setItem(queueKey, JSON.stringify(q));
      if (!quiet) showToast("Offline — queued for auto-sync");
    }
  } else {
    const saved = JSON.parse(localStorage.getItem(localStateKey) || "{}");
    saved[item.row] = { status: item.status, notes: item.notes };
    localStorage.setItem(localStateKey, JSON.stringify(saved));
    if (!quiet) showToast("Saved locally");
  }
  renderKpis();
  renderSubjectMatrix();
  renderCharts();
  renderUpNext();
  renderDailyTab();
}

function renderChips() {
  const container = document.getElementById("subjectChips");
  const list = ["ALL", ...SUBJECTS];
  container.innerHTML = list.map(s => `
    <button class="chip ${activeSubject === s ? "active" : ""}" data-subj="${s}">
      ${s === "ALL" ? "All Subjects" : s}
    </button>
  `).join("");
  container.querySelectorAll(".chip").forEach(btn => {
    btn.onclick = () => {
      activeSubject = btn.dataset.subj;
      currentPage = 1;
      renderAll();
    };
  });
}

function renderKpis() {
  const list = activeSubject === "ALL" ? allItems : allItems.filter(x => x.subject === activeSubject);
  const total = list.length;
  const done = list.filter(x => x.status).length;
  const rem = total - done;
  const pct = total ? ((done / total) * 100).toFixed(1) : "0.0";
  const minsTotal = list.reduce((a, b) => a + b.mins, 0);
  const minsDone = list.filter(x => x.status).reduce((a, b) => a + b.mins, 0);

  const cards = [
    ["Overall Mastery", `${pct}%`, activeSubject === "ALL" ? "Combined 6 subjects" : activeSubject],
    ["Topics Completed", `${done} / ${total}`, `${rem} remaining`],
    ["Hours Completed", `${(minsDone / 60).toFixed(1)}h`, `of ${(minsTotal / 60).toFixed(1)}h total`],
    ["Hours Remaining", `${((minsTotal - minsDone) / 60).toFixed(1)}h`, "104-day study plan"]
  ];

  document.getElementById("kpiGrid").innerHTML = cards.map(([l, v, sub]) => `
    <div class="card kpi-card">
      <div class="kpi-label">${l}</div>
      <div class="kpi-val">${v}</div>
      <div class="kpi-sub">${sub}</div>
    </div>
  `).join("");
}

function renderSubjectMatrix() {
  const tbody = document.getElementById("subjectMatrixBody");
  tbody.innerHTML = SUBJECTS.map((s, idx) => {
    const rows = allItems.filter(x => x.subject === s);
    const done = rows.filter(x => x.status).length;
    const rem = rows.length - done;
    const pct = rows.length ? (done / rows.length) * 100 : 0;
    const hrs = rows.reduce((a, b) => a + b.mins, 0) / 60;
    const hrsDone = rows.filter(x => x.status).reduce((a, b) => a + b.mins, 0) / 60;
    return `
      <tr>
        <td><strong>${s}</strong></td>
        <td>${rows.length}</td>
        <td>${done}</td>
        <td>${rem}</td>
        <td><strong>${pct.toFixed(1)}%</strong></td>
        <td>${hrs.toFixed(1)}h</td>
        <td>${hrsDone.toFixed(1)}h</td>
        <td>
          <div class="prog-track">
            <div class="prog-fill" style="width:${pct.toFixed(1)}%;background:${PALETTE[idx]};"></div>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function getThemeColors() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  return {
    text: dark ? "#E8EAED" : "#202124",
    muted: dark ? "#9AA0A6" : "#5F6368",
    remTrack: dark ? "#3C4043" : "#E8EAED",
    green: dark ? "#81C995" : "#1E8E3E",
    blue: dark ? "#8AB4F8" : "#1A73E8"
  };
}

function computeDailyStats(scope) {
  const map = {};
  for (let d = 1; d <= 104; d++) map[`Day ${d}`] = { total: 0, done: 0, minsTotal: 0, minsDone: 0 };
  scope.forEach(it => {
    if (map[it.day]) {
      map[it.day].total += 1;
      if (it.status) map[it.day].done += 1;
      map[it.day].minsTotal += it.mins;
      if (it.status) map[it.day].minsDone += it.mins;
    }
  });
  let ct = 0, cd = 0;
  const rows = [];
  for (let d = 1; d <= 104; d++) {
    const k = `Day ${d}`;
    const m = map[k];
    const hrsT = m.minsTotal / 60;
    const hrsD = m.minsDone / 60;
    ct += hrsT;
    cd += hrsD;
    rows.push({
      day: k,
      total: m.total,
      done: m.done,
      rem: m.total - m.done,
      pct: m.total ? (m.done / m.total) * 100 : 0,
      hrsTotal: Math.round(hrsT * 10) / 10,
      hrsDone: Math.round(hrsD * 10) / 10,
      cumTarget: Math.round(ct * 10) / 10,
      cumDone: Math.round(cd * 10) / 10
    });
  }
  return rows;
}

function renderCharts() {
  const tc = getThemeColors();
  const scope = activeSubject === "ALL" ? allItems : allItems.filter(x => x.subject === activeSubject);
  const done = scope.filter(x => x.status).length;
  const rem = scope.length - done;

  charts.mastery.setOption({
    title: { text: "Mastery Progress", left: "center", textStyle: { color: tc.text, fontSize: 15 } },
    tooltip: { trigger: "item", formatter: "{b}: {c} topics ({d}%)" },
    legend: { bottom: 0, textStyle: { color: tc.muted } },
    animationDuration: 900,
    animationEasing: "cubicOut",
    series: [{
      type: "pie", radius: ["55%", "78%"], padAngle: 3, itemStyle: { borderRadius: 8 },
      label: { color: tc.text, formatter: "{d}%" },
      data: [
        { value: done, name: "Completed", itemStyle: { color: tc.green } },
        { value: rem, name: "Remaining", itemStyle: { color: tc.remTrack } }
      ]
    }]
  });

  const subjStats = SUBJECTS.map(s => {
    const rows = allItems.filter(x => x.subject === s);
    return {
      name: s,
      done: rows.filter(x => x.status).length,
      rem: rows.filter(x => !x.status).length,
      hrs: Math.round((rows.reduce((a, b) => a + b.mins, 0) / 60) * 10) / 10
    };
  });

  charts.workload.setOption({
    title: { text: "Workload Hours by Subject", left: "center", textStyle: { color: tc.text, fontSize: 15 } },
    tooltip: { trigger: "item", formatter: "{b}: {c} hrs ({d}%)" },
    legend: { bottom: 0, type: "scroll", textStyle: { color: tc.muted } },
    animationDuration: 1000,
    animationEasing: "elasticOut",
    series: [{
      type: "pie", radius: ["44%", "74%"], padAngle: 2, itemStyle: { borderRadius: 6 },
      label: { color: tc.text, formatter: "{d}%" },
      data: subjStats.map((s, i) => ({
        value: s.hrs, name: s.name,
        itemStyle: { color: PALETTE[i], opacity: activeSubject === "ALL" || activeSubject === s.name ? 1 : 0.25 }
      }))
    }]
  });

  charts.subjects.setOption({
    title: { text: "Subject Progress (Completed vs Remaining)", left: "left", textStyle: { color: tc.text, fontSize: 15 } },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { right: 10, textStyle: { color: tc.muted } },
    grid: { left: 140, right: 24, top: 45, bottom: 26 },
    animationDuration: 900,
    xAxis: { type: "value", axisLabel: { color: tc.muted } },
    yAxis: { type: "category", data: subjStats.map(s => s.name), axisLabel: { color: tc.text } },
    series: [
      { name: "Completed", type: "bar", stack: "total", barWidth: 18, itemStyle: { color: tc.green, borderRadius: [0, 4, 4, 0] }, data: subjStats.map(s => s.done) },
      { name: "Remaining", type: "bar", stack: "total", barWidth: 18, itemStyle: { color: tc.remTrack, borderRadius: [0, 4, 4, 0] }, data: subjStats.map(s => s.rem) }
    ]
  });

  const dailyRows = computeDailyStats(scope);
  charts.burnup.setOption({
    title: { text: "Cumulative Hours Burnup (Day 1 – Day 104)", left: "left", textStyle: { color: tc.text, fontSize: 15 } },
    tooltip: { trigger: "axis" },
    legend: { right: 10, textStyle: { color: tc.muted } },
    grid: { left: 50, right: 24, top: 45, bottom: 30 },
    animationDuration: 1100,
    xAxis: { type: "category", data: dailyRows.map(d => d.day), axisLabel: { color: tc.muted } },
    yAxis: { type: "value", name: "Hours", axisLabel: { color: tc.muted } },
    series: [
      { name: "Target Hours", type: "line", smooth: true, showSymbol: false, lineStyle: { width: 2, color: tc.blue }, areaStyle: { opacity: 0.16, color: tc.blue }, data: dailyRows.map(d => d.cumTarget) },
      { name: "Completed Hours", type: "line", smooth: true, showSymbol: false, lineStyle: { width: 3, color: tc.green }, areaStyle: { opacity: 0.25, color: tc.green }, data: dailyRows.map(d => d.cumDone) }
    ]
  });

  if (charts.dailyCols) {
    charts.dailyCols.setOption({
      title: { text: "Daily Topics — Completed vs Remaining (Day 1 – Day 104)", left: "left", textStyle: { color: tc.text, fontSize: 15 } },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { right: 10, textStyle: { color: tc.muted } },
      grid: { left: 45, right: 20, top: 45, bottom: 32 },
      animationDuration: 900,
      xAxis: { type: "category", data: dailyRows.map(d => d.day), axisLabel: { color: tc.muted } },
      yAxis: { type: "value", axisLabel: { color: tc.muted } },
      series: [
        { name: "Completed", type: "bar", stack: "d", itemStyle: { color: tc.green }, data: dailyRows.map(d => d.done) },
        { name: "Remaining", type: "bar", stack: "d", itemStyle: { color: tc.remTrack }, data: dailyRows.map(d => d.rem) }
      ]
    });
  }
}

function renderDailyTab() {
  const scope = activeSubject === "ALL" ? allItems : allItems.filter(x => x.subject === activeSubject);
  const dailyRows = computeDailyStats(scope);
  document.getElementById("dailyBody").innerHTML = dailyRows.map(d => `
    <tr>
      <td><strong>${d.day}</strong></td>
      <td>${d.total}</td>
      <td>${d.done}</td>
      <td>${d.rem}</td>
      <td>${d.pct.toFixed(1)}%</td>
      <td>${d.hrsTotal.toFixed(1)}h</td>
      <td>${d.hrsDone.toFixed(1)}h</td>
      <td>${d.cumTarget.toFixed(1)}h</td>
      <td>${d.cumDone.toFixed(1)}h</td>
    </tr>
  `).join("");
}

function accessBadge(access, freeUrl) {
  const a = access || "Free";
  const cls = a === "Paid" ? "access-paid" : (a === "Unknown" ? "access-unknown" : "access-free");
  const freeBtn = freeUrl ? `<a class="free-link-pill" href="${freeUrl}" target="_blank" rel="noopener" title="Open free article / video">Free ↗</a>` : "";
  return `<span class="access-pill ${cls}">${a}</span>${freeBtn}`;
}

function renderUpNext() {
  const pool = (activeSubject === "ALL" ? allItems : allItems.filter(x => x.subject === activeSubject))
    .filter(x => !x.status)
    .slice(0, 6);

  document.getElementById("upNextCount").textContent = pool.length ? `Next ${pool.length} lessons` : "All caught up!";
  document.getElementById("upNextGrid").innerHTML = pool.map(it => `
    <div class="up-next-item">
      <div class="up-next-meta"><span>${it.day} • ${it.subject}</span><span>${accessBadge(it.access, it.freeUrl)} • ${it.duration}</span></div>
      <a class="up-next-link" href="${it.link || '#'}" target="_blank" rel="noopener">${it.topic}</a>
      <div class="up-next-actions">
        <span>Open lesson ↗</span>
        <button class="btn tonal" style="padding:4px 10px;font-size:11px;" data-done-row="${it.row}">Mark Done</button>
      </div>
    </div>
  `).join("") || "<p style='color:var(--md-muted)'>No pending lessons in this view.</p>";

  document.querySelectorAll("[data-done-row]").forEach(btn => {
    btn.onclick = () => {
      const it = allItems.find(x => x.row === Number(btn.dataset.doneRow));
      if (it) { persistChange(it, { status: true }); renderTable(); }
    };
  });
}

function getFilteredItems() {
  const q = document.getElementById("searchInput").value.trim().toLowerCase();
  const dayVal = document.getElementById("dayFilter").value;
  const stVal = document.getElementById("statusFilter").value;
  const accVal = document.getElementById("accessFilter").value;
  return allItems.filter(it => {
    if (activeSubject !== "ALL" && it.subject !== activeSubject) return false;
    if (dayVal !== "ALL" && it.day !== dayVal) return false;
    if (stVal === "DONE" && !it.status) return false;
    if (stVal === "PENDING" && it.status) return false;
    if (accVal !== "ALL" && (it.access || "Free") !== accVal) return false;
    if (q && !`${it.topic} ${it.day} ${it.notes}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderTable() {
  const filtered = getFilteredItems();
  document.getElementById("filteredCount").textContent = `${filtered.length} topics`;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  const slice = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const tbody = document.getElementById("trackerBody");
  tbody.innerHTML = slice.map(it => `
    <tr class="${it.status ? "done-row" : ""}">
      <td><input type="checkbox" ${it.status ? "checked" : ""} data-check-row="${it.row}" /></td>
      <td><a class="topic-link" href="${it.link || '#'}" target="_blank" rel="noopener">${it.topic}</a></td>
      <td>${it.day}</td>
      <td><span class="subj-pill">${it.subject}</span></td>
      <td>${accessBadge(it.access, it.freeUrl)}</td>
      <td>${it.duration}</td>
      <td><input class="notes-input" type="text" value="${(it.notes || "").replace(/"/g, "&quot;")}" placeholder="Add note..." data-note-row="${it.row}" /></td>
    </tr>
  `).join("");

  tbody.querySelectorAll("[data-check-row]").forEach(cb => {
    cb.onchange = () => {
      const it = allItems.find(x => x.row === Number(cb.dataset.checkRow));
      if (it) {
        persistChange(it, { status: cb.checked });
        cb.closest("tr").classList.toggle("done-row", cb.checked);
      }
    };
  });

  tbody.querySelectorAll("[data-note-row]").forEach(inp => {
    inp.onchange = () => {
      const it = allItems.find(x => x.row === Number(inp.dataset.noteRow));
      if (it) persistChange(it, { notes: inp.value });
    };
  });

  document.getElementById("pagination").innerHTML = `
    <button class="btn tonal" ${currentPage <= 1 ? "disabled" : ""} id="prevPage">Prev</button>
    <span style="font-size:13px;color:var(--md-muted)">Page ${currentPage} of ${totalPages}</span>
    <button class="btn tonal" ${currentPage >= totalPages ? "disabled" : ""} id="nextPage">Next</button>
  `;
  document.getElementById("prevPage").onclick = () => { if (currentPage > 1) { currentPage--; renderTable(); } };
  document.getElementById("nextPage").onclick = () => { if (currentPage < totalPages) { currentPage++; renderTable(); } };
}

function exportFilteredCsv() {
  const rows = getFilteredItems();
  const header = ["Topic / Lecture", "Day", "Subject", "Access", "Duration", "Status", "Notes", "Link"];
  const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [header.join(","), ...rows.map(r => [r.topic, r.day, r.subject, r.access || "Free", r.duration, r.status, r.notes, r.link].map(esc).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "study_personal_os_export.csv";
  a.click();
  showToast(`Exported ${rows.length} rows`);
}

function renderAll() {
  renderChips();
  renderKpis();
  renderSubjectMatrix();
  renderCharts();
  renderUpNext();
  renderTable();
  renderDailyTab();
}

function init() {
  charts.mastery = echarts.init(document.getElementById("chartMastery"));
  charts.workload = echarts.init(document.getElementById("chartWorkload"));
  charts.subjects = echarts.init(document.getElementById("chartSubjects"));
  charts.burnup = echarts.init(document.getElementById("chartBurnup"));
  charts.dailyCols = echarts.init(document.getElementById("chartDailyCols"));
  window.addEventListener("resize", () => Object.values(charts).forEach(c => c.resize()));

  // Tab switching
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${activeTab}`));
      setTimeout(() => Object.values(charts).forEach(c => c.resize()), 50);
    };
  });

  const daySel = document.getElementById("dayFilter");
  for (let d = 1; d <= 104; d++) {
    const opt = document.createElement("option");
    opt.value = `Day ${d}`;
    opt.textContent = `Day ${d}`;
    daySel.appendChild(opt);
  }

  ["searchInput", "dayFilter", "statusFilter", "accessFilter"].forEach(id => {
    document.getElementById(id).addEventListener("input", () => { currentPage = 1; renderTable(); });
  });

  document.getElementById("markFilteredDoneBtn").onclick = async () => {
    const pending = getFilteredItems().filter(x => !x.status);
    if (!pending.length) { showToast("All visible rows are already done"); return; }
    if (pending.length > 50 && !confirm(`Mark ${pending.length} visible topics as completed?`)) return;
    for (const it of pending) await persistChange(it, { status: true }, true);
    renderTable();
    showToast(`Marked ${pending.length} topics done`);
  };

  document.getElementById("exportCsvBtn").onclick = exportFilteredCsv;

  document.getElementById("themeBtn").onclick = () => {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    document.getElementById("themeIcon").textContent = next === "dark" ? "light_mode" : "dark_mode";
    renderCharts();
  };

  const modal = document.getElementById("connectModal");
  document.getElementById("connectBtn").onclick = () => {
    document.getElementById("sheetUrlInput").value = getConfig().url || "";
    modal.showModal();
  };
  document.getElementById("closeModalBtn").onclick = () => modal.close();
  document.getElementById("disconnectBtn").onclick = () => {
    saveConfig({});
    if (window.location.search.includes("api=")) {
      history.replaceState({}, "", window.location.pathname);
    }
    modal.close();
    loadData();
  };
  document.getElementById("copyPermLinkBtn").onclick = async () => {
    const url = document.getElementById("sheetUrlInput").value.trim() || getConfig().url;
    if (!url) { showToast("Enter a URL first"); return; }
    const perm = `${window.location.origin}${window.location.pathname}?api=${encodeURIComponent(url)}`;
    await navigator.clipboard.writeText(perm);
    showToast("Permanent bookmark link copied!");
  };
  document.getElementById("saveConnectBtn").onclick = (e) => {
    e.preventDefault();
    const url = document.getElementById("sheetUrlInput").value.trim();
    saveConfig({ url });
    modal.close();
    loadData();
  };
  document.getElementById("refreshBtn").onclick = () => loadData();

  // Auto-sync forever every 30s & on tab focus
  setInterval(() => loadData(true), 30000);
  window.addEventListener("focus", () => loadData(true));
  window.addEventListener("online", () => flushQueue().then(() => loadData(true)));

  loadData();
}

init();
