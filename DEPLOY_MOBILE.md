# ZOOX — Esportazione Android (APK), iOS (Xcode) e Server Multiplayer Online

## 1. Architettura Tecnica

ZOOX utilizza una **architettura unificata TypeScript + Babylon.js + WebSocket Server-Authoritative**:
- **Motore 3D & Rendering**: Babylon.js con materiali PBR, luci dinamiche, piste 3D, veicoli personalizzabili e 3 preset grafici (`Basso`, `Medio`, `Alto`) ottimizzati per 60 FPS su dispositivi Android moderni.
- **Multiplayer Online Reale**: WebSocket (`/ws`) su Express (`server.ts`) con stanze pubbliche/private, codici stanza, lista amici con stato online/offline in tempo reale, inviti diretti nelle lobby private, client-side prediction + server reconciliation + entity interpolation.
- **Persistenza Account, Amici & Classifiche**: API REST + storage persistente server-side (`data/chained-chaos-db.json`).

---

## 2. Esportazione su Android Studio e Generazione File `.apk`

L'ambiente web cloud non include Android SDK/Gradle nativo, quindi la compilazione finale del file `.apk` / `.aab` si esegue in locale su Android Studio tramite **Capacitor** (già preconfigurato in `capacitor.config.ts`).

### Passaggi rapidi per generare l'APK:

1. **Scarica/esporta il progetto** sul tuo PC (con Node.js 20+ e Android Studio installati).
2. **Installa i pacchetti Capacitor** (una sola volta):
   ```bash
   npm install
   npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
   npx cap add android
   ```
3. **Imposta l'URL del server multiplayer online** per i dispositivi mobili:
   - Quando l'app gira dentro un APK nativo, imposta `VITE_SERVER_URL=https://tuo-server-online.example.com` (ad esempio l'URL pubblico Cloud Run / Render / Railway su cui hai avviato `npm run build && npm start`) prima di compilare il frontend:
     ```bash
     VITE_SERVER_URL=https://tuo-server-online.example.com npm run build
     npx cap sync android
     ```
   - In alternativa, sull'APK puoi anche inserire o aggiornare l'URL HTTPS in **Impostazioni > Server Online (APK)**.
4. **Apri Android Studio e compila l'APK**:
   ```bash
   npx cap open android
   ```
   - In Android Studio: **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
   - Il file installabile sarà generato in `android/app/build/outputs/apk/debug/app-debug.apk` (oppure `release/app-release.apk` con firma Play Store).
   - Consigliato in `AndroidManifest.xml`: `android:screenOrientation="sensorLandscape"` per bloccare l'orientamento orizzontale da gioco arcade mobile.

### Risoluzione errore `SocketTimeoutException: Read timed out` su Gradle
Se Android Studio va in timeout scaricando `gradle-9.8.2-all.zip`:
1. Esegui nel terminale del progetto locale:
   ```bash
   npm run cap:fix-gradle
   ```
   Questo passa automaticamente a `gradle-9.8.2-bin.zip` (più leggero) e aumenta `networkTimeout=300000` in `android/gradle/wrapper/gradle-wrapper.properties` e i timeout HTTP/HTTPS in `android/gradle.properties`.
2. Se il download continua a bloccarsi (rete lenta, firewall o VPN), scarica manualmente `https://services.gradle.org/distributions/gradle-9.8.2-bin.zip` dal browser e imposta in `android/gradle/wrapper/gradle-wrapper.properties`:
   ```properties
   distributionUrl=file\:///C:/Users/TUO_UTENTE/Downloads/gradle-9.8.2-bin.zip
   ```
   *(su macOS/Linux usa `file\:///Users/tuo_utente/Downloads/gradle-9.8.2-bin.zip`)*. Poi clicca **Sync Project with Gradle Files** in Android Studio.

---

## 3. Predisposizione per iOS (Xcode / App Store)

Su macOS con Xcode installato:
```bash
npx cap add ios
npm run build
npx cap sync ios
npx cap open ios
```
In Xcode imposta **Supported Interface Orientations** su *Landscape Left / Landscape Right*, configura il Team Apple Developer e avvia su iPhone o esporta per TestFlight / App Store.

---

## 4. Installazione Diretta su Smartphone senza PC (PWA)

Puoi installare **Chained Chaos** direttamente dal browser del telefono (Chrome su Android o Safari su iOS):
- Su **Android Chrome**: tocca il pulsante **Installa App** nel menu principale (oppure Menu Chrome > *Installa app*).
- Su **iOS Safari**: tocca **Condividi > Aggiungi alla schermata Home**.

---

## 5. Infrastruttura Server, Limiti e Costi (Piani Gratuiti)

Il server Node.js (`server.ts`) gestisce HTTP + WebSocket su una singola porta (`3000`).

| Servizio / Tier | Limiti Gratuiti Tipici | Giocatori Simultanei Stimati | Consumo Banda per Giocatore | Costo Stimato |
| :--- | :--- | :--- | :--- | :--- |
| **Google Cloud Run** (Free Tier) | 2M richieste/mese, 360k GB-sec, 180k vCPU-sec | ~30–60 utenti contemporanei (1 istanza condivisa per WebSocket) | ~18–25 KB/s (snapshot 25 Hz compatti) | $0/mese entro free tier |
| **Render / Railway / Fly.io** | 512 MB RAM, 750h/mese o $5 credito | ~40–100 giocatori (6–16 stanze attive) | ~1.5 MB/minuto per partita | $0–$5/mese |
| **VPS dedicata (es. Hetzner CX22)** | 2 vCPU, 4 GB RAM, 20 TB traffico | ~400+ giocatori contemporanei | ~20 TB bastano per >200.000 ore di gioco | ~€4/mese |

**Nota importante sulle istanze multiple**: Lo stato delle stanze live risiede in memoria per latenza < 5ms. Per scalare oltre 1 istanza server, è necessario abilitare session affinity (sticky sessions) o spostare il registry stanze su Redis.
