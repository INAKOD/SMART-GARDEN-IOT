(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const languages = globalThis.GardenI18n;
  const languageKey = "smart-garden-language";
  const warningStates = new Set(["disabled", "checking", "sensor_fault", "actuator_fault", "tank_low", "lockout"]);
  let language = "fr", formatNumber, formatDate, timeLabel, dayLabel, dateHeading;
  let message = null;
  try {
    const saved = localStorage.getItem(languageKey);
    if (Object.hasOwn(languages, saved)) language = saved;
  } catch (_) {}
  function t(key, values = {}) {
    const text = languages[language].text[key] ?? languages.fr.text[key] ?? key;
    return text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? "");
  }
  function applyLanguage(code, persist = true) {
    language = Object.hasOwn(languages, code) ? code : "fr";
    const locale = languages[language].locale;
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.title = t("pageTitle");
    $("languageSelect").value = language;
    formatNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    formatDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    timeLabel = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
    dayLabel = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
    dateHeading = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-aria]").forEach(el => el.setAttribute("aria-label", t(el.dataset.i18nAria)));
    if (persist) { try { localStorage.setItem(languageKey, language); } catch (_) {} }
    if (status) render();
  }
  function setMessage(key, values = {}) {
    message = { key, values };
    $("importMessage").textContent = t(key, values);
  }
  let mode = "demo", baseMode = "demo", status = null, samples = [], period = 24;
  let view = "dashboard", offline = false, polling = false, chartPoints = [], chartScale = null;
  let usbInfo = null;
  const storageKey = "smart-garden-session-v1";

  function finite(value) { return typeof value === "number" && Number.isFinite(value); }
  function safeNumber(value, min, max) { return finite(value) && value >= min && value <= max ? value : null; }
  function cleanReading(value, t) {
    return {
      t, moisture: safeNumber(value.moisture, 0, 100),
      temperature: safeNumber(value.temperature, -50, 80),
      humidity: safeNumber(value.humidity, 0, 100),
      light: safeNumber(value.light, 0, 100),
      pumpOn: value.pumpOn === true,
      tankOk: typeof value.tankOk === "boolean" ? value.tankOk : null
    };
  }
  function cleanStatus(value) {
    return {
      ...cleanReading(value, finite(value.t) ? value.t : Date.now()),
      autoEnabled: value.autoEnabled === true,
      state: Object.hasOwn(languages.fr.states, value.state) ? value.state : "sensor_fault",
      startMoisture: safeNumber(value.startMoisture, 0, 100),
      stopMoisture: safeNumber(value.stopMoisture, 0, 100),
      maxPumpMs: safeNumber(value.maxPumpMs, 0, 3600000),
      cooldownMs: safeNumber(value.cooldownMs, 0, 86400000)
    };
  }
  function demoReading(t) {
    const h = t / 3600000;
    const wave = (p, phase = 0) => Math.sin(h * Math.PI * 2 / p + phase);
    const round = n => Math.round(n * 10) / 10;
    return cleanReading({
      moisture: round(55 + 8 * wave(24, -1.1) + 3 * wave(8) + 1.2 * wave(2.7)),
      temperature: round(23 + 4 * wave(24, .6) + .4 * wave(5)),
      humidity: round(61 - 9 * wave(24, .6) + 2 * wave(7)),
      light: round(Math.max(0, 48 + 47 * wave(24, .6))),
      pumpOn: false, tankOk: true
    }, t);
  }
  function loadDemo() {
    const now = Date.now(), step = 600000;
    samples = Array.from({ length: 1008 }, (_, i) => demoReading(now - (1008 - i) * step));
    const latest = demoReading(now);
    samples.push(latest);
    status = cleanStatus({ ...latest, autoEnabled: true, state: "ready", startMoisture: 30,
      stopMoisture: 45, maxPumpMs: 5000, cooldownMs: 300000 });
  }
  async function getJson(path) {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("Source indisponible");
    const value = await response.json();
    if (value.version !== 1) throw new Error("Version inconnue");
    return value;
  }
  async function readDevice() {
    const raw = await getJson("/api/status");
    if (!finite(raw.ageMs)) throw new Error("Mesure inconnue");
    const now = Date.now();
    status = cleanStatus({ ...raw, t: now - raw.ageMs });
    usbInfo = raw.transport === "usb" ? {
      count: safeNumber(raw.sampleCount, 0, Number.MAX_SAFE_INTEGER),
      soilRaw: safeNumber(raw.soilRaw, 0, 4095), lightRaw: safeNumber(raw.lightRaw, 0, 4095)
    } : null;
    offline = raw.ageMs > 10000 || raw.connected === false;
    try {
      const history = await getJson("/api/history");
      if (!Array.isArray(history.samples)) throw new Error("Historique inconnu");
      samples = history.samples.filter(s => s && finite(s.ageMs) && s.ageMs >= 0)
        .map(s => cleanReading(s, now - s.ageMs)).sort((a, b) => a.t - b.t);
    } catch (_) {
      if (!samples.length) samples = [cleanReading(raw, now - raw.ageMs)];
    }
  }
  function parseSession(value) {
    if (!value || value.version !== 1 || !value.status || !Array.isArray(value.samples) || value.samples.length > 2500)
      throw new Error("invalidFile");
    const validTime = t => finite(t) && t >= 1000000000000 && t <= Date.now() + 86400000;
    const rows = value.samples.filter(s => s && validTime(s.t)).map(s => cleanReading(s, s.t)).sort((a, b) => a.t - b.t);
    if (!rows.length) throw new Error("emptyFile");
    return { samples: rows, status: cleanStatus(value.status) };
  }
  function restoreImported() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return false;
      const parsed = parseSession(JSON.parse(raw));
      samples = parsed.samples; status = parsed.status; mode = "imported"; period = 24;
      return true;
    } catch (_) { return false; }
  }
  function metric(id, value, unit) {
    const el = $(id);
    el.replaceChildren();
    el.append(document.createTextNode(finite(value) ? formatNumber.format(value) : "—"));
    if (finite(value)) {
      const span = document.createElement("span");
      span.className = "unit"; span.textContent = unit; el.append(span);
    }
  }
  function duration(ms) {
    if (!finite(ms)) return "—";
    if (ms >= 60000 && ms % 60000 === 0) return formatNumber.format(ms / 60000) + " " + t("minute");
    return formatNumber.format(ms / 1000) + " " + t("second");
  }
  function renderStatus() {
    if (!status) return;
    const usb = mode === "device" && usbInfo !== null;
    const names = { demo: "sourceDemo", device: offline ? "sourceOffline" : usb ? "sourceUsb" : "sourceDevice", imported: "sourceImported" };
    $("connectionText").textContent = t(names[mode]);
    $("liveUpdated").hidden = !usb;
    if (usb) {
      const time = new Intl.DateTimeFormat(languages[language].locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(status.t);
      $("liveUpdated").textContent = offline ? t("liveWaiting") : t("liveUpdated", { n: formatNumber.format(usbInfo.count ?? 0), time });
    }
    $("connection").className = "source-card" + (offline ? " offline" : mode === "imported" ? " imported" : "");
    $("sourceFooter").textContent = t(mode === "demo" ? "footerDemo" : mode === "imported" ? "footerImported" : "footerDevice");
    metric("m-soil", status.moisture, "%"); metric("m-temp", status.temperature, "°C");
    metric("m-air", status.humidity, "%"); metric("m-light", status.light, "%");
    $("m-soil-note").textContent = usb && usbInfo.soilRaw !== null ? t("rawValue", { n: formatNumber.format(usbInfo.soilRaw) }) : t(status.moisture === null ? "soilMissing" : "relative");
    $("m-light-note").textContent = usb && usbInfo.lightRaw !== null ? t("rawValue", { n: formatNumber.format(usbInfo.lightRaw) }) : t("lightNote");
    $("soilRing").setAttribute("stroke-dashoffset", String(157.08 * (1 - (status.moisture ?? 0) / 100)));
    const [label, detail] = languages[language].states[status.state] || languages[language].states.sensor_fault;
    $("waterState").textContent = label;
    $("waterDetail").textContent = offline ? t("offlineDetail") : detail;
    document.querySelector(".irrigation-status").classList.toggle("warning", warningStates.has(status.state) || offline);
    $("startThreshold").textContent = finite(status.startMoisture) ? formatNumber.format(status.startMoisture) + " %" : "—";
    $("tankState").textContent = t(status.tankOk === null ? "tankUnknown" : status.tankOk ? "tankFull" : "tankLow");
    $("settingStart").textContent = $("startThreshold").textContent;
    $("settingStop").textContent = finite(status.stopMoisture) ? formatNumber.format(status.stopMoisture) + " %" : "—";
    $("settingDuration").textContent = duration(status.maxPumpMs);
    $("settingCooldown").textContent = duration(status.cooldownMs);
  }
  function renderSparkline(id, field) {
    const svg = $(id);
    svg.replaceChildren();
    const values = samples.slice(-36).map(s => s[field]).filter(finite);
    if (values.length < 2) return;
    const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
    const points = values.map((v, i) => [180 * i / (values.length - 1), max === min ? 14 : 25 - (v - min) / span * 22]);
    const path = points.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    svg.append(svgElement("path", { d: path + " L180 28 L0 28 Z", fill: "currentColor", opacity: ".12" }),
      svgElement("path", { d: path, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  }
  function svgElement(tag, attrs, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function renderChart() {
    const svg = $("chart"); svg.replaceChildren(); $("chartTip").hidden = true;
    const end = mode === "imported" && samples.length ? samples[samples.length - 1].t : Date.now();
    const requestedStart = end - period * 3600000;
    let rows = samples.filter(s => s.t >= requestedStart && s.t <= end && finite(s.moisture));
    const count = rows.length;
    let start = requestedStart;
    if (mode === "device" && rows.length) start = Math.max(requestedStart, Math.min(rows[0].t, end - 60000));
    if (end <= start) start = end - 60000;
    let low = count ? Math.max(0, Math.floor((Math.min(...rows.map(s => s.moisture)) - 5) / 10) * 10) : 0;
    let high = count ? Math.min(100, Math.ceil((Math.max(...rows.map(s => s.moisture)) + 5) / 10) * 10) : 100;
    if (high <= low) { low = Math.max(0, low - 10); high = Math.min(100, high + 10); }
    const L = 44, R = 585, T = 13, B = 195;
    const x = t => L + (t - start) / (end - start) * (R - L);
    const y = n => B - (n - low) / (high - low) * (B - T);
    const defs = svgElement("defs", {});
    const gradient = svgElement("linearGradient", { id: "chartFill", x1: 0, x2: 0, y1: 0, y2: 1 });
    gradient.append(svgElement("stop", { offset: "0%", "stop-color": "#78ad77", "stop-opacity": ".36" }),
      svgElement("stop", { offset: "100%", "stop-color": "#dcebd8", "stop-opacity": ".08" }));
    defs.append(gradient); svg.append(defs);
    for (let i = 0; i <= 4; i++) {
      const value = low + (high - low) * i / 4, yy = y(value);
      svg.append(svgElement("line", { x1: L, x2: R, y1: yy, y2: yy, stroke: "#e2e9df", "stroke-dasharray": i ? "3 4" : "0" }));
      svg.append(svgElement("text", { x: L - 8, y: yy + 4, "text-anchor": "end", fill: "#718074", "font-size": 11 }, formatNumber.format(Math.round(value)) + "%"));
    }
    for (let i = 0; i <= 4; i++) {
      const t = start + (end - start) * i / 4;
      svg.append(svgElement("text", { x: x(t), y: 218, "text-anchor": i === 0 ? "start" : i === 4 ? "end" : "middle", fill: "#718074", "font-size": 11 },
        (period === 168 && mode !== "device" ? dayLabel : timeLabel).format(new Date(t))));
    }
    if (rows.length > 250) {
      const stride = Math.ceil(rows.length / 250);
      const last = rows[rows.length - 1];
      rows = rows.filter((_, i) => i % stride === 0);
      if (rows[rows.length - 1] !== last) rows.push(last);
    }
    chartPoints = rows.map(s => ({ x: x(s.t), y: y(s.moisture), sample: s }));
    chartScale = { L, R, T, B };
    if (chartPoints.length) {
      const line = chartPoints.map((p, i) => (i ? "L" : "M") + p.x.toFixed(2) + " " + p.y.toFixed(2)).join(" ");
      const first = chartPoints[0], last = chartPoints[chartPoints.length - 1];
      svg.append(svgElement("path", { d: line + " L" + last.x + " " + B + " L" + first.x + " " + B + " Z", fill: "url(#chartFill)" }));
      svg.append(svgElement("path", { d: line, fill: "none", stroke: "#49865e", "stroke-width": 2.8, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      svg.append(svgElement("circle", { cx: last.x, cy: last.y, r: 4, fill: "#49865e", stroke: "white", "stroke-width": 2 }));
      svg.append(svgElement("circle", { id: "chartMarker", cx: 0, cy: 0, r: 5, fill: "#285c3c", stroke: "white", "stroke-width": 2, visibility: "hidden" }));
    } else {
      svg.append(svgElement("text", { x: 310, y: 100, "text-anchor": "middle", fill: "#68786d", "font-size": 14 }, t("chartEmpty")));
    }
    $("chartNote").textContent = t("chartCount", { n: formatNumber.format(count) });
  }
  function renderHistory() {
    const body = $("historyRows"); body.replaceChildren();
    const rows = samples.slice(-100).reverse();
    const value = (n, unit) => finite(n) ? formatNumber.format(n) + " " + unit : "—";
    for (const s of rows) {
      const tr = document.createElement("tr");
      for (const cell of [formatDate.format(new Date(s.t)), value(s.moisture, "%"), value(s.temperature, "°C"), value(s.humidity, "%"), value(s.light, "%")]) {
        const td = document.createElement("td"); td.textContent = cell; tr.append(td);
      }
      body.append(tr);
    }
  }
  function render() {
    renderStatus(); renderChart();
    renderSparkline("spark-temp", "temperature");
    renderSparkline("spark-air", "humidity");
    renderSparkline("spark-light", "light");
    if (view === "history") renderHistory();
    $("today").textContent = dateHeading.format(new Date());
    if (message) $("importMessage").textContent = t(message.key, message.values);
    document.querySelectorAll("[data-period]").forEach(b => {
      const active = Number(b.dataset.period) === period;
      b.classList.toggle("selected", active); b.setAttribute("aria-pressed", String(active));
    });
  }
  function showView(name) {
    view = name;
    ["dashboard", "history", "settings"].forEach(key => { $(key).hidden = key !== name; });
    document.querySelectorAll("[data-view]").forEach(b => {
      const active = b.dataset.view === name; b.classList.toggle("active", active);
      if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    if (name === "history") renderHistory();
    if (name === "dashboard") renderChart();
  }
  document.querySelectorAll("[data-view]").forEach(b => {
    b.addEventListener("click", () => showView(b.dataset.view));
  });
  $("languageSelect").addEventListener("change", event => applyLanguage(event.target.value));
  document.querySelectorAll("[data-period]").forEach(b => b.addEventListener("click", () => { period = Number(b.dataset.period); render(); }));
  $("chart").addEventListener("pointermove", event => {
    if (!chartPoints.length || !chartScale) return;
    const rect = $("chart").getBoundingClientRect();
    const xx = (event.clientX - rect.left) / rect.width * 600;
    const point = chartPoints.reduce((a, b) => Math.abs(b.x - xx) < Math.abs(a.x - xx) ? b : a);
    const marker = $("chartMarker");
    if (marker) { marker.setAttribute("cx", point.x); marker.setAttribute("cy", point.y); marker.setAttribute("visibility", "visible"); }
    const tip = $("chartTip");
    tip.textContent = formatNumber.format(point.sample.moisture) + " % · " + formatDate.format(new Date(point.sample.t));
    tip.style.left = Math.max(14, Math.min(86, point.x / 6)) + "%";
    tip.style.top = point.y / 230 * rect.height + "px"; tip.hidden = false;
  });
  $("chart").addEventListener("pointerleave", () => {
    $("chartTip").hidden = true; $("chartMarker")?.setAttribute("visibility", "hidden");
  });
  $("exportHistory").addEventListener("click", () => {
    if (!status) return;
    const data = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), status, samples }, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "smart-garden-session.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("importFile").addEventListener("change", async event => {
    const file = event.target.files[0]; if (!file) return;
    try {
      if (file.size > 2000000) throw new Error("tooLarge");
      const parsed = parseSession(JSON.parse(await file.text()));
      samples = parsed.samples; status = parsed.status; mode = "imported"; offline = false; period = 24;
      try { localStorage.setItem(storageKey, JSON.stringify({ version: 1, status, samples })); } catch (_) {}
      setMessage("importSuccess", { n: formatNumber.format(samples.length) });
      render(); showView("dashboard");
    } catch (error) {
      const key = ["invalidFile", "tooLarge", "emptyFile"].includes(error.message) ? error.message : "importFailed";
      setMessage(key);
    }
    event.target.value = "";
  });
  $("resetSource").addEventListener("click", async () => {
    try { localStorage.removeItem(storageKey); } catch (_) {}
    mode = baseMode; offline = false; samples = []; period = mode === "device" ? 1 : 24;
    if (mode === "device") { try { await readDevice(); } catch (_) { offline = true; } }
    else loadDemo();
    setMessage("resetSuccess"); render();
  });
  async function initialize() {
    try { await readDevice(); mode = baseMode = "device"; period = 1; }
    catch (_) { mode = baseMode = "demo"; loadDemo(); restoreImported(); }
    render();
    let lastPoll = Date.now();
    setInterval(async () => {
      if (polling || mode === "imported") return;
      if (!(mode === "device" && usbInfo) && Date.now() - lastPoll < 15000) return;
      lastPoll = Date.now();
      polling = true;
      try {
        if (mode === "device") { await readDevice(); }
        else loadDemo();
      } catch (_) { offline = true; }
      finally { polling = false; render(); }
    }, 3000);
  }
  applyLanguage(language, false);
  initialize();
})();
