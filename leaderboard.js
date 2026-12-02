// =====================================================================
// Konto, Cloud-Spielstand und Bestenliste über Firebase
// ---------------------------------------------------------------------
// Anmeldung mit Name + Passwort. Firebase kennt nur E-Mail + Passwort,
// darum wird aus dem Namen intern eine Adresse gebaut, z. B.
//   "Merlin" -> "merlin@alchemie-werkstatt.web.app"
// Es wird nie eine E-Mail verschickt. Weil Firebase jede Adresse nur
// einmal erlaubt, kann es jeden Namen nur einmal geben (Gross-/Klein-
// schreibung zählt dabei nicht: "Merlin" und "merlin" sind derselbe).
// =====================================================================
(function () {
  "use strict";

  const VERSION = "10.12.2";
  const LIBS = ["app", "auth", "firestore"].map(
    (n) => "https://www.gstatic.com/firebasejs/" + VERSION + "/firebase-" + n + "-compat.js"
  );
  const NAME_DOMAIN = "alchemie-werkstatt.web.app"; // muss zu firestore.rules passen
  // Saison: Jede Saison hat ihre eigene Bestenliste. Muss zu game.js und firestore.rules passen.
  const SEASON = 2;
  const LB_COL = "leaderboard_s" + SEASON;
  const WEEK_COL = "weeks_s" + SEASON;
  const NAME_RE = /^[A-Za-z0-9_-]{3,16}$/;

  let auth = null;
  let db = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Konnte " + src + " nicht laden"));
      document.head.appendChild(s);
    });
  }

  const emailFor = (name) => name.toLowerCase() + "@" + NAME_DOMAIN;

  function userInfo(u) {
    if (!u || !u.email) return null;
    return { uid: u.uid, name: u.displayName || u.email.split("@")[0] };
  }

  // Fehlermeldungen von Firebase in verständliches Deutsch übersetzen
  function friendly(e) {
    const code = (e && e.code) || "";
    if (code === "auth/email-already-in-use") return "Dieser Name ist schon vergeben.";
    if (code === "auth/invalid-credential" || code === "auth/wrong-password" ||
        code === "auth/user-not-found" || code === "auth/invalid-login-credentials") return "Name oder Passwort ist falsch.";
    if (code === "auth/weak-password" || code === "auth/password-does-not-meet-requirements") return "Das Passwort muss mindestens 6 Zeichen haben.";
    if (code === "auth/too-many-requests") return "Zu viele Versuche. Warte bitte einen Moment.";
    if (code === "auth/network-request-failed") return "Keine Internetverbindung.";
    if (code === "auth/operation-not-allowed") return "Die Anmeldung mit Passwort ist in Firebase noch nicht eingeschaltet.";
    return "Das hat nicht geklappt (" + (code || e.message) + ").";
  }

  // Lädt Firebase und gibt den angemeldeten Spieler zurück (oder null)
  async function init() {
    for (const src of LIBS) await loadScript(src); // Reihenfolge: zuerst "app"
    firebase.initializeApp(window.FIREBASE_CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
    await new Promise((resolve) => {
      const off = auth.onAuthStateChanged(() => { off(); resolve(); });
    });
    // Alte anonyme Anmeldungen aus der ersten Version zählen nicht mehr
    if (auth.currentUser && !auth.currentUser.email) await auth.signOut();
    return userInfo(auth.currentUser);
  }

  function checkName(name) {
    if (!NAME_RE.test(name)) {
      throw new Error("Der Name muss 3–16 Zeichen lang sein und darf nur Buchstaben (ohne Umlaute), Zahlen, _ und - enthalten.");
    }
  }

  async function register(name, password) {
    checkName(name);
    let cred;
    try {
      cred = await auth.createUserWithEmailAndPassword(emailFor(name), password);
    } catch (e) { throw new Error(friendly(e)); }
    await cred.user.updateProfile({ displayName: name });
    return userInfo(auth.currentUser);
  }

  async function login(name, password) {
    if (!NAME_RE.test(name)) throw new Error("Name oder Passwort ist falsch.");
    try {
      await auth.signInWithEmailAndPassword(emailFor(name), password);
    } catch (e) { throw new Error(friendly(e)); }
    return userInfo(auth.currentUser);
  }

  async function logout() {
    await auth.signOut();
  }

  // ---------- Spielstand in der Cloud ----------
  async function loadSave() {
    const snap = await db.collection("saves").doc(auth.currentUser.uid).get();
    if (!snap.exists) return null;
    try { return JSON.parse(snap.data().data); } catch (e) { return null; }
  }

  // total: gesamt gebraute Essenz. Die Datenbank erlaubt nur, einen Stand durch
  // einen gleich grossen oder grösseren zu ersetzen – ausser bei reset = true
  // (Zurücksetzen oder Importieren durch den Spieler).
  async function storeSave(json, total, reset) {
    await db.collection("saves").doc(auth.currentUser.uid).set({
      data: json,
      total: Math.floor(total),
      reset: !!reset,
      season: SEASON,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  }

  // ---------- Bestenliste ----------
  // Zeitstempel als Millisekunden zurückgeben (für den "online"-Punkt)
  function row(d) {
    const data = d.data();
    const ts = data.updatedAt && data.updatedAt.toMillis ? data.updatedAt.toMillis() : null;
    return Object.assign({ id: d.id }, data, { updatedAt: ts });
  }

  // entry: { name, score, stones, ach, fav, trans, elixirs, playTime }
  async function submit(entry) {
    await db.collection(LB_COL).doc(auth.currentUser.uid).set(Object.assign({}, entry, {
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    }));
  }

  async function top(n) {
    const snap = await db.collection(LB_COL).orderBy("score", "desc").limit(n).get();
    return snap.docs.map(row);
  }

  async function profile(uid) {
    const snap = await db.collection(LB_COL).doc(uid).get();
    return snap.exists ? row(snap) : null;
  }

  // ---------- Wochen-Rangliste: weeks_s2/<2026-W49>/scores/<uid> ----------
  async function submitWeek(week, name, score) {
    await db.collection(WEEK_COL).doc(week).collection("scores").doc(auth.currentUser.uid).set({
      name: name,
      score: score,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  }

  async function topWeek(week, n) {
    const snap = await db.collection(WEEK_COL).doc(week).collection("scores").orderBy("score", "desc").limit(n).get();
    return snap.docs.map(row);
  }

  window.Leaderboard = {
    isConfigured: () => !!window.FIREBASE_CONFIG,
    init, register, login, logout,
    loadSave, storeSave,
    submit, top, profile,
    submitWeek, topWeek,
    myId: () => (auth && auth.currentUser ? auth.currentUser.uid : null),
  };
})();
