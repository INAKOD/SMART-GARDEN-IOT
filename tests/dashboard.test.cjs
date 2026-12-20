const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const script = fs.readFileSync(path.join(root, "data/app.js"), "utf8");
const translations = fs.readFileSync(path.join(root, "data/i18n.js"), "utf8");
const html = fs.readFileSync(path.join(root, "data/index.html"), "utf8");

class Element {
  constructor(tag = "div") {
    this.tag = tag; this.children = []; this.attributes = {}; this.dataset = {};
    this.events = {}; this.style = {}; this.hidden = false; this.textContent = "";
    const classes = new Set();
    this.classList = {
      toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); }
    };
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = [...children]; }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(name, handler) { this.events[name] = handler; }
  async fire(name, event = {}) { return this.events[name]?.(event); }
}

function createApp(fetcher = async () => { throw new Error("offline"); }) {
  const elements = {};
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) elements[match[1]] = new Element();
  const nav = ["dashboard", "history", "settings"].map(view => {
    const element = new Element("button"); element.dataset.view = view; element.textContent = view; return element;
  });
  const periods = [1, 24, 168].map(period => {
    const element = new Element("button"); element.dataset.period = String(period); return element;
  });
  const irrigation = new Element();
  const store = new Map();
  const translated = [...html.matchAll(/data-i18n="([^"]+)"/g)].map(match => {
    const element = new Element(); element.dataset.i18n = match[1]; return element;
  });
  const translatedAria = [...html.matchAll(/data-i18n-aria="([^"]+)"/g)].map(match => {
    const element = new Element(); element.dataset.i18nAria = match[1]; return element;
  });
  const document = {
    documentElement: {}, title: "",
    getElementById: id => elements[id],
    querySelector: () => irrigation,
    querySelectorAll: selector => ({
      "[data-view]": nav, "[data-period]": periods,
      "[data-i18n]": translated, "[data-i18n-aria]": translatedAria
    })[selector] || [],
    createElement: tag => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    createTextNode: text => ({ textContent: text })
  };
  const context = {
    document, fetch: fetcher, Intl, Date, Math, Number, Object, Array, String, JSON, Error,
    setInterval() {}, setTimeout() {},
    localStorage: {
      getItem: key => store.get(key) || null,
      setItem: (key, value) => store.set(key, value),
      removeItem: key => store.delete(key)
    }
  };
  vm.runInNewContext(translations, context);
  vm.runInNewContext(script, context);
  return { elements, nav, periods, store, document, translated, translatedAria };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const response = data => ({
  ok: true, headers: { get: () => "application/json" }, json: async () => data
});

test("liaison USB et mesures brutes affichées sans simulation", async () => {
  const app = createApp(async url => response(url.endsWith("status") ? {
    version: 1, transport: "usb", connected: true, ageMs: 100, sampleCount: 12,
    soilRaw: 2550, lightRaw: 1200, moisture: 36.1, light: 29.3,
    temperature: 22.4, humidity: 58.2, state: "disabled"
  } : { version: 1, samples: [] }));
  await settle();
  assert.equal(app.elements.connectionText.textContent, "ESP32 · USB en direct");
  assert.equal(app.elements["m-soil-note"].textContent, "Valeur brute : 2 550");
  assert.match(app.elements.liveUpdated.textContent, /Mesure 12/);
  assert.equal(app.elements.liveUpdated.hidden, false);
});

test("simulation, navigation et périodes", async () => {
  const app = createApp(); await settle();
  assert.equal(app.elements.connectionText.textContent, "Simulation");
  assert.ok(app.elements.chart.children.length > 5);
  await app.periods[2].fire("click");
  assert.equal(app.periods[2].attributes["aria-pressed"], "true");
  await app.nav[1].fire("click");
  assert.equal(app.elements.history.hidden, false);
  assert.equal(app.elements.dashboard.hidden, true);
  assert.equal(app.elements.historyRows.children.length, 100);
});

test("les quatre langues couvrent les textes et l’arabe passe en RTL", async () => {
  const app = createApp(); await settle();
  for (const [code, title, source] of [
    ["tr", "Bahçeniz bir bakışta.", "Simülasyon"],
    ["en", "Your garden at a glance.", "Simulation"],
    ["ar", "حديقتك بنظرة واحدة.", "محاكاة"],
    ["fr", "Votre jardin en un regard.", "Simulation"]
  ]) {
    await app.elements.languageSelect.fire("change", { target: { value: code } });
    assert.equal(app.document.documentElement.lang, code);
    assert.equal(app.document.documentElement.dir, code === "ar" ? "rtl" : "ltr");
    assert.equal(app.translated.find(el => el.dataset.i18n === "heroTitle").textContent, title);
    assert.equal(app.elements.connectionText.textContent, source);
    assert.equal(app.store.get("smart-garden-language"), code);
  }
  const dictionaries = {};
  vm.runInNewContext(translations, dictionaries);
  const languages = dictionaries.GardenI18n;
  for (const entry of Object.values(languages)) {
    for (const key of Object.keys(languages.fr.text)) assert.ok(entry.text[key], key);
    for (const key of Object.keys(languages.fr.states)) assert.equal(entry.states[key].length, 2, key);
    for (const element of app.translated) assert.ok(entry.text[element.dataset.i18n], element.dataset.i18n);
    for (const element of app.translatedAria) assert.ok(entry.text[element.dataset.i18nAria], element.dataset.i18nAria);
  }
});

test("station locale et import d’une session", async () => {
  const reading = { ageMs: 50, moisture: 27, temperature: 24, humidity: 60, light: 70, pumpOn: false, tankOk: true };
  const app = createApp(async url => response(url.endsWith("status")
    ? { version: 1, ...reading, autoEnabled: true, state: "ready", startMoisture: 30, stopMoisture: 45, maxPumpMs: 5000, cooldownMs: 300000 }
    : { version: 1, samples: [reading] }));
  await settle();
  assert.equal(app.elements.connectionText.textContent, "Station connectée");
  assert.equal(app.elements.waterState.textContent, "En veille");
  const session = { version: 1, status: { ...reading, state: "ready" }, samples: [{ ...reading, t: Date.now() }] };
  await app.elements.importFile.fire("change", { target: { files: [{ size: 200, text: async () => JSON.stringify(session) }] } });
  assert.equal(app.elements.connectionText.textContent, "Session importée");
  assert.equal(app.store.size, 1);
});

test("refus d’un fichier invalide", async () => {
  const app = createApp(); await settle();
  await app.elements.importFile.fire("change", { target: { files: [{ size: 10, text: async () => "{}" }] } });
  assert.match(app.elements.importMessage.textContent, /invalide/);
  assert.equal(app.elements.connectionText.textContent, "Simulation");
});
