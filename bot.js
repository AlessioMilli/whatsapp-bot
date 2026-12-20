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
    getPanelSnapshot,
    setEmergencyState,
    updateScheduleFromPanel,
    toggleGroupActiveFromPanel,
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

// Funzione di verifica per controllare se un gruppo è bloccato
function isGroupDisabled(chatJid) {
    if (!chatJid) return false;
    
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
const PORT = process.env.PORT || 3000;

// Stato connessione e ultimo QR code attivo
let latestQR = "";
let botStatus = "connecting";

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
            ${autoRefresh}
            <title>WhatsApp Bot</title>
            <style>
                body { font-family: system-ui, -apple-system, sans-serif; background: #111317; color: #f1f5f9; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
                .card { background: #1a1e26; border: 1px solid #2b313d; border-radius: 16px; padding: 32px; max-width: 440px; width: 100%; text-align: center; }
                h1 { margin: 0 0 8px; font-size: 24px; }
                p { color: #9aa4b2; margin: 0 0 24px; font-size: 15px; }
                .actions { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
                a { display: inline-block; padding: 12px 20px; border-radius: 10px; text-decoration: none; font-weight: 600; font-size: 14px; }
                .primary { background: #22c55e; color: #052e16; }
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
                </div>
            </div>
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
                    <title>QR Code WhatsApp Bot</title>
                    <meta http-equiv="refresh" content="5">
                </head>
                <body style="font-family: Arial; text-align: center; margin-top: 50px; background: #121212; color: white;">
                    <h2>⏳ Nessun QR Code generato al momento o bot già connesso!</h2>
                    <p>Ricarica automatica ogni 5 secondi...</p>
                    <p><a href="/panel" style="color: #4ade80;">Vai al Pannello</a></p>
                </body>
            </html>
        `);
    }

    try {
        const qrImage = await QRCode.toDataURL(latestQR);
        res.send(`
            <html>
                <head>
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
                </body>
            </html>
        `);
    } catch (err) {
        res.status(500).send("Errore nella generazione grafica del QR code.");
    }
});

// --- API JSON PER IL PANNELLO WEB ---
app.get('/api/panel/status', (req, res) => {
    res.json({
        ...getPanelSnapshot(),
        connectionStatus: botStatus,
        hasQR: !!latestQR,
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
    const ok = toggleGroupActiveFromPanel(groupId, isInactive);
    res.status(ok ? 200 : 400).json({ ok });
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
    <div class="nav">
      <a href="/qr">QR Code</a>
      <a href="/">Stato</a>
    </div>
  </header>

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
    <h2>Controllo emergenza &amp; orari pausa automatica</h2>
    <div class="row" style="margin-bottom: 14px;">
      <button id="emergencyBtn" class="danger" type="button">Attiva blocco emergenza</button>
      <span class="muted" id="emergencyInfo"></span>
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
    <h2>Gruppi visti in questa sessione</h2>
    <ul id="groupList"></ul>
    <p class="muted" id="noGroups" style="display:none;">Nessun gruppo ancora registrato in questa sessione.</p>
  </div>
</div>

<script>
let currentEmergency = false;

async function loadStatus() {
  const res = await fetch('/api/panel/status');
  const data = await res.json();

  document.getElementById('connStatus').textContent =
    data.connectionStatus === 'open' ? 'Connesso' : (data.hasQR ? 'Attesa QR' : 'In avvio');
  document.getElementById('cmdCount').textContent = String(data.customCommands.length);
  document.getElementById('blkCount').textContent = String(data.phoneBlacklist.length);
  document.getElementById('remCount').textContent = String(data.activeReminders);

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

  const groupList = document.getElementById('groupList');
  const noGroups = document.getElementById('noGroups');
  groupList.innerHTML = '';
  if (!data.groups.length) {
    noGroups.style.display = 'block';
  } else {
    noGroups.style.display = 'none';
    data.groups.forEach(g => {
      const li = document.createElement('li');
      const left = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = g.subject + ' ';
      const state = document.createElement('span');
      state.className = 'muted';
      state.textContent = g.isInactive ? '(Disattivato)' : '(Attivo)';
      left.appendChild(name);
      left.appendChild(state);
      const btn = document.createElement('button');
      btn.className = g.isInactive ? '' : 'secondary';
      btn.type = 'button';
      btn.textContent = g.isInactive ? 'Riattiva' : 'Metti in pausa';
      btn.onclick = async () => {
        await fetch('/api/panel/group-toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groupId: g.id, isInactive: !g.isInactive })
        });
        loadStatus();
      };
      li.appendChild(left);
      li.appendChild(btn);
      groupList.appendChild(li);
    });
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

loadStatus();
setInterval(loadStatus, 10000);
</script>
</body>
</html>`);
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Express in ascolto su http://0.0.0.0:${PORT}`);
});

const userCooldowns = new Map();
const COOLDOWN_TIME = 5000;

let reconnectTimer = null;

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

    sock.ev.on('creds.update', saveCreds);

    // Gestione della connessione e del QR Code tramite link web
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            latestQR = qr;
            botStatus = "qr";
            const appUrl = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
            console.log(`\n========================================`);
            console.log(`🔗 APRI QUESTO LINK PER IL QR CODE:`);
            console.log(`${appUrl}/qr`);
            console.log(`========================================\n`);
        }

        if (connection === 'close') {
            botStatus = "closed";
            latestQR = "";
            const statusCode = lastDisconnect?.error instanceof Boom ? lastDisconnect.error.output?.statusCode : lastDisconnect?.error?.output?.statusCode;
            const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
            console.log(`⚠️ Connessione chiusa. Codice: ${statusCode}. Riconnessione: ${shouldReconnect}`);
            
            if (shouldReconnect) {
                if (reconnectTimer) clearTimeout(reconnectTimer);
                reconnectTimer = setTimeout(() => {
                    reconnectTimer = null;
                    startBot().catch((err) => console.error('Errore durante la riconnessione del bot:', err));
                }, 5000);
            }
        } else if (connection === 'open') {
            botStatus = "open";
            console.log('✅ Bot connesso e operativo con successo tramite QR Code!');
            console.log('🔒 Avvio sicuro: tutti i gruppi partono DISATTIVATI finché non riattivi manualmente un gruppo specifico.');
            latestQR = ""; // Pulisce il QR code una volta connesso con successo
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
