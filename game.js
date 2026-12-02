// =====================================================================
// Alchemisten-Werkstatt – Spiellogik
// =====================================================================
(function () {
  "use strict";

  const SAVE_KEY = "alchemie-save-v1";
  const GROWTH = 1.15;              // Jeder Kauf macht den nächsten 15 % teurer
  const OFFLINE_MAX_S = 8 * 3600;   // Höchstens 8 Stunden Offline-Fortschritt
  const OFFLINE_RATE = 0.5;         // Offline läuft die Werkstatt mit halber Kraft
  const PRESTIGE_MIN = 1e6;         // Ab so viel Essenz pro Durchlauf ist Transmutation möglich
  const STONE_BONUS = 0.10;         // Jeder Stein der Weisen: +10 % Produktion
  const ACH_BONUS = 0.02;           // Jeder Erfolg: +2 % Produktion

  // ---------------------------------------------------------------
  // Spielinhalte
  // ---------------------------------------------------------------
  const GENERATORS = [
    { id: "kraeuter",  name: "Kräutersammlerin",  icon: "🌿", cost: 15,     eps: 0.1,    desc: "Sammelt Mondkraut am Waldrand." },
    { id: "lehrling",  name: "Lehrling",          icon: "🧑‍🎓", cost: 100,    eps: 1,      desc: "Rührt eifrig, verschüttet aber die Hälfte." },
    { id: "kessel",    name: "Kupferkessel",      icon: "🫖", cost: 1100,   eps: 8,      desc: "Blubbert Tag und Nacht vor sich hin." },
    { id: "destille",  name: "Destillierturm",    icon: "⚗️", cost: 12000,  eps: 47,     desc: "Trennt das Wesentliche vom Rest." },
    { id: "golem",     name: "Lehmgolem",         icon: "🗿", cost: 130000, eps: 260,    desc: "Wird nie müde und beschwert sich nie." },
    { id: "observ",    name: "Mondobservatorium", icon: "🔭", cost: 1.4e6,  eps: 1400,   desc: "Braut nur bei Vollmond – also immer." },
    { id: "schmiede",  name: "Kristallschmiede",  icon: "💎", cost: 2e7,    eps: 7800,   desc: "Bindet Essenz in funkelnde Kristalle." },
    { id: "portal",    name: "Sternenportal",     icon: "🌀", cost: 3.3e8,  eps: 44000,  desc: "Holt Essenz aus fremden Welten." },
    { id: "zeit",      name: "Zeitkessel",        icon: "⏳", cost: 5.1e9,  eps: 260000, desc: "Braut den Trank von morgen schon heute." },
    { id: "baum",      name: "Weltenbaum",        icon: "🌳", cost: 7.5e10, eps: 1.6e6,  desc: "Seine Wurzeln reichen durch alle Zeiten." },
  ];

  const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];
  const TIER_REQ = [1, 10, 25, 50, 100, 150, 200];
  const TIER_COST = [10, 50, 500, 5e4, 5e6, 5e8, 5e10];

  const UPGRADES = [];

  // Pro Gehilfe: Stufen-Upgrades, die dessen Produktion verdoppeln
  GENERATORS.forEach((g) => {
    TIER_REQ.forEach((req, i) => {
      UPGRADES.push({
        id: g.id + "-" + i,
        name: g.name + " " + ROMAN[i],
        icon: g.icon,
        cost: g.cost * TIER_COST[i],
        desc: "Verdoppelt die Produktion: " + g.name + ". (Braucht " + req + " Stück)",
        unlocked: () => owned(g.id) >= req,
        effect: { type: "gen", gen: g.id, mult: 2 },
      });
    });
  });

  UPGRADES.push(
    { id: "stab1", name: "Silberner Rührstab", icon: "🥄", cost: 100, desc: "Klicks bringen doppelt so viel.",
      unlocked: () => state.clicks >= 10, effect: { type: "click", mult: 2 } },
    { id: "stab2", name: "Goldener Rührstab", icon: "🥄", cost: 1e4, desc: "Klicks bringen doppelt so viel.",
      unlocked: () => state.clicks >= 100, effect: { type: "click", mult: 2 } },
    { id: "stab3", name: "Rührstab der Ewigkeit", icon: "🪄", cost: 1e7, desc: "Klicks bringen doppelt so viel.",
      unlocked: () => state.clicks >= 500, effect: { type: "click", mult: 2 } },
    { id: "reso1", name: "Resonanzkristall", icon: "💠", cost: 5e4, desc: "Jeder Klick bringt zusätzlich 1 % deiner Essenz pro Sekunde.",
      unlocked: () => state.runEarned >= 1e4, effect: { type: "clickPct", pct: 0.01 } },
    { id: "reso2", name: "Herz des Kessels", icon: "❤️‍🔥", cost: 5e6, desc: "Jeder Klick bringt zusätzlich 2 % deiner Essenz pro Sekunde.",
      unlocked: () => state.runEarned >= 1e6, effect: { type: "clickPct", pct: 0.02 } },
    { id: "reso3", name: "Funke der Schöpfung", icon: "✨", cost: 5e9, desc: "Jeder Klick bringt zusätzlich 3 % deiner Essenz pro Sekunde.",
      unlocked: () => state.runEarned >= 1e9, effect: { type: "clickPct", pct: 0.03 } },
    { id: "buch1", name: "Vergilbtes Rezeptbuch", icon: "📜", cost: 1e5, desc: "Alle Produktion +25 %.",
      unlocked: () => state.runEarned >= 5e4, effect: { type: "global", mult: 1.25 } },
    { id: "buch2", name: "Grimoire der Alten", icon: "📕", cost: 1e8, desc: "Alle Produktion +50 %.",
      unlocked: () => state.runEarned >= 5e7, effect: { type: "global", mult: 1.5 } },
    { id: "buch3", name: "Smaragdtafel", icon: "📗", cost: 1e11, desc: "Alle Produktion ×2.",
      unlocked: () => state.runEarned >= 5e10, effect: { type: "global", mult: 2 } },
    { id: "buch4", name: "Buch der Sterne", icon: "📘", cost: 1e14, desc: "Alle Produktion ×2.",
      unlocked: () => state.runEarned >= 5e13, effect: { type: "global", mult: 2 } },
  );

  const UP_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

  const ACHIEVEMENTS = [
    { id: "klick1",  name: "Erster Tropfen",           desc: "Braue zum ersten Mal.",                    test: () => state.clicks >= 1 },
    { id: "klick2",  name: "Fleissige Hände",          desc: "Braue 1’000 Mal von Hand.",                test: () => state.clicks >= 1000 },
    { id: "klick3",  name: "Sehnenscheiden-Alchemie",  desc: "Braue 10’000 Mal von Hand.",               test: () => state.clicks >= 10000 },
    { id: "ess1",    name: "Ein Hauch Magie",          desc: "Braue insgesamt 1’000 Essenz.",            test: () => state.totalEarned >= 1e3 },
    { id: "ess2",    name: "Millionär der Mixturen",   desc: "Braue insgesamt 1 Million Essenz.",        test: () => state.totalEarned >= 1e6 },
    { id: "ess3",    name: "Milliardenbrau",           desc: "Braue insgesamt 1 Milliarde Essenz.",      test: () => state.totalEarned >= 1e9 },
    { id: "ess4",    name: "Billionenbrise",           desc: "Braue insgesamt 1 Billion Essenz.",        test: () => state.totalEarned >= 1e12 },
    { id: "ess5",    name: "Brodelnde Unendlichkeit",  desc: "Braue insgesamt 1 Billiarde Essenz.",      test: () => state.totalEarned >= 1e15 },
    { id: "eps1",    name: "Es läuft von selbst",      desc: "Erreiche 100 Essenz pro Sekunde.",         test: () => totalEps() >= 100 },
    { id: "eps2",    name: "Fliessband der Magie",     desc: "Erreiche 100’000 Essenz pro Sekunde.",     test: () => totalEps() >= 1e5 },
    { id: "lehr10",  name: "Kleine Schule",            desc: "Stelle 10 Lehrlinge ein.",                 test: () => owned("lehrling") >= 10 },
    { id: "g100",    name: "Hundertschaft",            desc: "Besitze 100 Gehilfen insgesamt.",          test: () => totalOwned() >= 100 },
    { id: "alle",    name: "Volle Werkstatt",          desc: "Besitze von jedem Gehilfen mindestens einen.", test: () => GENERATORS.every((g) => owned(g.id) > 0) },
    { id: "trans1",  name: "Die erste Wandlung",       desc: "Führe eine Transmutation durch.",          test: () => state.transmutations >= 1 },
    { id: "trans5",  name: "Meister der Wandlung",     desc: "Führe 5 Transmutationen durch.",           test: () => state.transmutations >= 5 },
    { id: "stein25", name: "Steinsammler",             desc: "Besitze 25 Steine der Weisen.",            test: () => state.stones >= 25 },
  ];

  // ---------------------------------------------------------------
  // Spielstand
  // ---------------------------------------------------------------
  function freshState() {
    return {
      essence: 0,
      runEarned: 0,       // seit der letzten Transmutation
      totalEarned: 0,     // insgesamt – zählt für die Bestenliste
      clicks: 0,
      owned: {},
      upgrades: [],
      achievements: [],
      stones: 0,
      transmutations: 0,
      name: "",
      lastSeen: Date.now(),
    };
  }

  let state = freshState();
  let saveKey = null; // erst nach dem Anmelden bekannt (pro Konto ein eigener Speicherplatz)

  function save() {
    if (!saveKey) return;
    state.lastSeen = Date.now();
    try { localStorage.setItem(saveKey, JSON.stringify(state)); } catch (e) { /* z. B. privater Modus */ }
  }

  function readLocal(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  // ---------------------------------------------------------------
  // Berechnungen
  // ---------------------------------------------------------------
  const owned = (id) => state.owned[id] || 0;
  const totalOwned = () => GENERATORS.reduce((s, g) => s + owned(g.id), 0);
  const hasUp = (id) => state.upgrades.includes(id);

  function boughtEffects(type) {
    return state.upgrades.map((id) => UP_BY_ID[id]).filter((u) => u && u.effect.type === type).map((u) => u.effect);
  }

  function globalMult() {
    let m = (1 + STONE_BONUS * state.stones) * (1 + ACH_BONUS * state.achievements.length);
    boughtEffects("global").forEach((e) => { m *= e.mult; });
    return m;
  }

  function genMult(id) {
    let m = 1;
    boughtEffects("gen").forEach((e) => { if (e.gen === id) m *= e.mult; });
    return m;
  }

  function genEps(g) {
    return g.eps * owned(g.id) * genMult(g.id) * globalMult();
  }

  function totalEps() {
    return GENERATORS.reduce((s, g) => s + genEps(g), 0);
  }

  function clickValue() {
    let base = 1;
    boughtEffects("click").forEach((e) => { base *= e.mult; });
    const pct = boughtEffects("clickPct").reduce((s, e) => s + e.pct, 0);
    return base * globalMult() + totalEps() * pct;
  }

  // Kosten für n Stück ab dem aktuellen Besitz (geometrische Reihe)
  function costFor(g, n) {
    const first = g.cost * Math.pow(GROWTH, owned(g.id));
    return first * (Math.pow(GROWTH, n) - 1) / (GROWTH - 1);
  }

  function maxAffordable(g) {
    const first = g.cost * Math.pow(GROWTH, owned(g.id));
    const n = Math.floor(Math.log(state.essence * (GROWTH - 1) / first + 1) / Math.log(GROWTH));
    return Math.max(0, n);
  }

  function stonesOnReset() {
    return Math.floor(Math.sqrt(state.runEarned / PRESTIGE_MIN));
  }

  function earn(x) {
    state.essence += x;
    state.runEarned += x;
    state.totalEarned += x;
  }

  // ---------------------------------------------------------------
  // Zahlen schön darstellen
  // ---------------------------------------------------------------
  const SUFFIX = ["", " Tsd.", " Mio.", " Mrd.", " Bio.", " Brd.", " Trio.", " Trd.", " Quadr.", " Quadrd.", " Quint.", " Quintd."];

  function fmt(n) {
    if (!isFinite(n)) return "∞";
    if (n < 10 && n % 1 !== 0) return n.toFixed(1).replace(".", ",");
    if (n < 1e6) return Math.floor(n).toLocaleString("de-CH");
    const e = Math.floor(Math.log10(n) / 3);
    if (e < SUFFIX.length) return (n / Math.pow(1000, e)).toFixed(2).replace(".", ",") + SUFFIX[e];
    return n.toExponential(2).replace(".", ",");
  }

  // ---------------------------------------------------------------
  // DOM-Hilfen
  // ---------------------------------------------------------------
  const $ = (id) => document.getElementById(id);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function toast(msg) {
    const t = el("div", "toast", msg);
    const box = $("toasts");
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => t.remove(), 4000);
  }

  // ---------------------------------------------------------------
  // Werkstatt (Gehilfen)
  // ---------------------------------------------------------------
  let buyAmount = 1;
  const genRows = {};

  function buildGenerators() {
    const list = $("genList");
    GENERATORS.forEach((g) => {
      const btn = el("button", "gen");
      const icon = el("div", "icon", g.icon);
      const mid = el("div");
      const name = el("div", "name", g.name);
      const desc = el("div", "desc", g.desc);
      const meta = el("div", "meta");
      const cost = el("span", "cost");
      const each = el("span");
      meta.append(cost, " · ", each);
      mid.append(name, desc, meta);
      const ownedEl = el("div", "owned");
      btn.append(icon, mid, ownedEl);
      btn.addEventListener("click", () => buyGenerator(g));
      list.appendChild(btn);
      genRows[g.id] = { btn, cost, each, ownedEl, name, desc, icon };
    });
  }

  function buyGenerator(g) {
    const n = buyAmount === "max" ? maxAffordable(g) : buyAmount;
    if (n <= 0) return;
    const c = costFor(g, n);
    if (c > state.essence) return;
    state.essence -= c;
    state.owned[g.id] = owned(g.id) + n;
    renderAll();
  }

  function renderGenerators() {
    GENERATORS.forEach((g, i) => {
      const r = genRows[g.id];
      const visible = i === 0 || owned(GENERATORS[i - 1].id) > 0 || owned(g.id) > 0;
      // Ein "???"-Platzhalter direkt nach dem letzten sichtbaren Gehilfen
      const teaser = !visible && (i === 1 || owned(GENERATORS[i - 2].id) > 0);
      r.btn.style.display = visible || teaser ? "" : "none";
      r.btn.classList.toggle("locked", !visible);
      if (!visible) {
        r.icon.textContent = "❔";
        r.name.textContent = "???";
        r.desc.textContent = "Noch unbekannt…";
        r.cost.textContent = "";
        r.each.textContent = "";
        r.ownedEl.textContent = "";
        r.btn.disabled = true;
        return;
      }
      r.icon.textContent = g.icon;
      r.name.textContent = g.name;
      r.desc.textContent = g.desc;
      let n = buyAmount === "max" ? Math.max(1, maxAffordable(g)) : buyAmount;
      const c = costFor(g, n);
      r.cost.textContent = (n > 1 ? n + "× für " : "") + fmt(c);
      const perUnit = g.eps * genMult(g.id) * globalMult();
      r.each.textContent = "+" + fmt(perUnit) + "/s je Stück";
      r.ownedEl.textContent = owned(g.id);
      r.btn.disabled = c > state.essence;
      r.btn.title = owned(g.id) > 0 ? "Produziert gerade " + fmt(genEps(g)) + " Essenz/s" : "";
    });
  }

  // ---------------------------------------------------------------
  // Forschung (Upgrades)
  // ---------------------------------------------------------------
  let upKey = "";
  let upButtons = [];

  function availableUpgrades() {
    return UPGRADES.filter((u) => !hasUp(u.id) && u.unlocked()).sort((a, b) => a.cost - b.cost);
  }

  function renderUpgrades() {
    const avail = availableUpgrades();
    const key = avail.map((u) => u.id).join(",");
    if (key !== upKey) {
      upKey = key;
      const list = $("upList");
      list.textContent = "";
      upButtons = avail.map((u) => {
        const b = el("button", "up");
        b.append(el("div", "name", u.icon + " " + u.name), el("div", "desc", u.desc), el("div", "cost", fmt(u.cost) + " Essenz"));
        b.addEventListener("click", () => buyUpgrade(u));
        list.appendChild(b);
        return { u, b };
      });
      $("upEmpty").style.display = avail.length ? "none" : "";
    }
    let anyAffordable = false;
    upButtons.forEach(({ u, b }) => {
      const ok = u.cost <= state.essence;
      b.disabled = !ok;
      if (ok) anyAffordable = true;
    });
    $("upDot").classList.toggle("on", anyAffordable);
  }

  function buyUpgrade(u) {
    if (hasUp(u.id) || u.cost > state.essence) return;
    state.essence -= u.cost;
    state.upgrades.push(u.id);
    toast("Erforscht: " + u.name);
    renderAll();
  }

  // ---------------------------------------------------------------
  // Erfolge
  // ---------------------------------------------------------------
  const achCards = {};

  function buildAchievements() {
    const grid = $("achList");
    ACHIEVEMENTS.forEach((a) => {
      const c = el("div", "ach");
      c.append(el("div", "name", "🏅 " + a.name), el("div", "desc", a.desc));
      grid.appendChild(c);
      achCards[a.id] = c;
    });
  }

  function checkAchievements() {
    ACHIEVEMENTS.forEach((a) => {
      if (!state.achievements.includes(a.id) && a.test()) {
        state.achievements.push(a.id);
        toast("🏅 Erfolg: " + a.name);
      }
    });
  }

  function renderAchievements() {
    ACHIEVEMENTS.forEach((a) => achCards[a.id].classList.toggle("done", state.achievements.includes(a.id)));
    $("achCount").textContent = "(" + state.achievements.length + " / " + ACHIEVEMENTS.length + ")";
  }

  // ---------------------------------------------------------------
  // Transmutation (Prestige)
  // ---------------------------------------------------------------
  // Ab wie viel Essenz in diesem Durchlauf gibt es n Steine? (Umkehrung von stonesOnReset)
  const essenceForStones = (n) => n * n * PRESTIGE_MIN;

  function renderPrestige() {
    const gain = stonesOnReset();
    const btn = $("prestigeBtn");

    // Leiste: Fortschritt bis zum nächsten Stein (gezählt wird die Essenz seit der letzten Transmutation)
    const need = essenceForStones(gain + 1);
    const have = state.runEarned;
    const pct = Math.min(100, (have / need) * 100);
    $("stoneNextLabel").textContent = gain === 0
      ? "Nächster Stein der Weisen"
      : "Nächster Stein: +" + (gain + 1) + " statt +" + gain;
    $("stonePct").textContent = Math.floor(pct) + " %";
    $("stoneFill").style.width = pct + "%";
    $("stoneFill").parentElement.setAttribute("aria-valuenow", Math.floor(pct));
    $("stoneHave").textContent = fmt(have);
    $("stoneNeed").textContent = fmt(need);

    if (gain < 1) {
      $("prestigeText").textContent =
        "Die Leiste zählt die Essenz seit deiner letzten Transmutation. Ist sie voll, kannst du deine Werkstatt in einen Stein der Weisen verwandeln.";
      btn.disabled = true;
      btn.textContent = "Transmutieren";
    } else {
      $("prestigeText").textContent =
        "Jetzt transmutieren bringt " + gain + " Stein(e), jeder gibt dauerhaft +10 % Produktion. " +
        "Essenz, Gehilfen und Forschung werden zurückgesetzt, Steine und Erfolge bleiben. Wer weiterbraut, bekommt mehr Steine auf einmal.";
      btn.disabled = false;
      btn.textContent = "Transmutieren (+" + gain + " 🔴)";
    }
  }

  function transmute() {
    const gain = stonesOnReset();
    if (gain < 1) return;
    if (!confirm("Wirklich transmutieren?\n\nDu verlierst Essenz, Gehilfen und Forschung und erhältst dafür " + gain + " Stein(e) der Weisen (+" + gain * 10 + " % Produktion für immer).")) return;
    state.stones += gain;
    state.transmutations += 1;
    state.essence = 0;
    state.runEarned = 0;
    state.owned = {};
    state.upgrades = [];
    upKey = "";
    save();
    toast("🔴 Transmutation gelungen! +" + gain + " Stein(e) der Weisen");
    renderAll();
    pushScore(true);
  }

  // ---------------------------------------------------------------
  // Bestenliste
  // ---------------------------------------------------------------
  const LB = window.Leaderboard;
  let lbReady = false;
  let lastSubmitted = -1;
  let lastFetch = 0;
  let lastCloudJson = "";
  let forceCloud = false; // true nach Import/Zurücksetzen: dann darf ein kleinerer Stand den Cloud-Stand ersetzen

  function setLbStatus(t) { $("lbStatus").textContent = t; }

  // Spielstand in die Cloud schreiben, aber nur wenn sich etwas geändert hat.
  // Ist in der Cloud schon ein weiterer Stand (anderer Tab oder anderes Gerät),
  // wird dieser übernommen statt überschrieben.
  async function cloudSave() {
    if (!lbReady) return;
    save();
    try {
      if (!forceCloud) {
        const cloud = await LB.loadSave();
        if (cloud && (cloud.totalEarned || 0) > state.totalEarned) {
          const name = state.name;
          state = Object.assign(freshState(), cloud);
          state.name = name;
          upKey = "";
          lastCloudJson = JSON.stringify(cloud);
          save();
          renderAll();
          toast("Neuerer Spielstand von einem anderen Tab oder Gerät geladen.");
          return;
        }
      }
      const json = JSON.stringify(state);
      if (json === lastCloudJson && !forceCloud) return;
      await LB.storeSave(json, state.totalEarned, forceCloud);
      lastCloudJson = json;
      forceCloud = false;
    } catch (e) {
      console.warn("Cloud-Speichern fehlgeschlagen:", e);
    }
  }

  async function pushScore(force) {
    if (!lbReady || !state.name) return;
    const score = Math.floor(state.totalEarned);
    if (!force && score === lastSubmitted) return;
    try {
      await LB.submit(state.name, score, state.stones);
      lastSubmitted = score;
    } catch (e) {
      // Passiert z. B., wenn der Spielstand zurückgesetzt wurde: Die Regeln
      // erlauben nur Verbesserungen, der alte Rekord bleibt also stehen.
      console.warn("Punkte nicht gespeichert:", e);
    }
  }

  async function refreshLeaderboard() {
    if (!lbReady) return;
    lastFetch = Date.now();
    try {
      const rows = await LB.top(25);
      const list = $("lbList");
      list.textContent = "";
      const me = LB.myId();
      rows.forEach((r, i) => {
        const li = el("li", r.id === me ? "me" : "");
        const mid = el("div");
        mid.append(el("div", "lbname", String(r.name || "Unbekannt") + (r.id === me ? " (du)" : "")));
        if (r.stones) mid.append(el("div", "lbstones", "🔴 " + r.stones + " Steine der Weisen"));
        li.append(el("span", "rank", "#" + (i + 1)), mid, el("span", "lbscore", fmt(Number(r.score) || 0)));
        list.appendChild(li);
      });
      if (!rows.length) list.appendChild(el("li", "", "Noch niemand hier. Sei die/der Erste!"));
      setLbStatus("Stand: " + new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      console.error(e);
      setLbStatus("Bestenliste konnte nicht geladen werden.");
    }
  }

  // ---------------------------------------------------------------
  // Anzeige
  // ---------------------------------------------------------------
  function renderTop() {
    $("essence").textContent = fmt(state.essence);
    $("eps").textContent = fmt(totalEps());
    $("clickValue").textContent = fmt(clickValue());
    $("statTotal").textContent = fmt(state.totalEarned);
    $("statStones").textContent = state.stones;
    $("statMult").textContent = "×" + globalMult().toFixed(2).replace(".", ",");
    $("statClicks").textContent = state.clicks.toLocaleString("de-CH");
    $("playerName").textContent = state.name || "–";
    $("accountName").textContent = state.name || "–";
    document.title = fmt(state.essence) + " Essenz – Alchemisten-Werkstatt";
  }

  function renderAll() {
    renderTop();
    renderGenerators();
    renderUpgrades();
    renderPrestige();
    renderAchievements();
  }

  // ---------------------------------------------------------------
  // Eingaben
  // ---------------------------------------------------------------
  function onCauldronClick(ev) {
    const v = clickValue();
    earn(v);
    state.clicks += 1;
    const wrap = $("cauldronWrap");
    const rect = wrap.getBoundingClientRect();
    const f = el("span", "floater", "+" + fmt(v));
    // Bei Tastatur-Klick (keine Koordinaten) in der Mitte anzeigen
    const x = ev.clientX ? ev.clientX - rect.left : rect.width / 2;
    const y = ev.clientY ? ev.clientY - rect.top : rect.height / 2;
    f.style.left = x + "px";
    f.style.top = y + "px";
    wrap.appendChild(f);
    setTimeout(() => f.remove(), 1000);
    renderTop();
  }

  // ---------------------------------------------------------------
  // Anmelden / Registrieren
  // ---------------------------------------------------------------
  let authMode = "login";

  function setAuthMode(mode) {
    authMode = mode;
    const reg = mode === "register";
    document.querySelectorAll(".authtabs button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    $("authPass2Wrap").hidden = !reg;
    $("authPass2").required = reg;
    $("authPass").autocomplete = reg ? "new-password" : "current-password";
    $("authHint").hidden = !reg;
    $("authSubmit").textContent = reg ? "Konto erstellen" : "Anmelden";
    $("authError").textContent = "";
  }

  function showAuth(message) {
    setAuthMode("login");
    $("authError").textContent = message || "";
    $("authDialog").showModal();
    $("authName").focus();
  }

  async function onAuthSubmit(ev) {
    ev.preventDefault();
    const name = $("authName").value.trim();
    const pass = $("authPass").value;
    const err = $("authError");
    err.textContent = "";
    if (authMode === "register" && pass !== $("authPass2").value) {
      err.textContent = "Die beiden Passwörter sind nicht gleich.";
      return;
    }
    const btn = $("authSubmit");
    btn.disabled = true;
    try {
      const user = authMode === "register" ? await LB.register(name, pass) : await LB.login(name, pass);
      $("authDialog").close();
      $("authPass").value = "";
      $("authPass2").value = "";
      await startSession(user);
    } catch (e) {
      err.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  }

  // Nach dem Anmelden: passenden Spielstand laden und Spiel starten
  async function startSession(user) {
    saveKey = SAVE_KEY + "-" + user.uid;
    let cloud = null;
    try { cloud = await LB.loadSave(); } catch (e) { console.warn("Cloud-Spielstand nicht lesbar:", e); }
    const local = readLocal(saveKey);
    let chosen = null;
    if (cloud && local) chosen = (local.lastSeen || 0) > (cloud.lastSeen || 0) ? local : cloud;
    else chosen = cloud || local;
    if (!chosen) {
      // Erstes Mal mit diesem Konto: Fortschritt aus der alten Version übernehmen
      chosen = readLocal(SAVE_KEY);
      if (chosen) {
        try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* egal */ }
        toast("Dein bisheriger Fortschritt aus diesem Browser wurde in dein Konto übernommen.");
      }
    }
    state = Object.assign(freshState(), chosen || {});
    state.name = user.name; // der Name gehört zum Konto und ist fest
    upKey = "";
    lastCloudJson = cloud ? JSON.stringify(cloud) : "";
    offlineProgress();
    lastTick = Date.now();
    renderAll();
    toast("Willkommen, " + user.name + "!");
    startLoop();
    lbReady = true;
    await cloudSave();
    await pushScore(true);
    await refreshLeaderboard();
  }

  async function logout() {
    await cloudSave();
    await pushScore(false);
    await LB.logout();
    location.reload();
  }

  function bindEvents() {
    $("cauldron").addEventListener("click", onCauldronClick);
    $("prestigeBtn").addEventListener("click", transmute);

    $("authForm").addEventListener("submit", onAuthSubmit);
    $("authDialog").addEventListener("cancel", (e) => e.preventDefault()); // ohne Anmeldung kein Spiel
    document.querySelectorAll(".authtabs button").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.mode)));
    $("logoutBtn").addEventListener("click", logout);

    document.querySelectorAll(".tabs button").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
        if (b.dataset.tab === "bestenliste" && Date.now() - lastFetch > 15000) {
          pushScore(false).then(refreshLeaderboard);
        }
      });
    });

    document.querySelectorAll(".buyamount button").forEach((b) => {
      b.addEventListener("click", () => {
        buyAmount = b.dataset.amt === "max" ? "max" : Number(b.dataset.amt);
        document.querySelectorAll(".buyamount button").forEach((x) => x.classList.toggle("active", x === b));
        renderGenerators();
      });
    });

    $("lbRefresh").addEventListener("click", () => pushScore(false).then(refreshLeaderboard));

    $("exportBtn").addEventListener("click", () => {
      save();
      $("saveText").value = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
      $("saveText").select();
      toast("Spielstand exportiert. Kopiere den Text und bewahre ihn gut auf.");
    });

    $("importBtn").addEventListener("click", () => {
      try {
        const data = JSON.parse(decodeURIComponent(escape(atob($("saveText").value.trim()))));
        if (typeof data !== "object" || data === null || typeof data.essence !== "number") throw new Error("ungültig");
        const name = state.name;
        state = Object.assign(freshState(), data);
        state.name = name; // Name bleibt der des angemeldeten Kontos
        upKey = "";
        save();
        forceCloud = true;
        cloudSave().then(() => pushScore(true));
        renderAll();
        toast("Spielstand geladen!");
      } catch (e) {
        toast("Das ist kein gültiger Spielstand.");
      }
    });

    $("resetBtn").addEventListener("click", () => {
      if (!confirm("Wirklich ALLES löschen? Das kann nicht rückgängig gemacht werden.")) return;
      const name = state.name;
      state = freshState();
      state.name = name;
      upKey = "";
      save();
      forceCloud = true;
      cloudSave();
      renderAll();
      toast("Neuer Anfang. Viel Glück, Alchemist!");
    });

    window.addEventListener("beforeunload", save);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { save(); cloudSave(); pushScore(false); }
    });
  }

  // ---------------------------------------------------------------
  // Spielschleife
  // ---------------------------------------------------------------
  let lastTick = Date.now();
  let ticks = 0;

  function tick() {
    const now = Date.now();
    const dt = Math.min((now - lastTick) / 1000, OFFLINE_MAX_S);
    lastTick = now;
    earn(totalEps() * dt);
    checkAchievements();
    ticks++;
    renderTop();
    renderGenerators();
    renderUpgrades();
    renderPrestige();
    if (ticks % 5 === 0) renderAchievements();
    if (ticks % 100 === 0) save(); // alle 10 Sekunden
  }

  function offlineProgress() {
    const away = Math.min((Date.now() - state.lastSeen) / 1000, OFFLINE_MAX_S);
    const eps = totalEps();
    if (away > 60 && eps > 0) {
      const gain = eps * away * OFFLINE_RATE;
      earn(gain);
      const h = Math.floor(away / 3600), m = Math.floor((away % 3600) / 60);
      toast("Willkommen zurück! In " + (h ? h + " Std. " : "") + m + " Min. haben deine Gehilfen " + fmt(gain) + " Essenz gebraut.");
    }
  }

  // ---------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------
  let loopStarted = false;

  function startLoop() {
    if (loopStarted) return;
    loopStarted = true;
    setInterval(tick, 100);
    // Jede Minute: Spielstand in die Cloud, Punkte melden, Bestenliste holen
    setInterval(async () => {
      await cloudSave();
      await pushScore(false);
      await refreshLeaderboard();
    }, 60000);
  }

  async function boot() {
    buildGenerators();
    buildAchievements();
    bindEvents();
    renderAll();

    if (!LB || !LB.isConfigured()) {
      // Ohne Firebase: einfach lokal spielen, ohne Konto und Bestenliste
      saveKey = SAVE_KEY;
      state = Object.assign(freshState(), readLocal(SAVE_KEY) || {});
      state.name = state.name || "Alchemist";
      $("logoutBtn").hidden = true;
      $("lbRefresh").style.display = "none";
      setLbStatus("Die Bestenliste ist noch nicht eingerichtet (siehe ANLEITUNG.md).");
      offlineProgress();
      renderAll();
      startLoop();
      return;
    }

    setLbStatus("Verbinde…");
    let user = null;
    try {
      user = await LB.init();
    } catch (e) {
      console.error(e);
      setLbStatus("Keine Verbindung.");
      showAuth("Keine Verbindung zum Server. Prüfe dein Internet und lade die Seite neu.");
      return;
    }
    if (user) await startSession(user);
    else {
      setLbStatus("Melde dich an, um die Bestenliste zu sehen.");
      showAuth();
    }
  }

  boot();
})();
