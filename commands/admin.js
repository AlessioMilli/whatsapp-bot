import { DisconnectReason, downloadMediaMessage } from '@whiskeysockets/baileys';
import { GoogleGenAI } from '@google/genai';
import fs from 'fs';
import { executeEconomy, ECONOMY_MENU_SECTION } from './economy.js';
import { handleProfanityMessage, executeProfanityCommand } from './profanity.js';
import { executeTicketCommand } from './tickets.js';
import { EYE_GUARD_COMMANDS, EYE_GUARD_MENU, executeEyeGuardCommand, handleEyeGuardMessage } from './aiguard.js';

// 📂 Percorsi dei file di database locale
const PHONE_BLACKLIST_FILE = './phone_blacklist.json';
const STATE_FILE = './bot_state.json';
const CUSTOM_COMMANDS_FILE = './custom_commands.json';
const SCHEDULE_FILE = './bot_schedule.json';
const BACKUP_FILE = './backup_bot.json';

function loadPhoneBlacklist() {
    if (!fs.existsSync(PHONE_BLACKLIST_FILE)) return [];
    try {
        return JSON.parse(fs.readFileSync(PHONE_BLACKLIST_FILE, 'utf8'));
    } catch (e) {
        return [];
    }
}

function savePhoneBlacklist(blacklist) {
    fs.writeFileSync(PHONE_BLACKLIST_FILE, JSON.stringify(blacklist, null, 2));
}

// Funzione per recuperare la chiave API di Google Gemini
function getApiKey() {
    if (global.geminiApiKey && String(global.geminiApiKey).trim()) {
        return String(global.geminiApiKey).trim();
    }
    if (fs.existsSync('./config_ai.json')) {
        try {
            const data = JSON.parse(fs.readFileSync('./config_ai.json', 'utf8'));
            if (data && data.apiKey && String(data.apiKey).trim()) {
                return String(data.apiKey).trim();
            }
        } catch (e) {}
    }
    if (process.env.GEMINI_API_KEY && String(process.env.GEMINI_API_KEY).trim()) {
        return String(process.env.GEMINI_API_KEY).trim();
    }
    if (fs.existsSync('./config.json')) {
        try {
            const cfg = JSON.parse(fs.readFileSync('./config.json', 'utf8'));
            if (cfg && cfg.geminiApiKey && String(cfg.geminiApiKey).trim()) {
                return String(cfg.geminiApiKey).trim();
            }
        } catch (e) {}
    }
    return "";
}

function getAiClient() {
    const apiKey = getApiKey();
    if (!apiKey) return null;
    return new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
}

function getAudioAiClient() {
    const apiKey = getApiKey();
    if (!apiKey) return null;
    return new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
}

// Estrae eventuali immagini o audio dal messaggio corrente o dal messaggio citato
function extractMediaTarget(m, type) {
    const direct = type === 'image' ? m.message?.imageMessage : m.message?.audioMessage;
    if (direct) {
        return { messageObj: m, mediaMsg: direct };
    }
    const quotedContext = m.message?.extendedTextMessage?.contextInfo;
    const quoted = quotedContext?.quotedMessage;
    const quotedMedia = type === 'image' ? quoted?.imageMessage : quoted?.audioMessage;
    if (quotedMedia) {
        return {
            messageObj: {
                key: {
                    remoteJid: m.key.remoteJid,
                    fromMe: false,
                    id: quotedContext.stanzaId,
                    participant: quotedContext.participant
                },
                message: quoted
            },
            mediaMsg: quotedMedia
        };
    }
    return null;
}

function parseDurationMs(input) {
    const match = String(input || '').trim().toLowerCase().match(/^(\d+)(s|m|h)$/);
    if (!match) return null;
    const value = parseInt(match[1], 10);
    if (value <= 0) return null;
    const unit = match[2];
    const mult = unit === 's' ? 1000 : unit === 'm' ? 60 * 1000 : 60 * 60 * 1000;
    const ms = value * mult;
    if (ms > 24 * 60 * 60 * 1000) return null; // massimo 24h
    return ms;
}

function isUrlAllowed(text, whitelist) {
    if (!whitelist || whitelist.size === 0) return false;
    const matches = text.match(/(https?:\/\/[^\s]+|www\.[^\s]+)/gi);
    if (!matches) return true;
    const allowedDomains = Array.from(whitelist).map(d => d.toLowerCase());
    return matches.every(rawUrl => {
        try {
            const normalized = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
            const hostname = new URL(normalized).hostname.toLowerCase();
            return allowedDomains.some(d => hostname === d || hostname.endsWith('.' + d));
        } catch (e) {
            return false;
        }
    });
}

function formatGeminiError(error) {
    const status = error?.status || error?.code;
    const msg = String(error?.message || '');
    if (status === 403 || status === 400 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        return "⚠️ Chiave API Gemini non valida o non autorizzata. Controlla la configurazione in Settings > Secrets o impostane una valida in privato con `setgeminiak`.";
    }
    if (status === 404 || msg.includes('NOT_FOUND')) {
        return "⚠️ Modello o endpoint Gemini non trovato (404). Riprova più tardi o verifica la versione dell'SDK.";
    }
    if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
        return "⚠️ Quota Gemini momentaneamente esaurita. Riprova tra poco o verifica il piano della chiave.";
    }
    if (msg.includes('fetch failed') || msg.includes('ECONNREFUSED') || msg.includes('ETIMEDOUT')) {
        return "⚠️ Connessione a Google Gemini non riuscita. Controlla la rete e riprova.";
    }
    return "❌ Si è verificato un errore durante la comunicazione con Google Gemini.";
}

// ⏰ Gestione degli orari di spegnimento/accensione automatici
let scheduleConfig = {
    shutdownTime: "21:30",
    startupTime: "13:30"
};

if (fs.existsSync(SCHEDULE_FILE)) {
    try {
        const savedSchedule = JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8'));
        if (savedSchedule.shutdownTime) scheduleConfig.shutdownTime = savedSchedule.shutdownTime;
        if (savedSchedule.startupTime) scheduleConfig.startupTime = savedSchedule.startupTime;
    } catch (e) {}
}

function saveScheduleConfig() {
    try {
        fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(scheduleConfig, null, 2));
    } catch (e) {}
}

let dailyAutomationInterval = setInterval(() => {
    const now = new Date();
    const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    for (let [gId, conf] of groupsConfig.entries()) {
        if (!gId.endsWith('@g.us') || conf.isInactive) continue;
        const targetShutdown = conf.shutdownTime || scheduleConfig.shutdownTime;
        if (targetShutdown && currentTime === targetShutdown) {
            conf.isInactive = true;
            saveBotState();
        }
    }
    // Nessuna riattivazione automatica dei gruppi: ogni gruppo resta spento finché l'owner non lo riattiva manualmente.
}, 30000);

const blacklist = new Set();
const warnings = new Map();
const mutedUsers = new Set();
const cooldowns = new Map();
const aiCooldowns = new Map();

// 🌙 Gestione dello stato di assenza personale (Offline/Online)
let isOwnerOffline = false;
const pendingContacts = new Set();

const customCommands = new Map();

if (fs.existsSync(CUSTOM_COMMANDS_FILE)) {
    try {
        const savedCmds = JSON.parse(fs.readFileSync(CUSTOM_COMMANDS_FILE, 'utf8'));
        for (let [cmd, resp] of Object.entries(savedCmds)) {
            customCommands.set(cmd.toLowerCase().replace(/^!/, ''), resp);
        }
    } catch (e) {}
}

function saveCustomCommands() {
    try {
        const obj = {};
        for (let [cmd, resp] of customCommands.entries()) {
            obj[cmd] = resp;
        }
        fs.writeFileSync(CUSTOM_COMMANDS_FILE, JSON.stringify(obj, null, 2));
    } catch (e) {}
}

const savedGroups = new Map();
const groupMessages = new Map();
const recentGroupMessages = new Map(); // chatJid -> [{ sender, text, ts }]
const groupMessageCounts = new Map(); // chatJid -> Map<sender, count>
const aiConversationHistory = new Map(); // chatJid -> [{ user, model }]
const botSentMessages = new Map();
const groupsConfig = new Map();
const activeReminders = [];
global.emergencyOff = global.emergencyOff || false;
global.offlineMode = global.offlineMode || false;
global.commandLogEnabled = global.commandLogEnabled || false;
const botStartTime = Date.now();

function getDisabledGroupsFromConfig() {
    try {
        if (fs.existsSync('./config.json')) {
            const raw = JSON.parse(fs.readFileSync('./config.json', 'utf8'));
            if (Array.isArray(raw?.disabledGroups)) return raw.disabledGroups;
        }
    } catch (e) {}
    return [];
}

function getGroupConfig(chatJid) {
    if (!groupsConfig.has(chatJid)) {
        groupsConfig.set(chatJid, {
            linkFilter: false,
            linkWhitelist: new Set(),
            photoFilter: false,
            photoRestrictedUsers: new Set(),
            cooldownEnabled: false,
            cooldownTime: 4000,
            waitingForTagAll: new Set(),
            waitingForSetName: new Set(),
            isInactive: true,
            isLocked: false,
            onlyAdminMode: false,
            welcomeEnabled: true,
            customWelcome: "",
            historyEnabled: false,
            protectionEnabled: true,
            offlineMode: false,
            gamesEnabled: true,
            profanityFilter: true,
            profanityAction: 'entrambi',
            eyeGuardUsers: new Set(),
            shutdownTime: "",
            protectedUsers: new Set()
        });
    }
    return groupsConfig.get(chatJid);
}

let OWNER_JID = "393534467571@s.whatsapp.net";
global.extraOwners = global.extraOwners || new Set([OWNER_JID]);

if (fs.existsSync(STATE_FILE)) {
    try {
        const savedState = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        if (savedState.extraOwners) {
            savedState.extraOwners.forEach(id => global.extraOwners.add(id));
        }
        if (typeof savedState.emergencyOff === 'boolean') {
            global.emergencyOff = savedState.emergencyOff;
        }
        if (typeof savedState.commandLogEnabled === 'boolean') {
            global.commandLogEnabled = savedState.commandLogEnabled;
        }
        if (savedState.groupsConfig) {
            for (let [gId, gConf] of Object.entries(savedState.groupsConfig)) {
                let conf = getGroupConfig(gId);
                conf.onlyAdminMode = gConf.onlyAdminMode || false;
                conf.photoFilter = gConf.photoFilter || false;
                conf.linkFilter = gConf.linkFilter || false;
                conf.historyEnabled = gConf.historyEnabled || false;
                conf.welcomeEnabled = gConf.welcomeEnabled !== undefined ? gConf.welcomeEnabled : true;
                conf.customWelcome = typeof gConf.customWelcome === 'string' ? gConf.customWelcome : "";
                conf.isLocked = gConf.isLocked || false;
                // Sicurezza avvio Render: ogni riavvio mantiene tutti i gruppi disattivati fino ad attivazione manuale dell'owner
                conf.isInactive = true;
                conf.gamesEnabled = gConf.gamesEnabled !== undefined ? gConf.gamesEnabled : true;
                conf.profanityFilter = gConf.profanityFilter !== undefined ? gConf.profanityFilter : true;
                conf.profanityAction = ['avvisa', 'cancella', 'entrambi'].includes(gConf.profanityAction) ? gConf.profanityAction : 'entrambi';
                conf.eyeGuardUsers = gConf.eyeGuardUsers ? new Set(gConf.eyeGuardUsers) : new Set();
                conf.shutdownTime = (typeof gConf.shutdownTime === 'string' && /^\d{2}:\d{2}$/.test(gConf.shutdownTime)) ? gConf.shutdownTime : "";
                if (gConf.linkWhitelist) {
                    conf.linkWhitelist = new Set(gConf.linkWhitelist);
                }
                if (gConf.photoRestrictedUsers) {
                    conf.photoRestrictedUsers = new Set(gConf.photoRestrictedUsers);
                }
                if (gConf.protectedUsers) {
                    conf.protectedUsers = new Set(gConf.protectedUsers);
                }
            }
        }
    } catch (e) {}
}

function saveBotState() {
    try {
        const stateObj = {
            extraOwners: Array.from(global.extraOwners),
            emergencyOff: !!global.emergencyOff,
            commandLogEnabled: !!global.commandLogEnabled,
            groupsConfig: {}
        };
        for (let [gId, conf] of groupsConfig.entries()) {
            stateObj.groupsConfig[gId] = {
                onlyAdminMode: conf.onlyAdminMode,
                photoFilter: conf.photoFilter,
                linkFilter: conf.linkFilter,
                historyEnabled: conf.historyEnabled,
                welcomeEnabled: conf.welcomeEnabled,
                customWelcome: conf.customWelcome || "",
                isLocked: conf.isLocked,
                isInactive: conf.isInactive,
                gamesEnabled: conf.gamesEnabled !== undefined ? conf.gamesEnabled : true,
                profanityFilter: conf.profanityFilter !== undefined ? conf.profanityFilter : true,
                profanityAction: ['avvisa', 'cancella', 'entrambi'].includes(conf.profanityAction) ? conf.profanityAction : 'entrambi',
                eyeGuardUsers: Array.from(conf.eyeGuardUsers || []),
                shutdownTime: conf.shutdownTime || "",
                linkWhitelist: Array.from(conf.linkWhitelist || []),
                photoRestrictedUsers: Array.from(conf.photoRestrictedUsers),
                protectedUsers: Array.from(conf.protectedUsers)
            };
        }
        fs.writeFileSync(STATE_FILE, JSON.stringify(stateObj, null, 2));
    } catch (e) {}
}

const isMainOwner = (jid, sock) => {
    if (!jid) return false;
    const cleanJid = jid.replace(/[^0-9]/g, '');
    if (!cleanJid) return false;
    const cleanOwner = OWNER_JID.replace(/[^0-9]/g, '');
    if (cleanJid === cleanOwner) return true;
    const botNum = sock?.user?.id ? sock.user.id.split(':')[0].replace(/[^0-9]/g, '') : '';
    if (botNum && cleanJid === botNum) return true;
    return false;
};

const isOwner = (jid, sock) => {
    if (!jid) return false;
    const cleanJid = jid.replace(/[^0-9]/g, '');
    if (!cleanJid) return false;
    if (isMainOwner(jid, sock)) return true;
    for (let extra of global.extraOwners) {
        const cleanExtra = extra.replace(/[^0-9]/g, '');
        if (cleanExtra && (cleanExtra === cleanJid || cleanJid.endsWith(cleanExtra) || cleanExtra.endsWith(cleanJid))) {
            return true;
        }
    }
    return false;
};

// 👨‍👩‍👦 Funzione per verificare se il mittente è uno dei genitori
const isParent = (jid) => {
    if (!jid) return false;
    const cleanJid = jid.replace(/[^0-9]/g, '');
    return cleanJid.includes("393288665544") || cleanJid.includes("393394998329");
};

const isProtected = (jid, config) => {
    return isOwner(jid) || config.protectedUsers.has(jid);
};

// ⚡ INVIO IMMEDIATO SENZA ATTESE (usato per comandi di moderazione urgenti come mute, kick, warn, lockgroup)
async function sendInstantMessage(sock, chatJid, content, options = {}) {
    return await sock.sendMessage(chatJid, typeof content === 'string' ? { text: content, ...options } : content);
}

// ⏱️ MOSTRA "STA SCRIVENDO" CON RITARDO DI ESATTAMENTE 2 SECONDI
async function sendHumanMessage(sock, chatJid, content, options = {}) {
    try {
        await sock.presenceSubscribe(chatJid).catch(() => {});
        await sock.sendPresenceUpdate('composing', chatJid).catch(() => {});

        // Attesa di 2 secondi (2000 ms)
        await new Promise(resolve => setTimeout(resolve, 2000));

        await sock.sendPresenceUpdate('paused', chatJid).catch(() => {});

        return await sock.sendMessage(chatJid, typeof content === 'string' ? { text: content, ...options } : content);
    } catch (err) {
        console.error("Errore invio messaggio:", err);
        return await sock.sendMessage(chatJid, typeof content === 'string' ? { text: content, ...options } : content);
    }
}

export async function execute(sock, m, chatJid, messageText, sender, isGroup) {
    try {
        if (!chatJid) chatJid = m.key.remoteJid;
        if (isGroup === undefined) isGroup = chatJid.endsWith('@g.us');
        if (!sender) sender = m.key.participant || chatJid;

        if (isGroup) {
            if (!savedGroups.has(chatJid)) {
                try {
                    const metadata = await sock.groupMetadata(chatJid);
                    savedGroups.set(chatJid, {
                        id: chatJid,
                        subject: metadata.subject || "Gruppo senza nome",
                        lastActive: Date.now()
                    });
                } catch (e) {
                    savedGroups.set(chatJid, { id: chatJid, subject: "Gruppo", lastActive: Date.now() });
                }
            } else {
                savedGroups.get(chatJid).lastActive = Date.now();
            }
        }

        if (isGroup && chatJid && sender && m.key && m.key.id) {
            if (!groupMessages.has(chatJid)) groupMessages.set(chatJid, new Map());
            let chatMap = groupMessages.get(chatJid);
            if (!chatMap.has(sender)) chatMap.set(sender, []);

            let userMsgs = chatMap.get(sender);
            const isAudio = !!m.message?.audioMessage;

            userMsgs.push({
                id: m.key.id,
                text: messageText || "",
                isAudio: isAudio,
                key: m.key
            });
            if (userMsgs.length > 250) userMsgs.shift();

            // Conteggio messaggi per statistiche / top
            if (!groupMessageCounts.has(chatJid)) groupMessageCounts.set(chatJid, new Map());
            const countMap = groupMessageCounts.get(chatJid);
            countMap.set(sender, (countMap.get(sender) || 0) + 1);

            // Cronologia recente testuale per riassumi e history
            if (messageText && messageText.trim().length > 0 && !m.messageStubType) {
                if (!recentGroupMessages.has(chatJid)) recentGroupMessages.set(chatJid, []);
                const recentList = recentGroupMessages.get(chatJid);
                recentList.push({
                    sender,
                    text: messageText.trim().slice(0, 400),
                    ts: Date.now()
                });
                if (recentList.length > 150) recentList.shift();
            }
        }

        if (chatJid && m.key && m.key.fromMe && m.key.id) {
            if (!botSentMessages.has(chatJid)) botSentMessages.set(chatJid, []);
            let botList = botSentMessages.get(chatJid);
            if (!botList.some(item => item.id === m.key.id)) {
                botList.push({
                    id: m.key.id,
                    key: m.key
                });
                if (botList.length > 300) botList.shift();
            }
        }

        const alehJid = "3924911895@s.whatsapp.net";
        if (isGroup && !isOwner(sender, sock)) {
            try {
                const metadata = await sock.groupMetadata(chatJid);
                const isAlehPresent = metadata.participants.some(p => p.id.includes(alehJid.split('@')[0]));
                if (isAlehPresent) {
                    return true; 
                }
            } catch (e) {}
        }

        const config = getGroupConfig(chatJid);

        if (global.emergencyOff && !isOwner(sender, sock)) return true;

        if (blacklist.has(sender) && !isOwner(sender, sock)) return true;

        // 🔇 Se il gruppo è disattivato (default all'avvio), il bot resta completamente in silenzio:
        // niente benvenuti, filtri, comandi personalizzati, giochi o messaggi di errore.
        // L'owner può solo riattivare esplicitamente questo gruppo (o gestirlo con gruppo on/off, getjid, listagruppi).
        if (isGroup && config.isInactive) {
            if (!isOwner(sender, sock)) {
                return true;
            }
            const rawText = (messageText || m.message?.conversation || m.message?.extendedTextMessage?.text || '').trim();
            const rawFirst = rawText.split(/ +/)[0].toLowerCase();
            const rawCmd = rawFirst.startsWith('!') ? rawFirst.slice(1) : rawFirst;
            if (!['gruppo', 'listagruppi', 'getjid', 'stato', 'info'].includes(rawCmd)) {
                return true;
            }
        }

        const getTargetJid = () => {
            let targetJid = m.message?.extendedTextMessage?.contextInfo?.participant || m.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
            if (!targetJid && messageText) {
                const parts = messageText.trim().split(/ +/);
                if (parts[1]) {
                    let cleanQuery = parts[1].startsWith('@') ? parts[1].slice(1) : parts[1];
                    targetJid = cleanQuery.includes('@') ? cleanQuery : cleanQuery + '@s.whatsapp.net';
                }
            }
            return targetJid;
        };

        const getAllMentionedJids = () => {
            let mentions = m.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (mentions.length === 0 && messageText) {
                const parts = messageText.trim().split(/ +/).slice(1);
                for (let p of parts) {
                    let clean = p.startsWith('@') ? p.slice(1) : p;
                    if (clean) mentions.push(clean.includes('@') ? clean : clean + '@s.whatsapp.net');
                }
            }
            return mentions;
        };

        if (isGroup && m.messageStubType === 27 && config.welcomeEnabled) {
            const newMemberJid = m.messageStubParameters?.[0];
            if (newMemberJid) {
                try {
                    const metadata = await sock.groupMetadata(chatJid);
                    const desc = metadata.desc ? metadata.desc.trim() : "";
                    const groupName = metadata.subject || "questo gruppo";

                    let welcomeText;
                    if (config.customWelcome && config.customWelcome.trim()) {
                        welcomeText = config.customWelcome
                            .replaceAll('{utente}', `@${newMemberJid.split('@')[0]}`)
                            .replaceAll('{gruppo}', groupName);
                    } else {
                        welcomeText = `Buongiorno @${newMemberJid.split('@')[0]} e benvenuto/a nel gruppo ${groupName}\n\n`;
                        if (desc) welcomeText += `Leggi con attenzione le regole: ${desc}`;
                    }

                    if (config.historyEnabled) {
                        const recent = (recentGroupMessages.get(chatJid) || []).slice(-10);
                        if (recent.length > 0) {
                            welcomeText += `\n\n📜 *Ultimi messaggi nel gruppo:*\n`;
                            recent.forEach(item => {
                                const name = item.sender.split('@')[0];
                                welcomeText += `• ${name}: ${item.text.slice(0, 120)}\n`;
                            });
                        }
                    }

                    await sendHumanMessage(sock, chatJid, welcomeText, { mentions: [newMemberJid] });
                } catch (err) {}
            }
            return true;
        }

        if (!messageText) {
            messageText = m.message?.conversation || 
                        m.message?.extendedTextMessage?.text || 
                        m.message?.imageMessage?.caption || 
                        (m.message?.audioMessage ? "[Messaggio Vocale]" : '');
        }

        // 📩 RISPOSTA AUTOMATICA SE SEI OFFLINE (ESCLUDENDO I GENITORI)
        if (!isGroup && isOwnerOffline && !m.key.fromMe && !isOwner(sender, sock)) {
            if (!isParent(sender)) {
                pendingContacts.add(sender);
                await sendHumanMessage(sock, chatJid, "Alessio al momento non può risponderti quindi se vuoi chiacchierare con Alessio dovrai aspettare che rientra nella tua chat pronto per risponderti");
                return true;
            }
        }

        if (isGroup && m.message?.imageMessage && !isOwner(sender, sock)) {
            const isUserRestricted = config.photoRestrictedUsers && config.photoRestrictedUsers.has(sender);
            if (config.photoFilter || isUserRestricted) {
                try {
                    await sock.sendMessage(chatJid, { delete: m.key });
                    await sendHumanMessage(sock, chatJid, `⚠️ @${sender.split('@')[0]}, non puoi inviare foto in questo gruppo! Il messaggio è stato rimosso per tutelare la privacy.`, { mentions: [sender] });
                    return true;
                } catch (err) {}
            }
        }

        if (isGroup && !m.key.fromMe) {
            const senderClean = sender.split('@')[0];
            if (mutedUsers.has(sender) || Array.from(mutedUsers).some(id => id.split('@')[0] === senderClean)) {
                if (!isOwner(sender, sock)) {
                    try { await sock.sendMessage(chatJid, { delete: m.key }); } catch (err) {}
                    return true;
                }
            }
        }

        if (isGroup && config.isLocked && !m.key.fromMe) {
            if (!isOwner(sender, sock)) {
                try {
                    await sock.sendMessage(chatJid, { delete: m.key });
                    return true;
                } catch (e) {}
            }
        }

        if (!messageText) return false;

        const cleanMessageText = messageText.trim();
        const firstWord = cleanMessageText.split(/ +/)[0].toLowerCase();
        const command = firstWord.startsWith('!') ? firstWord.slice(1) : firstWord;

        // Blocco esplicito dei comandi esclusivi della chat privata
        const PRIVATE_ONLY_COMMANDS = ['off', 'offline', 'assente', 'online', 'presente', 'setgeminiak', 'setapi'];
        if (PRIVATE_ONLY_COMMANDS.includes(command)) {
            if (!isMainOwner(sender, sock)) {
                await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* È impossibile usufruire dei comandi esclusivi della chat privata ai non-owner. Questi comandi sono riservati unicamente all'owner principale nella chat privata del bot.");
                return true;
            }
            if (isGroup) {
                await sendHumanMessage(sock, chatJid, "🔒 *Errore di sistema:* Questo comando è esclusivo della *chat privata*. Usalo direttamente nella chat privata del bot.");
                return true;
            }
        }

        // Blocco esplicito dei comandi esclusivi dei gruppi se usati in chat privata
        const GROUP_ONLY_COMMANDS = [
            'mute', 'unmute', 'warn', 'kick', 'rimuovi', 'masskick', 'svuotagruppo',
            'deletegroup', 'eliminagruppo', 'clearalltesto', 'clearsender', 'cleardue',
            'promuovi', 'demuovi', 'quickdemote', 'multidemote', 'onlyadmin', 'soloadmin',
            'checkadmin', 'editgroup', 'approva', 'addmember', 'history', 'invitelink',
            'setname', 'lockinfo', 'unlockinfo', 'link', 'linkallow', 'linkblock', 'linklist',
            'antiphoto', 'cooldown', 'welcome', 'protezione', 'setwelcome', 'lockgroup',
            'unlockgroup', 'tagall', 'tutti', 'top', 'stats', 'ripeti', 'flood', 'riassumi',
            'antibestemmia', 'eyeguard'
        ];
        if (!isGroup && GROUP_ONLY_COMMANDS.includes(command)) {
            await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* Non puoi usare questo comando in chat privata. I comandi dedicati ai gruppi funzionano esclusivamente all'interno di un gruppo.");
            return true;
        }

        if (isGroup && config.onlyAdminMode && ['impostaorario', 'setorario', 'onlyadmin', 'soloadmin', 'aggiungicomando', 'addcmd', 'nuovocomando', 'rimuovicomando', 'delcmd', 'eliminacomando', 'aggiornacodice', 'ricarica', 'reload', 'banphone', 'ban', 'sblocconumero', 'unblockphone', 'novita', 'news', 'mute', 'unmute', 'warn', 'kick', 'rimuovi', 'masskick', 'svuotagruppo', 'deletegroup', 'eliminagruppo', 'clearalltesto', 'clearsender', 'cleardue', 'promuovi', 'demuovi', 'quickdemote', 'multidemote', 'editgroup', 'approva', 'addmember', 'history', 'invitelink', 'setname', 'lockinfo', 'unlockinfo', 'link', 'linkallow', 'linkblock', 'linklist', 'antiphoto', 'cooldown', 'aggiungiowner', 'addowner', 'nuovocoowner', 'nominaowner', 'rimuoviowner', 'delowner', 'rimuovicoowner', 'togliowner', 'listaowner', 'listacoowner', 'off', 'offline', 'assente', 'online', 'presente', 'protezione', 'lockgroup', 'unlockgroup', 'inspect', 'backup', 'ripristina', 'restore', 'stato', 'info', 'broadcast', 'listagruppi', 'banlist', 'listamutati', 'setwelcome', 'logcomandi', 'svuotaai', 'riavvia', 'emergencyoff', 'emergencyon', 'blockuser', 'unblockuser', 'cleandb', 'gruppo'].includes(command) && !isOwner(sender, sock)) {
            try {
                const metadata = await sock.groupMetadata(chatJid);
                const senderNumber = sender.replace(/[^0-9]/g, '');

                const participant = metadata.participants.find(p => p.id.replace(/[^0-9]/g, '') === senderNumber);
                const isUserAdmin = participant && (participant.admin === 'admin' || participant.admin === 'superadmin');

                if (!isUserAdmin) {
                    await sendHumanMessage(sock, chatJid, `⚠️ In questo gruppo la gestione dei comandi del bot è riservata unicamente agli **amministratori**.`);
                    return true;
                }
            } catch (e) {}
        }

        const args = cleanMessageText.split(/ +/);
        const targetMention = getTargetJid();

        if (customCommands.has(command)) {
            const customResponse = customCommands.get(command);
            await sendHumanMessage(sock, chatJid, customResponse);
            return true;
        }

        if (isGroup && config.isInactive) {
            if (command === 'gruppo' && args[1]?.toLowerCase() === 'on' && isOwner(sender, sock)) {
                config.isInactive = false;
            } else if (!(isOwner(sender, sock) && ['gruppo', 'listagruppi', 'getjid', 'stato', 'info'].includes(command))) {
                return true;
            }
        }

        if (config.cooldownEnabled && isGroup && !isOwner(sender, sock)) {
            const now = Date.now();
            const lastTime = cooldowns.get(sender + chatJid) || 0;
            if (now - lastTime < config.cooldownTime) return true;
            cooldowns.set(sender + chatJid, now);
        }

        if (config.waitingForTagAll && config.waitingForTagAll.has(sender)) {
            config.waitingForTagAll.delete(sender);
            const announcementText = cleanMessageText;
            const metadata = await sock.groupMetadata(chatJid);
            const participants = metadata.participants.map(p => p.id);

            let text = `📢 Attenzione a tutti ragazzi\n\n${announcementText}\n\n`;
            for (let p of participants) text += `@${p.split('@')[0]} `;

            await sendHumanMessage(sock, chatJid, text, { mentions: participants });
            return true;
        }

        if (config.waitingForSetName && config.waitingForSetName.has(sender)) {
            config.waitingForSetName.delete(sender);
            const newTitle = cleanMessageText;
            if (newTitle && isGroup) {
                await sock.groupUpdateSubject(chatJid, newTitle);
                await sendHumanMessage(sock, chatJid, `🏷 Il nome del gruppo è stato aggiornato in modo perfetto`);
            }
            return true;
        }

        if (isGroup && config.linkFilter && !isOwner(sender, sock)) {
            const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;
            if (urlRegex.test(cleanMessageText) && !isUrlAllowed(cleanMessageText, config.linkWhitelist)) {
                await sock.sendMessage(chatJid, { delete: m.key }).catch(() => {});
                await sendHumanMessage(sock, chatJid, `⚠ Non puoi inviare link esterni in questo gruppo se prima non chiedi il permesso`);
                return true;
            }
        }

        // Gestione comando antibestemmia PRIMA del filtro automatico (per permettere aggiungi/rimuovi)
        const handledByProfanityCmd = await executeProfanityCommand(command, {
            sock,
            chatJid,
            sender,
            isGroup,
            args,
            isOwner,
            config,
            sendInstantMessage,
            saveBotState
        });
        if (handledByProfanityCmd) return true;

        // Gestione comando EyeGuard (eyeguard / eyeguard off)
        const handledByEyeGuardCmd = await executeEyeGuardCommand(command, {
            sock,
            chatJid,
            sender,
            isGroup,
            args,
            targetMention,
            isOwner,
            config,
            sendHumanMessage,
            saveBotState
        });
        if (handledByEyeGuardCmd) return true;

        // Controllo automatico EyeGuard sui messaggi (banned istantaneamente e in silenzio se l'utente sorvegliato insulta)
        if (isGroup && config.eyeGuardUsers && config.eyeGuardUsers.size > 0 && command !== 'eyeguard') {
            const bannedByEye = await handleEyeGuardMessage({
                sock,
                m,
                chatJid,
                sender,
                messageText: cleanMessageText,
                isGroup,
                isOwner,
                config
            });
            if (bannedByEye) return true;
        }

        // Controllo automatico bestemmie e parolacce nei gruppi attivi
        if (isGroup && config.profanityFilter && command !== 'antibestemmia') {
            const blockedProfanity = await handleProfanityMessage({
                sock,
                m,
                chatJid,
                sender,
                messageText: cleanMessageText,
                isGroup,
                isOwner,
                config,
                sendInstantMessage
            });
            if (blockedProfanity) return true;
        }

        if (targetMention && isProtected(targetMention, config) && ['mute', 'warn', 'kick', 'rimuovi', 'demuovi', 'quickdemote', 'multidemote', 'clearsender', 'cleardue'].includes(command)) {
            await sendHumanMessage(sock, chatJid, `🛡 Questo utente è protetto in questo gruppo`);
            return true;
        }

        // Log automatico dei comandi sensibili in privato all'owner principale
        const SENSITIVE_COMMANDS = ['kick', 'rimuovi', 'masskick', 'svuotagruppo', 'deletegroup', 'eliminagruppo', 'banphone', 'ban', 'demuovi', 'quickdemote', 'multidemote', 'lockgroup', 'unlockgroup', 'cleandb'];
        if (global.commandLogEnabled && SENSITIVE_COMMANDS.includes(command) && !isMainOwner(sender, sock)) {
            const where = isGroup ? (savedGroups.get(chatJid)?.subject || chatJid) : 'Chat privata';
            sock.sendMessage(OWNER_JID, {
                text: `🧾 *Log comando critico*\n• Comando: \`${command}\`\n• Da: @${sender.split('@')[0]}\n• Dove: ${where}`,
                mentions: [sender]
            }).catch(() => {});
        }

        const handledByTickets = await executeTicketCommand(command, {
            sock,
            chatJid,
            sender,
            isGroup,
            cleanMessageText,
            args,
            isOwner,
            ownerJid: OWNER_JID,
            groupName: isGroup ? (savedGroups.get(chatJid)?.subject || chatJid) : 'Chat privata',
            sendHumanMessage
        });
        if (handledByTickets) return true;

        const handledByEconomy = await executeEconomy(command, {
            sock,
            chatJid,
            sender,
            isGroup,
            args,
            targetMention,
            isOwner,
            config,
            sendHumanMessage,
            saveBotState
        });
        if (handledByEconomy) return true;

        switch (command) {
            case 'off':
            case 'offline':
            case 'assente': {
                if (!isGroup && isMainOwner(sender, sock)) {
                    isOwnerOffline = true;
                    global.offlineMode = true;
                    await sendHumanMessage(sock, chatJid, "🌙 **Modalità Assente Attivata!**\n\nI tuoi genitori potranno scriverti liberamente senza risposte automatiche, mentre gli altri utenti riceveranno l'avviso.");
                    return true;
                }
                break;
            }

            case 'online':
            case 'presente': {
                if (!isGroup && isMainOwner(sender, sock)) {
                    isOwnerOffline = false;
                    global.offlineMode = false;
                    await sendHumanMessage(sock, chatJid, "☀️ **Modalità Online Attivata!**\n\nInvio della notifica di rientro in corso agli utenti che ti hanno cercato...");

                    for (let contactJid of pendingContacts) {
                        try {
                            await sendHumanMessage(sock, contactJid, "Alessio adesso è ritornato disponibile per risponderti quindi se vuoi mandargli un messaggio scritto o vocale o chiamarlo facendogli una videochiamata con la faccia o senza puoi farlo liberatamente");
                        } catch (e) {}
                    }
                    pendingContacts.clear();
                    return true;
                }
                break;
            }

            case 'impostaorario':
            case 'setorario': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato esclusivamente al proprietario.");
                    return true;
                }

                const action = args[1]?.toLowerCase();
                const timeValue = args[2];

                if (!action || !timeValue || !timeValue.includes(':')) {
                    await sendHumanMessage(sock, chatJid, `⚠️ Uso corretto:\n• \`impostaorario spegnimento 22:00\`\n• \`impostaorario accensione 14:00\`\n\n📌 *Orari attuali:* Spegnimento: ${scheduleConfig.shutdownTime}, Riaccensione:${scheduleConfig.startupTime}`);
                    return true;
                }

                if (action === 'spegnimento' || action === 'spegni') {
                    scheduleConfig.shutdownTime = timeValue;
                    saveScheduleConfig();
                    await sendHumanMessage(sock, chatJid, `✅ Orario di spegnimento automatico aggiornato alle ore **${timeValue}**!`);
                } else if (action === 'accensione' || action === 'riaccensione') {
                    scheduleConfig.startupTime = timeValue;
                    saveScheduleConfig();
                    await sendHumanMessage(sock, chatJid, `✅ Orario di riaccensione automatica aggiornata alle ore **${timeValue}**!`);
                } else {
                    await sendHumanMessage(sock, chatJid, "⚠️ Specifica se vuoi cambiare 'spegnimento' o 'accensione'.");
                }
                return true;
            }

            case 'onlyadmin':
            case 'soloadmin': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando può essere utilizzato solo all'interno dei gruppi.");
                    return true;
                }

                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato esclusivamente al proprietario del bot.");
                    return true;
                }

                const action = args[1]?.toLowerCase();
                if (action === 'on') {
                    config.onlyAdminMode = true;
                    saveBotState();
                    
                    let respText = `🔒 **Modalità Solo Admin Attivata!**\n\nDa questo momento il bot risponderà esclusivamente ai comandi inviati dagli **amministratori del gruppo** (e al proprietario del bot).`;
                    if (targetMention) {
                        respText += `\n\n📌 *Configurato per l'utente/gruppo:* @${targetMention.split('@')[0]}`;
                        await sendHumanMessage(sock, chatJid, respText, { mentions: [targetMention] });
                    } else {
                        await sendHumanMessage(sock, chatJid, respText);
                    }
                } else if (action === 'off') {
                    config.onlyAdminMode = false;
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, `🔓 **Modalità Solo Admin Disattivata!**\nTutti i partecipanti del gruppo possono nuovamente utilizzare i comandi del bot.`);
                } else {
                    await sendHumanMessage(sock, chatJid, "⚠️ Utilizzo corretto:\n• `onlyadmin on` (o con `@utente`)\n• `onlyadmin off`");
                }
                return true;
            }

            case 'aggiungicomando':
            case 'addcmd':
            case 'nuovocomando': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }

                const content = cleanMessageText.replace(/^(?:aggiungicomando|addcmd|nuovocomando)/i, '').trim();
                const parts = content.split(/\s+/);
                
                let newCmd = parts[0] ? parts[0].toLowerCase().replace(/^!/, '') : "";
                let responseText = parts.slice(1).join(' ').trim();

                if (!newCmd || !responseText) {
                    const randomNum = Math.floor(Math.random() * 1000);
                    newCmd = `comando_${randomNum}`;
                    responseText = `🤖 Ecco un comando inventato automaticamente dal bot! Tutto funziona alla perfezione.`;
                }

                customCommands.set(newCmd, responseText);
                saveCustomCommands();

                await sendHumanMessage(sock, chatJid, `✅ **Comando aggiunto con successo!**\n\n• **Comando:** \`${newCmd}\`\n• **Risposta:** ${responseText}\n\nIl comando è stato integrato nel database locale e salvato permanentemente.`);
                return true;
            }

            case 'rimuovicomando':
            case 'delcmd':
            case 'eliminacomando': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }

                const targetCmd = args[1] ? args[1].toLowerCase().replace(/^!/, '') : "";
                if (!targetCmd) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Specifica il comando da rimuovere.\nEsempio: `rimuovicomando regole`");
                    return true;
                }

                if (customCommands.has(targetCmd)) {
                    customCommands.delete(targetCmd);
                    saveCustomCommands();
                    await sendHumanMessage(sock, chatJid, `✅ Il comando \`${targetCmd}\` è stato rimosso con successo dal database.`);
                } else {
                    await sendHumanMessage(sock, chatJid, `⚠️ Il comando \`${targetCmd}\` non esiste tra i comandi personalizzati.`);
                }
                return true;
            }

            case 'aggiornacodice':
            case 'ricarica':
            case 'reload': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                saveBotState();
                saveCustomCommands();
                saveScheduleConfig();
                await sendHumanMessage(sock, chatJid, "🔄 **Codice e stato aggiornati con successo!**\nTutte le protezioni, gli orari automatici e i comandi personalizzati sono stati salvati permanentemente.");
                return true;
            }

            case 'getjid': {
                if (args[1] && args[1].toLowerCase() === 'gruppo') {
                    try {
                        const groups = await sock.groupFetchAllParticipating();
                        const groupList = Object.values(groups);

                        if (groupList.length === 0) {
                            await sendHumanMessage(sock, chatJid, "❌ Il bot non è presente in alcun gruppo.");
                            return true;
                        }

                        const searchTerms = args.slice(2).join(' ').toLowerCase().trim();

                        if (searchTerms.length > 0) {
                            const matchedGroups = groupList.filter(g => 
                                g.subject.toLowerCase().includes(searchTerms)
                            );

                            if (matchedGroups.length === 0) {
                                await sendHumanMessage(sock, chatJid, `❌ Nessun gruppo trovato corrispondente a: *"${searchTerms}"*`);
                                return true;
                            }

                            let response = `🔍 *Risultati della ricerca per "${searchTerms}":*\n\n`;
                            matchedGroups.forEach((group, index) => {
                                response += `${index + 1}. *${group.subject}*\n   ID: \`${group.id}\`\n\n`;
                            });

                            await sendHumanMessage(sock, chatJid, response);
                            return true;
                        }

                        let response = "📋 *Lista di tutti i gruppi del bot:*\n\n";
                        groupList.forEach((group, index) => {
                            response += `${index + 1}. *${group.subject}*\n   ID: \`${group.id}\`\n\n`;
                        });

                        await sendHumanMessage(sock, chatJid, response);
                    } catch (error) {
                        await sendHumanMessage(sock, chatJid, "❌ Errore durante il recupero della lista dei gruppi.");
                    }
                    return true;
                }

                if ((args[1] && ['utente', 'numero'].includes(args[1].toLowerCase())) || targetMention) {
                    try {
                        if (targetMention) {
                            await sendHumanMessage(sock, chatJid, `👤 *JID dell'utente taggato:* \`${targetMention}\``, { mentions: [targetMention] });
                            return true;
                        }

                        const searchType = args[1].toLowerCase();
                        const userQuery = args.slice(2).join(' ').replace(/[^0-9a-zA-Z]/g, '').trim();
                        
                        if (!userQuery) {
                            await sendHumanMessage(sock, chatJid, "⚠️ Inserisci il nome o il numero da cercare.\nEsempio: `getjid utente Mario` oppure `getjid numero 393331234567`");
                            return true;
                        }

                        const groups = await sock.groupFetchAllParticipating();
                        let foundUsers = [];

                        for (let gId in groups) {
                            try {
                                const metadata = await sock.groupMetadata(gId);
                                for (let p of metadata.participants) {
                                    let phoneClean = p.id.replace(/[^0-9]/g, '');
                                    if (searchType === 'numero') {
                                        if (phoneClean.includes(userQuery)) {
                                            if (!foundUsers.some(u => u.id === p.id)) {
                                                foundUsers.push({ id: p.id, groupName: metadata.subject });
                                            }
                                        }
                                    } else {
                                        if (p.id.toLowerCase().includes(userQuery.toLowerCase())) {
                                            if (!foundUsers.some(u => u.id === p.id)) {
                                                foundUsers.push({ id: p.id, groupName: metadata.subject });
                                            }
                                        }
                                    }
                                }
                            } catch (e) {}
                        }

                        if (foundUsers.length === 0) {
                            await sendHumanMessage(sock, chatJid, `❌ Nessun utente trovato per: *"${userQuery}"* nei gruppi del bot.`);
                            return true;
                        }

                        let resText = `🔍 *Risultati ricerca per "${userQuery}":*\n\n`;
                        foundUsers.slice(0, 10).forEach((u, i) => {
                            resText += `${i + 1}. JID: \`${u.id}\`\n   Gruppo: ${u.groupName}\n\n`;
                        });

                        await sendHumanMessage(sock, chatJid, resText);
                    } catch (err) {
                        await sendHumanMessage(sock, chatJid, "❌ Errore durante la ricerca.");
                    }
                    return true;
                }

                if (isGroup) {
                    await sendHumanMessage(sock, chatJid, `📌 *ID di questo gruppo:* \`${chatJid}\``);
                } else {
                    await sendHumanMessage(sock, chatJid, `👤 *Il tuo ID (JID):* \`${chatJid}\`\n\n💡 *Esempi di utilizzo:*\n• getjid gruppo\n• getjid numero <num>\n• getjid utente <nome>\n• getjid @utente`);
                }
                return true;
            }

            case 'commands':
            case 'menu': {
                let menuText = `📋 *LISTA COMPLETA DEI COMANDI DEL BOT*\n\n` +

`👥 *COMANDI PER I GRUPPI*\n\n` +
`- mute @utente — Muto perpetuo e cancellazione automatica messaggi\n\n` +
`- unmute @utente — Revoca il muto perpetuo\n\n` +
`- warn @utente — Ammonizioni (espulsione al 3° livello)\n\n` +
`- kick @utente (o rimuovi) — Espelle immediatamente l'utente\n\n` +
`- masskick (o svuotagruppo) — Rimuove tutti i non-admin (salta i protetti)\n\n` +
`- deletegroup (o eliminagruppo) — Svuota ed esce dal gruppo\n\n` +
`- clearalltesto [parola] — Elimina i messaggi salvati con quella parola\n\n` +
`- clearsender @utente (o cleardue) — Cancella i messaggi recenti di un utente\n\n` +
`- promuovi @utente — Promuove l'utente ad admin\n\n` +
`- demuovi @utente (o quickdemote) — Revoca i poteri admin\n\n` +
`- multidemote @u1 @u2... — Revoca admin a più utenti insieme\n\n` +
`- onlyadmin on/off (o soloadmin) — Riserva i comandi agli admin del gruppo\n\n` +
`- checkadmin — Verifica se il bot e tu siete admin nel gruppo\n\n` +
`- gruppo on/off [ID_gruppo] — Attiva/disattiva il bot nel gruppo (anche da remoto)\n\n` +
`- editgroup on/off — Gestisce la modifica delle info gruppo\n\n` +
`- approva on/off — Approvazione manuale dei nuovi membri\n\n` +
`- addmember on/off — Limita l'aggiunta di membri ai soli admin\n\n` +
`- history on/off — Invia gli ultimi messaggi del gruppo ai nuovi entrati\n\n` +
`- invitelink [reset] — Mostra o rigenera il link d'invito del gruppo\n\n` +
`- setname [nome] — Cambia il nome del gruppo\n\n` +
`- lockinfo — Blocca i dettagli del gruppo ai soli admin\n\n` +
`- unlockinfo — Sblocca i dettagli del gruppo per tutti\n\n` +
`- link on/off — Cancellazione automatica dei link esterni\n\n` +
`- linkallow <dominio> — Consente un dominio (es. youtube.com)\n\n` +
`- linkblock <dominio> — Rimuove un dominio dalla whitelist\n\n` +
`- linklist — Mostra i domini consentiti\n\n` +
`- antiphoto on/off [@utente] — Blocco automatico foto (globale o utente)\n\n` +
`- antibestemmia [on/off | modo | aggiungi | rimuovi | lista] — Rileva e gestisce bestemmie e parolacce nel gruppo\n\n` +
`${EYE_GUARD_MENU}\n\n` +
`- supporto [messaggio] — Apre un ticket di assistenza con il team (risposta in chat privata)\n\n` +
`- cooldown on/off — Limite antispam tra comandi\n\n` +
`- welcome on/off — Gestisce il messaggio di benvenuto\n\n` +
`- protezione on/off @utente — Protegge o sblocca un utente da sanzioni\n\n` +
`- tagall [messaggio] (o tutti) — Menziona tutti i membri del gruppo\n\n` +
`- top (o stats) — Classifica dei membri più attivi del gruppo\n\n` +
`- ripeti [messaggio] [numero] (o flood) — Ripete un messaggio (max 20)\n\n` +
`- novita [testo] (o news) — Invia un annuncio nel gruppo\n\n` +
`- poll [domanda] [opz1] [opz2] — Crea un sondaggio interattivo\n\n` +

`💬 *COMANDI PER LA CHAT PRIVATA*\n\n` +
`- off (o offline / assente) — Attiva la modalità assente (esclude i genitori)\n\n` +
`- online (o presente) — Torna disponibile e avvisa chi ti ha cercato\n\n` +
`- setgeminiak [chiave] (o setapi) — Imposta la chiave API in privato (solo owner)\n\n` +
`- getjid — Mostra il tuo JID personale (o l'ID del gruppo se sei in gruppo)\n\n` +
`- supporto [messaggio] (o chiedialessio) — Apre un ticket di assistenza con il team in chat privata\n\n` +
`- ricorda [tempo] [testo] — Promemoria automatico (es. ricorda 10m pausa)\n\n` +
`- clearmetutto (o botclean) — Cancella tutti i messaggi inviati dal bot nella chat\n\n` +
`- sticker (o s) — Trasforma una foto in adesivo WhatsApp\n\n` +
`- scegli op1 | op2 | op3 — Sceglie a caso tra più opzioni\n\n` +
`- dado [facce] — Lancia un dado (default 6)\n\n` +
`- moneta — Lancia testa o croce\n\n` +

`🤖 *INTELLIGENZA ARTIFICIALE (GEMINI)*\n\n` +
`- setgeminiak [chiave] (o setapi) — Imposta la chiave API in chat privata (owner)\n\n` +
`- parla [domanda] (o ia) — Chatta con memoria conversazione (rispondi a una foto per analizzarla)\n\n` +
`- resetia — Azzera la memoria della conversazione AI in questa chat\n\n` +
`- cerca [query] (o web) — Ricerca sul web con fonti citate\n\n` +
`- riassumi [numero] — Riassume gli ultimi messaggi del gruppo (default 50)\n\n` +
`- trascrivi — Rispondi a un vocale/audio per trascriverlo in testo\n\n` +

`${ECONOMY_MENU_SECTION}\n\n` +

`🛠️ *GESTIONE GLOBALE, RICERCA JID E COMANDI EXTRA*\n\n` +
`- commands (o menu) — Mostra questa lista comandi\n\n` +
`- banphone <numero> (o ban) — Inserisce un numero nella blacklist permanente\n\n` +
`- sblocconumero <numero> (o unblockphone) — Rimuove un numero dalla blacklist\n\n` +
`- blockuser @utente — Inserisce l'utente nella blacklist globale\n\n` +
`- unblockuser @utente — Rimuove l'utente dalla blacklist globale\n\n` +
`- impostaorario spegnimento [HH:MM] — Cambia l'orario di pausa automatica\n\n` +
`- impostaorario accensione [HH:MM] — Cambia l'orario di riaccensione\n\n` +
`- getjid gruppo [nome] — Cerca JID dei gruppi\n\n` +
`- getjid numero <num> — Cerca JID per numero di telefono\n\n` +
`- getjid utente <nome> — Cerca JID per nome/utente\n\n` +
`- getjid @utente — Mostra il JID dell'utente taggato\n\n` +
`- aggiungicomando [cmd] [testo] (o addcmd) — Aggiunge un comando personalizzato\n\n` +
`- rimuovicomando [cmd] (o delcmd) — Rimuove un comando personalizzato\n\n` +
`- aggiornacodice (o reload) — Salva lo stato del bot\n\n` +
`- cleandb — Azzera il database degli avvertimenti`;

                if (isOwner(sender, sock)) {
                    menuText += `\n\n👑 *COMANDI ESCLUSIVI OWNER*\n\n` +
                    `- stato (o info) — Riepilogo uptime, RAM, gruppi e stato bot\n\n` +
                    `- ticket (o listaticket) — Elenca i ticket di assistenza aperti\n\n` +
                    `- risponditicket <ID> <testo> — Risponde in privato all'utente del ticket\n\n` +
                    `- chiuditicket <ID> [nota] — Chiude il ticket e avvisa l'utente in privato\n\n` +
                    `- broadcast [testo] — Invia un annuncio in tutti i gruppi attivi\n\n` +
                    `- listagruppi — Elenco gruppi con stato (attivo/in pausa/bloccato)\n\n` +
                    `- banlist — Numeri e utenti in blacklist\n\n` +
                    `- listamutati — Elenco degli utenti mutati\n\n` +
                    `- setwelcome [testo] — Personalizza il benvenuto ({utente}, {gruppo})\n\n` +
                    `- setwelcome reset — Ripristina il benvenuto standard\n\n` +
                    `- logcomandi on/off — Avvisa in privato sui comandi critici\n\n` +
                    `- svuotaai — Azzera la memoria AI in tutte le chat\n\n` +
                    `- riavvia — Riconnette la sessione WhatsApp del bot\n\n` +
                    `- inspect @utente — Mostra la scheda completa dell'utente\n\n` +
                    `- lockgroup — Chiude il gruppo (elimina messaggi dei non-owner)\n\n` +
                    `- unlockgroup — Riapre il gruppo\n\n` +
                    `- nominaowner @utente o <numero> (o aggiungiowner / addowner / nuovocoowner) — Nomina un co-owner\n\n` +
                    `- togliowner @utente o <numero> (o rimuoviowner / delowner / rimuovicoowner) — Rimuove un co-owner\n\n` +
                    `- listaowner (o listacoowner) — Elenca owner principale e co-owner\n\n` +
                    `- backup — Crea una copia di sicurezza JSON dello stato\n\n` +
                    `- ripristina (o restore) — Ricarica lo stato dall'ultimo backup\n\n` +
                    `- emergencyoff — Attiva il blocco d'emergenza globale\n\n` +
                    `- emergencyon — Disattiva il blocco d'emergenza globale`;
                }

                if (customCommands.size > 0) {
                    menuText += `\n\n✨ *COMANDI PERSONALIZZATI AGGIUNTI*\n\n`;
                    for (let cmd of customCommands.keys()) {
                        menuText += `• \`${cmd}\`\n\n`;
                    }
                }

                await sendHumanMessage(sock, chatJid, menuText.trim());
                return true;
            }

            case 'setgeminiak':
            case 'setapi': {
                if (isGroup) {
                    await sendHumanMessage(sock, chatJid, "🔒 Per motivi di sicurezza, puoi impostare la chiave API inviandomi questo comando **unicamente in chat privata**.");
                    return true;
                }

                if (!isMainOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* È impossibile usufruire dei comandi esclusivi della chat privata ai non-owner.");
                    return true;
                }

                const newKey = cleanMessageText.replace(/^!?(?:setgeminiak|setapi)\b/i, '').trim();

                if (!newKey || /\s/.test(newKey)) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Inserisci una chiave API valida senza spazi dopo il comando.\nEsempio: `setgeminiak la_tua_chiave_qui`");
                    return true;
                }

                try {
                    const configData = { apiKey: newKey };
                    fs.writeFileSync('./config_ai.json', JSON.stringify(configData, null, 2));
                    global.geminiApiKey = newKey;
                    
                    await sendHumanMessage(sock, chatJid, "✅ *Chiave API di Google Gemini salvata con successo!*\nTutte le funzionalità dell'intelligenza artificiale sono ora pronte all'uso.");
                } catch (err) {
                    await sendHumanMessage(sock, chatJid, "❌ Si è verificato un errore durante il salvataggio della chiave.");
                }
                return true;
            }

            case 'banphone':
            case 'ban': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Questo comando è riservato esclusivamente al proprietario.");
                    return true;
                }

                const targetPhone = args[1]?.replace(/[^0-9]/g, '');
                if (!targetPhone) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Inserisci un numero valido.\nEsempio: banphone 393331234567");
                    return true;
                }

                let phoneBlacklist = loadPhoneBlacklist();
                if (!phoneBlacklist.includes(targetPhone)) {
                    phoneBlacklist.push(targetPhone);
                    savePhoneBlacklist(phoneBlacklist);
                }

                if (isGroup) {
                    try {
                        const metadata = await sock.groupMetadata(chatJid);
                        const participantToKick = metadata.participants.find(p => p.id.includes(targetPhone));
                        if (participantToKick) {
                            await sock.groupParticipantsUpdate(chatJid, [participantToKick.id], "remove");
                        }
                    } catch (e) {}
                }

                await sendHumanMessage(sock, chatJid, `✅ Il numero +${targetPhone} è stato inserito nella blacklist permanente.`);
                return true;
            }

            case 'sblocconumero':
            case 'unblockphone': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Questo comando è riservato esclusivamente al proprietario.");
                    return true;
                }

                const targetPhone = args[1]?.replace(/[^0-9]/g, '');
                if (!targetPhone) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Inserisci il numero da sbloccare.\nEsempio: sblocconumero 393331234567");
                    return true;
                }

                let phoneBlacklist = loadPhoneBlacklist();
                const index = phoneBlacklist.indexOf(targetPhone);

                if (index !== -1) {
                    phoneBlacklist.splice(index, 1);
                    savePhoneBlacklist(phoneBlacklist);
                    await sendHumanMessage(sock, chatJid, `✅ Il numero +${targetPhone} è stato rimosso dalla blacklist permanente.`);
                } else {
                    await sendHumanMessage(sock, chatJid, `⚠️ Il numero +${targetPhone} non è presente nella blacklist.`);
                }
                return true;
            }

            case 'novita':
            case 'news': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Questo comando è riservato esclusivamente al proprietario del bot.");
                    return true;
                }

                const announcementText = cleanMessageText.replace(/^(?:novita|news)/i, '').trim();

                if (!announcementText) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Scrivi il testo dell'annuncio dopo il comando.\nEsempio: `novita Ho aggiunto il comando X` oppure `novita Ho rimosso la funzione Y`");
                    return true;
                }

                try {
                    await sendHumanMessage(sock, chatJid, announcementText);
                } catch (error) {
                    await sendHumanMessage(sock, chatJid, "❌ Si è verificato un errore durante l'invio dell'annuncio.");
                }
                return true;
            }

            case 'resetia': {
                aiConversationHistory.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "🧹 Memoria della conversazione AI azzerata per questa chat.");
                return true;
            }

            case 'parla':
            case 'ia': {
                const ai = getAiClient();
                if (!ai) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Nessuna chiave API configurata! Imposta GEMINI_API_KEY nelle impostazioni dell'ambiente.");
                    return true;
                }

                if (!isOwner(sender, sock)) {
                    const now = Date.now();
                    const lastAiTime = aiCooldowns.get(sender) || 0;
                    const cooldownTimeMs = 15000;
                    
                    if (now - lastAiTime < cooldownTimeMs) {
                        const secondsLeft = Math.ceil((cooldownTimeMs - (now - lastAiTime)) / 1000);
                        await sendHumanMessage(sock, chatJid, `⏳ Attendi altri ${secondsLeft} secondi prima di usare nuovamente il comando IA.`, { mentions: [sender] });
                        return true;
                    }
                    aiCooldowns.set(sender, now);
                }

                try {
                    const userQuery = cleanMessageText.replace(/^!?(?:parla|ia)\b/i, '').trim();
                    const imageTarget = extractMediaTarget(m, 'image');

                    if (!userQuery && !imageTarget) {
                        await sendHumanMessage(sock, chatJid, "⚠️ Scrivi una domanda o rispondi a una foto.\nEsempio: `parla cos'è la fotosintesi?` oppure rispondi a una foto con `ia descrivi questa immagine`.");
                        return true;
                    }

                    const systemInstruction = "Sei un assistente utile e diretto in italiano per un bot WhatsApp. Rispondi in modo chiaro, conciso e leggibile su telefono.";
                    let interaction;

                    if (imageTarget) {
                        const imgBuffer = await downloadMediaMessage(imageTarget.messageObj, 'buffer', {});
                        if (!imgBuffer || imgBuffer.length === 0) {
                            await sendHumanMessage(sock, chatJid, "⚠️ Impossibile scaricare l'immagine. Riprova.");
                            return true;
                        }
                        const mimeType = String(imageTarget.mediaMsg.mimetype || 'image/jpeg').split(';')[0].trim();
                        interaction = await ai.interactions.create({
                            model: 'gemini-helium',
                            system_instruction: systemInstruction,
                            input: [
                                {
                                    type: 'image',
                                    mime_type: mimeType,
                                    data: imgBuffer.toString('base64')
                                },
                                {
                                    type: 'text',
                                    text: userQuery || "Descrivi e spiega cosa vedi in questa immagine."
                                }
                            ],
                            store: false
                        });
                    } else {
                        const history = aiConversationHistory.get(chatJid) || [];
                        if (history.length === 0) {
                            interaction = await ai.interactions.create({
                                model: 'gemini-helium',
                                system_instruction: systemInstruction,
                                input: userQuery,
                                store: false
                            });
                        } else {
                            try {
                                const inputSteps = [];
                                for (const turn of history.slice(-4)) {
                                    inputSteps.push({ type: 'user_input', content: [{ type: 'text', text: turn.user }] });
                                    inputSteps.push(...(turn.steps || []));
                                }
                                inputSteps.push({ type: 'user_input', content: [{ type: 'text', text: userQuery }] });

                                interaction = await ai.interactions.create({
                                    model: 'gemini-helium',
                                    system_instruction: systemInstruction,
                                    input: inputSteps,
                                    store: false
                                });
                            } catch (historyErr) {
                                // Se la cronologia salvata non è più valida, riprova come singolo turno pulito
                                if ((historyErr?.status || historyErr?.code) === 400) {
                                    aiConversationHistory.delete(chatJid);
                                    interaction = await ai.interactions.create({
                                        model: 'gemini-helium',
                                        system_instruction: systemInstruction,
                                        input: userQuery,
                                        store: false
                                    });
                                } else {
                                    throw historyErr;
                                }
                            }
                        }

                        const replyText = interaction.output_text || '';
                        if (replyText && Array.isArray(interaction.steps) && interaction.steps.length > 0) {
                            const updatedHistory = aiConversationHistory.get(chatJid) || [];
                            updatedHistory.push({ user: userQuery, steps: interaction.steps });
                            if (updatedHistory.length > 6) updatedHistory.shift();
                            aiConversationHistory.set(chatJid, updatedHistory);
                        }
                    }

                    const aiResponse = interaction.output_text || "Mi dispiace, non sono riuscito a elaborare una risposta valida.";
                    await sendHumanMessage(sock, chatJid, `🤖 *Gemini IA*:\n\n${aiResponse}`);
                } catch (error) {
                    console.error("Errore parla/ia:", error);
                    await sendHumanMessage(sock, chatJid, formatGeminiError(error));
                }
                return true;
            }

            case 'cerca':
            case 'web': {
                const searchQuery = cleanMessageText.replace(/^!?(?:cerca|web)\b/i, '').trim();

                if (!searchQuery) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Inserisci cosa desideri cercare.\nEsempio: `cerca quando è nato lyon wgf`");
                    return true;
                }

                const ai = getAiClient();
                if (!ai) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Nessuna chiave API configurata!");
                    return true;
                }

                try {
                    const interaction = await ai.interactions.create({
                        model: 'gemini-helium',
                        input: `Effettua una ricerca aggiornata e rispondi in modo preciso ed esauriente in italiano alla seguente richiesta: ${searchQuery}`,
                        tools: [{ type: 'google_search' }],
                        store: false
                    });

                    let webAnswer = interaction.output_text || "Mi dispiace, non sono riuscito a elaborare una risposta valida.";

                    const sources = [];
                    const seenUrls = new Set();
                    for (const step of interaction.steps ?? []) {
                        if (step.type === 'model_output') {
                            for (const block of step.content ?? []) {
                                if (block.type === 'text') {
                                    for (const ann of block.annotations ?? []) {
                                        if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                                            seenUrls.add(ann.url);
                                            sources.push({ url: ann.url, title: ann.title });
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (sources.length > 0) {
                        webAnswer += `\n\n🔗 *Fonti:*\n` + sources.slice(0, 4).map(s => `• ${s.title ? `${s.title}: ` : ''}${s.url}`).join('\n');
                    }

                    await sendHumanMessage(sock, chatJid, `🌐 *Risposta Gemini Web*:\n\n${webAnswer}`);
                } catch (error) {
                    console.error("Errore cerca/web:", error);
                    await sendHumanMessage(sock, chatJid, formatGeminiError(error));
                }
                return true;
            }

            case 'riassumi': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando può essere usato solo nei gruppi.");
                    return true;
                }

                const ai = getAiClient();
                if (!ai) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Nessuna chiave API configurata!");
                    return true;
                }

                const requestedCount = parseInt(args[1], 10);
                const limit = (!isNaN(requestedCount) && requestedCount > 0) ? Math.min(requestedCount, 150) : 50;
                const recent = (recentGroupMessages.get(chatJid) || []).slice(-limit);

                if (recent.length < 3) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Non ci sono abbastanza messaggi recenti memorizzati per fare un riassunto.");
                    return true;
                }

                try {
                    const transcript = recent.map(r => `${r.sender.split('@')[0]}: ${r.text}`).join('\n');
                    const interaction = await ai.interactions.create({
                        model: 'gemini-helium',
                        system_instruction: "Riassumi in italiano in modo breve e chiaro (punti elenco) la conversazione di un gruppo WhatsApp.",
                        input: `Ecco gli ultimi ${recent.length} messaggi:\n\n${transcript}`,
                        store: false
                    });
                    const summary = interaction.output_text || "Non sono riuscito a generare il riassunto.";
                    await sendHumanMessage(sock, chatJid, `📝 *Riassunto ultimi ${recent.length} messaggi:*\n\n${summary}`);
                } catch (error) {
                    console.error("Errore riassumi:", error);
                    await sendHumanMessage(sock, chatJid, formatGeminiError(error));
                }
                return true;
            }

            case 'trascrivi': {
                const audioTarget = extractMediaTarget(m, 'audio');
                if (!audioTarget) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Rispondi a un messaggio vocale o audio con `trascrivi`.");
                    return true;
                }

                const audioAi = getAudioAiClient();
                if (!audioAi) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Nessuna chiave API configurata!");
                    return true;
                }

                try {
                    const audioBuffer = await downloadMediaMessage(audioTarget.messageObj, 'buffer', {});
                    if (!audioBuffer || audioBuffer.length === 0) {
                        await sendHumanMessage(sock, chatJid, "⚠️ Impossibile scaricare l'audio. Riprova.");
                        return true;
                    }
                    const rawMime = audioTarget.mediaMsg.mimetype || 'audio/ogg';
                    const cleanMime = rawMime.split(';')[0].trim();

                    const interaction = await audioAi.interactions.create({
                        model: 'gemini-3.5-transcribe',
                        input: [
                            {
                                type: 'audio',
                                data: audioBuffer.toString('base64'),
                                mime_type: cleanMime
                            },
                            {
                                type: 'text',
                                text: 'Trascrivi fedelmente questo audio in italiano.'
                            }
                        ],
                        store: false
                    });

                    const text = interaction.output_text || "Nessun testo rilevato nell'audio.";
                    await sendHumanMessage(sock, chatJid, `🎙️ *Trascrizione:*\n\n${text}`);
                } catch (error) {
                    console.error("Errore trascrivi:", error);
                    await sendHumanMessage(sock, chatJid, formatGeminiError(error));
                }
                return true;
            }

            case 'ripeti':
            case 'flood': {
                if (!isGroup) return true;
                
                const inputArgs = cleanMessageText.replace(/^(?:ripeti|flood)/i, '').trim().split(/\s+/);
                
                if (inputArgs.length < 2) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso corretto: ripeti [messaggio] [numero]");
                    return true;
                }

                const count = parseInt(inputArgs[inputArgs.length - 1], 10);
                if (isNaN(count) || count <= 0 || count > 20) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Inserisci un numero valido alla fine (massimo 20 volte).");
                    return true;
                }

                const textToRepeat = inputArgs.slice(0, inputArgs.length - 1).join(' ');

                for (let i = 1; i <= count; i++) {
                    await sendHumanMessage(sock, chatJid, `${textToRepeat} (!loop_${i} - ${i}/${count})`);
                }
                return true;
            }

            case 'clearsender':
            case 'cleardue': {
                if (!isGroup || !targetMention) {
                    await sendHumanMessage(sock, chatJid, "⚠ Tagga l'utente di cui vuoi cancellare i messaggi (es. clearsender @utente).");
                    return true;
                }

                const chatMap = groupMessages.get(chatJid);
                if (!chatMap || !chatMap.has(targetMention) || chatMap.get(targetMention).length === 0) {
                    await sendHumanMessage(sock, chatJid, "⚠ Nessun messaggio recente trovato per questo utente.", { mentions: [targetMention] });
                    return true;
                }

                const userMsgs = chatMap.get(targetMention);
                for (let msgObj of userMsgs) {
                    try {
                        await sock.sendMessage(chatJid, { delete: { remoteJid: chatJid, fromMe: false, id: msgObj.id, participant: targetMention } });
                    } catch (err) {}
                }

                chatMap.set(targetMention, []);
                await sendHumanMessage(sock, chatJid, `✅ Messaggi dell'utente eliminati con successo.`, { mentions: [targetMention] });
                return true;
            }

            case 'clearmetutto':
            case 'botclean': {
                const botList = botSentMessages.get(chatJid);
                if (!botList || botList.length === 0) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Non ci sono messaggi inviati da me in questa chat.");
                    return true;
                }

                for (let msgObj of botList) {
                    try {
                        await sock.sendMessage(chatJid, { delete: { remoteJid: chatJid, fromMe: true, id: msgObj.id } });
                    } catch (e) {}
                }

                botSentMessages.set(chatJid, []);
                await sendHumanMessage(sock, chatJid, `✅ Ho eliminato tutti i miei messaggi.`);
                return true;
            }

            case 'mute': {
                if (!targetMention) return true;
                mutedUsers.add(targetMention);
                await sendInstantMessage(sock, chatJid, `🔇 L'utente è stato mutato.`, { mentions: [targetMention] });
                return true;
            }

            case 'unmute': {
                if (!targetMention) return true;
                const targetClean = targetMention.split('@')[0];
                for (let u of mutedUsers) {
                    if (u === targetMention || u.split('@')[0] === targetClean) mutedUsers.delete(u);
                }
                await sendInstantMessage(sock, chatJid, `🔊 L'utente può tornare a scrivere.`, { mentions: [targetMention] });
                return true;
            }

            case 'warn': {
                if (!targetMention) return true;
                if (isProtected(targetMention, config)) {
                    await sendInstantMessage(sock, chatJid, `Non puoi ammonire un utente protetto! 🛡️`, { mentions: [targetMention] });
                    return true;
                }

                const currentWarns = (warnings.get(targetMention + chatJid) || 0) + 1;
                warnings.set(targetMention + chatJid, currentWarns);

                if (currentWarns < 3) {
                    await sendInstantMessage(sock, chatJid, `⚠ Avvertimento ${currentWarns}/3 registrato.`, { mentions: [targetMention] });
                } else {
                    warnings.delete(targetMention + chatJid);
                    await sock.groupParticipantsUpdate(chatJid, [targetMention], "remove");
                    await sendInstantMessage(sock, chatJid, `🚨 3 avvertimenti superati: utente espulso.`, { mentions: [targetMention] });
                }
                return true;
            }

            case 'rimuovi':
            case 'kick': {
                if (!isGroup || !targetMention) return true;
                await sock.groupParticipantsUpdate(chatJid, [targetMention], "remove");
                await sendInstantMessage(sock, chatJid, `Utente rimosso con successo.`, { mentions: [targetMention] });
                return true;
            }

            case 'masskick':
            case 'svuotagruppo': {
                if (!isGroup) return true;
                const metadata = await sock.groupMetadata(chatJid);
                const participants = metadata.participants.filter(p => !p.admin && !isProtected(p.id, config)).map(p => p.id);
                if (participants.length > 0) {
                    await sock.groupParticipantsUpdate(chatJid, participants, "remove");
                    await sendInstantMessage(sock, chatJid, "🧹 Membri non admin rimossi.");
                }
                return true;
            }

            case 'deletegroup':
            case 'eliminagruppo': {
                if (!isGroup) return true;
                const metadata = await sock.groupMetadata(chatJid);
                const participants = metadata.participants.filter(p => !isProtected(p.id, config)).map(p => p.id);
                if (participants.length > 0) {
                    await sock.groupParticipantsUpdate(chatJid, participants, "remove").catch(() => {});
                }
                await sock.groupLeave(chatJid);
                return true;
            }

            case 'promuovi': {
                if (!isGroup || !targetMention) return true;
                await sock.groupParticipantsUpdate(chatJid, [targetMention], "promote");
                await sendHumanMessage(sock, chatJid, `Utente promosso ad admin.`, { mentions: [targetMention] });
                return true;
            }

            case 'demuovi':
            case 'quickdemote': {
                if (!isGroup || !targetMention) return true;
                await sock.groupParticipantsUpdate(chatJid, [targetMention], "demote");
                await sendInstantMessage(sock, chatJid, `Poteri revocati.`, { mentions: [targetMention] });
                return true;
            }

            case 'multidemote': {
                if (!isGroup) return true;
                const targets = getAllMentionedJids();
                if (targets.length > 0) {
                    await sock.groupParticipantsUpdate(chatJid, targets, "demote");
                    await sendInstantMessage(sock, chatJid, `Admin multipli rimossi.`);
                }
                return true;
            }

            case 'editgroup': {
                if (!isGroup) return true;
                const mode = args[1];
                if (mode === 'on') {
                    await sock.groupSettingUpdate(chatJid, 'locked');
                    await sendHumanMessage(sock, chatJid, "🔒 Info modificabili solo dagli admin.");
                } else if (mode === 'off') {
                    await sock.groupSettingUpdate(chatJid, 'unlocked');
                    await sendHumanMessage(sock, chatJid, "🔓 Info modificabili da tutti.");
                }
                return true;
            }


            case 'tagall':
            case 'tutti': {
                if (isGroup) {
                    const inlineText = cleanMessageText.replace(/^(?:tagall|tutti)/i, '').trim();
                    const metadata = await sock.groupMetadata(chatJid);
                    const participants = metadata.participants.map(p => p.id);

                    if (!inlineText) {
                        config.waitingForTagAll.add(sender);
                        await sendHumanMessage(sock, chatJid, "📢 Scrivi il testo dell'avviso da inviare a tutti:");
                    } else {
                        let text = `📢 Attenzione a tutti ragazzi\n\n${inlineText}\n\n`;
                        for (let p of participants) text += `@${p.split('@')[0]} `;
                        await sendHumanMessage(sock, chatJid, text, { mentions: participants });
                    }
                }
                return true;
            }

            case 'poll': {
                const pollData = cleanMessageText.replace(/^poll/i, '').trim().split(/\s+/);
                if (pollData[0] && pollData.slice(1).length > 1) {
                    await sock.sendMessage(chatJid, { poll: { name: pollData[0], values: pollData.slice(1) } });
                }
                return true;
            }

            case 'welcome': {
                if (isGroup) {
                    config.welcomeEnabled = args[1]?.toLowerCase() === 'on';
                    await sendHumanMessage(sock, chatJid, `👋 Benvenuto ${config.welcomeEnabled ? 'attivato' : 'disattivato'}.`);
                }
                return true;
            }

            case 'setname': {
                if (isGroup) {
                    const newName = cleanMessageText.replace(/^setname/i, '').trim();
                    if (!newName) {
                        config.waitingForSetName.add(sender);
                        await sendHumanMessage(sock, chatJid, "🏷 Scrivi il nuovo nome per questo gruppo:");
                    } else {
                        await sock.groupUpdateSubject(chatJid, newName);
                        await sendHumanMessage(sock, chatJid, `🏷 Nome del gruppo aggiornato.`);
                    }
                }
                return true;
            }

            case 'link': {
                if (isGroup) {
                    config.linkFilter = args[1]?.toLowerCase() === 'on';
                    await sendHumanMessage(sock, chatJid, `🌐 Filtro link ${config.linkFilter ? 'attivato' : 'disattivato'}.`);
                }
                return true;
            }

            case 'antiphoto': {
                if (!isGroup) return true;
                const mode = args[1]?.toLowerCase();

                if (mode === 'on') {
                    if (targetMention) {
                        config.photoRestrictedUsers.add(targetMention);
                        saveBotState();
                        await sendHumanMessage(sock, chatJid, `📸 Protezione anti-foto attivata per @${targetMention.split('@')[0]}.`, { mentions: [targetMention] });
                    } else {
                        config.photoFilter = true;
                        saveBotState();
                        await sendHumanMessage(sock, chatJid, "📸 Protezione anti-foto globale attivata nel gruppo.");
                    }
                } else if (mode === 'off') {
                    if (targetMention) {
                        config.photoRestrictedUsers.delete(targetMention);
                        saveBotState();
                        await sendHumanMessage(sock, chatJid, `📸 Protezione anti-foto disattivata per @${targetMention.split('@')[0]}.`, { mentions: [targetMention] });
                    } else {
                        config.photoFilter = false;
                        config.photoRestrictedUsers.clear();
                        saveBotState();
                        await sendHumanMessage(sock, chatJid, "📸 Protezione anti-foto completamente disattivata.");
                    }
                } else {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `antiphoto on`, `antiphoto on @utente`, `antiphoto off`, `antiphoto off @utente`");
                }
                return true;
            }

            case 'cooldown': {
                if (isGroup) {
                    config.cooldownEnabled = args[1]?.toLowerCase() === 'on';
                    await sendHumanMessage(sock, chatJid, `⏱ Cooldown ${config.cooldownEnabled ? 'attivato' : 'disattivato'}.`);
                }
                return true;
            }

            case 'aggiungiowner':
            case 'addowner':
            case 'nuovocoowner':
            case 'nominaowner': {
                if (!isMainOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Solo l'owner principale può nominare nuovi co-owner.");
                    return true;
                }

                const rawTarget = targetMention || args[1];
                const cleanTargetNum = rawTarget ? rawTarget.replace(/[^0-9]/g, '') : '';
                if (!cleanTargetNum) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Tagga l'utente, rispondi a un suo messaggio o scrivi il numero.\nEsempio: `nominaowner @utente` oppure `nominaowner 393331234567`");
                    return true;
                }

                const normalizedJid = `${cleanTargetNum}@s.whatsapp.net`;
                const alreadyExists = Array.from(global.extraOwners).some(id => id.replace(/[^0-9]/g, '') === cleanTargetNum);
                if (alreadyExists) {
                    await sendHumanMessage(sock, chatJid, `ℹ️ @${cleanTargetNum} è già tra gli owner/co-owner.`, { mentions: [normalizedJid] });
                    return true;
                }

                global.extraOwners.add(normalizedJid);
                config.protectedUsers.add(normalizedJid);
                saveBotState();

                await sendHumanMessage(sock, chatJid, `👑 @${cleanTargetNum} è stato nominato *co-owner* e può aiutarti a gestire il bot (è anche protetto dalle sanzioni).`, { mentions: [normalizedJid] });
                return true;
            }

            case 'rimuoviowner':
            case 'delowner':
            case 'rimuovicoowner':
            case 'togliowner': {
                if (!isMainOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Solo l'owner principale può rimuovere i co-owner.");
                    return true;
                }

                const rawTarget = targetMention || args[1];
                const cleanTargetNum = rawTarget ? rawTarget.replace(/[^0-9]/g, '') : '';
                if (!cleanTargetNum) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Tagga l'utente, rispondi a un suo messaggio o scrivi il numero.\nEsempio: `togliowner @utente` oppure `togliowner 393331234567`");
                    return true;
                }

                const cleanMainOwner = OWNER_JID.replace(/[^0-9]/g, '');
                if (cleanTargetNum === cleanMainOwner) {
                    await sendHumanMessage(sock, chatJid, "🛡️ Non puoi rimuovere l'owner principale.");
                    return true;
                }

                let removed = false;
                for (const id of Array.from(global.extraOwners)) {
                    if (id.replace(/[^0-9]/g, '') === cleanTargetNum) {
                        global.extraOwners.delete(id);
                        removed = true;
                    }
                }
                for (const id of Array.from(config.protectedUsers)) {
                    if (id.replace(/[^0-9]/g, '') === cleanTargetNum) {
                        config.protectedUsers.delete(id);
                    }
                }

                if (!removed) {
                    await sendHumanMessage(sock, chatJid, `⚠️ @${cleanTargetNum} non è presente tra i co-owner.`, { mentions: [`${cleanTargetNum}@s.whatsapp.net`] });
                    return true;
                }

                saveBotState();
                await sendHumanMessage(sock, chatJid, `✅ @${cleanTargetNum} è stato rimosso dai co-owner.`, { mentions: [`${cleanTargetNum}@s.whatsapp.net`] });
                return true;
            }

            case 'listaowner':
            case 'listacoowner': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                const cleanMainOwner = OWNER_JID.replace(/[^0-9]/g, '');
                const coOwners = Array.from(global.extraOwners).filter(o => o.replace(/[^0-9]/g, '') !== cleanMainOwner);
                let out = `👑 *Owner principale:* @${cleanMainOwner}\n`;
                if (coOwners.length === 0) {
                    out += `\n_Nessun co-owner nominato al momento._\nUsa \`nominaowner @utente\` per aggiungerne uno.`;
                } else {
                    out += `\n*Co-owner (${coOwners.length}):*\n`;
                    coOwners.forEach((o, i) => {
                        out += `${i + 1}. @${o.split('@')[0]}\n`;
                    });
                }
                await sendHumanMessage(sock, chatJid, out, { mentions: [OWNER_JID, ...coOwners] });
                return true;
            }

            case 'checkadmin': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando funziona solo nei gruppi.");
                    return true;
                }
                try {
                    const metadata = await sock.groupMetadata(chatJid);
                    const botNum = (sock.user?.id || '').split(':')[0].replace(/[^0-9]/g, '');
                    const senderNum = sender.replace(/[^0-9]/g, '');
                    const botPart = metadata.participants.find(p => p.id.replace(/[^0-9]/g, '').includes(botNum) && botNum);
                    const senderPart = metadata.participants.find(p => p.id.replace(/[^0-9]/g, '') === senderNum);
                    const isBotAdmin = !!(botPart && (botPart.admin === 'admin' || botPart.admin === 'superadmin'));
                    const isSenderAdmin = !!(senderPart && (senderPart.admin === 'admin' || senderPart.admin === 'superadmin'));
                    await sendHumanMessage(sock, chatJid,
                        `🔍 *Verifica Permessi Admin:*\n` +
                        `• Bot admin: ${isBotAdmin ? '✅ Sì' : '❌ No'}\n` +
                        `• Tu admin: ${isSenderAdmin ? '✅ Sì' : '❌ No'}\n` +
                        `• Tu owner bot: ${isOwner(sender, sock) ? '✅ Sì' : '❌ No'}`
                    );
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile verificare i permessi del gruppo.");
                }
                return true;
            }

            case 'approva': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando funziona solo nei gruppi.");
                    return true;
                }
                const mode = args[1]?.toLowerCase();
                if (mode !== 'on' && mode !== 'off') {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `approva on` oppure `approva off`");
                    return true;
                }
                try {
                    await sock.groupJoinApprovalMode(chatJid, mode);
                    await sendHumanMessage(sock, chatJid, `📋 Approvazione nuovi membri ${mode === 'on' ? 'attivata' : 'disattivata'}.`);
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile modificare l'impostazione (verifica che il bot sia admin).");
                }
                return true;
            }

            case 'addmember': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando funziona solo nei gruppi.");
                    return true;
                }
                const mode = args[1]?.toLowerCase();
                if (mode !== 'on' && mode !== 'off') {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `addmember on` (solo admin) oppure `addmember off` (tutti)");
                    return true;
                }
                try {
                    await sock.groupMemberAddMode(chatJid, mode === 'on' ? 'admin_add' : 'all_member_add');
                    await sendHumanMessage(sock, chatJid, `➕ Aggiunta membri impostata su: *${mode === 'on' ? 'solo admin' : 'tutti'}*.`);
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile modificare l'impostazione (verifica che il bot sia admin).");
                }
                return true;
            }

            case 'history': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando funziona solo nei gruppi.");
                    return true;
                }
                const mode = args[1]?.toLowerCase();
                if (mode !== 'on' && mode !== 'off') {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `history on` oppure `history off`");
                    return true;
                }
                config.historyEnabled = (mode === 'on');
                saveBotState();
                await sendHumanMessage(sock, chatJid, `📜 Invio cronologia recente ai nuovi membri ${config.historyEnabled ? 'attivato' : 'disattivato'}.`);
                return true;
            }

            case 'invitelink': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando funziona solo nei gruppi.");
                    return true;
                }
                try {
                    const action = args[1]?.toLowerCase();
                    if (action === 'reset' || action === 'revoca') {
                        const newCode = await sock.groupRevokeInvite(chatJid);
                        await sendHumanMessage(sock, chatJid, `🔗 Link d'invito rigenerato:\nhttps://chat.whatsapp.com/${newCode}`);
                    } else {
                        const code = await sock.groupInviteCode(chatJid);
                        await sendHumanMessage(sock, chatJid, `🔗 *Link d'invito del gruppo:*\nhttps://chat.whatsapp.com/${code}`);
                    }
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile recuperare il link (verifica che il bot sia admin).");
                }
                return true;
            }

            case 'lockinfo': {
                if (!isGroup) return true;
                try {
                    await sock.groupSettingUpdate(chatJid, 'locked');
                    await sendHumanMessage(sock, chatJid, "🔒 Dettagli del gruppo bloccati (solo admin).");
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile bloccare le info (verifica che il bot sia admin).");
                }
                return true;
            }

            case 'unlockinfo': {
                if (!isGroup) return true;
                try {
                    await sock.groupSettingUpdate(chatJid, 'unlocked');
                    await sendHumanMessage(sock, chatJid, "🔓 Dettagli del gruppo sbloccati (tutti possono modificare).");
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile sbloccare le info (verifica che il bot sia admin).");
                }
                return true;
            }

            case 'lockgroup': {
                if (!isOwner(sender, sock) || !isGroup) return true;
                config.isLocked = true;
                saveBotState();
                await sendInstantMessage(sock, chatJid, "🔒 *Gruppo bloccato!* I messaggi dei non-owner verranno eliminati automaticamente.");
                return true;
            }

            case 'unlockgroup': {
                if (!isOwner(sender, sock) || !isGroup) return true;
                config.isLocked = false;
                saveBotState();
                await sendInstantMessage(sock, chatJid, "🔓 *Gruppo sbloccato!* Tutti possono tornare a scrivere.");
                return true;
            }

            case 'clearalltesto': {
                if (!isGroup) return true;
                const word = cleanMessageText.replace(/^!?clearalltesto/i, '').trim().toLowerCase();
                if (!word) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `clearalltesto [parola]`");
                    return true;
                }
                const chatMap = groupMessages.get(chatJid);
                if (!chatMap) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Nessun messaggio memorizzato in questo gruppo.");
                    return true;
                }
                let deleted = 0;
                for (const [uJid, msgs] of chatMap.entries()) {
                    const remaining = [];
                    for (const msgObj of msgs) {
                        if (msgObj.text && msgObj.text.toLowerCase().includes(word)) {
                            try {
                                await sock.sendMessage(chatJid, { delete: msgObj.key });
                                deleted++;
                            } catch (e) {}
                        } else {
                            remaining.push(msgObj);
                        }
                    }
                    chatMap.set(uJid, remaining);
                }
                await sendHumanMessage(sock, chatJid, `🔍 Eliminati *${deleted}* messaggi contenenti "${word}".`);
                return true;
            }

            case 'inspect': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato esclusivamente al proprietario.");
                    return true;
                }
                if (!targetMention) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `inspect @utente`");
                    return true;
                }
                const cleanNum = targetMention.replace(/[^0-9]/g, '');
                const warns = warnings.get(targetMention + chatJid) || 0;
                const isMuted = mutedUsers.has(targetMention) || Array.from(mutedUsers).some(id => id.replace(/[^0-9]/g, '') === cleanNum);
                const isPhotoBlocked = config.photoRestrictedUsers.has(targetMention);
                const isProt = isProtected(targetMention, config);
                const isOwn = isOwner(targetMention, sock);
                const isGlobalBlk = blacklist.has(targetMention);
                const isPhoneBlk = loadPhoneBlacklist().includes(cleanNum);

                await sendHumanMessage(sock, chatJid,
                    `🔍 *Scheda Utente:* @${targetMention.split('@')[0]}\n\n` +
                    `• JID: \`${targetMention}\`\n` +
                    `• Owner/Co-owner: ${isOwn ? '✅ Sì' : 'No'}\n` +
                    `• Protetto: ${isProt ? '🛡️ Sì' : 'No'}\n` +
                    `• Mutato: ${isMuted ? '🔇 Sì' : 'No'}\n` +
                    `• Restrizione foto: ${isPhotoBlocked ? '📸 Sì' : 'No'}\n` +
                    `• Avvertimenti: ${warns}/3\n` +
                    `• Blacklist globale: ${isGlobalBlk ? '🚫 Sì' : 'No'}\n` +
                    `• Blacklist telefono: ${isPhoneBlk ? '🚫 Sì' : 'No'}`,
                    { mentions: [targetMention] }
                );
                return true;
            }

            case 'protezione': {
                if (!isOwner(sender, sock) || !isGroup) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario nei gruppi.");
                    return true;
                }
                const mode = args[1]?.toLowerCase();
                if (!targetMention || (mode !== 'on' && mode !== 'off')) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `protezione on @utente` oppure `protezione off @utente`");
                    return true;
                }
                if (mode === 'on') {
                    config.protectedUsers.add(targetMention);
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, `🛡️ @${targetMention.split('@')[0]} è ora protetto in questo gruppo.`, { mentions: [targetMention] });
                } else {
                    config.protectedUsers.delete(targetMention);
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, `⚠️ Protezione rimossa per @${targetMention.split('@')[0]}.`, { mentions: [targetMention] });
                }
                return true;
            }

            case 'backup': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato esclusivamente al proprietario.");
                    return true;
                }
                try {
                    saveBotState();
                    saveCustomCommands();
                    saveScheduleConfig();
                    const snapshot = {
                        createdAt: new Date().toISOString(),
                        schedule: scheduleConfig,
                        emergencyOff: !!global.emergencyOff,
                        extraOwners: Array.from(global.extraOwners),
                        phoneBlacklist: loadPhoneBlacklist(),
                        customCommands: Object.fromEntries(customCommands.entries()),
                        groupsConfig: fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).groupsConfig : {}
                    };
                    fs.writeFileSync(BACKUP_FILE, JSON.stringify(snapshot, null, 2));
                    await sendHumanMessage(sock, chatJid, `💾 *Backup salvato con successo!*\n• Comandi custom: ${customCommands.size}\n• Numeri blacklist: ${snapshot.phoneBlacklist.length}\n• File: \`backup_bot.json\``);
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Errore durante la creazione del backup.");
                }
                return true;
            }

            case 'emergencyoff': {
                if (!isOwner(sender, sock)) return true;
                global.emergencyOff = true;
                saveBotState();
                await sendHumanMessage(sock, chatJid, "🚨 *BLOCCO D'EMERGENZA ATTIVATO!* Il bot ignorerà tutti i non-owner finché non invii `emergencyon`.");
                return true;
            }

            case 'emergencyon': {
                if (!isOwner(sender, sock)) return true;
                global.emergencyOff = false;
                saveBotState();
                await sendHumanMessage(sock, chatJid, "✅ *Blocco d'emergenza disattivato!* Il bot è tornato pienamente operativo.");
                return true;
            }

            case 'linkallow': {
                if (!isGroup) return true;
                const domain = args[1]?.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].trim();
                if (!domain) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `linkallow youtube.com`");
                    return true;
                }
                config.linkWhitelist.add(domain);
                saveBotState();
                await sendHumanMessage(sock, chatJid, `✅ Dominio \`${domain}\` aggiunto alle eccezioni anti-link.`);
                return true;
            }

            case 'linkblock': {
                if (!isGroup) return true;
                const domain = args[1]?.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].trim();
                if (!domain) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `linkblock youtube.com`");
                    return true;
                }
                config.linkWhitelist.delete(domain);
                saveBotState();
                await sendHumanMessage(sock, chatJid, `🚫 Dominio \`${domain}\` rimosso dalle eccezioni anti-link.`);
                return true;
            }

            case 'linklist': {
                if (!isGroup) return true;
                const allowed = Array.from(config.linkWhitelist || []);
                if (allowed.length === 0) {
                    await sendHumanMessage(sock, chatJid, "🌐 Nessun dominio in whitelist per questo gruppo.");
                } else {
                    await sendHumanMessage(sock, chatJid, `🌐 *Domini consentiti:*\n` + allowed.map(d => `• \`${d}\``).join('\n'));
                }
                return true;
            }

            case 'ricorda': {
                const durationRaw = args[1];
                const reminderText = args.slice(2).join(' ').trim();
                const ms = parseDurationMs(durationRaw);
                if (!ms || !reminderText) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `ricorda [tempo] [testo]` (es. `ricorda 10m pausa`, supporta `s`, `m`, `h` fino a 24h)");
                    return true;
                }
                const targetChat = chatJid;
                const targetSender = sender;
                const reminderEntry = {
                    chatJid: targetChat,
                    sender: targetSender,
                    text: reminderText,
                    dueAt: Date.now() + ms
                };
                activeReminders.push(reminderEntry);
                setTimeout(async () => {
                    const idx = activeReminders.indexOf(reminderEntry);
                    if (idx !== -1) activeReminders.splice(idx, 1);
                    try {
                        await sendHumanMessage(sock, targetChat, `⏰ *Promemoria per @${targetSender.split('@')[0]}:*\n${reminderText}`, { mentions: [targetSender] });
                    } catch (e) {}
                }, ms);
                await sendHumanMessage(sock, chatJid, `✅ Promemoria impostato tra *${durationRaw}*: "${reminderText}"`);
                return true;
            }

            case 'top':
            case 'stats': {
                if (!isGroup) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Questo comando funziona solo nei gruppi.");
                    return true;
                }
                const countMap = groupMessageCounts.get(chatJid);
                if (!countMap || countMap.size === 0) {
                    await sendHumanMessage(sock, chatJid, "📊 Nessuna statistica disponibile per questo gruppo ancora.");
                    return true;
                }
                const sorted = Array.from(countMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10);
                const mentions = sorted.map(([jid]) => jid);
                let out = `📊 *Top membri più attivi (sessione corrente):*\n\n`;
                sorted.forEach(([jid, count], idx) => {
                    out += `${idx + 1}. @${jid.split('@')[0]} — *${count}* msg\n`;
                });
                await sendHumanMessage(sock, chatJid, out, { mentions });
                return true;
            }

            case 'scegli': {
                const raw = cleanMessageText.replace(/^!?scegli/i, '').trim();
                const options = raw.split('|').map(o => o.trim()).filter(Boolean);
                if (options.length < 2) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `scegli pizza | sushi | hamburger`");
                    return true;
                }
                const pick = options[Math.floor(Math.random() * options.length)];
                await sendHumanMessage(sock, chatJid, `🎲 Scelgo: *${pick}*`);
                return true;
            }

            case 'dado': {
                const sidesRaw = parseInt(args[1], 10);
                const sides = (!isNaN(sidesRaw) && sidesRaw >= 2 && sidesRaw <= 1000) ? sidesRaw : 6;
                const roll = Math.floor(Math.random() * sides) + 1;
                await sendHumanMessage(sock, chatJid, `🎲 Dado (${sides} facce): *${roll}*`);
                return true;
            }

            case 'moneta': {
                const result = Math.random() < 0.5 ? 'Testa' : 'Croce';
                await sendHumanMessage(sock, chatJid, `🪙 È uscito: *${result}*`);
                return true;
            }

            case 'sticker':
            case 's': {
                const imageTarget = extractMediaTarget(m, 'image');
                if (!imageTarget) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Invia una foto con didascalia `sticker` oppure rispondi a una foto con `sticker`.");
                    return true;
                }
                try {
                    const imgBuffer = await downloadMediaMessage(imageTarget.messageObj, 'buffer', {});
                    const { default: sharp } = await import('sharp');
                    const webpBuffer = await sharp(imgBuffer)
                        .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
                        .webp({ quality: 80 })
                        .toBuffer();
                    await sock.sendMessage(chatJid, { sticker: webpBuffer }, { quoted: m });
                } catch (error) {
                    console.error("Errore sticker:", error);
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile creare lo sticker da questa immagine.");
                }
                return true;
            }

            case 'blockuser': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Solo l'owner o i co-owner possono bloccare gli utenti.");
                    return true;
                }
                const rawTarget = targetMention || args[1];
                const cleanNum = rawTarget ? rawTarget.replace(/[^0-9]/g, '') : '';
                if (!cleanNum || cleanNum.length < 6) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `blockuser @utente` oppure `blockuser <numero>`");
                    return true;
                }
                const targetJid = `${cleanNum}@s.whatsapp.net`;
                blacklist.add(targetJid);

                if (isGroup) {
                    try {
                        await sock.groupParticipantsUpdate(chatJid, [targetJid], "remove");
                    } catch (e) {}
                }

                await sendHumanMessage(sock, chatJid, `🚫 L'utente @${cleanNum} è stato inserito nella blacklist globale ed espulso.`, { mentions: [targetJid] });
                return true;
            }

            case 'unblockuser': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Solo l'owner o i co-owner possono sbloccare gli utenti.");
                    return true;
                }
                const rawTarget = targetMention || args[1];
                const cleanNum = rawTarget ? rawTarget.replace(/[^0-9]/g, '') : '';
                if (!cleanNum || cleanNum.length < 6) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `unblockuser @utente` oppure `unblockuser <numero>`");
                    return true;
                }
                const targetJid = `${cleanNum}@s.whatsapp.net`;
                blacklist.delete(targetJid);
                await sendHumanMessage(sock, chatJid, `✅ L'utente @${cleanNum} è stato rimosso dalla blacklist globale.`, { mentions: [targetJid] });
                return true;
            }

            case 'cleandb': {
                if (!isOwner(sender, sock)) return true;
                warnings.clear();
                await sendHumanMessage(sock, chatJid, "🗄 Pulizia database completata.");
                return true;
            }

            case 'gruppo': {
                if (!isOwner(sender, sock)) return true;
                const action = args[1]?.toLowerCase();
                const targetGroupArg = args[2] || args.slice(2).join(' ');

                if (action !== 'on' && action !== 'off') {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso corretto:\n• `gruppo on` / `gruppo off` (nel gruppo)\n• `gruppo on <ID_gruppo>` / `gruppo off <ID_gruppo>` (anche in chat privata)");
                    return true;
                }

                if (targetGroupArg) {
                    let targetChatJid = targetGroupArg.trim();
                    if (!targetChatJid.endsWith('@g.us')) targetChatJid += '@g.us';

                    const targetConfig = getGroupConfig(targetChatJid);
                    targetConfig.isInactive = (action === 'off');
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, `🤖 Bot ${action === 'off' ? 'disattivato' : 'riattivato'} nel gruppo \`${targetChatJid}\``);
                    return true;
                }

                if (isGroup) {
                    config.isInactive = (action === 'off');
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, `🤖 Bot ${action === 'off' ? 'disattivato' : 'riattivato'} solo in questo gruppo.`);
                } else {
                    await sendHumanMessage(sock, chatJid, "⚠️ In chat privata specifica l'ID del gruppo: `gruppo on <ID_gruppo>` oppure `gruppo off <ID_gruppo>`.");
                }
                return true;
            }

            case 'stato':
            case 'info': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                const uptimeSec = Math.floor((Date.now() - botStartTime) / 1000);
                const h = Math.floor(uptimeSec / 3600);
                const min = Math.floor((uptimeSec % 3600) / 60);
                const s = uptimeSec % 60;
                const ramMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
                const activeGroups = Array.from(groupsConfig.values()).filter(g => !g.isInactive).length;
                const pausedGroups = Array.from(groupsConfig.values()).filter(g => g.isInactive).length;
                const disabledList = getDisabledGroupsFromConfig();

                await sendHumanMessage(sock, chatJid,
                    `📊 *Stato del Bot*\n\n` +
                    `• Attivo da: *${h}h ${min}m ${s}s*\n` +
                    `• Memoria RAM: *${ramMb} MB*\n` +
                    `• Blocco emergenza: ${global.emergencyOff ? '🚨 Attivo' : '✅ No'}\n` +
                    `• Modalità assente: ${global.offlineMode ? '🌙 Attiva' : '☀️ Online'}\n` +
                    `• Log comandi critici: ${global.commandLogEnabled ? '✅ Attivo' : '❌ Off'}\n` +
                    `• Pausa automatica: spegnimento alle ${scheduleConfig.shutdownTime} (riattivazione sempre manuale)\n` +
                    `• Gruppi tracciati: ${activeGroups} attivi, ${pausedGroups} disattivati (${disabledList.length} bloccati fissi)\n` +
                    `• Co-owner registrati: ${global.extraOwners.size}\n` +
                    `• Comandi personalizzati: ${customCommands.size}\n` +
                    `• Numeri in blacklist: ${loadPhoneBlacklist().length}\n` +
                    `• Utenti mutati: ${mutedUsers.size}\n` +
                    `• Promemoria attivi: ${activeReminders.length}\n` +
                    `• Chat con memoria AI: ${aiConversationHistory.size}`
                );
                return true;
            }

            case 'broadcast': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                const broadcastText = cleanMessageText.replace(/^!?broadcast/i, '').trim();
                if (!broadcastText) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `broadcast [testo dell'annuncio]`");
                    return true;
                }
                try {
                    const groups = await sock.groupFetchAllParticipating();
                    const disabledList = getDisabledGroupsFromConfig();
                    let sent = 0;
                    let skipped = 0;
                    for (const gId of Object.keys(groups)) {
                        const conf = getGroupConfig(gId);
                        if (disabledList.includes(gId) || conf.isInactive) {
                            skipped++;
                            continue;
                        }
                        try {
                            await sock.sendMessage(gId, { text: `📢 *Annuncio globale:*\n\n${broadcastText}` });
                            sent++;
                            await new Promise(r => setTimeout(r, 800));
                        } catch (e) {
                            skipped++;
                        }
                    }
                    await sendHumanMessage(sock, chatJid, `✅ Broadcast completato!\n• Inviati: *${sent}* gruppi\n• Saltati (bloccati/in pausa/errore): *${skipped}*`);
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Errore durante l'invio del broadcast.");
                }
                return true;
            }

            case 'ripristina':
            case 'restore': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                if (!fs.existsSync(BACKUP_FILE)) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Nessun file di backup (`backup_bot.json`) trovato. Esegui prima `backup`.");
                    return true;
                }
                try {
                    const snap = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
                    if (snap.schedule?.shutdownTime) scheduleConfig.shutdownTime = snap.schedule.shutdownTime;
                    if (snap.schedule?.startupTime) scheduleConfig.startupTime = snap.schedule.startupTime;
                    saveScheduleConfig();

                    if (typeof snap.emergencyOff === 'boolean') global.emergencyOff = snap.emergencyOff;
                    if (Array.isArray(snap.extraOwners)) {
                        global.extraOwners = new Set([OWNER_JID, ...snap.extraOwners]);
                    }
                    if (Array.isArray(snap.phoneBlacklist)) {
                        savePhoneBlacklist(snap.phoneBlacklist);
                    }
                    if (snap.customCommands && typeof snap.customCommands === 'object') {
                        customCommands.clear();
                        for (const [k, v] of Object.entries(snap.customCommands)) {
                            customCommands.set(k.toLowerCase().replace(/^!/, ''), String(v));
                        }
                        saveCustomCommands();
                    }
                    if (snap.groupsConfig && typeof snap.groupsConfig === 'object') {
                        for (const [gId, gConf] of Object.entries(snap.groupsConfig)) {
                            const conf = getGroupConfig(gId);
                            conf.onlyAdminMode = !!gConf.onlyAdminMode;
                            conf.photoFilter = !!gConf.photoFilter;
                            conf.linkFilter = !!gConf.linkFilter;
                            conf.historyEnabled = !!gConf.historyEnabled;
                            conf.welcomeEnabled = gConf.welcomeEnabled !== undefined ? !!gConf.welcomeEnabled : true;
                            conf.customWelcome = typeof gConf.customWelcome === 'string' ? gConf.customWelcome : "";
                            conf.isLocked = !!gConf.isLocked;
                            conf.isInactive = !!gConf.isInactive;
                            conf.linkWhitelist = new Set(gConf.linkWhitelist || []);
                            conf.photoRestrictedUsers = new Set(gConf.photoRestrictedUsers || []);
                            conf.protectedUsers = new Set(gConf.protectedUsers || []);
                        }
                    }
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, `✅ *Backup ripristinato con successo!*${snap.createdAt ? `\nData backup: ${snap.createdAt}` : ''}`);
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Errore durante il ripristino del backup.");
                }
                return true;
            }

            case 'listagruppi': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                try {
                    const groups = await sock.groupFetchAllParticipating();
                    const list = Object.values(groups);
                    if (list.length === 0) {
                        await sendHumanMessage(sock, chatJid, "📋 Il bot non è presente in nessun gruppo.");
                        return true;
                    }
                    const disabledList = getDisabledGroupsFromConfig();
                    let out = `📋 *Lista gruppi (${list.length}):*\n\n`;
                    list.forEach((g, idx) => {
                        const conf = getGroupConfig(g.id);
                        const stato = disabledList.includes(g.id)
                            ? '🚫 Bloccato fisso'
                            : (conf.isInactive ? '⏸️ Disattivato (usa gruppo on)' : (conf.isLocked ? '🔒 Chiuso' : '✅ Attivo'));
                        out += `${idx + 1}. *${g.subject}*\n   Stato: ${stato}\n   ID: \`${g.id}\`\n\n`;
                    });
                    await sendHumanMessage(sock, chatJid, out.trim());
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "❌ Impossibile recuperare la lista dei gruppi.");
                }
                return true;
            }

            case 'banlist': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                const phoneBlk = loadPhoneBlacklist();
                const globalBlk = Array.from(blacklist);
                if (phoneBlk.length === 0 && globalBlk.length === 0) {
                    await sendHumanMessage(sock, chatJid, "✅ Nessun numero o utente in blacklist.");
                    return true;
                }
                let out = `🚫 *Blacklist attuale:*\n`;
                if (phoneBlk.length > 0) {
                    out += `\n*Numeri bloccati permanenti (${phoneBlk.length}):*\n`;
                    phoneBlk.forEach((n, i) => { out += `${i + 1}. +${n}\n`; });
                }
                if (globalBlk.length > 0) {
                    out += `\n*Utenti bloccati globali (${globalBlk.length}):*\n`;
                    globalBlk.forEach((u, i) => { out += `${i + 1}. @${u.split('@')[0]}\n`; });
                }
                await sendHumanMessage(sock, chatJid, out, { mentions: globalBlk });
                return true;
            }

            case 'listamutati': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                const muted = Array.from(mutedUsers);
                if (muted.length === 0) {
                    await sendHumanMessage(sock, chatJid, "🔊 Nessun utente attualmente mutato.");
                    return true;
                }
                let out = `🔇 *Utenti mutati (${muted.length}):*\n\n`;
                muted.forEach((u, i) => { out += `${i + 1}. @${u.split('@')[0]}\n`; });
                await sendHumanMessage(sock, chatJid, out, { mentions: muted });
                return true;
            }

            case 'setwelcome': {
                if (!isOwner(sender, sock) || !isGroup) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario all'interno di un gruppo.");
                    return true;
                }
                const text = cleanMessageText.replace(/^!?setwelcome/i, '').trim();
                if (!text) {
                    await sendHumanMessage(sock, chatJid, "⚠️ Uso: `setwelcome Benvenuto {utente} in {gruppo}!`\nOppure `setwelcome reset` per tornare al messaggio standard.");
                    return true;
                }
                if (text.toLowerCase() === 'reset') {
                    config.customWelcome = "";
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, "👋 Messaggio di benvenuto ripristinato a quello standard.");
                } else {
                    config.customWelcome = text;
                    saveBotState();
                    await sendHumanMessage(sock, chatJid, `✅ Benvenuto personalizzato salvato!\nAnteprima:\n${text.replaceAll('{utente}', '@utente').replaceAll('{gruppo}', savedGroups.get(chatJid)?.subject || 'Gruppo')}`);
                }
                return true;
            }

            case 'logcomandi': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                const mode = args[1]?.toLowerCase();
                if (mode !== 'on' && mode !== 'off') {
                    await sendHumanMessage(sock, chatJid, `⚠️ Uso: \`logcomandi on\` oppure \`logcomandi off\`\nStato attuale: *${global.commandLogEnabled ? 'Attivo' : 'Disattivo'}*`);
                    return true;
                }
                global.commandLogEnabled = (mode === 'on');
                saveBotState();
                await sendHumanMessage(sock, chatJid, `🧾 Log comandi critici in privato ${global.commandLogEnabled ? 'attivato' : 'disattivato'}.`);
                return true;
            }

            case 'svuotaai': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                const cleared = aiConversationHistory.size;
                aiConversationHistory.clear();
                await sendHumanMessage(sock, chatJid, `🧹 Memoria AI azzerata in *${cleared}* chat.`);
                return true;
            }

            case 'riavvia': {
                if (!isOwner(sender, sock)) {
                    await sendHumanMessage(sock, chatJid, "⛔ Comando riservato al proprietario.");
                    return true;
                }
                await sendHumanMessage(sock, chatJid, "🔄 Riavvio della connessione WhatsApp in corso... tornerò online tra pochi secondi.");
                setTimeout(() => {
                    try {
                        sock.end(new Error('Riavvio richiesto dall\'owner'));
                    } catch (e) {}
                }, 1000);
                return true;
            }
        }
    } catch (error) {
        console.error("Errore:", error);
    }
    return false;
}

export async function handleGroupParticipantsUpdate(sock, update) {
    const { id: chatJid, participants, action } = update;
    let removedAny = false;
    
    if (action === 'add') {
        const phoneBlacklist = loadPhoneBlacklist();
        for (let participantJid of participants) {
            const phoneNumber = participantJid.replace(/[^0-9]/g, '');
            if (phoneBlacklist.some(num => phoneNumber === num || phoneNumber.endsWith(num))) {
                try {
                    await sock.groupParticipantsUpdate(chatJid, [participantJid], "remove");
                    await sock.sendMessage(chatJid, { text: `⚠ *Tentativo di elusione bloccato*: Il numero +${phoneNumber} è nella blacklist permanente.`, mentions: [participantJid] });
                    removedAny = true;
                } catch (e) {}
            }
        }
    }
    return removedAny;
}

// --- HELPER ESPORTATI PER IL PANNELLO WEB EXPRESS ---
export function isGroupInactive(groupId) {
    if (!groupId || typeof groupId !== 'string') return true;
    const target = groupId.endsWith('@g.us') ? groupId : `${groupId}@g.us`;
    return !!getGroupConfig(target).isInactive;
}

export async function syncGroupsFromSocket(sock) {
    if (!sock || typeof sock.groupFetchAllParticipating !== 'function') return 0;
    const allGroups = await sock.groupFetchAllParticipating();
    let count = 0;
    for (const [gId, info] of Object.entries(allGroups || {})) {
        if (!gId.endsWith('@g.us')) continue;
        savedGroups.set(gId, { subject: info.subject || gId });
        getGroupConfig(gId); // crea entry con isInactive: true se non presente
        count++;
    }
    return count;
}

export function getPanelSnapshot() {
    const groups = [];
    for (const [id, conf] of groupsConfig.entries()) {
        if (!id.endsWith('@g.us')) continue;
        const saved = savedGroups.get(id);
        groups.push({
            id,
            subject: saved?.subject || id,
            isInactive: !!conf.isInactive,
            isLocked: !!conf.isLocked,
            onlyAdminMode: !!conf.onlyAdminMode,
            linkFilter: !!conf.linkFilter,
            photoFilter: !!conf.photoFilter,
            welcomeEnabled: !!conf.welcomeEnabled,
            historyEnabled: !!conf.historyEnabled,
            shutdownTime: conf.shutdownTime || "",
            linkWhitelist: Array.from(conf.linkWhitelist || [])
        });
    }
    groups.sort((a, b) => a.subject.localeCompare(b.subject, 'it'));
    return {
        emergencyOff: !!global.emergencyOff,
        offlineMode: !!global.offlineMode,
        schedule: { ...scheduleConfig },
        customCommands: Array.from(customCommands.entries()).map(([command, response]) => ({ command, response })),
        phoneBlacklist: loadPhoneBlacklist(),
        extraOwners: Array.from(global.extraOwners),
        mainOwner: OWNER_JID,
        activeReminders: activeReminders.length,
        groups
    };
}

export function setEmergencyState(enabled) {
    global.emergencyOff = !!enabled;
    saveBotState();
}

export function updateScheduleFromPanel(shutdownTime, startupTime) {
    if (shutdownTime && /^\d{2}:\d{2}$/.test(shutdownTime)) scheduleConfig.shutdownTime = shutdownTime;
    if (startupTime && /^\d{2}:\d{2}$/.test(startupTime)) scheduleConfig.startupTime = startupTime;
    saveScheduleConfig();
}

export function toggleGroupActiveFromPanel(groupId, isInactive) {
    if (!groupId || typeof groupId !== 'string') return false;
    const target = groupId.endsWith('@g.us') ? groupId : `${groupId}@g.us`;
    const conf = getGroupConfig(target);
    conf.isInactive = !!isInactive;
    saveBotState();
    return true;
}

export function updateGroupScheduleFromPanel(groupId, shutdownTime) {
    if (!groupId || typeof groupId !== 'string') return false;
    const clean = String(shutdownTime || '').trim();
    if (clean !== '' && !/^\d{2}:\d{2}$/.test(clean)) return false;
    const target = groupId.endsWith('@g.us') ? groupId : `${groupId}@g.us`;
    const conf = getGroupConfig(target);
    conf.shutdownTime = clean;
    saveBotState();
    return true;
}

export function setCustomCommandFromPanel(cmd, response) {
    const clean = String(cmd || '').toLowerCase().replace(/^!/, '').trim();
    const resp = String(response || '').trim();
    if (!clean || !resp) return false;
    customCommands.set(clean, resp);
    saveCustomCommands();
    return true;
}

export function deleteCustomCommandFromPanel(cmd) {
    const clean = String(cmd || '').toLowerCase().replace(/^!/, '').trim();
    const ok = customCommands.delete(clean);
    if (ok) saveCustomCommands();
    return ok;
}

export function addOwnerFromPanel(phoneOrJid) {
    const cleanNum = String(phoneOrJid || '').replace(/[^0-9]/g, '');
    if (cleanNum.length < 6) return { ok: false, error: 'Numero non valido' };
    const normalized = `${cleanNum}@s.whatsapp.net`;
    global.extraOwners.add(normalized);
    saveBotState();
    return { ok: true, owner: normalized };
}

export function removeOwnerFromPanel(phoneOrJid) {
    const cleanNum = String(phoneOrJid || '').replace(/[^0-9]/g, '');
    const cleanMainOwner = OWNER_JID.replace(/[^0-9]/g, '');
    if (!cleanNum) return { ok: false, error: 'Numero non valido' };
    if (cleanNum === cleanMainOwner) return { ok: false, error: 'Non puoi rimuovere l\'owner principale' };
    let removed = false;
    for (const id of Array.from(global.extraOwners)) {
        if (id.replace(/[^0-9]/g, '') === cleanNum) {
            global.extraOwners.delete(id);
            removed = true;
        }
    }
    if (removed) saveBotState();
    return { ok: removed, error: removed ? undefined : 'Co-owner non trovato' };
}
