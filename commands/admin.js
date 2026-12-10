import { DisconnectReason } from '@whiskeysockets/baileys';
import fs from 'fs';

// 📂 Percorsi dei file di database locale
const PHONE_BLACKLIST_FILE = './phone_blacklist.json';
const STATE_FILE = './bot_state.json';
const CUSTOM_COMMANDS_FILE = './custom_commands.json';
const SCHEDULE_FILE = './bot_schedule.json';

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
    if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
    if (global.geminiApiKey) return global.geminiApiKey;
    if (fs.existsSync('./config_ai.json')) {
        try {
            const data = JSON.parse(fs.readFileSync('./config_ai.json', 'utf8'));
            if (data && data.apiKey) return data.apiKey;
        } catch (e) {}
    }
    return "";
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

    if (scheduleConfig.shutdownTime && currentTime === scheduleConfig.shutdownTime) {
        for (let [gId, conf] of groupsConfig.entries()) {
            conf.isInactive = true;
        }
    }

    if (scheduleConfig.startupTime && currentTime === scheduleConfig.startupTime) {
        for (let [gId, conf] of groupsConfig.entries()) {
            conf.isInactive = false;
        }
    }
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
const botSentMessages = new Map();
const groupsConfig = new Map();

function getGroupConfig(chatJid) {
    if (!groupsConfig.has(chatJid)) {
        groupsConfig.set(chatJid, {
            linkFilter: false,
            photoFilter: false,
            photoRestrictedUsers: new Set(),
            cooldownEnabled: false,
            cooldownTime: 4000,
            waitingForTagAll: new Set(),
            waitingForSetName: new Set(),
            isInactive: false,
            isLocked: false,
            onlyAdminMode: false,
            welcomeEnabled: true,
            protectionEnabled: true,
            offlineMode: false,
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
        if (savedState.groupsConfig) {
            for (let [gId, gConf] of Object.entries(savedState.groupsConfig)) {
                let conf = getGroupConfig(gId);
                conf.onlyAdminMode = gConf.onlyAdminMode || false;
                conf.photoFilter = gConf.photoFilter || false;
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
            groupsConfig: {}
        };
        for (let [gId, conf] of groupsConfig.entries()) {
            stateObj.groupsConfig[gId] = {
                onlyAdminMode: conf.onlyAdminMode,
                photoFilter: conf.photoFilter,
                photoRestrictedUsers: Array.from(conf.photoRestrictedUsers),
                protectedUsers: Array.from(conf.protectedUsers)
            };
        }
        fs.writeFileSync(STATE_FILE, JSON.stringify(stateObj, null, 2));
    } catch (e) {}
}

const isOwner = (jid, sock) => {
    if (!jid) return false;
    const cleanJid = jid.replace(/[^0-9]/g, '');
    const cleanOwner = OWNER_JID.replace(/[^0-9]/g, '');
    if (cleanJid === cleanOwner) return true;
    for (let extra of global.extraOwners) {
        const cleanExtra = extra.replace(/[^0-9]/g, '');
        if (cleanExtra && (cleanExtra === cleanJid || cleanJid.includes(cleanExtra) || cleanExtra.includes(cleanJid))) {
            return true;
        }
    }
    if (sock?.user?.id && sock.user.id.replace(/[^0-9]/g, '') === cleanJid) return true;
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

        if (blacklist.has(sender) && !isOwner(sender, sock)) return true;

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
                    
                    let welcomeText = `Buongiorno @${newMemberJid.split('@')[0]} e benvenuto/a nel gruppo ${groupName}\n\n`;
                    if (desc) welcomeText += `Leggi con attenzione le regole: ${desc}`;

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

        if (isGroup && config.onlyAdminMode && ['impostaorario', 'setorario', 'onlyadmin', 'soloadmin', 'aggiungicomando', 'addcmd', 'nuovocomando', 'rimuovicomando', 'delcmd', 'eliminacomando', 'aggiornacodice', 'ricarica', 'reload', 'banphone', 'ban', 'sblocconumero', 'unblockphone', 'novita', 'news', 'mute', 'unmute', 'warn', 'kick', 'rimuovi', 'masskick', 'svuotagruppo', 'deletegroup', 'eliminagruppo', 'promuovi', 'demuovi', 'quickdemote', 'multidemote', 'editgroup', 'approva', 'addmember', 'history', 'invitelink', 'setname', 'lockinfo', 'unlockinfo', 'link', 'antiphoto', 'cooldown', 'aggiungiowner', 'addowner', 'nuovocoowner', 'rimuoviowner', 'delowner', 'rimuovicoowner', 'listaowner', 'listacoowner', 'offline', 'assente', 'online', 'presente', 'protezione', 'lockgroup', 'unlockgroup', 'backup', 'emergencyoff', 'emergencyon', 'blockuser', 'unblockuser', 'cleandb', 'gruppo'].includes(command) && !isOwner(sender, sock)) {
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
            } else {
                if (!isOwner(sender, sock)) {
                    if (cleanMessageText.startsWith('!') || ['commands', 'aiuto', 'menu', 'parla', 'ia', 'cerca', 'web'].includes(command)) {
                        await sendHumanMessage(sock, chatJid, `🌙 Il bot è in pausa programmata e si riaccenderà automaticamente domani alle ${scheduleConfig.startupTime}!`);
                    }
                    return true;
                }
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
            if (urlRegex.test(cleanMessageText)) {
                await sock.sendMessage(chatJid, { delete: m.key }).catch(() => {});
                await sendHumanMessage(sock, chatJid, `⚠ Non puoi inviare link esterni in questo gruppo se prima non chiedi il permesso`);
                return true;
            }
        }

        if (targetMention && isProtected(targetMention, config) && ['mute', 'warn', 'kick', 'rimuovi', 'demuovi', 'quickdemote', 'multidemote', 'clearsender', 'cleardue'].includes(command)) {
            await sendHumanMessage(sock, chatJid, `🛡 Questo utente è protetto in questo gruppo`);
            return true;
        }

        switch (command) {
            case 'off':
            case 'assente': {
                if (!isGroup && isOwner(sender, sock)) {
                    isOwnerOffline = true;
                    await sendHumanMessage(sock, chatJid, "🌙 **Modalità Assente Attivata!**\n\nI tuoi genitori potranno scriverti liberamente senza risposte automatiche, mentre gli altri utenti riceveranno l'avviso.");
                    return true;
                }
                break;
            }

            case 'online':
            case 'presente': {
                if (!isGroup && isOwner(sender, sock)) {
                    isOwnerOffline = false;
                    await sendHumanMessage(sock, chatJid, "☀️ **Modalità Online Attivata!**\n\nInvio della notifica di rientro in corso agli utenti che ti hanno cercato...");

                    for (let contactJid of pendingContacts) {
               
