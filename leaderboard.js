// =====================================================================
// Bestenliste über Firebase (Firestore + anonyme Anmeldung)
// ---------------------------------------------------------------------
// Jeder Spieler wird automatisch anonym angemeldet und bekommt eine
// feste ID. Pro ID gibt es genau einen Eintrag in "leaderboard".
// Die Firebase-Bibliotheken werden nur geladen, wenn config.js
// ausgefüllt ist.
// =====================================================================
(function () {
  "use strict";

  const VERSION = "10.12.2";
  const LIBS = ["app", "auth", "firestore"].map(
    (n) => "https://www.gstatic.com/firebasejs/" + VERSION + "/firebase-" + n + "-compat.js"
  );

  let db = null;
  let uid = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Konnte " + src + " nicht laden"));
      document.head.appendChild(s);
    });
  }

  async function init() {
    // Reihenfolge ist wichtig: zuerst "app", dann der Rest
    for (const src of LIBS) await loadScript(src);
    firebase.initializeApp(window.FIREBASE_CONFIG);
    const auth = firebase.auth();
    // Warten, bis eine frühere Anmeldung wiederhergestellt ist
    await new Promise((resolve) => {
      const off = auth.onAuthStateChanged(() => { off(); resolve(); });
    });
    if (!auth.currentUser) await auth.signInAnonymously();
    uid = auth.currentUser.uid;
    db = firebase.firestore();
  }

  async function submit(name, score, stones) {
    await db.collection("leaderboard").doc(uid).set({
      name: name,
      score: score,
      stones: stones,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  }

  async function top(n) {
    const snap = await db.collection("leaderboard").orderBy("score", "desc").limit(n).get();
    return snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
  }

  window.Leaderboard = {
    isConfigured: () => !!window.FIREBASE_CONFIG,
    init: init,
    submit: submit,
    top: top,
    myId: () => uid,
  };
})();
