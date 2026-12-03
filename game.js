// =====================================================================
// Alchemisten-Werkstatt – Spiellogik
// =====================================================================
(function () {
  "use strict";

  const SAVE_KEY = "alchemie-save-v1";
  // Saison: Wird die Zahl erhöht, starten alle Spieler beim nächsten Öffnen neu.
  // Muss zu SEASON in leaderboard.js und zu firestore.rules passen.
  const SEASON = 2;
  const GROWTH = 1.15;              // Jeder Kauf macht den nächsten 15 % teurer
  const PRESTIGE_MIN = 1e6;         // Ab so viel Essenz pro Durchlauf gibt es den ersten Stein
  const STONE_BONUS = 0.10;         // Jeder unverbrauchte Stein der Weisen: +10 % Produktion
  const ACH_BONUS = 0.02;           // Jeder Erfolg: +2 % Produktion
  // Wachstum absichtlich gebremst, damit sich nichts ins Unendliche hochschaukelt:
  // Steine wachsen mit der dritten Wurzel, Elixiere addieren statt multiplizieren
  // und werden immer teurer (25, 100, 225, 400 … Steine).
  const ELIXIR_COST = 25;           // Grundpreis; das n-te Elixier kostet 25 × n²
  const ELIXIR_PROD = 0.5;          // Jedes Elixier: +50 % Produktion (addiert)
  const ELIXIR_STONES = 0.25;       // Jedes Elixier: +25 % Steine pro Transmutation (addiert)

  // Goldene Phiole: pro Spielminute (Seite sichtbar) diese Chance, dass sie erscheint
  const PHIAL_CHANCE_PER_MIN = 0.02;
  const PHIAL_VISIBLE_S = 15;       // so lange kann man sie anklicken
  const HISTORY_EVERY_S = 300;      // Verlauf: alle 5 Minuten Spielzeit ein Messpunkt
  const HISTORY_MAX = 288;

  // ---------------------------------------------------------------
  // Spielinhalte
  // ---------------------------------------------------------------
  const INGREDIENTS = [
    { id: "mondkraut", name: "Mondkraut",      icon: "🌿" },
    { id: "kristall",  name: "Kristallstaub",  icon: "✨" },
    { id: "schuppe",   name: "Drachenschuppe", icon: "🐉" },
  ];

  // ing: Zutaten pro Sekunde. Die Menge wächst nur mit der Wurzel der Anzahl
  // (4× so viele Gehilfen = 2× so viele Zutaten), damit Tränke selten bleiben.
  const GENERATORS = [
    { id: "kraeuter", name: "Kräutersammlerin",  icon: "🌿", cost: 15,     eps: 0.1,    ing: { mondkraut: 0.0005 },                 desc: "Sammelt Mondkraut am Waldrand." },
    { id: "lehrling", name: "Lehrling",          icon: "🧑‍🎓", cost: 100,    eps: 1,      ing: { mondkraut: 0.001 },                  desc: "Rührt eifrig, verschüttet aber die Hälfte." },
    { id: "kessel",   name: "Kupferkessel",      icon: "🫖", cost: 1100,   eps: 8,      ing: { kristall: 0.0004 },                  desc: "Blubbert Tag und Nacht vor sich hin." },
    { id: "destille", name: "Destillierturm",    icon: "⚗️", cost: 12000,  eps: 47,     ing: { kristall: 0.0006 },                  desc: "Trennt das Wesentliche vom Rest." },
    { id: "golem",    name: "Lehmgolem",         icon: "🗿", cost: 130000, eps: 260,    ing: { schuppe: 0.0003 },                   desc: "Wird nie müde und beschwert sich nie." },
    { id: "observ",   name: "Mondobservatorium", icon: "🔭", cost: 1.4e6,  eps: 1400,   ing: { kristall: 0.0006 },                  desc: "Braut nur bei Vollmond – also immer." },
    { id: "schmiede", name: "Kristallschmiede",  icon: "💎", cost: 2e7,    eps: 7800,   ing: { kristall: 0.0008, schuppe: 0.0003 }, desc: "Bindet Essenz in funkelnde Kristalle." },
    { id: "portal",   name: "Sternenportal",     icon: "🌀", cost: 3.3e8,  eps: 44000,  ing: { schuppe: 0.0005 },                   desc: "Holt Essenz aus fremden Welten." },
    { id: "zeit",     name: "Zeitkessel",        icon: "⏳", cost: 5.1e9,  eps: 260000, ing: { schuppe: 0.0008 },                   desc: "Braut den Trank von morgen schon heute." },
    { id: "baum",     name: "Weltenbaum",        icon: "🌳", cost: 7.5e10, eps: 1.6e6,  ing: { mondkraut: 0.0015, schuppe: 0.001 }, desc: "Seine Wurzeln reichen durch alle Zeiten." },
  ];
  const GEN_BY_ID = Object.fromEntries(GENERATORS.map((g) => [g.id, g]));

  const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];
  const TIER_REQ = [1, 10, 25, 50, 100, 150, 200];
  const TIER_COST = [10, 50, 500, 5e4, 5e6, 5e8, 5e10];

  const UPGRADES = [];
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
    { id: "reso4", name: "Alkahest-Rührer", icon: "🌀", cost: 5e12, desc: "Jeder Klick bringt zusätzlich 5 % deiner Essenz pro Sekunde.",
      unlocked: () => state.runEarned >= 1e12, effect: { type: "clickPct", pct: 0.05 } },
    { id: "reso5", name: "Hand der Quintessenz", icon: "🖐️", cost: 5e15, desc: "Jeder Klick bringt zusätzlich 7 % deiner Essenz pro Sekunde.",
      unlocked: () => state.runEarned >= 1e15, effect: { type: "clickPct", pct: 0.07 } },
    { id: "stab4", name: "Rührstab des Drachen", icon: "🐉", cost: 1e10, desc: "Klicks bringen doppelt so viel.",
      unlocked: () => state.clicks >= 1000, effect: { type: "click", mult: 2 } },
    { id: "stab5", name: "Rührstab der Sterne", icon: "🌟", cost: 1e13, desc: "Klicks bringen doppelt so viel.",
      unlocked: () => state.clicks >= 3000, effect: { type: "click", mult: 2 } },
    { id: "trieb1", name: "Antreiber", icon: "📣", cost: 5e5, desc: "Solange du klickst (bis 5 Sek. nach dem letzten Klick), arbeiten alle Gehilfen +25 % schneller.",
      unlocked: () => state.clicks >= 200, effect: { type: "active", add: 0.25 } },
    { id: "trieb2", name: "Meisterrufe", icon: "🎺", cost: 5e9, desc: "Solange du klickst, arbeiten alle Gehilfen zusätzlich +50 % schneller.",
      unlocked: () => state.clicks >= 2000, effect: { type: "active", add: 0.5 } },
    { id: "trieb3", name: "Rhythmus der Alchemie", icon: "🥁", cost: 5e13, desc: "Solange du klickst, arbeiten alle Gehilfen zusätzlich +75 % schneller.",
      unlocked: () => state.clicks >= 5000, effect: { type: "active", add: 0.75 } },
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

  // Tränke im Labor
  const POTIONS = [
    { id: "eile",      name: "Trank der Eile",          icon: "🧪", cost: { mondkraut: 20 },
      desc: "Produktion ×2 für 5 Minuten.", buff: { type: "prod", mult: 2, dur: 300 } },
    { id: "staerke",   name: "Trank der Stärke",        icon: "💪", cost: { mondkraut: 15, kristall: 8 },
      desc: "Klicks ×5 für 5 Minuten.", buff: { type: "click", mult: 5, dur: 300 } },
    { id: "glueck",    name: "Glückstrank",             icon: "🍀", cost: { kristall: 15, schuppe: 4 },
      desc: "Goldene Phiolen erscheinen 3× so oft, 10 Minuten lang.", buff: { type: "phial", mult: 3, dur: 600 } },
    { id: "wohlstand", name: "Elixier des Wohlstands",  icon: "💰", cost: { kristall: 30, schuppe: 10 },
      desc: "Bringt sofort so viel Essenz wie 30 Minuten Produktion.", instant: 1800 },
    { id: "weisheit",  name: "Trank der Weisheit",      icon: "🔮", cost: { mondkraut: 60, kristall: 40, schuppe: 15 },
      desc: "Produktion ×3 für 10 Minuten.", buff: { type: "prod", mult: 3, dur: 600 } },
  ];

  // Steine-Shop: dauerhafte Fähigkeiten
  const PERKS = [
    { id: "arme",     name: "Kräftige Arme",       icon: "💪", cost: 2, desc: "Klicks bringen ×3." },
    { id: "fruehstart", name: "Frühstart",         icon: "🌅", cost: 2, desc: "Nach jeder Transmutation startest du mit 10 Kräutersammlerinnen und 5 Lehrlingen." },
    { id: "naechte",  name: "Lange Nächte",        icon: "🌙", cost: 3, desc: "Offline-Fortschritt bis 16 statt 8 Stunden." },
    { id: "beutel",   name: "Zutatenbeutel",       icon: "🎒", cost: 3, desc: "Gehilfen sammeln doppelt so viele Zutaten." },
    { id: "glueck",   name: "Glückspilz",          icon: "🍄", cost: 4, desc: "Goldene Phiolen erscheinen doppelt so oft." },
    { id: "forscher", name: "Forscherdrang",       icon: "🔬", cost: 4, desc: "Forschung ist 25 % billiger." },
    { id: "traum",    name: "Traumwandler",        icon: "💤", cost: 5, desc: "Offline arbeiten die Gehilfen mit voller statt halber Kraft." },
    { id: "phiolenzeit", name: "Goldene Stunde",   icon: "⏰", cost: 5, desc: "Effekte der goldenen Phiole halten doppelt so lang." },
    { id: "sparsam",  name: "Sparsame Meister",    icon: "🪙", cost: 6, desc: "Alle Gehilfen sind 10 % billiger." },
    { id: "ruehrmeister", name: "Rührmeister",   icon: "🌪️", cost: 4, desc: "Deine Klick-Combo kann bis ×3 statt ×2 steigen." },
    { id: "wissen",   name: "Altes Wissen",        icon: "📚", cost: 8, desc: "Rezeptbücher (Bücher-Forschung) bleiben bei Transmutationen erhalten." },
  ];
  const PERK_BY_ID = Object.fromEntries(PERKS.map((p) => [p.id, p]));

  // Erfolge (hidden: Name und Beschreibung erst nach dem Erreichen sichtbar)
  const ACHIEVEMENTS = [
    { id: "klick1",  name: "Erster Tropfen",          desc: "Braue zum ersten Mal.",                         test: () => state.clicks >= 1 },
    { id: "klick100", name: "Warmgerührt",            desc: "Braue 100 Mal von Hand.",                       test: () => state.clicks >= 100 },
    { id: "klick2",  name: "Fleissige Hände",         desc: "Braue 1’000 Mal von Hand.",                     test: () => state.clicks >= 1000 },
    { id: "klick3",  name: "Sehnenscheiden-Alchemie", desc: "Braue 10’000 Mal von Hand.",                    test: () => state.clicks >= 10000 },
    { id: "klick4",  name: "Unermüdlich",             desc: "Braue 50’000 Mal von Hand.",                    test: () => state.clicks >= 50000 },
    { id: "ess1",    name: "Ein Hauch Magie",         desc: "Braue insgesamt 1’000 Essenz.",                 test: () => state.totalEarned >= 1e3 },
    { id: "ess2",    name: "Millionär der Mixturen",  desc: "Braue insgesamt 1 Million Essenz.",             test: () => state.totalEarned >= 1e6 },
    { id: "ess3",    name: "Milliardenbrau",          desc: "Braue insgesamt 1 Milliarde Essenz.",           test: () => state.totalEarned >= 1e9 },
    { id: "ess4",    name: "Billionenbrise",          desc: "Braue insgesamt 1 Billion Essenz.",             test: () => state.totalEarned >= 1e12 },
    { id: "ess5",    name: "Brodelnde Unendlichkeit", desc: "Braue insgesamt 1 Billiarde Essenz.",           test: () => state.totalEarned >= 1e15 },
    { id: "ess6",    name: "Jenseits der Zahlen",     desc: "Braue insgesamt 1 Trillion Essenz.",            test: () => state.totalEarned >= 1e18 },
    { id: "eps1",    name: "Es läuft von selbst",     desc: "Erreiche 100 Essenz pro Sekunde.",              test: () => totalEps() >= 100 },
    { id: "eps3",    name: "Brodelnder Betrieb",      desc: "Erreiche 10’000 Essenz pro Sekunde.",           test: () => totalEps() >= 1e4 },
    { id: "eps2",    name: "Fliessband der Magie",    desc: "Erreiche 1 Million Essenz pro Sekunde.",        test: () => totalEps() >= 1e6 },
    { id: "eps4",    name: "Sturzflut",               desc: "Erreiche 1 Milliarde Essenz pro Sekunde.",      test: () => totalEps() >= 1e9 },
    { id: "lehr10",  name: "Kleine Schule",           desc: "Stelle 10 Lehrlinge ein.",                      test: () => owned("lehrling") >= 10 },
    { id: "g100",    name: "Hundertschaft",           desc: "Besitze 100 Gehilfen gleichzeitig.",            test: () => totalOwned() >= 100 },
    { id: "g500",    name: "Grosse Gilde",            desc: "Besitze 500 Gehilfen gleichzeitig.",            test: () => totalOwned() >= 500 },
    { id: "alle",    name: "Volle Werkstatt",         desc: "Besitze von jedem Gehilfen mindestens einen.",  test: () => GENERATORS.every((g) => owned(g.id) > 0) },
    { id: "hain",    name: "Heiliger Hain",           desc: "Besitze 10 Weltenbäume.",                       test: () => owned("baum") >= 10 },
    { id: "for10",   name: "Wissbegierig",            desc: "Besitze 10 Forschungen gleichzeitig.",          test: () => state.upgrades.length >= 10 },
    { id: "for30",   name: "Gelehrte Werkstatt",      desc: "Besitze 30 Forschungen gleichzeitig.",          test: () => state.upgrades.length >= 30 },
    { id: "trans1",  name: "Die erste Wandlung",      desc: "Führe eine Transmutation durch.",               test: () => state.transmutations >= 1 },
    { id: "trans5",  name: "Meister der Wandlung",    desc: "Führe 5 Transmutationen durch.",                test: () => state.transmutations >= 5 },
    { id: "trans25", name: "Ewiger Kreislauf",        desc: "Führe 25 Transmutationen durch.",               test: () => state.transmutations >= 25 },
    { id: "stein10", name: "Steinsammler",            desc: "Verdiene insgesamt 10 Steine der Weisen.",      test: () => state.stonesEarned >= 10 },
    { id: "stein25", name: "Steinbruch",              desc: "Verdiene insgesamt 25 Steine der Weisen.",      test: () => state.stonesEarned >= 25 },
    { id: "stein100", name: "Gebirge der Weisheit",   desc: "Verdiene insgesamt 100 Steine der Weisen.",     test: () => state.stonesEarned >= 100 },
    { id: "phiole1", name: "Goldfund",                desc: "Fange eine goldene Phiole.",                    test: () => state.phials >= 1 },
    { id: "phiole10", name: "Phiolenjäger",           desc: "Fange 10 goldene Phiolen.",                     test: () => state.phials >= 10 },
    { id: "phiole50", name: "Goldrausch",             desc: "Fange 50 goldene Phiolen.",                     test: () => state.phials >= 50 },
    { id: "trank1",  name: "Erster Trank",            desc: "Braue einen Trank im Labor.",                   test: () => state.potionsBrewed >= 1 },
    { id: "trank10", name: "Braumeister",             desc: "Braue 10 Tränke.",                              test: () => state.potionsBrewed >= 10 },
    { id: "trank50", name: "Trankpanscher",           desc: "Braue 50 Tränke.",                              test: () => state.potionsBrewed >= 50 },
    { id: "perk1",   name: "Erste Fähigkeit",         desc: "Kaufe eine Fähigkeit im Steine-Shop.",          test: () => state.perks.length >= 1 },
    { id: "perkall", name: "Allwissend",              desc: "Besitze alle Fähigkeiten aus dem Steine-Shop.", test: () => state.perks.length >= PERKS.length },
    { id: "elixier1", name: "Lebenselixier",          desc: "Braue ein Elixier des Lebens.",                 test: () => state.elixirs >= 1 },
    { id: "elixier5", name: "Unsterblich",            desc: "Braue 5 Elixiere des Lebens.",                  test: () => state.elixirs >= 5 },
    { id: "woche",   name: "Wochenheld",              desc: "Braue in einer Woche 1 Milliarde Essenz.",      test: () => state.weekEarned >= 1e9 },
    { id: "zeit1",   name: "Stammgast",               desc: "Spiele insgesamt 1 Stunde.",                    test: () => state.playTime >= 3600 },
    { id: "zeit10",  name: "Hausalchemist",           desc: "Spiele insgesamt 10 Stunden.",                  test: () => state.playTime >= 36000 },
    // versteckte Erfolge
    { id: "eule",    name: "Nachteule",               desc: "Spiele zwischen Mitternacht und 4 Uhr früh.",   hidden: true, test: () => new Date().getHours() < 4 },
    { id: "ungeduld", name: "Ungeduldig",             desc: "Transmutiere für genau einen Stein.",            hidden: true, test: () => !!state.flags.impatient },
    { id: "pleite",  name: "Alles investiert",        desc: "Gib im Steine-Shop deinen letzten Stein aus.",  hidden: true, test: () => !!state.flags.broke },
    { id: "combo50",  name: "Im Takt",                desc: "Erreiche eine Combo von 50.",                   test: () => state.bestCombo >= 50 },
    { id: "combo100", name: "Wirbelwind",             desc: "Erreiche eine Combo von 100.",                  test: () => state.bestCombo >= 100 },
    { id: "combo200", name: "Tornado",                desc: "Erreiche eine Combo von 200.",                  test: () => state.bestCombo >= 200 },
    { id: "combo500", name: "Unaufhaltsam",           desc: "Erreiche eine Combo von 500.",                  test: () => state.bestCombo >= 500 },
    { id: "combo1500", name: "Klick-Legende",         desc: "Erreiche eine Combo von 1’500.",                test: () => state.bestCombo >= 1500 },
    { id: "combo3000", name: "Ewige Bewegung",        desc: "Erreiche eine Combo von 3’000.",                test: () => state.bestCombo >= 3000 },
    { id: "flink",   name: "Flinke Finger",           desc: "Klicke 20 Mal innerhalb von 2 Sekunden.",       hidden: true, test: () => !!state.flags.fast },
    { id: "sammler", name: "Vorratskammer",           desc: "Habe von jeder Zutat 100 Stück.",               hidden: true, test: () => INGREDIENTS.every((i) => (state.ing[i.id] || 0) >= 100) },
    { id: "reisend", name: "Zeitreisender",           desc: "Komm nach mehr als 8 Stunden Pause zurück.",    hidden: true, test: () => !!state.flags.traveler },
    { id: "verpasst", name: "Zu langsam",             desc: "Lass eine goldene Phiole davonfliegen.",        hidden: true, test: () => !!state.flags.missed },
  ];

  // ---------------------------------------------------------------
  // Spielstand
  // ---------------------------------------------------------------
  function freshState() {
    return {
      essence: 0,
      runEarned: 0,        // seit der letzten Transmutation
      totalEarned: 0,      // insgesamt – zählt für die Bestenliste
      clicks: 0,
      owned: {},
      upgrades: [],
      achievements: [],
      stones: 0,           // unverbrauchte Steine (geben +10 % je Stein)
      stonesEarned: 0,     // insgesamt verdiente Steine
      transmutations: 0,
      perks: [],
      elixirs: 0,
      ing: {},             // Zutaten
      buffs: {},           // aktive Effekte { id: { type, mult, ends, name, icon } }
      phials: 0,
      potionsBrewed: 0,
      playTime: 0,         // Sekunden mit sichtbarer Seite
      bestEps: 0,
      bestCombo: 0,
      history: [],         // [{ t, eps }]
      historyClock: 0,
      season: SEASON,
      week: weekId(),
      weekEarned: 0,
      flags: {},
      name: "",
      lastSeen: Date.now(),
    };
  }

  // Ältere Spielstände auf das neue Format bringen
  function normalize(s) {
    const st = Object.assign(freshState(), s || {});
    if (s && s.stonesEarned == null) st.stonesEarned = st.stones;
    ["owned", "ing", "buffs", "flags"].forEach((k) => { if (!st[k] || typeof st[k] !== "object") st[k] = {}; });
    ["upgrades", "achievements", "perks", "history"].forEach((k) => { if (!Array.isArray(st[k])) st[k] = []; });
    return st;
  }

  const inSeason = (s) => !!s && s.season === SEASON;

  let state = freshState();
  let saveKey = null; // erst nach dem Anmelden bekannt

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
  // Hilfsfunktionen
  // ---------------------------------------------------------------
  function weekId(d) {
    d = d || new Date();
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = t.getUTCFullYear();
    const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
    return y + "-W" + String(w).padStart(2, "0");
  }

  const owned = (id) => state.owned[id] || 0;
  const totalOwned = () => GENERATORS.reduce((s, g) => s + owned(g.id), 0);
  const hasUp = (id) => state.upgrades.includes(id);
  const hasPerk = (id) => state.perks.includes(id);

  function boughtEffects(type) {
    return state.upgrades.map((id) => UP_BY_ID[id]).filter((u) => u && u.effect.type === type).map((u) => u.effect);
  }

  function buffMult(type) {
    const now = Date.now();
    let m = 1;
    Object.values(state.buffs).forEach((b) => { if (b.type === type && b.ends > now) m *= b.mult; });
    return m;
  }

  // ---------- Selbst klicken lohnt sich ----------
  // Combo: Jeder Klick innerhalb von COMBO_WINDOW nach dem letzten gibt +1 %, bis zur Obergrenze.
  const COMBO_WINDOW = 1500;   // ms ohne Klick, bis die Combo verfällt
  const ACTIVE_WINDOW = 5000;  // ms nach dem letzten Klick zählt man als "aktiv"
  let combo = 0;
  let lastClickAt = 0;

  const comboCap = () => (hasPerk("ruehrmeister") ? 200 : 100);
  // Grosse Combo-Stufen für Ausdauernde
  const COMBO_TIERS = [{ at: 500, mult: 3 }, { at: 1500, mult: 4 }, { at: 3000, mult: 5 }];

  function comboMult() {
    let m = 1 + Math.min(combo, comboCap()) / 100;
    COMBO_TIERS.forEach((t) => { if (combo >= t.at && t.mult > m) m = t.mult; });
    return m;
  }

  // Nächstes Ziel: erst das Ende des stetigen Anstiegs, danach die grossen Stufen
  function nextComboGoal() {
    const cur = comboMult();
    if (combo < comboCap()) return { at: comboCap(), mult: 1 + comboCap() / 100 };
    return COMBO_TIERS.find((t) => combo < t.at && t.mult > cur) || null;
  }
  const isActive = () => Date.now() - lastClickAt < ACTIVE_WINDOW;
  // Antreiber-Forschung: Bonus auf alle Gehilfen, solange man klickt
  const activeBonus = () => (isActive() ? boughtEffects("active").reduce((s, e) => s + e.add, 0) : 0);

  function globalMult(withBuffs) {
    let m = (1 + STONE_BONUS * state.stones) * (1 + ACH_BONUS * state.achievements.length) * elixirMult();
    boughtEffects("global").forEach((e) => { m *= e.mult; });
    if (withBuffs !== false) m *= buffMult("prod") * (1 + activeBonus());
    return m;
  }

  function genMult(id) {
    let m = 1;
    boughtEffects("gen").forEach((e) => { if (e.gen === id) m *= e.mult; });
    return m;
  }

  const genEps = (g, withBuffs) => g.eps * owned(g.id) * genMult(g.id) * globalMult(withBuffs);
  const totalEps = (withBuffs) => GENERATORS.reduce((s, g) => s + genEps(g, withBuffs), 0);

  function clickValue() {
    let base = 1;
    boughtEffects("click").forEach((e) => { base *= e.mult; });
    if (hasPerk("arme")) base *= 3;
    base *= buffMult("click");
    const pct = boughtEffects("clickPct").reduce((s, e) => s + e.pct, 0);
    return (base * globalMult() + totalEps() * pct) * comboMult();
  }

  function ingRates() {
    const r = {};
    const mult = hasPerk("beutel") ? 2 : 1;
    GENERATORS.forEach((g) => {
      Object.entries(g.ing).forEach(([k, v]) => { r[k] = (r[k] || 0) + v * Math.sqrt(owned(g.id)) * mult; });
    });
    return r;
  }

  const genCost = (g) => g.cost * (hasPerk("sparsam") ? 0.9 : 1);
  const upCost = (u) => u.cost * (hasPerk("forscher") ? 0.75 : 1);

  function costFor(g, n) {
    const first = genCost(g) * Math.pow(GROWTH, owned(g.id));
    return first * (Math.pow(GROWTH, n) - 1) / (GROWTH - 1);
  }

  function maxAffordable(g) {
    const first = genCost(g) * Math.pow(GROWTH, owned(g.id));
    return Math.max(0, Math.floor(Math.log(state.essence * (GROWTH - 1) / first + 1) / Math.log(GROWTH)));
  }

  const stoneMult = () => 1 + ELIXIR_STONES * state.elixirs;
  const elixirMult = () => 1 + ELIXIR_PROD * state.elixirs;
  const elixirCost = () => ELIXIR_COST * Math.pow(state.elixirs + 1, 2);
  // 1 Stein bei 1 Mio., 2 bei 8 Mio., 10 bei 1 Mrd., 100 bei 1 Billiarde (dritte Wurzel)
  const stonesOnReset = () => Math.floor(Math.cbrt(state.runEarned / PRESTIGE_MIN) * stoneMult());
  // Ab wie viel Essenz in diesem Durchlauf gibt es n Steine?
  const essenceForStones = (n) => Math.pow(n / stoneMult(), 3) * PRESTIGE_MIN;

  const offlineMax = () => (hasPerk("naechte") ? 16 : 8) * 3600;
  const offlineRate = () => (hasPerk("traum") ? 1 : 0.5);

  function earn(x) {
    state.essence += x;
    state.runEarned += x;
    state.totalEarned += x;
    state.weekEarned += x;
  }

  function favGen() {
    let best = null;
    GENERATORS.forEach((g) => { if (owned(g.id) > 0 && (!best || owned(g.id) >= owned(best.id))) best = g; });
    return best ? best.id : "";
  }

  // ---------------------------------------------------------------
  // Zahlen und Zeiten schön darstellen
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

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h) return h + " Std. " + m + " Min.";
    if (m) return m + " Min. " + s + " Sek.";
    return s + " Sek.";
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

  const activeTab = () => (document.querySelector(".tabs button.active") || {}).dataset?.tab;

  // ---------------------------------------------------------------
  // Ton und Musik (alles mit dem Browser erzeugt, keine Dateien nötig)
  // ---------------------------------------------------------------
  const Sound = (function () {
    let ctx = null, master = null, musicBus = null, musicTimer = null, drone = null;
    const prefs = { sfx: true, music: false, phial: true };
    try { Object.assign(prefs, JSON.parse(localStorage.getItem("alchemie-audio") || "{}")); } catch (e) { /* egal */ }
    const savePrefs = () => { try { localStorage.setItem("alchemie-audio", JSON.stringify(prefs)); } catch (e) { /* egal */ } };

    function ensure() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.6;
        master.connect(ctx.destination);
      }
      if (ctx.state === "suspended") ctx.resume();
      return true;
    }

    function tone(freq, dur, o) {
      o = o || {};
      const t0 = ctx.currentTime + (o.delay || 0);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = o.type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(o.vol || 0.15, t0 + (o.attack || 0.01));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(o.dest || master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    }

    const sfx = (fn) => { if (prefs.sfx && ensure()) fn(); };

    // Ruhige Musik: zufällige Töne aus einer Fünfton-Leiter über einem leisen Grundton
    const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];
    function startMusic() {
      if (musicTimer || !ensure()) return;
      musicBus = ctx.createGain();
      musicBus.gain.value = 0.35;
      musicBus.connect(master);
      drone = ctx.createOscillator();
      const dg = ctx.createGain();
      drone.type = "sine";
      drone.frequency.value = 110;
      dg.gain.value = 0.025;
      drone.connect(dg);
      dg.connect(musicBus);
      drone.start();
      musicTimer = setInterval(() => {
        if (document.hidden) return;
        const f = SCALE[Math.floor(Math.random() * SCALE.length)];
        tone(f, 2.4, { vol: 0.05, attack: 0.3, dest: musicBus });
        if (Math.random() < 0.3) tone(f * 1.5, 2.6, { vol: 0.025, attack: 0.4, dest: musicBus, delay: 0.45 });
      }, 950);
    }
    function stopMusic() {
      clearInterval(musicTimer);
      musicTimer = null;
      if (drone) { drone.stop(); drone = null; }
      if (musicBus) { musicBus.disconnect(); musicBus = null; }
    }

    return {
      prefs,
      bubble: () => sfx(() => tone(250 + Math.random() * 150, 0.15, { slide: 600 + Math.random() * 300, vol: 0.12 })),
      buy: () => sfx(() => { tone(523, 0.09, { type: "triangle", vol: 0.1 }); tone(784, 0.12, { type: "triangle", vol: 0.1, delay: 0.07 }); }),
      chime: () => sfx(() => [660, 880, 1320].forEach((f, i) => tone(f, 0.35, { vol: 0.1, delay: i * 0.1 }))),
      potion: () => sfx(() => { for (let i = 0; i < 5; i++) tone(200 + Math.random() * 300, 0.2, { slide: 500 + Math.random() * 400, vol: 0.08, delay: i * 0.07 }); }),
      catchPhial: () => sfx(() => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.25, { type: "triangle", vol: 0.09, delay: i * 0.06 }))),
      // Eigener Klang, wenn eine goldene Phiole erscheint (separat schaltbar)
      phialAppears: () => { if (prefs.phial && ensure()) [784, 988, 1175, 1568, 1175, 1568].forEach((f, i) => tone(f, 0.5, { type: "sine", vol: 0.12, delay: i * 0.12 })); },
      set(key, on) {
        prefs[key] = on;
        savePrefs();
        if (key === "music") { if (on) startMusic(); else stopMusic(); }
        if (on) ensure();
      },
      unlock() { if (prefs.music) startMusic(); else if (prefs.sfx || prefs.phial) ensure(); },
    };
  })();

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
    Sound.buy();
    renderAll();
  }

  function renderGenerators() {
    GENERATORS.forEach((g, i) => {
      const r = genRows[g.id];
      const visible = i === 0 || owned(GENERATORS[i - 1].id) > 0 || owned(g.id) > 0;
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
      const n = buyAmount === "max" ? Math.max(1, maxAffordable(g)) : buyAmount;
      const c = costFor(g, n);
      r.cost.textContent = (n > 1 ? n + "× für " : "") + fmt(c);
      r.each.textContent = "+" + fmt(g.eps * genMult(g.id) * globalMult()) + "/s je Stück";
      r.ownedEl.textContent = owned(g.id);
      r.btn.disabled = c > state.essence;
      r.btn.title = owned(g.id) > 0 ? "Produziert gerade " + fmt(genEps(g)) + " Essenz/s" : "";
    });
  }

  // ---------------------------------------------------------------
  // Forschung
  // ---------------------------------------------------------------
  let upKey = "";
  let upButtons = [];

  function availableUpgrades() {
    return UPGRADES.filter((u) => !hasUp(u.id) && u.unlocked()).sort((a, b) => a.cost - b.cost);
  }

  function renderUpgrades() {
    const avail = availableUpgrades();
    const key = avail.map((u) => u.id).join(",") + "|" + hasPerk("forscher");
    if (key !== upKey) {
      upKey = key;
      const list = $("upList");
      list.textContent = "";
      upButtons = avail.map((u) => {
        const b = el("button", "up");
        b.append(el("div", "name", u.icon + " " + u.name), el("div", "desc", u.desc), el("div", "cost", fmt(upCost(u)) + " Essenz"));
        b.addEventListener("click", () => buyUpgrade(u));
        list.appendChild(b);
        return { u, b };
      });
      $("upEmpty").style.display = avail.length ? "none" : "";
    }
    let any = false;
    upButtons.forEach(({ u, b }) => {
      const ok = upCost(u) <= state.essence;
      b.disabled = !ok;
      if (ok) any = true;
    });
    $("upDot").classList.toggle("on", any);
  }

  function buyUpgrade(u) {
    const c = upCost(u);
    if (hasUp(u.id) || c > state.essence) return;
    state.essence -= c;
    state.upgrades.push(u.id);
    Sound.buy();
    toast("Erforscht: " + u.name);
    renderAll();
  }

  // ---------------------------------------------------------------
  // Labor (Zutaten und Tränke)
  // ---------------------------------------------------------------
  const potionButtons = {};

  function buildLab() {
    const list = $("potionList");
    POTIONS.forEach((p) => {
      const b = el("button", "up potion");
      const cost = el("div", "cost");
      b.append(el("div", "name", p.icon + " " + p.name), el("div", "desc", p.desc), cost);
      b.addEventListener("click", () => brew(p));
      list.appendChild(b);
      potionButtons[p.id] = { b, cost };
    });
  }

  function canBrew(p) {
    return Object.entries(p.cost).every(([k, v]) => (state.ing[k] || 0) >= v);
  }

  // Läuft derselbe Effekt schon, wird die neue Dauer an die Restzeit angehängt (stapeln).
  // Gibt die gesamte verbleibende Dauer in Sekunden zurück.
  function addBuff(id, b, durSec) {
    const now = Date.now();
    const old = state.buffs[id];
    const start = old && old.ends > now ? old.ends : now;
    state.buffs[id] = { type: b.type, mult: b.mult, ends: start + durSec * 1000, name: b.name, icon: b.icon };
    return (state.buffs[id].ends - now) / 1000;
  }

  function brew(p) {
    if (!canBrew(p)) return;
    Object.entries(p.cost).forEach(([k, v]) => { state.ing[k] -= v; });
    state.potionsBrewed += 1;
    if (p.instant) {
      const gain = totalEps() * p.instant;
      earn(gain);
      toast(p.icon + " " + p.name + ": +" + fmt(gain) + " Essenz!");
    } else {
      const total = addBuff("trank-" + p.id, { type: p.buff.type, mult: p.buff.mult, name: p.name, icon: p.icon }, p.buff.dur);
      toast(total > p.buff.dur + 1
        ? p.icon + " " + p.name + " verlängert: noch " + fmtTime(total)
        : p.icon + " " + p.name + " wirkt jetzt (" + fmtTime(p.buff.dur) + ")");
    }
    Sound.potion();
    renderAll();
  }

  function renderLab() {
    const rates = ingRates();
    const ingBox = $("ingList");
    ingBox.textContent = "";
    INGREDIENTS.forEach((i) => {
      const c = el("div", "ing");
      c.append(el("div", "ing-icon", i.icon), el("div", "ing-name", i.name),
        el("div", "ing-count", fmt(Math.floor(state.ing[i.id] || 0))),
        el("div", "ing-rate", "+" + fmt((rates[i.id] || 0) * 3600) + " pro Std."));
      ingBox.appendChild(c);
    });
    let any = false;
    POTIONS.forEach((p) => {
      const r = potionButtons[p.id];
      const ok = canBrew(p);
      r.b.disabled = !ok;
      if (ok) any = true;
      r.cost.textContent = Object.entries(p.cost).map(([k, v]) => {
        const ing = INGREDIENTS.find((i) => i.id === k);
        return ing.icon + " " + Math.floor(state.ing[k] || 0) + "/" + v;
      }).join("  ");
    });
    $("labDot").classList.toggle("on", any);
  }

  // Aktive Effekte (unter dem Kessel)
  function renderBuffs() {
    const now = Date.now();
    const box = $("buffs");
    box.textContent = "";
    Object.entries(state.buffs).forEach(([id, b]) => {
      if (b.ends <= now) { delete state.buffs[id]; return; }
      const label = b.type === "prod" ? "Produktion" : b.type === "click" ? "Klicks" : "Phiolen";
      box.appendChild(el("span", "buff", (b.icon || "✨") + " " + label + " ×" + b.mult + " · " + fmtTime((b.ends - now) / 1000)));
    });
  }

  // ---------------------------------------------------------------
  // Goldene Phiole
  // ---------------------------------------------------------------
  let phialClock = 0;     // zählt Sekunden sichtbarer Spielzeit bis zur nächsten Prüfung
  let phialTimeout = null;

  function phialChance() {
    return Math.min(1, PHIAL_CHANCE_PER_MIN * (hasPerk("glueck") ? 2 : 1) * buffMult("phial"));
  }

  function maybeSpawnPhial(dt) {
    if (document.hidden || !saveKey || !$("phial").hidden) return;
    phialClock += dt;
    while (phialClock >= 60) {
      phialClock -= 60;
      if (Math.random() < phialChance()) { spawnPhial(); return; }
    }
  }

  function spawnPhial() {
    const p = $("phial");
    p.style.left = (8 + Math.random() * 80) + "vw";
    p.style.top = (15 + Math.random() * 65) + "vh";
    p.hidden = false;
    Sound.phialAppears();
    clearTimeout(phialTimeout);
    phialTimeout = setTimeout(() => {
      if (!p.hidden) {
        p.hidden = true;
        state.flags.missed = true;
      }
    }, PHIAL_VISIBLE_S * 1000);
  }

  function catchPhial() {
    const p = $("phial");
    if (p.hidden) return;
    p.hidden = true;
    clearTimeout(phialTimeout);
    state.phials += 1;
    const durMult = hasPerk("phiolenzeit") ? 2 : 1;
    const roll = Math.random();
    if (roll < 0.6) {
      addBuff("phiole-rausch", { type: "prod", mult: 7, name: "Goldrausch", icon: "🌟" }, 30 * durMult);
      toast("🌟 Goldrausch! Produktion ×7 (" + fmtTime(30 * durMult) + ")");
    } else if (roll < 0.85) {
      const gain = Math.max(totalEps() * 600, clickValue() * 100);
      earn(gain);
      toast("💰 Glücksfund! +" + fmt(gain) + " Essenz.");
    } else {
      addBuff("phiole-klick", { type: "click", mult: 50, name: "Zauberhand", icon: "✋" }, 15 * durMult);
      toast("✋ Zauberhand! Klicks ×50 (" + fmtTime(15 * durMult) + ")");
    }
    Sound.catchPhial();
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
      const n = el("div", "name");
      const d = el("div", "desc");
      c.append(n, d);
      grid.appendChild(c);
      achCards[a.id] = { c, n, d };
    });
  }

  function checkAchievements() {
    ACHIEVEMENTS.forEach((a) => {
      if (!state.achievements.includes(a.id) && a.test()) {
        state.achievements.push(a.id);
        Sound.chime();
        toast("🏅 Erfolg: " + a.name);
      }
    });
  }

  function renderAchievements() {
    ACHIEVEMENTS.forEach((a) => {
      const done = state.achievements.includes(a.id);
      const r = achCards[a.id];
      r.c.classList.toggle("done", done);
      r.c.classList.toggle("secret", !!a.hidden && !done);
      r.n.textContent = (done ? "🏅 " : a.hidden ? "❓ " : "🔒 ") + (a.hidden && !done ? "Verstecktes Ziel" : a.name);
      r.d.textContent = a.hidden && !done ? "Finde selbst heraus, wie du das schaffst." : a.desc;
    });
    $("achCount").textContent = "(" + state.achievements.length + " / " + ACHIEVEMENTS.length + ")";
  }

  // ---------------------------------------------------------------
  // Transmutation (Steine der Weisen)
  // ---------------------------------------------------------------
  function renderPrestige() {
    const gain = stonesOnReset();
    const btn = $("prestigeBtn");
    // Die Leiste zählt nur die Strecke vom letzten erreichten Stein bis zum nächsten,
    // startet also nach jedem Stein wieder bei 0 %.
    const from = gain > 0 ? essenceForStones(gain) : 0;
    const need = essenceForStones(gain + 1) - from;
    const have = Math.max(0, state.runEarned - from);
    const pct = Math.min(100, (have / need) * 100);
    $("stoneNextLabel").textContent = gain === 0 ? "Nächster Stein der Weisen" : "Nächster Stein: +" + (gain + 1) + " statt +" + gain;
    $("stonePct").textContent = Math.floor(pct) + " %";
    $("stoneFill").style.width = pct + "%";
    $("stoneFill").parentElement.setAttribute("aria-valuenow", Math.floor(pct));
    $("stoneHave").textContent = fmt(have);
    $("stoneNeed").textContent = fmt(need);

    if (gain < 1) {
      $("prestigeText").textContent =
        "Die Leiste zählt die Essenz bis zum nächsten Stein und beginnt nach jedem Stein wieder bei 0 %. Ist sie voll, kannst du deine Werkstatt in einen Stein der Weisen verwandeln.";
      btn.disabled = true;
      btn.textContent = "Transmutieren";
    } else {
      $("prestigeText").textContent =
        "Jetzt transmutieren bringt " + gain + " Stein(e). Essenz, Gehilfen und Forschung werden zurückgesetzt; Steine, Fähigkeiten, Zutaten und Erfolge bleiben. Wer weiterbraut, bekommt mehr Steine auf einmal.";
      btn.disabled = false;
      btn.textContent = "Transmutieren (+" + gain + " 🔴)";
    }
  }

  // Gemeinsamer Neustart für Transmutation und Elixier
  function resetRun() {
    state.essence = 0;
    state.runEarned = 0;
    state.owned = hasPerk("fruehstart") ? { kraeuter: 10, lehrling: 5 } : {};
    state.upgrades = hasPerk("wissen") ? state.upgrades.filter((id) => UP_BY_ID[id] && UP_BY_ID[id].effect.type === "global") : [];
    upKey = "";
  }

  function transmute() {
    const gain = stonesOnReset();
    if (gain < 1) return;
    if (!confirm("Wirklich transmutieren?\n\nDu verlierst Essenz, Gehilfen und Forschung und erhältst dafür " + gain + " Stein(e) der Weisen.")) return;
    if (gain === 1) state.flags.impatient = true;
    state.stones += gain;
    state.stonesEarned += gain;
    state.transmutations += 1;
    resetRun();
    save();
    Sound.chime();
    toast("🔴 Transmutation gelungen! +" + gain + " Stein(e) der Weisen");
    renderAll();
    cloudSave();
    pushScore();
  }

  // ---------------------------------------------------------------
  // Steine-Shop und Elixier des Lebens
  // ---------------------------------------------------------------
  const perkButtons = {};

  function buildShop() {
    const list = $("perkList");
    PERKS.forEach((p) => {
      const b = el("button", "up perk");
      const cost = el("div", "cost");
      b.append(el("div", "name", p.icon + " " + p.name), el("div", "desc", p.desc), cost);
      b.addEventListener("click", () => buyPerk(p));
      list.appendChild(b);
      perkButtons[p.id] = { b, cost };
    });
  }

  function buyPerk(p) {
    if (hasPerk(p.id) || state.stones < p.cost) return;
    if (!confirm(p.name + " für " + p.cost + " Steine kaufen?\n\nAusgegebene Steine geben keine +10 % Produktion mehr, die Fähigkeit behältst du aber für immer.")) return;
    state.stones -= p.cost;
    state.perks.push(p.id);
    if (state.stones === 0) state.flags.broke = true;
    upKey = "";
    Sound.buy();
    toast(p.icon + " Neue Fähigkeit: " + p.name);
    renderAll();
    cloudSave();
  }

  function renderShop() {
    $("shopStones").textContent = state.stones;
    $("shopBonus").textContent = "+" + Math.round(state.stones * STONE_BONUS * 100) + " %";
    PERKS.forEach((p) => {
      const r = perkButtons[p.id];
      const own = hasPerk(p.id);
      r.b.classList.toggle("owned", own);
      r.b.disabled = own || state.stones < p.cost;
      r.cost.textContent = own ? "✔ Gekauft" : p.cost + " 🔴";
    });
    const cost = elixirCost();
    const pct = (n) => Math.round(n * 100) + " %";
    $("elixirText").textContent =
      "Du hast " + state.elixirs + " Elixier(e): +" + pct(ELIXIR_PROD * state.elixirs) + " Produktion und +" +
      pct(ELIXIR_STONES * state.elixirs) + " Steine pro Transmutation. " +
      "Jedes weitere Elixier bringt +" + pct(ELIXIR_PROD) + " Produktion und +" + pct(ELIXIR_STONES) + " Steine, " +
      "kostet aber immer mehr (25, 100, 225, 400 … Steine). Der aktuelle Durchlauf wird dabei zurückgesetzt; Fähigkeiten und Erfolge bleiben. " +
      "Tipp: Die verbrauchten Steine verlieren ihren +10-%-Bonus, es lohnt sich also erst, wenn du deutlich mehr Steine hast als nötig.";
    const btn = $("elixirBtn");
    btn.disabled = state.stones < cost;
    btn.textContent = "Elixier Nr. " + (state.elixirs + 1) + " brauen (" + state.stones + " / " + cost + " 🔴)";
  }

  function brewElixir() {
    const cost = elixirCost();
    if (state.stones < cost) return;
    if (!confirm("Elixier des Lebens brauen?\n\n" + cost + " Steine werden verschmolzen. Essenz, Gehilfen und Forschung werden zurückgesetzt.")) return;
    state.stones -= cost;
    state.elixirs += 1;
    resetRun();
    save();
    Sound.chime();
    toast("⚱️ Elixier des Lebens gebraut! Jetzt +" + Math.round(ELIXIR_PROD * state.elixirs * 100) + " % Produktion.");
    renderAll();
    cloudSave();
    pushScore();
  }

  // ---------------------------------------------------------------
  // Statistik
  // ---------------------------------------------------------------
  function statCard(label, value) {
    const c = el("div", "stat");
    c.append(el("div", "stat-label", label), el("div", "stat-value", value));
    return c;
  }

  function renderStats() {
    const grid = $("statGrid");
    grid.textContent = "";
    [
      ["Spielzeit", fmtTime(state.playTime)],
      ["Gesamt gebraut", fmt(state.totalEarned)],
      ["Diese Woche gebraut", fmt(state.weekEarned)],
      ["Essenz pro Sekunde", fmt(totalEps())],
      ["Rekord pro Sekunde", fmt(state.bestEps)],
      ["Klicks", state.clicks.toLocaleString("de-CH")],
      ["Beste Combo", state.bestCombo],
      ["Transmutationen", state.transmutations],
      ["Steine verdient", state.stonesEarned],
      ["Elixiere", state.elixirs],
      ["Goldene Phiolen", state.phials],
      ["Tränke gebraut", state.potionsBrewed],
      ["Erfolge", state.achievements.length + " / " + ACHIEVEMENTS.length],
    ].forEach(([l, v]) => grid.appendChild(statCard(l, String(v))));
    renderChart();
  }

  function renderChart() {
    const box = $("epsChart");
    box.textContent = "";
    const h = state.history;
    if (h.length < 2) {
      box.appendChild(el("p", "muted small", "Der Verlauf füllt sich alle 5 Minuten Spielzeit mit einem neuen Punkt."));
      return;
    }
    const W = 600, H = 160, P = 8;
    const vals = h.map((p) => Math.log10(p.eps + 1));
    const max = Math.max(...vals, 1), min = Math.min(...vals);
    const span = max - min || 1;
    const pts = vals.map((v, i) => {
      const x = P + (i / (vals.length - 1)) * (W - 2 * P);
      const y = H - P - ((v - min) / span) * (H - 2 * P);
      return x.toFixed(1) + "," + y.toFixed(1);
    });
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "chart-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Verlauf der Essenz pro Sekunde");
    const area = document.createElementNS(NS, "polygon");
    area.setAttribute("points", P + "," + (H - P) + " " + pts.join(" ") + " " + (W - P) + "," + (H - P));
    area.setAttribute("class", "chart-area");
    const line = document.createElementNS(NS, "polyline");
    line.setAttribute("points", pts.join(" "));
    line.setAttribute("class", "chart-line");
    svg.append(area, line);
    box.appendChild(svg);
    const legend = el("div", "chart-legend");
    const first = new Date(h[0].t), last = new Date(h[h.length - 1].t);
    const f = (d) => d.toLocaleString("de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    legend.append(el("span", "", f(first)), el("span", "", "höchstens " + fmt(Math.pow(10, max) - 1) + "/s (Skala logarithmisch)"), el("span", "", f(last)));
    box.appendChild(legend);
  }

  // ---------------------------------------------------------------
  // Bestenliste, Wochen-Rangliste, Profile
  // ---------------------------------------------------------------
  const LB = window.Leaderboard;
  let lbReady = false;
  let lbMode = "all";
  let lastFetch = 0;
  let lastCloudJson = "";
  let forceCloud = false; // nach Import/Zurücksetzen: kleinerer Stand darf den Cloud-Stand ersetzen

  function setLbStatus(t) { $("lbStatus").textContent = t; }

  // Spielstand in die Cloud. Liegt dort schon ein weiterer Stand (anderer Tab/Gerät), wird dieser übernommen.
  async function cloudSave() {
    if (!lbReady) return;
    save();
    try {
      if (!forceCloud) {
        const cloud = await LB.loadSave();
        if (inSeason(cloud) && (cloud.totalEarned || 0) > state.totalEarned) {
          const name = state.name;
          state = normalize(cloud);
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

  // Punkte melden (dient auch als "bin online"-Signal)
  async function pushScore() {
    if (!lbReady || !state.name) return;
    try {
      await LB.submit({
        name: state.name,
        score: Math.floor(state.totalEarned),
        stones: state.stonesEarned,
        ach: state.achievements.length,
        fav: favGen(),
        trans: state.transmutations,
        elixirs: state.elixirs,
        playTime: Math.floor(state.playTime),
      });
    } catch (e) {
      console.warn("Punkte nicht gespeichert:", e);
    }
    try {
      await LB.submitWeek(state.week, state.name, Math.floor(state.weekEarned));
    } catch (e) {
      console.warn("Wochenpunkte nicht gespeichert:", e);
    }
  }

  const isOnline = (r) => r.updatedAt && Date.now() - r.updatedAt < 150000;

  async function refreshLeaderboard() {
    if (!lbReady) return;
    lastFetch = Date.now();
    const weekNo = state.week.split("-W")[1];
    $("lbHint").textContent = lbMode === "week"
      ? "Kalenderwoche " + Number(weekNo) + ": gewertet wird die Essenz seit Montag. Die Liste startet jeden Montag neu."
      : "Gewertet wird die gesamte jemals gebraute Essenz.";
    try {
      const rows = lbMode === "week" ? await LB.topWeek(state.week, 25) : await LB.top(25);
      const list = $("lbList");
      list.textContent = "";
      const me = LB.myId();
      rows.forEach((r, i) => {
        const li = el("li", r.id === me ? "me" : "");
        const mid = el("button", "lbperson");
        mid.type = "button";
        const nameLine = el("div", "lbname");
        const dot = el("span", "dot-online" + (isOnline(r) ? " on" : ""));
        dot.title = isOnline(r) ? "Spielt gerade" : "Nicht online";
        nameLine.append(dot, document.createTextNode(String(r.name || "Unbekannt") + (r.id === me ? " (du)" : "")));
        mid.append(nameLine);
        if (lbMode === "all" && (r.stones || r.elixirs)) {
          mid.append(el("div", "lbstones", "🔴 " + (r.stones || 0) + " Steine" + (r.elixirs ? " · ⚱️ " + r.elixirs + " Elixiere" : "")));
        }
        mid.addEventListener("click", () => showProfile(r.id));
        li.append(el("span", "rank", "#" + (i + 1)), mid, el("span", "lbscore", fmt(Number(r.score) || 0)));
        list.appendChild(li);
      });
      if (!rows.length) list.appendChild(el("li", "", lbMode === "week" ? "Diese Woche hat noch niemand gebraut." : "Noch niemand hier."));
      setLbStatus("Stand: " + new Date().toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      console.error(e);
      setLbStatus("Bestenliste konnte nicht geladen werden.");
    }
  }

  async function showProfile(uid) {
    const dlg = $("profileDialog");
    $("profName").textContent = "Lade…";
    $("profOnline").textContent = "";
    $("profStats").textContent = "";
    dlg.showModal();
    try {
      const p = await LB.profile(uid);
      if (!p) { $("profName").textContent = "Profil nicht gefunden"; return; }
      $("profName").textContent = "⚗️ " + String(p.name || "Unbekannt");
      $("profOnline").textContent = isOnline(p)
        ? "🟢 Spielt gerade"
        : p.updatedAt ? "Zuletzt aktiv: " + new Date(p.updatedAt).toLocaleString("de-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
      const fav = GEN_BY_ID[p.fav];
      const grid = $("profStats");
      [
        ["Gesamt gebraut", fmt(Number(p.score) || 0)],
        ["Steine verdient", String(p.stones || 0)],
        ["Elixiere", String(p.elixirs || 0)],
        ["Transmutationen", String(p.trans || 0)],
        ["Erfolge", (p.ach || 0) + " / " + ACHIEVEMENTS.length],
        ["Lieblingsgehilfe", fav ? fav.icon + " " + fav.name : "–"],
        ["Spielzeit", fmtTime(p.playTime || 0)],
      ].forEach(([l, v]) => grid.appendChild(statCard(l, v)));
    } catch (e) {
      console.error(e);
      $("profName").textContent = "Profil konnte nicht geladen werden";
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
    $("statStones").textContent = state.stones + (state.elixirs ? "  ·  ⚱️ " + state.elixirs : "");
    $("statMult").textContent = "×" + globalMult().toFixed(2).replace(".", ",");
    $("statClicks").textContent = state.clicks.toLocaleString("de-CH");
    $("playerName").textContent = state.name || "–";
    $("accountName").textContent = state.name || "–";
    document.title = fmt(state.essence) + " Essenz – Alchemisten-Werkstatt";
  }

  function renderAll() {
    renderTop();
    renderBuffs();
    renderGenerators();
    renderUpgrades();
    renderLab();
    renderShop();
    renderPrestige();
    renderAchievements();
    if (activeTab() === "statistik") renderStats();
  }

  // ---------------------------------------------------------------
  // Eingaben
  // ---------------------------------------------------------------
  const recentClicks = [];

  function onCauldronClick(ev) {
    const now = Date.now();
    // Combo: schnell weiterklicken lässt sie wachsen, eine Pause setzt sie zurück
    combo = now - lastClickAt < COMBO_WINDOW ? combo + 1 : 1;
    lastClickAt = now;
    if (combo > state.bestCombo) state.bestCombo = combo;
    const tier = COMBO_TIERS.find((t) => t.at === combo);
    if (tier && tier.mult > 1 + comboCap() / 100) {
      Sound.chime();
      toast("🔥 Combo " + combo.toLocaleString("de-CH") + "! Klicks jetzt ×" + tier.mult);
    }
    const v = clickValue();
    earn(v);
    state.clicks += 1;
    recentClicks.push(now);
    while (recentClicks.length && now - recentClicks[0] > 2000) recentClicks.shift();
    if (recentClicks.length >= 20) state.flags.fast = true;
    Sound.bubble();
    const wrap = $("cauldronWrap");
    const rect = wrap.getBoundingClientRect();
    const f = el("span", "floater", "+" + fmt(v));
    const x = ev.clientX ? ev.clientX - rect.left : rect.width / 2;
    const y = ev.clientY ? ev.clientY - rect.top : rect.height / 2;
    f.style.left = x + "px";
    f.style.top = y + "px";
    wrap.appendChild(f);
    setTimeout(() => f.remove(), 1000);
    renderTop();
    renderCombo();
  }

  function renderCombo() {
    if (Date.now() - lastClickAt >= COMBO_WINDOW) combo = 0;
    const box = $("combo");
    const active = isActive();
    const bonus = activeBonus();
    if (combo < 2 && !(active && bonus > 0)) { box.hidden = true; return; }
    box.hidden = false;
    const goal = nextComboGoal();
    const mult = comboMult();
    const multTxt = Number.isInteger(mult) ? String(mult) : mult.toFixed(2).replace(".", ",");
    $("comboText").textContent = combo >= 2
      ? "🔥 Combo " + combo.toLocaleString("de-CH") + " · Klicks ×" + multTxt +
        (goal ? " · ×" + goal.mult + " bei " + goal.at.toLocaleString("de-CH") : " · Maximum!")
      : "🔥 Weiterklicken für eine Combo!";
    $("comboFill").style.width = (goal ? Math.min(100, (combo / goal.at) * 100) : 100) + "%";
    $("comboActive").textContent = active && bonus > 0 ? "📣 Gehilfen +" + Math.round(bonus * 100) + " % solange du klickst" : "";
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

  async function startSession(user) {
    saveKey = SAVE_KEY + "-" + user.uid;
    let cloud = null;
    try { cloud = await LB.loadSave(); } catch (e) { console.warn("Cloud-Spielstand nicht lesbar:", e); }
    let local = readLocal(saveKey);
    // Spielstände aus einer früheren Saison zählen nicht mehr
    const hadOld = (cloud && !inSeason(cloud)) || (local && !inSeason(local));
    if (!inSeason(cloud)) cloud = null;
    if (!inSeason(local)) local = null;
    let chosen = null;
    if (cloud && local) chosen = (local.totalEarned || 0) > (cloud.totalEarned || 0) ? local : cloud;
    else chosen = cloud || local;
    if (!chosen && hadOld) forceCloud = true; // alten Cloud-Stand durch den neuen ersetzen dürfen
    state = normalize(chosen);
    state.name = user.name;
    upKey = "";
    lastCloudJson = cloud ? JSON.stringify(cloud) : "";
    offlineProgress();
    lastTick = Date.now();
    renderAll();
    toast("Willkommen, " + user.name + "!");
    if (!chosen && hadOld) toast("🌅 Saison " + SEASON + " hat begonnen! Alle starten neu, viel Glück!");
    startLoop();
    lbReady = true;
    await cloudSave();
    await pushScore();
  }

  async function logout() {
    await cloudSave();
    await pushScore();
    await LB.logout();
    location.reload();
  }

  function selectTab(name) {
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x.dataset.tab === name));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + name));
    if (name === "bestenliste" && Date.now() - lastFetch > 15000) refreshLeaderboard();
    if (name === "statistik") renderStats();
  }

  function bindEvents() {
    $("cauldron").addEventListener("click", onCauldronClick);
    $("prestigeBtn").addEventListener("click", transmute);
    $("elixirBtn").addEventListener("click", brewElixir);
    $("phial").addEventListener("click", catchPhial);

    $("authForm").addEventListener("submit", onAuthSubmit);
    $("authDialog").addEventListener("cancel", (e) => e.preventDefault());
    document.querySelectorAll(".authtabs button").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.mode)));
    $("logoutBtn").addEventListener("click", logout);
    $("profClose").addEventListener("click", () => $("profileDialog").close());

    document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => selectTab(b.dataset.tab)));

    document.querySelectorAll(".lbmode button").forEach((b) => {
      b.addEventListener("click", () => {
        lbMode = b.dataset.lb;
        document.querySelectorAll(".lbmode button").forEach((x) => x.classList.toggle("active", x === b));
        refreshLeaderboard();
      });
    });

    document.querySelectorAll(".buyamount button").forEach((b) => {
      b.addEventListener("click", () => {
        buyAmount = b.dataset.amt === "max" ? "max" : Number(b.dataset.amt);
        document.querySelectorAll(".buyamount button").forEach((x) => x.classList.toggle("active", x === b));
        renderGenerators();
      });
    });

    $("lbRefresh").addEventListener("click", () => pushScore().then(refreshLeaderboard));

    // Ton-Schalter
    [["sfxToggle", "sfx"], ["musicToggle", "music"], ["phialToggle", "phial"]].forEach(([id, key]) => {
      const box = $(id);
      box.checked = !!Sound.prefs[key];
      box.addEventListener("change", () => {
        Sound.set(key, box.checked);
        if (key === "phial" && box.checked) Sound.phialAppears(); // Hörprobe
      });
    });
    document.addEventListener("pointerdown", () => Sound.unlock(), { once: true });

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
        if (!inSeason(data)) { toast("Dieser Spielstand stammt aus einer früheren Saison und kann nicht mehr geladen werden."); return; }
        const name = state.name;
        state = normalize(data);
        state.name = name;
        upKey = "";
        save();
        renderAll();
        toast("Spielstand geladen!");
        forceCloud = true;
        cloudSave().then(pushScore);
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
      if (document.hidden) { save(); cloudSave(); pushScore(); }
    });
  }

  // ---------------------------------------------------------------
  // Spielschleife
  // ---------------------------------------------------------------
  let lastTick = Date.now();
  let ticks = 0;

  function tick() {
    const now = Date.now();
    const dt = Math.min((now - lastTick) / 1000, offlineMax());
    lastTick = now;

    // Neue Woche? Dann beginnt die Wochenwertung von vorn.
    const wk = weekId();
    if (wk !== state.week) { state.week = wk; state.weekEarned = 0; }

    const eps = totalEps();
    earn(eps * dt);
    const rates = ingRates();
    Object.entries(rates).forEach(([k, v]) => { state.ing[k] = (state.ing[k] || 0) + v * dt; });

    if (!document.hidden) {
      state.playTime += dt;
      state.historyClock += dt;
      if (state.historyClock >= HISTORY_EVERY_S) {
        state.historyClock = 0;
        state.history.push({ t: now, eps: totalEps(false) });
        if (state.history.length > HISTORY_MAX) state.history.shift();
      }
    }
    if (eps > state.bestEps) state.bestEps = eps;
    renderCombo();
    maybeSpawnPhial(dt);

    ticks++;
    renderTop();
    renderBuffs();
    renderGenerators();
    renderUpgrades();
    renderPrestige();
    if (ticks % 5 === 0) {
      checkAchievements();
      renderLab();
      renderShop();
      renderAchievements();
    }
    if (ticks % 10 === 0 && activeTab() === "statistik") renderStats();
    if (ticks % 100 === 0) save();
  }

  function offlineProgress() {
    const awayReal = (Date.now() - state.lastSeen) / 1000;
    if (awayReal > 8 * 3600) state.flags.traveler = true;
    const away = Math.min(awayReal, offlineMax());
    const eps = totalEps(false);
    if (away > 60 && eps > 0) {
      const gain = eps * away * offlineRate();
      if (weekId() !== state.week) { state.week = weekId(); state.weekEarned = 0; }
      earn(gain);
      const rates = ingRates();
      Object.entries(rates).forEach(([k, v]) => { state.ing[k] = (state.ing[k] || 0) + v * away * offlineRate(); });
      toast("Willkommen zurück! In " + fmtTime(away) + " haben deine Gehilfen " + fmt(gain) + " Essenz gebraut.");
    }
  }

  let loopStarted = false;

  function startLoop() {
    if (loopStarted) return;
    loopStarted = true;
    setInterval(tick, 100);
    // Jede Minute: Spielstand in die Cloud, Punkte melden (= "online"), Bestenliste nur wenn sie offen ist
    setInterval(async () => {
      await cloudSave();
      if (!document.hidden) {
        await pushScore();
        if (activeTab() === "bestenliste") await refreshLeaderboard();
      }
    }, 60000);
  }

  // ---------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------
  async function boot() {
    buildGenerators();
    buildLab();
    buildShop();
    buildAchievements();
    bindEvents();
    renderAll();

    if (!LB || !LB.isConfigured()) {
      saveKey = SAVE_KEY;
      const old = readLocal(SAVE_KEY);
      state = normalize(inSeason(old) ? old : null);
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
