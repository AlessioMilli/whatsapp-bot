import express from 'express';
import fs from 'fs';
import path from 'path';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import QRCode from 'qrcode';
import {
    execute as adminExecute,
    handleGroupParticipantsUpdate,
    isGroupInactive,
    syncGroupsFromSocket,
    getPanelSnapshot,
    setEmergencyState,
    updateScheduleFromPanel,
    toggleGroupActiveFromPanel,
    updateGroupScheduleFromPanel,
    setCustomCommandFromPanel,
    deleteCustomCommandFromPanel,
    addOwnerFromPanel,
    removeOwnerFromPanel
} from './commands/admin.js';

// --- GESTIONE LETTURA CONFIG.JSON ---
const configPath = path.resolve('config.json');

function loadConfig() {
    try {
        if (fs.existsSync(configPath)) {
            const rawData = fs.readFileSync(configPath, 'utf8');
            return JSON.parse(rawData);
        }
    } catch (e) {
        console.error("Errore nella lettura del file config.json:", e);
    }
    return {};
}

// Carichiamo la configurazione all'avvio e la rendiamo globale
const savedConfig = loadConfig();
global.geminiApiKey = savedConfig.geminiApiKey || "";

// --- LISTA DI SICUREZZA DEI 14 GRUPPI BLOCCATI ---
const HARDCODED_DISABLED_GROUPS = [
    "120363426442572433@g.us",
    "120363410848657411@g.us",
    "120363413621287894@g.us",
    "120363412255572937@g.us",
    "120363410702791250@g.us",
    "120363428389061514@g.us",
    "120363431216750217@g.us",
    "120363411054241675@g.us",
    "120363427130136369@g.us",
    "120363411329771761@g.us",
    "120363332649453382@g.us",
    "120363407897822981@g.us",
    "120363412117305069@g.us",
    "120363428799360923@g.us"
];

// Gruppi sbloccati manualmente dal pannello nella sessione corrente (si azzera a ogni riavvio)
const manuallyUnlockedGroups = new Set();

// Funzione di verifica per controllare se un gruppo è bloccato
function isGroupDisabled(chatJid) {
    if (!chatJid) return false;

    // Se l'owner lo ha riattivato manualmente dal pannello in questa sessione, consenti
    if (manuallyUnlockedGroups.has(chatJid)) {
        return false;
    }
    
    // Controlla nella lista di sicurezza interna
    if (HARDCODED_DISABLED_GROUPS.includes(chatJid)) {
        return true;
    }

    // Controlla nel file config.json aggiornato
    try {
        const currentConfig = loadConfig();
        if (currentConfig.disabledGroups && Array.isArray(currentConfig.disabledGroups)) {
            return currentConfig.disabledGroups.includes(chatJid);
        }
    } catch (e) {
        console.error("Errore nel controllo dei gruppi disattivati:", e);
    }
    
    return false;
}

// 1. Configurazione Server Express per UptimeRobot, Pagina QR e Pannello di Controllo
const app = express();
app.use(express.json());
const publicDir = path.resolve('public');
app.get('/manifest.webmanifest', (req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.sendFile(path.join(publicDir, 'manifest.webmanifest'));
});
app.get('/sw.js', (req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'sw.js'));
});
app.use(express.static(publicDir));
const PORT = process.env.PORT || 3000;

const PWA_HEAD_TAGS = `
<link rel="manifest" href="/manifest.webmanifest" />
<meta name="theme-color" content="#0f1217" />
<meta name="mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="Bot Panel" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
<link rel="icon" type="image/png" sizes="192x192" href="/pwa-192x192.png" />`;

const PWA_INSTALL_UI = `
<div id="offlineBanner" style="display:none; position:fixed; bottom:16px; left:16px; right:16px; max-width:360px; background:#d97706; color:#fff; padding:10px 14px; border-radius:10px; font-size:13px; font-weight:600; z-index:9998; box-shadow:0 8px 24px rgba(0,0,0,0.4);">
  Offline — Verifica la connessione di rete.
</div>
<div id="installGuideModal" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.65); z-index:9999; align-items:center; justify-content:center; padding:20px;">
  <div style="background:#181c24; border:1px solid #2b313d; border-radius:14px; padding:22px; max-width:380px; width:100%; color:#f1f5f9; text-align:left;">
    <h3 style="margin:0 0 10px; font-size:17px;">Installa l'app sul telefono</h3>
    <p id="installGuideText" style="margin:0 0 16px; font-size:14px; color:#cbd5e1; line-height:1.5;"></p>
    <button id="closeInstallGuide" type="button" style="width:100%; background:#22c55e; color:#052e16; border:0; border-radius:8px; padding:10px 14px; font-weight:700; cursor:pointer; font-size:14px;">Ho capito</button>
  </div>
</div>
<script>
(function() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function() {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function() {});
    });
  }
  const offlineBanner = document.getElementById('offlineBanner');
  function syncOnline() {
    if (offlineBanner) offlineBanner.style.display = navigator.onLine ? 'none' : 'block';
  }
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

  const btn = document.getElementById('installAppBtn');
  const modal = document.getElementById('installGuideModal');
  const guideText = document.getElementById('installGuideText');
  const closeBtn = document.getElementById('closeInstallGuide');
  if (closeBtn && modal) {
    closeBtn.addEventListener('click', function() { modal.style.display = 'none'; });
  }
  if (!btn) return;

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isStandalone) {
    btn.style.display = 'none';
    return;
  }

  let deferredPrompt = null;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isAndroid = /android/i.test(navigator.userAgent);

  window.addEventListener('beforeinstallprompt', function(e) {
    e.preventDefault();
    deferredPrompt = e;
    btn.style.display = 'inline-flex';
  });

  window.addEventListener('appinstalled', function() {
    deferredPrompt = null;
    btn.style.display = 'none';
  });

  btn.addEventListener('click', async function() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try {
        const res = await deferredPrompt.userChoice;
        if (res && res.outcome === 'accepted') btn.style.display = 'none';
      } catch (err) {}
      deferredPrompt = null;
      return;
    }
    if (modal && guideText) {
      if (isIOS) {
        guideText.innerHTML = '1. Tocca il pulsante <b>Condividi</b> in Safari.<br/>2. Scorri e scegli <b>Aggiungi alla schermata Home</b>.';
      } else if (isAndroid) {
        guideText.innerHTML = '1. Apri questa pagina in <b>Chrome</b> (fuori dall\\'anteprima).<br/>2. Tocca il menu <b>⋮</b> in alto a destra.<br/>3. Tocca <b>Installa app</b> o <b>Aggiungi a schermata Home</b>.';
      } else {
        guideText.innerHTML = 'Apri questa pagina direttamente in <b>Chrome</b> o <b>Edge</b> e clicca sull\\'icona di installazione nella barra degli indirizzi (o menu <b>⋮ → Installa app</b>).';
      }
      modal.style.display = 'flex';
    }
  });
})();
</script>`;

// Stato connessione e ultimo QR code attivo
let latestQR = "";
let botStatus = "connecting";
let lastDisconnectCode = null;
let lastDisconnectReason = "";

app.get('/', async (req, res) => {
    const statusLabel = botStatus === 'open'
        ? 'Connesso e operativo'
        : (latestQR ? 'In attesa scansione QR' : 'In avvio / riconnessione');
    let qrBlock = '';
    if (latestQR && botStatus !== 'open') {
        try {
            const qrImage = await QRCode.toDataURL(latestQR);
            qrBlock = `
                <div style="margin: 18px auto 22px; background: #ffffff; display: inline-block; padding: 14px; border-radius: 12px;">
                    <img src="${qrImage}" alt="QR Code WhatsApp" style="width: 240px; height: 240px; display: block;" />
                </div>
                <p style="font-size: 13px; margin: 0 0 18px;">Apri WhatsApp &gt; <b>Dispositivi collegati</b> &gt; <b>Collega un dispositivo</b></p>
            `;
        } catch (err) {}
    }
    const autoRefresh = botStatus !== 'open' ? '<meta http-equiv="refresh" content="8" />' : '';
    res.status(200).send(`
        <!doctype html>
        <html lang="it">
        <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            ${PWA_HEAD_TAGS}
            ${autoRefresh}
            <title>WhatsApp Bot</title>
            <style>
                body { font-family: system-ui, -apple-system, sans-serif; background: #111317; color: #f1f5f9; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
                .card { background: #1a1e26; border: 1px solid #2b313d; border-radius: 16px; padding: 32px; max-width: 440px; width: 100%; text-align: center; }
                h1 { margin: 0 0 8px; font-size: 24px; }
                p { color: #9aa4b2; margin: 0 0 24px; font-size: 15px; }
                .actions { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
                a, button.action-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 12px 20px; border-radius: 10px; text-decoration: none; font-weight: 600; font-size: 14px; cursor: pointer; }
                .primary { background: #22c55e; color: #052e16; border: 0; }
                .secondary { background: #262d3a; color: #f1f5f9; border: 1px solid #364052; }
            </style>
        </head>
        <body>
            <div class="card">
                <h1>WhatsApp Bot</h1>
                <p>Stato: <b>${statusLabel}</b></p>
                ${qrBlock}
                <div class="actions">
                    <a class="primary" href="/panel">Apri Pannello</a>
                    <a class="secondary" href="/qr">Pagina QR Code</a>
                    <button id="installAppBtn" class="action-btn secondary" type="button">Installa app</button>
                </div>
            </div>
            ${PWA_INSTALL_UI}
        </body>
        </html>
    `);
});

// Pagina web dedicata per scansionare il QR Code comodamente
app.get('/qr', async (req, res) => {
    if (!latestQR) {
        return res.send(`
            <html>
                <head>
                    <meta name="viewport" content="width=device-width, initial-scale=1" />
                    ${PWA_HEAD_TAGS}
                    <title>QR Code WhatsApp Bot</title>
                    <meta http-equiv="refresh" content="5">
                </head>
                <body style="font-family: Arial; text-align: center; margin-top: 50px; background: #121212; color: white;">
                    <h2>⏳ Nessun QR Code generato al momento o bot già connesso!</h2>
                    <p>Ricarica automatica ogni 5 secondi...</p>
                    <p><a href="/panel" style="color: #4ade80;">Vai al Pannello</a></p>
                    ${PWA_INSTALL_UI}
                </body>
            </html>
        `);
    }

    try {
        const qrImage = await QRCode.toDataURL(latestQR);
        res.send(`
            <html>
                <head>
                    <meta name="viewport" content="width=device-width, initial-scale=1" />
                    ${PWA_HEAD_TAGS}
                    <title>QR Code WhatsApp Bot</title>
                    <meta http-equiv="refresh" content="20">
                </head>
                <body style="font-family: Arial; text-align: center; margin-top: 40px; background: #121212; color: white;">
                    <h2>📱 Scansiona questo QR Code con WhatsApp</h2>
                    <p>Vai su <b>Impostazioni > Dispositivi collegati > Collega un dispositivo</b></p>
                    <div style="margin: 20px; background: white; display: inline-block; padding: 20px; border-radius: 10px;">
                        <img src="${qrImage}" alt="QR Code WhatsApp" style="width: 300px; height: 300px;" />
                    </div>
                    <p style="font-size: 12px; color: gray;">La pagina si aggiorna automaticamente per sicurezza.</p>
                    <p><a href="/panel" style="color: #4ade80;">Vai al Pannello</a></p>
                    ${PWA_INSTALL_UI}
                </body>
            </html>
        `);
    } catch (err) {
        res.status(500).send("Errore nella generazione grafica del QR code.");
    }
});

function hasSavedSession() {
    try {
        const credsPath = path.join('auth_info_baileys', 'creds.json');
        if (!fs.existsSync(credsPath)) return false;
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        return Boolean(creds && (creds.registered === true || creds.me?.id));
    } catch (e) {
        return false;
    }
}

// --- API JSON PER IL PANNELLO WEB ---
app.get('/api/panel/status', async (req, res) => {
    let qrDataUrl = '';
    if (latestQR && botStatus !== 'open') {
        try {
            qrDataUrl = await QRCode.toDataURL(latestQR);
        } catch (err) {}
    }
    res.json({
        ...getPanelSnapshot(),
        connectionStatus: botStatus,
        hasQR: !!latestQR && botStatus !== 'open',
        hasSavedSession: hasSavedSession(),
        qrDataUrl,
        lastDisconnectCode,
        lastDisconnectReason,
        disabledGroupsCount: HARDCODED_DISABLED_GROUPS.length
    });
});

app.post('/api/panel/emergency', (req, res) => {
    setEmergencyState(!!req.body?.enabled);
    res.json({ ok: true, emergencyOff: !!global.emergencyOff });
});

app.post('/api/panel/schedule', (req, res) => {
    const { shutdownTime, startupTime } = req.body || {};
    updateScheduleFromPanel(shutdownTime, startupTime);
    res.json({ ok: true, schedule: getPanelSnapshot().schedule });
});

app.post('/api/panel/group-toggle', (req, res) => {
    const { groupId, isInactive } = req.body || {};
    if (!groupId || typeof groupId !== 'string' || !groupId.trim()) {
        return res.status(400).json({ ok: false, error: 'ID gruppo non valido' });
    }
    const target = groupId.trim().endsWith('@g.us') ? groupId.trim() : `${groupId.trim()}@g.us`;
    const nextInactive = Boolean(isInactive);
    if (nextInactive) {
        manuallyUnlockedGroups.delete(target);
    } else {
        manuallyUnlockedGroups.add(target);
    }
    const ok = toggleGroupActiveFromPanel(target, nextInactive);
    if (!ok) {
        return res.status(400).json({ ok: false, error: 'Impossibile aggiornare il gruppo' });
    }
    res.json({ ok: true, groupId: target, isInactive: nextInactive });
});

app.post('/api/panel/group-schedule', (req, res) => {
    const { groupId, shutdownTime } = req.body || {};
    const ok = updateGroupScheduleFromPanel(groupId, shutdownTime);
    res.status(ok ? 200 : 400).json({ ok });
});

const groupPhotoCache = new Map(); // groupId -> { url: string|null, expiresAt: number }

app.get('/api/panel/group-photo/:groupId', async (req, res) => {
    const rawId = decodeURIComponent(req.params.groupId || '').trim();
    if (!rawId) return res.status(400).end();
    const target = rawId.endsWith('@g.us') ? rawId : `${rawId}@g.us`;
    const now = Date.now();
    const cached = groupPhotoCache.get(target);
    if (cached && cached.expiresAt > now) {
        if (!cached.url) return res.status(404).end();
        res.setHeader('Cache-Control', 'public, max-age=1800');
        return res.redirect(302, cached.url);
    }
    if (!activeSock || botStatus !== 'open') {
        return res.status(404).end();
    }
    try {
        const url = await activeSock.profilePictureUrl(target, 'preview');
        if (url && url.startsWith('https://')) {
            groupPhotoCache.set(target, { url, expiresAt: now + 60 * 60 * 1000 });
            res.setHeader('Cache-Control', 'public, max-age=1800');
            return res.redirect(302, url);
        }
    } catch (err) {}
    groupPhotoCache.set(target, { url: null, expiresAt: now + 15 * 60 * 1000 });
    return res.status(404).end();
});

app.post('/api/panel/refresh-groups', async (req, res) => {
    if (!activeSock || botStatus !== 'open') {
        return res.status(409).json({ ok: false, error: 'Bot non connesso a WhatsApp' });
    }
    try {
        const count = await syncGroupsFromSocket(activeSock);
        res.json({ ok: true, count });
    } catch (err) {
        res.status(500).json({ ok: false, error: 'Errore nel recupero dei gruppi' });
    }
});

app.post('/api/panel/restart', (req, res) => {
    const resetSession = req.body?.resetSession === true;
    const willReconnect = !resetSession && hasSavedSession();
    if (isManualRestarting) {
        return res.status(200).json({ ok: true, restarting: true, resetSession, willReconnect });
    }
    restartBotSession(resetSession);
    res.json({ ok: true, restarting: true, resetSession, willReconnect });
});

app.post('/api/panel/command', (req, res) => {
    const { command, response } = req.body || {};
    const ok = setCustomCommandFromPanel(command, response);
    res.status(ok ? 200 : 400).json({ ok });
});

app.delete('/api/panel/command/:name', (req, res) => {
    const ok = deleteCustomCommandFromPanel(req.params.name);
    res.status(ok ? 200 : 404).json({ ok });
});

app.post('/api/panel/owner', (req, res) => {
    const result = addOwnerFromPanel(req.body?.phone);
    res.status(result.ok ? 200 : 400).json(result);
});

app.delete('/api/panel/owner/:phone', (req, res) => {
    const result = removeOwnerFromPanel(req.params.phone);
    res.status(result.ok ? 200 : 400).json(result);
});

// --- PANNELLO DI CONTROLLO WEB ---
app.get('/panel', (req, res) => {
    res.send(`<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${PWA_HEAD_TAGS}
<title>Pannello WhatsApp Bot</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f1217; color: #edf2f7; margin: 0; padding: 20px; }
  .wrap { max-width: 900px; margin: 0 auto; }
  header { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }
  h1 { margin: 0; font-size: 22px; }
  .nav a { color: #9ae6b4; text-decoration: none; font-size: 14px; margin-left: 14px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
  .card { background: #181c24; border: 1px solid #282f3c; border-radius: 14px; padding: 18px; margin-bottom: 16px; }
  .card h2 { margin: 0 0 12px; font-size: 16px; }
  .stat { font-size: 24px; font-weight: 700; margin-top: 4px; }
  .muted { color: #94a3b8; font-size: 13px; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  input { background: #0f1217; border: 1px solid #334155; color: #f8fafc; border-radius: 8px; padding: 9px 12px; font-size: 14px; }
  button { background: #22c55e; color: #052e16; border: 0; border-radius: 8px; padding: 9px 14px; font-weight: 600; cursor: pointer; font-size: 14px; }
  button.danger { background: #ef4444; color: #fff; }
  button.secondary { background: #2d3748; color: #f8fafc; }
  ul { list-style: none; padding: 0; margin: 10px 0 0; }
  li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 1px solid #252c38; font-size: 14px; }
  li:last-child { border-bottom: 0; }
  code { background: #0f1217; padding: 2px 6px; border-radius: 6px; font-size: 13px; color: #a7f3d0; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Pannello di Controllo WhatsApp Bot</h1>
    <div class="nav row" style="gap:10px;">
      <button id="installAppBtn" class="secondary" type="button" style="padding:7px 12px; font-size:13px;">Installa app</button>
      <a href="/qr">QR Code</a>
      <a href="/">Stato</a>
    </div>
  </header>

  <div class="card" id="qrCard" style="display:none; text-align:center;">
    <h2 id="qrTitle">QR Code</h2>
    <p class="muted" id="qrHint" style="margin-top:0;">Apri WhatsApp &gt; <b>Dispositivi collegati</b> &gt; <b>Collega un dispositivo</b> e scansiona il codice.</p>
    <div id="qrBox" style="display:none; background:#fff; padding:14px; border-radius:12px; margin:12px auto; width:fit-content;">
      <img id="qrImg" alt="QR Code WhatsApp" style="width:240px; height:240px; display:block;" />
    </div>
    <p style="margin:10px 0 0;"><a href="/qr" style="color:#9ae6b4; font-size:13px; text-decoration:none;">Apri pagina QR Code dedicata</a></p>
  </div>

  <div class="grid">
    <div class="card">
      <div class="muted">Connessione</div>
      <div class="stat" id="connStatus">Caricamento...</div>
    </div>
    <div class="card">
      <div class="muted">Comandi personalizzati</div>
      <div class="stat" id="cmdCount">0</div>
    </div>
    <div class="card">
      <div class="muted">Numeri in blacklist</div>
      <div class="stat" id="blkCount">0</div>
    </div>
    <div class="card">
      <div class="muted">Promemoria attivi</div>
      <div class="stat" id="remCount">0</div>
    </div>
  </div>

  <div class="card">
    <h2>Controllo emergenza, riavvio &amp; spegnimento globale</h2>
    <div class="row" style="margin-bottom: 14px;">
      <button id="emergencyBtn" class="danger" type="button">Attiva blocco emergenza</button>
      <button id="restartBtn" class="secondary" type="button">Riavvia bot</button>
      <button id="newQrBtn" class="secondary" type="button" title="Cancella la sessione salvata e genera un nuovo QR Code">Nuovo QR Code</button>
      <span class="muted" id="emergencyInfo"></span>
      <span class="muted" id="restartInfo" style="display:none;"></span>
    </div>
    <p class="muted" style="margin-top:0;">All'avvio tutti i gruppi partono <b>disattivati</b>: il bot non disturba nessuno finché non attivi manualmente un gruppo specifico.</p>
    <form id="scheduleForm" class="row">
      <label class="muted">Spegnimento automatico <input type="time" id="shutdownTime" required /></label>
      <label class="muted">Orario promemoria <input type="time" id="startupTime" required /></label>
      <button type="submit">Salva orari</button>
    </form>
  </div>

  <div class="card">
    <h2>Comandi personalizzati</h2>
    <form id="cmdForm" class="row">
      <input id="newCmd" placeholder="nomecomando" required />
      <input id="newResp" placeholder="Risposta del bot" style="flex:1; min-width: 220px;" required />
      <button type="submit">Aggiungi</button>
    </form>
    <ul id="cmdList"></ul>
  </div>

  <div class="card">
    <h2>Gestione Owner / Co-owner</h2>
    <p class="muted" style="margin-top:0;">I co-owner possono aiutarti con i comandi del bot, ma non possono rimuovere l'owner principale.</p>
    <form id="ownerForm" class="row">
      <input id="newOwner" placeholder="Es. 393331234567" style="flex:1; min-width: 220px;" required />
      <button type="submit">Nomina co-owner</button>
    </form>
    <p class="muted" id="ownerMsg" style="display:none; margin-bottom:0;"></p>
    <ul id="ownerList"></ul>
  </div>

  <div class="card">
    <div class="row" style="justify-content: space-between; margin-bottom: 12px;">
      <h2 style="margin:0;">Gruppi visti in questa sessione</h2>
      <button id="refreshGroupsBtn" class="secondary" type="button">Aggiorna gruppi</button>
    </div>
    <div style="position: relative; margin-bottom: 10px;">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute; left:12px; top:50%; transform:translateY(-50%); pointer-events:none;">
        <circle cx="11" cy="11" r="8"></circle>
        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
      </svg>
      <input id="groupSearch" type="search" placeholder="Cerca gruppo per nome o ID..." style="width:100%; padding-left:38px;" />
    </div>
    <p class="muted" id="groupsInfo" style="display:none; margin: 0 0 8px;"></p>
    <ul id="groupList"></ul>
    <p class="muted" id="noGroups" style="display:none;">Nessun gruppo trovato.</p>
  </div>
</div>

<script>
let currentEmergency = false;
let lastGroups = [];

function renderGroups() {
  const groupList = document.getElementById('groupList');
  const noGroups = document.getElementById('noGroups');
  const query = (document.getElementById('groupSearch').value || '').trim().toLowerCase();
  const filtered = lastGroups.filter(g =>
    (g.subject || '').toLowerCase().includes(query) || (g.id || '').toLowerCase().includes(query)
  );
  groupList.innerHTML = '';
  if (!filtered.length) {
    noGroups.textContent = lastGroups.length
      ? 'Nessun gruppo corrisponde alla ricerca.'
      : 'Nessun gruppo ancora registrato in questa sessione.';
    noGroups.style.display = 'block';
    return;
  }
  noGroups.style.display = 'none';
  filtered.forEach(g => {
    const li = document.createElement('li');
    li.style.flexWrap = 'wrap';
    li.style.alignItems = 'center';

    const left = document.createElement('div');
    left.style.flex = '1';
    left.style.minWidth = '200px';
    left.style.display = 'flex';
    left.style.alignItems = 'center';
    left.style.gap = '12px';

    const avatarWrap = document.createElement('div');
    avatarWrap.style.width = '40px';
    avatarWrap.style.height = '40px';
    avatarWrap.style.minWidth = '40px';
    avatarWrap.style.borderRadius = '50%';
    avatarWrap.style.background = '#1e293b';
    avatarWrap.style.border = '1px solid #334155';
    avatarWrap.style.display = 'flex';
    avatarWrap.style.alignItems = 'center';
    avatarWrap.style.justifyContent = 'center';
    avatarWrap.style.fontWeight = '700';
    avatarWrap.style.fontSize = '15px';
    avatarWrap.style.color = '#86efac';
    avatarWrap.style.overflow = 'hidden';
    avatarWrap.style.position = 'relative';

    const initial = document.createElement('span');
    const cleanSubject = String(g.subject || '').trim();
    initial.textContent = cleanSubject ? Array.from(cleanSubject)[0].toUpperCase() : '#';
    avatarWrap.appendChild(initial);

    const img = document.createElement('img');
    img.src = '/api/panel/group-photo/' + encodeURIComponent(g.id);
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.position = 'absolute';
    img.style.inset = '0';
    img.style.display = 'none';
    img.onload = () => {
      img.style.display = 'block';
      initial.style.display = 'none';
    };
    img.onerror = () => {
      img.remove();
    };
    avatarWrap.appendChild(img);

    const textWrap = document.createElement('div');
    textWrap.style.minWidth = '0';
    const name = document.createElement('strong');
    name.textContent = g.subject + ' ';
    const state = document.createElement('span');
    state.className = 'muted';
    state.textContent = g.isInactive ? '(Disattivato)' : '(Attivo)';
    textWrap.appendChild(name);
    textWrap.appendChild(state);
    if (g.shutdownTime) {
      const sch = document.createElement('div');
      sch.className = 'muted';
      sch.style.marginTop = '2px';
      sch.textContent = 'Spegnimento automatico impostato: ' + g.shutdownTime;
      textWrap.appendChild(sch);
    }

    left.appendChild(avatarWrap);
    left.appendChild(textWrap);

    const controls = document.createElement('div');
    controls.className = 'row';
    controls.style.gap = '8px';

    const timeInput = document.createElement('input');
    timeInput.type = 'time';
    timeInput.value = g.shutdownTime || '';
    timeInput.title = 'Orario di disattivazione automatica per questo gruppo';
    timeInput.style.padding = '7px 8px';

    const saveTimeBtn = document.createElement('button');
    saveTimeBtn.className = 'secondary';
    saveTimeBtn.type = 'button';
    saveTimeBtn.textContent = 'Salva ora';
    saveTimeBtn.onclick = async () => {
      const info = document.getElementById('groupsInfo');
      saveTimeBtn.disabled = true;
      saveTimeBtn.textContent = 'Salvataggio...';
      try {
        const res = await fetch('/api/panel/group-schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groupId: g.id, shutdownTime: timeInput.value })
        });
        const data = await res.json().catch(() => ({}));
        if (info) {
          info.style.display = 'block';
          info.textContent = res.ok && data.ok
            ? 'Orario salvato per "' + g.subject + '".'
            : 'Errore: orario non valido o non salvato.';
        }
        await loadStatus(true);
      } catch (e) {
        if (info) {
          info.style.display = 'block';
          info.textContent = 'Errore di rete durante il salvataggio dell’orario.';
        }
      } finally {
        saveTimeBtn.disabled = false;
        saveTimeBtn.textContent = 'Salva ora';
      }
    };

    if (g.shutdownTime) {
      const clearBtn = document.createElement('button');
      clearBtn.className = 'secondary';
      clearBtn.type = 'button';
      clearBtn.textContent = 'Togli ora';
      clearBtn.onclick = async () => {
        const info = document.getElementById('groupsInfo');
        clearBtn.disabled = true;
        try {
          const res = await fetch('/api/panel/group-schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ groupId: g.id, shutdownTime: '' })
          });
          if (info) {
            info.style.display = 'block';
            info.textContent = res.ok
              ? 'Orario rimosso per "' + g.subject + '".'
              : 'Errore durante la rimozione dell’orario.';
          }
          await loadStatus(true);
        } catch (e) {
          if (info) {
            info.style.display = 'block';
            info.textContent = 'Errore di rete durante la rimozione dell’orario.';
          }
        } finally {
          clearBtn.disabled = false;
        }
      };
      controls.appendChild(clearBtn);
    }

    const btn = document.createElement('button');
    btn.className = g.isInactive ? '' : 'secondary';
    btn.type = 'button';
    btn.textContent = g.isInactive ? 'Riattiva' : 'Disattiva';
    btn.onclick = async () => {
      const info = document.getElementById('groupsInfo');
      const targetInactive = !g.isInactive;
      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = targetInactive ? 'Disattivazione...' : 'Riattivazione...';
      try {
        const res = await fetch('/api/panel/group-toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groupId: g.id, isInactive: targetInactive })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Impossibile aggiornare il gruppo');
        }
        if (info) {
          info.style.display = 'block';
          info.textContent = targetInactive
            ? '⏸️ Gruppo "' + g.subject + '" disattivato.'
            : '✅ Gruppo "' + g.subject + '" riattivato e pronto!';
        }
        await loadStatus(true);
      } catch (e) {
        btn.disabled = false;
        btn.textContent = originalText;
        if (info) {
          info.style.display = 'block';
          info.textContent = 'Errore: ' + (e?.message || 'impossibile cambiare stato al gruppo.');
        }
      }
    };

    controls.prepend(saveTimeBtn);
    controls.prepend(timeInput);
    controls.appendChild(btn);

    li.appendChild(left);
    li.appendChild(controls);
    groupList.appendChild(li);
  });
}

async function loadStatus(forceGroups) {
  const res = await fetch('/api/panel/status');
  const data = await res.json();

  let statusText = 'In avvio';
  if (data.connectionStatus === 'open') {
    statusText = 'Connesso';
  } else if (data.hasQR) {
    statusText = 'Attesa QR';
  } else if (data.lastDisconnectCode === 401) {
    statusText = 'Sessione scaduta (401)';
  } else if (data.lastDisconnectCode === 440) {
    statusText = 'Conflitto (440)';
  } else if (data.connectionStatus === 'closed') {
    statusText = data.lastDisconnectCode ? 'Disconnesso (' + data.lastDisconnectCode + ')' : 'Disconnesso';
  }
  document.getElementById('connStatus').textContent = statusText;
  document.getElementById('cmdCount').textContent = String(data.customCommands.length);
  document.getElementById('blkCount').textContent = String(data.phoneBlacklist.length);
  document.getElementById('remCount').textContent = String(data.activeReminders);

  const qrCard = document.getElementById('qrCard');
  const qrBox = document.getElementById('qrBox');
  const qrImg = document.getElementById('qrImg');
  const qrTitle = document.getElementById('qrTitle');
  const qrHint = document.getElementById('qrHint');

  if (data.connectionStatus === 'open') {
    qrCard.style.display = 'none';
    qrBox.style.display = 'none';
    qrImg.removeAttribute('src');
    setPollRate(10000);
  } else if (data.hasQR && data.qrDataUrl) {
    qrCard.style.display = 'block';
    qrTitle.textContent = 'QR Code pronto per la scansione';
    qrHint.textContent = 'Apri WhatsApp > Dispositivi collegati > Collega un dispositivo e scansiona il codice.';
    qrImg.src = data.qrDataUrl;
    qrBox.style.display = 'inline-block';
    setPollRate(2000);
  } else {
    qrCard.style.display = 'block';
    if (data.lastDisconnectCode === 440) {
      qrTitle.textContent = 'Conflitto sessione (440)';
      qrHint.textContent = 'Un\\'altra copia del bot sta usando lo stesso numero WhatsApp. Chiudi l\\'altra istanza o premi Riavvia bot per un nuovo QR.';
    } else if (data.lastDisconnectCode === 401) {
      qrTitle.textContent = 'Sessione scaduta — nuovo QR in arrivo...';
      qrHint.textContent = 'La vecchia sessione salvata non era più valida: pulizia automatica in corso.';
    } else if (data.hasSavedSession) {
      qrTitle.textContent = 'Riconnessione automatica in corso...';
      qrHint.textContent = data.lastDisconnectReason
        ? ('Ultimo errore: ' + data.lastDisconnectReason + ' — riconnessione con la sessione salvata...')
        : 'Sessione WhatsApp ancora salvata: riavvio automatico senza riscansionare il QR Code.';
    } else {
      qrTitle.textContent = 'Generazione QR Code in corso...';
      qrHint.textContent = data.lastDisconnectReason
        ? ('Ultimo errore: ' + data.lastDisconnectReason + ' — nuovo tentativo automatico...')
        : 'Attendi qualche secondo: il nuovo QR Code apparirà automaticamente qui sotto.';
    }
    qrBox.style.display = 'none';
    setPollRate(1500);
  }

  currentEmergency = !!data.emergencyOff;
  const eBtn = document.getElementById('emergencyBtn');
  eBtn.textContent = currentEmergency ? 'Disattiva blocco emergenza' : 'Attiva blocco emergenza';
  eBtn.className = currentEmergency ? 'secondary' : 'danger';
  document.getElementById('emergencyInfo').textContent =
    currentEmergency ? 'Bot in pausa per i non-owner' : 'Bot operativo';

  document.getElementById('shutdownTime').value = data.schedule.shutdownTime || '21:30';
  document.getElementById('startupTime').value = data.schedule.startupTime || '13:30';

  const cmdList = document.getElementById('cmdList');
  cmdList.innerHTML = '';
  data.customCommands.forEach(item => {
    const li = document.createElement('li');
    const left = document.createElement('div');
    const code = document.createElement('code');
    code.textContent = item.command;
    const txt = document.createElement('span');
    txt.textContent = ' — ' + item.response;
    left.appendChild(code);
    left.appendChild(txt);
    const btn = document.createElement('button');
    btn.className = 'danger';
    btn.type = 'button';
    btn.textContent = 'Elimina';
    btn.onclick = async () => {
      await fetch('/api/panel/command/' + encodeURIComponent(item.command), { method: 'DELETE' });
      loadStatus();
    };
    li.appendChild(left);
    li.appendChild(btn);
    cmdList.appendChild(li);
  });

  const ownerList = document.getElementById('ownerList');
  ownerList.innerHTML = '';
  const mainClean = String(data.mainOwner || '').replace(/[^0-9]/g, '');
  (data.extraOwners || []).forEach(jid => {
    const clean = String(jid).replace(/[^0-9]/g, '');
    const isMain = clean === mainClean;
    const li = document.createElement('li');
    const left = document.createElement('div');
    const code = document.createElement('code');
    code.textContent = '+' + clean;
    const tag = document.createElement('span');
    tag.className = 'muted';
    tag.textContent = isMain ? ' (Owner principale)' : ' (Co-owner)';
    left.appendChild(code);
    left.appendChild(tag);
    li.appendChild(left);
    if (!isMain) {
      const btn = document.createElement('button');
      btn.className = 'danger';
      btn.type = 'button';
      btn.textContent = 'Rimuovi';
      btn.onclick = async () => {
        await fetch('/api/panel/owner/' + encodeURIComponent(clean), { method: 'DELETE' });
        loadStatus();
      };
      li.appendChild(btn);
    }
    ownerList.appendChild(li);
  });

  lastGroups = data.groups || [];
  const groupList = document.getElementById('groupList');
  if (forceGroups || !groupList.contains(document.activeElement)) {
    renderGroups();
  }
}

document.getElementById('emergencyBtn').onclick = async () => {
  await fetch('/api/panel/emergency', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: !currentEmergency })
  });
  loadStatus();
};

async function triggerBotRestart(resetSession) {
  const restartBtn = document.getElementById('restartBtn');
  const newQrBtn = document.getElementById('newQrBtn');
  const info = document.getElementById('restartInfo');
  const qrCard = document.getElementById('qrCard');
  const qrBox = document.getElementById('qrBox');
  const qrTitle = document.getElementById('qrTitle');
  const qrHint = document.getElementById('qrHint');

  restartBtn.disabled = true;
  if (newQrBtn) newQrBtn.disabled = true;
  info.style.display = 'inline';
  info.textContent = resetSession
    ? 'Pulizia sessione e generazione nuovo QR Code...'
    : 'Riavvio in corso (riconnessione automatica senza QR)...';
  if (resetSession) {
    qrCard.style.display = 'block';
    qrBox.style.display = 'none';
    qrTitle.textContent = 'Generazione nuovo QR Code in corso...';
    qrHint.textContent = 'Attendi qualche secondo: il codice pronto per la scansione apparirà qui.';
    qrCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  setPollRate(1500);

  try {
    const res = await fetch('/api/panel/restart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetSession })
    });
    const data = await res.json().catch(() => ({}));
    if (!resetSession && data.willReconnect === false) {
      info.textContent = 'Nessuna sessione salvata: generazione QR Code...';
      qrCard.style.display = 'block';
      qrBox.style.display = 'none';
      qrTitle.textContent = 'Generazione QR Code in corso...';
      qrHint.textContent = 'Collega il dispositivo una volta: ai prossimi riavvii si riconnetterà in automatico.';
      qrCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setTimeout(() => {
      restartBtn.disabled = false;
      if (newQrBtn) newQrBtn.disabled = false;
      info.style.display = 'none';
      loadStatus(true);
    }, 1500);
  } catch (e) {
    info.textContent = 'Errore durante il riavvio.';
    restartBtn.disabled = false;
    if (newQrBtn) newQrBtn.disabled = false;
  }
}

document.getElementById('restartBtn').onclick = () => triggerBotRestart(false);
document.getElementById('newQrBtn').onclick = () => triggerBotRestart(true);

document.getElementById('groupSearch').addEventListener('input', renderGroups);

document.getElementById('refreshGroupsBtn').onclick = async () => {
  const info = document.getElementById('groupsInfo');
  info.style.display = 'block';
  info.textContent = 'Aggiornamento gruppi in corso...';
  try {
    const res = await fetch('/api/panel/refresh-groups', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      info.textContent = data.error || 'Impossibile aggiornare i gruppi.';
    } else {
      info.textContent = 'Trovati ' + data.count + ' gruppi.';
      loadStatus(true);
      setTimeout(() => { info.style.display = 'none'; }, 3000);
    }
  } catch (e) {
    info.textContent = 'Errore di rete durante l\\'aggiornamento.';
  }
};

document.getElementById('scheduleForm').onsubmit = async (e) => {
  e.preventDefault();
  await fetch('/api/panel/schedule', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      shutdownTime: document.getElementById('shutdownTime').value,
      startupTime: document.getElementById('startupTime').value
    })
  });
  loadStatus();
};

document.getElementById('cmdForm').onsubmit = async (e) => {
  e.preventDefault();
  const cmd = document.getElementById('newCmd').value.trim();
  const resp = document.getElementById('newResp').value.trim();
  if (!cmd || !resp) return;
  await fetch('/api/panel/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command: cmd, response: resp })
  });
  document.getElementById('newCmd').value = '';
  document.getElementById('newResp').value = '';
  loadStatus();
};

document.getElementById('ownerForm').onsubmit = async (e) => {
  e.preventDefault();
  const phone = document.getElementById('newOwner').value.trim();
  const msg = document.getElementById('ownerMsg');
  if (!phone) return;
  const res = await fetch('/api/panel/owner', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone })
  });
  const result = await res.json();
  if (!res.ok) {
    msg.textContent = result.error || 'Errore';
    msg.style.display = 'block';
  } else {
    msg.style.display = 'none';
    document.getElementById('newOwner').value = '';
  }
  loadStatus();
};

let pollTimer = null;
let currentPollMs = 0;

function setPollRate(ms) {
  if (currentPollMs === ms && pollTimer) return;
  currentPollMs = ms;
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(loadStatus, ms);
}

loadStatus();
setPollRate(10000);
</script>
${PWA_INSTALL_UI}
</body>
</html>`);
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Express in ascolto su http://0.0.0.0:${PORT}`);
});

const userCooldowns = new Map();
const COOLDOWN_TIME = 5000;

let reconnectTimer = null;
let activeSock = null;
let isManualRestarting = false;

function restartBotSession(resetSession = false) {
    isManualRestarting = true;
    latestQR = "";
    lastDisconnectCode = null;
    lastDisconnectReason = "";
    botStatus = "connecting";
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    const prevSock = activeSock;
    activeSock = null;
    if (prevSock) {
        try { prevSock.end(new Error('Manual restart from panel')); } catch (e) {}
    }
    if (resetSession) {
        try {
            fs.rmSync('auth_info_baileys', { recursive: true, force: true });
            fs.mkdirSync('auth_info_baileys', { recursive: true });
            console.log('🧹 Sessione precedente rimossa: generazione di un nuovo QR Code...');
        } catch (err) {
            console.error('Errore durante la pulizia di auth_info_baileys:', err);
        }
    }
    console.log('🔄 Riavvio manuale della sessione WhatsApp richiesto dal pannello /panel...');
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        isManualRestarting = false;
        startBot().catch((err) => console.error('Errore durante il riavvio del bot:', err));
    }, 600);
}

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

    let waVersion;
    try {
        const latest = await fetchLatestBaileysVersion();
        waVersion = latest.version;
        console.log(`ℹ️ Versione WhatsApp Web rilevata: ${waVersion.join('.')} (latest: ${latest.isLatest})`);
    } catch (err) {
        console.warn('⚠️ Impossibile recuperare la versione più recente di WhatsApp Web, uso fallback:', err?.message || err);
    }

    const sock = makeWASocket({
        ...(waVersion ? { version: waVersion } : {}),
        browser: Browsers.ubuntu('Chrome'),
        auth: state,
        printQRInTerminal: false
    });
    activeSock = sock;

    sock.ev.on('creds.update', saveCreds);

    // Gestione della connessione e del QR Code tramite link web
    sock.ev.on('connection.update', async (update) => {
        if (sock !== activeSock) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            latestQR = qr;
            botStatus = "qr";
            lastDisconnectCode = null;
            lastDisconnectReason = "";
            const appUrl = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
            console.log(`\n========================================`);
            console.log(`🔗 APRI QUESTO LINK PER IL QR CODE:`);
            console.log(`${appUrl}/qr`);
            console.log(`========================================\n`);
        }

        if (connection === 'close') {
            botStatus = "closed";
            latestQR = "";
            if (isManualRestarting) return;
            const statusCode = lastDisconnect?.error instanceof Boom ? lastDisconnect.error.output?.statusCode : lastDisconnect?.error?.output?.statusCode;
            const errMsg = lastDisconnect?.error?.message || "";
            lastDisconnectCode = statusCode || null;
            lastDisconnectReason = errMsg;

            // Se la sessione salvata è scaduta / revocata (401), la puliamo subito e generiamo un nuovo QR code
            if (statusCode === DisconnectReason.loggedOut) {
                console.log('🧹 Sessione WhatsApp scaduta (401): pulizia auth_info_baileys e generazione nuovo QR Code...');
                try {
                    fs.rmSync('auth_info_baileys', { recursive: true, force: true });
                    fs.mkdirSync('auth_info_baileys', { recursive: true });
                } catch (err) {
                    console.error('Errore durante la pulizia automatica di auth_info_baileys:', err);
                }
                if (reconnectTimer) clearTimeout(reconnectTimer);
                reconnectTimer = setTimeout(() => {
                    reconnectTimer = null;
                    startBot().catch((err) => console.error('Errore durante la rigenerazione del QR:', err));
                }, 1500);
                return;
            }

            const delayMs = statusCode === DisconnectReason.connectionReplaced ? 8000 : 5000;
            console.log(`⚠️ Connessione chiusa. Codice: ${statusCode}. Riconnessione tra ${delayMs / 1000}s...`);

            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
                reconnectTimer = null;
                startBot().catch((err) => console.error('Errore durante la riconnessione del bot:', err));
            }, delayMs);
        } else if (connection === 'open') {
            botStatus = "open";
            lastDisconnectCode = null;
            lastDisconnectReason = "";
            console.log('✅ Bot connesso e operativo con successo tramite QR Code!');
            console.log('🔒 Avvio sicuro: tutti i gruppi partono DISATTIVATI finché non riattivi manualmente un gruppo specifico.');
            latestQR = ""; // Pulisce il QR code una volta connesso con successo
            syncGroupsFromSocket(sock).catch(() => {});
        }
    });

    // Ascolto degli eventi sui partecipanti (blacklist al rientro + benvenuto automatico)
    sock.ev.on('group-participants.update', async (event) => {
        try {
            // 🛑 SE IL GRUPPO È BLOCCATO O NON ANCORA ATTIVATO MANUALMENTE, RESTA COMPLETAMENTE IN SILENZIO
            if (isGroupDisabled(event.id) || isGroupInactive(event.id)) {
                return;
            }

            // 🚫 Controllo blacklist numeri al rientro
            const removedBlacklisted = await handleGroupParticipantsUpdate(sock, event);
            if (removedBlacklisted) {
                return;
            }

            if (event.action === 'add') {
                const fakeStubMsg = {
                    key: {
                        remoteJid: event.id,
                        fromMe: false,
                        participant: event.participants[0]
                    },
                    messageStubType: 27,
                    messageStubParameters: event.participants
                };
                await adminExecute(sock, fakeStubMsg, event.id, '', event.participants[0], true);
            }
        } catch (err) {
            console.error('Errore nella gestione dei partecipanti:', err);
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        try {
            const m = messages[0];
            if (!m || !m.message) return;

            const chatJid = m.key.remoteJid;
            if (!chatJid) return;

            // 🛑 SE IL GRUPPO È NELLA LISTA DEI BLOCCATI, IGNORA COMPLETAMENTE OGGI E DOPO OGNI RIAVVIO
            if (isGroupDisabled(chatJid)) {
                return; 
            }

            if (!m.key.fromMe) {
                if (chatJid.endsWith('@newsletter') || chatJid.includes('@broadcast') || chatJid.includes('@lid')) {
                    return;
                }
            }

            const isGroup = chatJid.endsWith('@g.us');
            const ownerJid = sock.user?.id ? sock.user.id.split(':')[0] + '@s.whatsapp.net' : "393534467571@s.whatsapp.net";

            let sender = m.key.fromMe ? ownerJid : (isGroup ? m.key.participant : chatJid);
            if (!sender) sender = ownerJid;

            const messageText = m.message.conversation || 
                                m.message.extendedTextMessage?.text || 
                                m.message.imageMessage?.caption || '';

            // Esecuzione centralizzata tramite admin.js (gestisce modalità assente con esclusione genitori e cooldown per gruppo)
            await adminExecute(sock, m, chatJid, messageText, sender, isGroup);
            
        } catch (err) {
            console.error('Errore durante la gestione del messaggio:', err);
        }
    });
}

startBot().catch((err) => {
    console.error('Errore durante l\'avvio del bot:', err);
});
