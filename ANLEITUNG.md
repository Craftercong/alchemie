# ⚗️ Alchemisten-Werkstatt – Anleitung

Ein Incremental Game zum Spielen im Browser, mit einer gemeinsamen Bestenliste für dich und deine Freunde. Alles läuft kostenlos:

- **GitHub Pages** stellt das Spiel als Webseite ins Internet.
- **Firebase** (Gratis-Stufe „Spark“) speichert die Bestenliste.

Du brauchst einen **GitHub-Account** und einen **Google-Account**. Eine Kreditkarte ist nicht nötig.

---

## Dateien

| Datei | Wofür |
|---|---|
| `index.html` | Die Seite selbst |
| `style.css` | Aussehen |
| `game.js` | Die Spiellogik (Gehilfen, Forschung, Erfolge, Transmutation) |
| `leaderboard.js` | Verbindung zur Bestenliste |
| `config.js` | **Hier kommen deine Firebase-Daten rein** |
| `firestore.rules` | Sicherheitsregeln für die Datenbank |

## 0. Lokal ausprobieren

Doppelklick auf `index.html`. Das Spiel läuft sofort, nur die Bestenliste zeigt „noch nicht eingerichtet“.

---

## 1. Firebase-Projekt anlegen

1. Gehe auf <https://console.firebase.google.com> und melde dich mit deinem Google-Konto an.
2. **Projekt erstellen** (Create a project) → Name z. B. `alchemie-werkstatt`.
3. Google Analytics brauchst du nicht, das kannst du **ausschalten**.
4. Warten, bis das Projekt fertig ist → **Weiter**.

## 2. Anmeldung mit Name und Passwort einschalten

Jeder Spieler hat ein Konto mit Name und Passwort. Intern wird daraus eine Adresse wie `merlin@alchemie-werkstatt.web.app` gebaut (es wird nie eine E-Mail verschickt). So gibt es jeden Namen nur einmal, und der Name kann nicht geändert werden.

1. Links im Menü: **Authentication** → **Jetzt starten** (Get started).
2. Reiter **Anmeldemethode** (Sign-in method) → **E-Mail-Adresse/Passwort** → **Aktivieren** → **Speichern**.
3. Falls du ein eigenes Projekt mit anderem Namen hast: Ersetze `alchemie-werkstatt.web.app` in `leaderboard.js` (`NAME_DOMAIN`) und in `firestore.rules` durch denselben anderen Text.

## 3. Datenbank anlegen

1. Links im Menü: **Build → Firestore Database** → **Datenbank erstellen**.
2. Standort: **europe-west6 (Zürich)** oder **eur3 (Europa)**.
3. Modus: **Produktionsmodus** (Production mode) → **Erstellen**.
4. Oben auf den Reiter **Regeln** (Rules) klicken.
5. Alles löschen, den ganzen Inhalt von `firestore.rules` hineinkopieren → **Veröffentlichen** (Publish).

## 4. Firebase-Daten in `config.js` eintragen

1. Oben links auf das ⚙️ Zahnrad → **Projekteinstellungen**.
2. Ganz unten bei „Meine Apps“ auf das Web-Symbol **`</>`** klicken.
3. App-Name z. B. `alchemie` → **App registrieren** (Firebase Hosting **nicht** ankreuzen).
4. Du siehst einen Codeblock mit `const firebaseConfig = { apiKey: ..., ... }`.
5. Öffne `config.js` und ersetze die Zeile

   ```js
   window.FIREBASE_CONFIG = null;
   ```

   durch deine Werte, also so:

   ```js
   window.FIREBASE_CONFIG = {
     apiKey: "…",
     authDomain: "…",
     projectId: "…",
     storageBucket: "…",
     messagingSenderId: "…",
     appId: "…"
   };
   ```

> Keine Sorge: Diese Werte sind nicht geheim. Firebase ist so gebaut, dass sie öffentlich im Browser stehen. Die Datenbank wird durch die Regeln aus Schritt 3 geschützt.

## 5. Auf GitHub Pages veröffentlichen

1. Auf <https://github.com> einloggen (oder Account erstellen).
2. Oben rechts **+ → New repository**.
   - Name: z. B. `alchemie`
   - **Public** auswählen
   - **Create repository**
3. Auf der neuen Seite: **uploading an existing file** anklicken.
4. Alle Dateien (`index.html`, `style.css`, `game.js`, `leaderboard.js`, `config.js`, `firestore.rules`, `ANLEITUNG.md`) hineinziehen → **Commit changes**.
5. Im Repository: **Settings → Pages**.
   - Source: **Deploy from a branch**
   - Branch: **main**, Ordner **/ (root)** → **Save**
6. Nach 1–2 Minuten ist das Spiel online unter:
   **`https://DEIN-GITHUB-NAME.github.io/alchemie/`**

## 6. Domain bei Firebase freigeben

1. Firebase-Konsole → **Authentication → Einstellungen** (Settings) → **Autorisierte Domains**.
2. **Domain hinzufügen** → `DEIN-GITHUB-NAME.github.io`.

## 7. Link an Freunde schicken 🎉

Jeder, der den Link öffnet, erstellt unter **Neues Konto** ein Konto mit Name und Passwort und erscheint automatisch in der Bestenliste. Die Liste aktualisiert sich jede Minute oder mit dem Knopf **↻ Aktualisieren**.

---

## Gut zu wissen

- **Spielstand:** Wird jede Minute (und beim Schliessen der Seite) online im Konto gespeichert. Man kann auf jedem Gerät weiterspielen.
- **Passwort vergessen:** Es gibt keine Wiederherstellung, weil keine echte E-Mail hinterlegt ist. Du kannst das Konto in der Firebase-Konsole unter Authentication → Nutzer löschen; dann kann der Name neu registriert werden.
- **Gewertet** wird die gesamte jemals gebraute Essenz. Ein Eintrag kann nur steigen, nie sinken. Wer neu beginnt, behält seinen alten Rekord.
- **Schummeln:** Wer sich gut auskennt, könnte über die Browser-Konsole eine falsche Punktzahl schicken. Unter Freunden reicht dieser Schutz normalerweise. Unsinnige Einträge kannst du in der Firebase-Konsole unter Firestore Database → `leaderboard` löschen.
- **Kosten:** Die Gratis-Stufe erlaubt 50’000 Lesezugriffe und 20’000 Schreibzugriffe pro Tag. Das reicht locker für eine Freundesgruppe. Ohne hinterlegte Kreditkarte kann nichts kosten; im schlimmsten Fall pausiert die Bestenliste bis zum nächsten Tag.
- **Änderungen am Spiel:** Geänderte Datei auf GitHub erneut hochladen (gleicher Name → wird ersetzt). Zähle dabei in `index.html` die Versionsnummer `?v=…` bei allen Dateien eins hoch, sonst benutzen manche Browser noch die alten Dateien. Nach ca. 1 Minute ist die neue Version online.
