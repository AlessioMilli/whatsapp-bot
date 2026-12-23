import fs from 'fs';
import { MINIGAME_COMMANDS, MINIGAME_MENU_SECTION, executeMinigame } from './minigames.js';

const ECONOMY_FILE = './bot_economy.json';

const DAILY_COOLDOWN = 24 * 60 * 60 * 1000; // 24 ore
const WORK_COOLDOWN = 5 * 60 * 1000;        // 5 minuti
const ROB_COOLDOWN = 10 * 60 * 1000;        // 10 minuti
const POLICE_RESCUE_WINDOW = 30 * 60 * 1000; // 30 minuti per chiamare la polizia
const QUIZ_TIMEOUT = 2 * 60 * 1000;         // 2 minuti

const JOBS = [
    { name: 'Programmatore junior', min: 220, max: 380 },
    { name: 'Pizzaiolo del sabato sera', min: 180, max: 320 },
    { name: 'Streamer su Twitch', min: 150, max: 420 },
    { name: 'Fattorino in bici', min: 140, max: 260 },
    { name: 'Barista in centro', min: 160, max: 290 },
    { name: 'DJ a una festa', min: 200, max: 390 },
    { name: 'Tecnico PC di quartiere', min: 190, max: 340 },
    { name: 'Fotografo per eventi', min: 210, max: 360 },
    { name: 'Commesso in negozio di giochi', min: 150, max: 270 },
    { name: 'Dog sitter', min: 130, max: 240 },
    { name: 'Chef di ristorante', min: 240, max: 400 },
    { name: 'Arbitro di calcetto', min: 170, max: 300 }
];

const SHOP_ITEMS = [
    { id: 'scudo', name: 'Scudo Anti-Rapina (2 ore)', price: 600, type: 'buff', durationMs: 2 * 60 * 60 * 1000 },
    { id: 'fortuna', name: 'Amuleto Fortuna x2 (1 ora)', price: 450, type: 'buff', durationMs: 60 * 60 * 1000 },
    { id: 'passaporto', name: 'Passaporto VIP (collezione)', price: 1000, type: 'item' },
    { id: 'auto', name: 'Auto Sportiva (collezione)', price: 2500, type: 'item' },
    { id: 'casa', name: 'Villa al Mare (collezione)', price: 6000, type: 'item' }
];

const QUIZ_QUESTIONS = [
    { q: 'Qual è la capitale del Giappone?', o: ['A) Pechino', 'B) Seul', 'C) Tokyo', 'D) Kyoto'], a: 'C' },
    { q: 'Quanti continenti ci sono sulla Terra?', o: ['A) 5', 'B) 6', 'C) 7', 'D) 8'], a: 'C' },
    { q: 'Chi ha dipinto la Gioconda?', o: ['A) Michelangelo', 'B) Leonardo da Vinci', 'C) Raffaello', 'D) Donatello'], a: 'B' },
    { q: 'Qual è il pianeta più vicino al Sole?', o: ['A) Venere', 'B) Marte', 'C) Mercurio', 'D) Giove'], a: 'C' },
    { q: 'Qual è l\'elemento chimico con simbolo O?', o: ['A) Oro', 'B) Ossigeno', 'C) Osmio', 'D) Argento'], a: 'B' },
    { q: 'In che anno è stato inventato il primo iPhone?', o: ['A) 2005', 'B) 2007', 'C) 2009', 'D) 2010'], a: 'B' },
    { q: 'Qual è il fiume più lungo d\'Italia?', o: ['A) Tevere', 'B) Arno', 'C) Po', 'D) Adige'], a: 'C' },
    { q: 'Quanti giocatori ha una squadra di calcio in campo?', o: ['A) 9', 'B) 10', 'C) 11', 'D) 12'], a: 'C' },
    { q: 'Qual è il mammifero più grande del mondo?', o: ['A) Elefante africano', 'B) Balenottera azzurra', 'C) Orca', 'D) Giraffa'], a: 'B' },
    { q: 'Chi è il protagonista di "One Piece"?', o: ['A) Naruto', 'B) Goku', 'C) Luffy', 'D) Ichigo'], a: 'C' },
    { q: 'Quale gas è più abbondante nell\'atmosfera terrestre?', o: ['A) Ossigeno', 'B) Anidride carbonica', 'C) Azoto', 'D) Elio'], a: 'C' },
    { q: 'Qual è la capitale della Spagna?', o: ['A) Barcellona', 'B) Madrid', 'C) Siviglia', 'D) Valencia'], a: 'B' },
    { q: 'Quanti minuti ci sono in un giorno intero?', o: ['A) 1200', 'B) 1440', 'C) 1600', 'D) 1800'], a: 'B' },
    { q: 'Chi ha scritto "La Divina Commedia"?', o: ['A) Petrarca', 'B) Boccaccio', 'C) Dante Alighieri', 'D) Manzoni'], a: 'C' },
    { q: 'Qual è il videogioco più venduto di sempre?', o: ['A) Tetris', 'B) GTA V', 'C) Minecraft', 'D) Fortnite'], a: 'C' },
    { q: 'Che cosa misura il sismografo?', o: ['A) Il vento', 'B) I terremoti', 'C) La pressione', 'D) La temperatura'], a: 'B' },
    { q: 'Qual è la montagna più alta della Terra?', o: ['A) K2', 'B) Monte Bianco', 'C) Everest', 'D) Kilimangiaro'], a: 'C' },
    { q: 'In che paese è nata la pizza Margherita?', o: ['A) Francia', 'B) Spagna', 'C) Italia', 'D) Grecia'], a: 'C' },
    { q: 'Quale pianeta è conosciuto come il "Pianeta Rosso"?', o: ['A) Venere', 'B) Marte', 'C) Saturno', 'D) Nettuno'], a: 'B' },
    { q: 'Quanti lati ha un ettagono?', o: ['A) 5', 'B) 6', 'C) 7', 'D) 8'], a: 'C' },
    { q: 'Quale azienda ha creato il sistema operativo Android?', o: ['A) Apple', 'B) Google', 'C) Microsoft', 'D) Samsung'], a: 'B' },
    { q: 'Qual è la lingua più parlata come prima lingua al mondo?', o: ['A) Inglese', 'B) Spagnolo', 'C) Cinese mandarino', 'D) Arabo'], a: 'C' },
    { q: 'Quanti secondi ci sono in un\'ora?', o: ['A) 600', 'B) 1800', 'C) 3600', 'D) 7200'], a: 'C' },
    { q: 'Chi ha scoperto la legge di gravitazione universale?', o: ['A) Einstein', 'B) Galileo', 'C) Newton', 'D) Tesla'], a: 'C' },
    { q: 'Qual è la capitale della Germania?', o: ['A) Monaco', 'B) Amburgo', 'C) Berlino', 'D) Francoforte'], a: 'C' }
];

// Stato in memoria + salvataggio locale JSON
let economyData = { users: {}, robProtected: [], recentRobberies: {} };
const activeQuizzes = new Map(); // chatJid -> { q, o, a, reward, expiresAt }

function loadEconomy() {
    try {
        if (fs.existsSync(ECONOMY_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(ECONOMY_FILE, 'utf8'));
            if (parsed && typeof parsed.users === 'object') {
                economyData = {
                    users: parsed.users,
                    robProtected: Array.isArray(parsed.robProtected) ? parsed.robProtected : [],
                    recentRobberies: (parsed.recentRobberies && typeof parsed.recentRobberies === 'object') ? parsed.recentRobberies : {}
                };
            }
        }
    } catch (e) {}
}

function saveEconomy() {
    try {
        fs.writeFileSync(ECONOMY_FILE, JSON.stringify(economyData, null, 2));
    } catch (e) {}
}

loadEconomy();

function normalizeUserKey(jid) {
    const clean = String(jid || '').split(':')[0].replace(/[^0-9]/g, '');
    return clean ? `${clean}@s.whatsapp.net` : String(jid || '');
}

function isRobProtected(jid) {
    if (!jid || !Array.isArray(economyData.robProtected)) return false;
    const key = normalizeUserKey(jid);
    const digits = key.replace(/[^0-9]/g, '');
    if (!digits) return false;
    return economyData.robProtected.some(entry => normalizeUserKey(entry).replace(/[^0-9]/g, '') === digits);
}

function getUser(jid) {
    const key = normalizeUserKey(jid);
    if (!economyData.users[key]) {
        economyData.users[key] = {
            wallet: 500, // bonus di benvenuto finto
            bank: 0,
            lastDaily: 0,
            lastWork: 0,
            lastRob: 0,
            shieldUntil: 0,
            luckyUntil: 0,
            wins: 0,
            items: {}
        };
        saveEconomy();
    }
    return { key, data: economyData.users[key] };
}

function formatCoins(n) {
    return `${Math.floor(n).toLocaleString('it-IT')} 💰`;
}

function formatRemaining(ms) {
    const totalSec = Math.max(1, Math.ceil(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

export const ECONOMY_COMMANDS = [
    'giochi', 'economia', 'menugiochi',
    'protezione-rapina',
    'soldi', 'saldo', 'portafoglio',
    'daily',
    'lavora',
    'rapina',
    'polizia',
    'deposita',
    'preleva',
    'paga',
    'quiz',
    'rispondi',
    'scommessa',
    'classifica', 'ricchi',
    'negozio', 'shop',
    'compra',
    ...MINIGAME_COMMANDS
];

export const ECONOMY_MENU_SECTION =
`🎮 *GIOCHI ED ECONOMIA (SOLDI FINTI)*\n\n` +
`- giochi (o economia / menugiochi) — Mostra solo questa lista giochi\n\n` +
`- soldi (o saldo / portafoglio) — Mostra monete finte, banca, scudo e oggetti\n\n` +
`- daily — Riscatta il bonus giornaliero (ogni 24 ore)\n\n` +
`- lavora — Svolgi un lavoro casuale e guadagna monete finte\n\n` +
`- rapina @utente — Tenta una rapina nel gruppo (occhio alla polizia e a protezione-rapina!)\n\n` +
`- polizia @utente (o <numero>) — Chiama la polizia per salvare chi è stato rapinato (entro 30 min)\n\n` +
`- protezione-rapina [on/off] @utente — Protegge o sblocca un utente dalle rapine in gruppi e chat privata (solo owner)\n\n` +
`- deposita [somma | tutto] — Metti le monete al sicuro in banca\n\n` +
`- preleva [somma | tutto] — Preleva le monete dalla banca\n\n` +
`- paga @utente [somma] — Invia monete finte a un amico\n\n` +
`- quiz — Avvia una domanda a scelta multipla (A/B/C/D)\n\n` +
`- rispondi [A/B/C/D] — Rispondi al quiz attivo e vinci monete\n\n` +
`- scommessa [somma] [testa/croce] — Punta monete sul lancio della moneta\n\n` +
`- classifica (o ricchi) — Top 10 dei più ricchi (portafoglio + banca)\n\n` +
`- negozio (o shop) — Vedi gli oggetti e i potenziamenti acquistabili\n\n` +
`- compra [oggetto] — Compra uno scudo, fortuna o oggetto VIP\n\n` +
`${MINIGAME_MENU_SECTION}\n\n` +
`- giochi on/off — Attiva o disattiva i giochi in questo gruppo (admin/owner)`;

export async function executeEconomy(command, ctx) {
    const { sock, chatJid, sender, isGroup, args, targetMention, isOwner, config, sendHumanMessage, saveBotState } = ctx;

    // Lista dedicata giochi (sempre disponibile)
    if (['giochi', 'economia', 'menugiochi'].includes(command)) {
        const sub = args[1]?.toLowerCase();
        if (sub === 'on' || sub === 'off') {
            if (!isGroup) {
                await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* `giochi on/off` può essere usato solo dentro un gruppo.");
                return true;
            }
            if (!isOwner(sender, sock)) {
                try {
                    const metadata = await sock.groupMetadata(chatJid);
                    const senderNum = sender.replace(/[^0-9]/g, '');
                    const part = metadata.participants.find(p => p.id.replace(/[^0-9]/g, '') === senderNum);
                    const isAdmin = part && (part.admin === 'admin' || part.admin === 'superadmin');
                    if (!isAdmin) {
                        await sendHumanMessage(sock, chatJid, "⛔ Solo gli admin del gruppo o l'owner possono attivare/disattivare i giochi.");
                        return true;
                    }
                } catch (e) {
                    await sendHumanMessage(sock, chatJid, "⛔ Non hai i permessi per cambiare questa impostazione.");
                    return true;
                }
            }
            config.gamesEnabled = (sub === 'on');
            if (saveBotState) saveBotState();
            await sendHumanMessage(sock, chatJid, `🎮 Giochi ed economia *${config.gamesEnabled ? 'attivati' : 'disattivati'}* in questo gruppo.`);
            return true;
        }

        await sendHumanMessage(sock, chatJid, ECONOMY_MENU_SECTION);
        return true;
    }

    // Comando dedicato protezione-rapina (funziona sia nei gruppi che in chat privata, solo owner)
    if (command === 'protezione-rapina') {
        if (!isOwner(sender, sock)) {
            await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* Solo l'owner del bot può attivare o rimuovere `protezione-rapina`.");
            return true;
        }
        const firstArg = args[1]?.toLowerCase();
        const isExplicitMode = firstArg === 'on' || firstArg === 'off';
        const mode = isExplicitMode ? firstArg : 'on';

        let rawTarget = null;
        if (isExplicitMode) {
            const candidate = args[2];
            if (targetMention && targetMention.replace(/[^0-9]/g, '').length >= 6) {
                rawTarget = targetMention;
            } else if (candidate) {
                const digits = candidate.replace(/[^0-9]/g, '');
                if (digits.length >= 6) rawTarget = `${digits}@s.whatsapp.net`;
            }
        } else if (targetMention && targetMention.replace(/[^0-9]/g, '').length >= 6) {
            rawTarget = targetMention;
        } else if (args[1]) {
            const digits = args[1].replace(/[^0-9]/g, '');
            if (digits.length >= 6) rawTarget = `${digits}@s.whatsapp.net`;
        }

        if (!rawTarget) {
            await sendHumanMessage(
                sock,
                chatJid,
                "⚠️ Uso corretto:\n• `protezione-rapina @utente`\n• `protezione-rapina on @utente`\n• `protezione-rapina off @utente`\n• `protezione-rapina 393331234567` (anche in chat privata)"
            );
            return true;
        }

        const key = normalizeUserKey(rawTarget);
        const num = key.split('@')[0];
        if (!Array.isArray(economyData.robProtected)) economyData.robProtected = [];

        if (mode === 'on') {
            if (!isRobProtected(key)) {
                economyData.robProtected.push(key);
                saveEconomy();
            }
            await sendHumanMessage(
                sock,
                chatJid,
                `🛡️ *Protezione rapina attivata!*\n\nDa questo momento @${num} è protetto tramite \`protezione-rapina\`: nessuno potrà rubargli monete finte nei gruppi.`,
                { mentions: [key] }
            );
        } else {
            economyData.robProtected = economyData.robProtected.filter(
                entry => normalizeUserKey(entry).replace(/[^0-9]/g, '') !== num
            );
            saveEconomy();
            await sendHumanMessage(
                sock,
                chatJid,
                `⚠️ *Protezione rapina rimossa!*\n\n@${num} non è più coperto da \`protezione-rapina\`.`,
                { mentions: [key] }
            );
        }
        return true;
    }

    if (!ECONOMY_COMMANDS.includes(command)) return false;

    if (isGroup && config.gamesEnabled === false) {
        await sendHumanMessage(sock, chatJid, "🎮 I giochi sono al momento disattivati in questo gruppo. Un admin può riattivarli con `giochi on`.");
        return true;
    }

    const now = Date.now();
    const { key: userKey, data: user } = getUser(sender);

    switch (command) {
        case 'soldi':
        case 'saldo':
        case 'portafoglio': {
            const targetJid = targetMention || sender;
            const { key: tKey, data: tUser } = getUser(targetJid);
            const total = tUser.wallet + tUser.bank;
            const shieldActive = tUser.shieldUntil > now ? `🛡️ Attivo (${formatRemaining(tUser.shieldUntil - now)})` : 'Nessuno';
            const luckyActive = tUser.luckyUntil > now ? `🍀 x2 Attivo (${formatRemaining(tUser.luckyUntil - now)})` : 'Nessuno';
            const ownedItems = Object.entries(tUser.items || {})
                .filter(([, count]) => count > 0)
                .map(([id, count]) => `${id} (x${count})`);

            let msg = `👛 *Saldo di @${tKey.split('@')[0]}* _(monete finte)_\n\n` +
                `• Portafoglio: *${formatCoins(tUser.wallet)}*\n` +
                `• Banca: *${formatCoins(tUser.bank)}*\n` +
                `• Totale: *${formatCoins(total)}*\n` +
                `• Quiz vinti: *${tUser.wins || 0}*\n` +
                `• Scudo anti-rapina: ${shieldActive}\n` +
                `• Fortuna: ${luckyActive}`;
            if (ownedItems.length > 0) {
                msg += `\n• Oggetti: ${ownedItems.join(', ')}`;
            }
            await sendHumanMessage(sock, chatJid, msg, { mentions: [tKey] });
            return true;
        }

        case 'daily': {
            const elapsed = now - (user.lastDaily || 0);
            if (elapsed < DAILY_COOLDOWN) {
                await sendHumanMessage(sock, chatJid, `⏳ Hai già riscattato il bonus giornaliero! Torna tra *${formatRemaining(DAILY_COOLDOWN - elapsed)}*.`);
                return true;
            }
            const reward = randInt(500, 800);
            user.wallet += reward;
            user.lastDaily = now;
            saveEconomy();
            await sendHumanMessage(sock, chatJid, `🎁 *Bonus giornaliero riscattato!*\nHai ricevuto *${formatCoins(reward)}*.\nPortafoglio attuale: *${formatCoins(user.wallet)}*`);
            return true;
        }

        case 'lavora': {
            const elapsed = now - (user.lastWork || 0);
            if (elapsed < WORK_COOLDOWN) {
                await sendHumanMessage(sock, chatJid, `⏳ Riposa un attimo! Potrai lavorare di nuovo tra *${formatRemaining(WORK_COOLDOWN - elapsed)}*.`);
                return true;
            }
            const job = JOBS[randInt(0, JOBS.length - 1)];
            let reward = randInt(job.min, job.max);
            const hasLuck = user.luckyUntil > now;
            if (hasLuck) reward *= 2;
            user.wallet += reward;
            user.lastWork = now;
            saveEconomy();
            await sendHumanMessage(
                sock,
                chatJid,
                `💼 Hai lavorato come *${job.name}* e hai guadagnato *${formatCoins(reward)}*${hasLuck ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`
            );
            return true;
        }

        case 'rapina': {
            if (!isGroup) {
                await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* Puoi usare `rapina` solo all'interno di un gruppo.");
                return true;
            }
            if (!targetMention) {
                await sendHumanMessage(sock, chatJid, "⚠️ Tagga la persona da provare a rapinare!\nEsempio: `rapina @utente`");
                return true;
            }
            const { key: victimKey, data: victim } = getUser(targetMention);
            if (victimKey === userKey) {
                await sendHumanMessage(sock, chatJid, "😅 Non puoi rapinare te stesso!");
                return true;
            }
            if (isRobProtected(victimKey)) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `⛔ *ERRORE DI SISTEMA [COD. 403-BLINDO]:*\nImpossibile avviare la rapina contro @${victimKey.split('@')[0]}! Questo utente è coperto da \`protezione-rapina\` attiva: il tentativo è stato bloccato e il suo portafoglio è al sicuro.`,
                    { mentions: [victimKey] }
                );
                return true;
            }
            const elapsed = now - (user.lastRob || 0);
            if (elapsed < ROB_COOLDOWN) {
                await sendHumanMessage(sock, chatJid, `⏳ Sei ancora ricercato! Aspetta *${formatRemaining(ROB_COOLDOWN - elapsed)}* prima di un'altra rapina.`);
                return true;
            }
            if (victim.shieldUntil > now) {
                user.lastRob = now;
                saveEconomy();
                await sendHumanMessage(sock, chatJid, `🛡️ @${victimKey.split('@')[0]} ha lo *Scudo Anti-Rapina* attivo! Rapina fallita.`, { mentions: [victimKey] });
                return true;
            }
            if (victim.wallet < 100) {
                await sendHumanMessage(sock, chatJid, `😕 @${victimKey.split('@')[0]} ha meno di 100 monete nel portafoglio, non ne vale la pena!`, { mentions: [victimKey] });
                return true;
            }

            user.lastRob = now;
            const success = Math.random() < 0.5;
            if (success) {
                const maxSteal = Math.max(50, Math.floor(victim.wallet * 0.35));
                const stolen = randInt(50, maxSteal);
                victim.wallet = Math.max(0, victim.wallet - stolen);
                user.wallet += stolen;
                if (!economyData.recentRobberies || typeof economyData.recentRobberies !== 'object') {
                    economyData.recentRobberies = {};
                }
                economyData.recentRobberies[victimKey] = {
                    robberKey: userKey,
                    victimKey,
                    amount: stolen,
                    ts: now,
                    rescued: false
                };
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🦹 *Rapina riuscita!* @${userKey.split('@')[0]} ha rubato *${formatCoins(stolen)}* a @${victimKey.split('@')[0]}!\n\n🚓 Qualcuno può intervenire entro 30 minuti con: \`polizia @${victimKey.split('@')[0]}\` (o il numero).`,
                    { mentions: [userKey, victimKey] }
                );
            } else {
                const fine = Math.min(user.wallet, randInt(100, 280));
                user.wallet = Math.max(0, user.wallet - fine);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🚓 *Beccato dalla polizia!* Rapina fallita: @${userKey.split('@')[0]} paga una multa finta di *${formatCoins(fine)}*.`,
                    { mentions: [userKey] }
                );
            }
            return true;
        }

        case 'polizia': {
            if (!economyData.recentRobberies || typeof economyData.recentRobberies !== 'object') {
                economyData.recentRobberies = {};
            }

            // Determina la vittima da @menzione oppure numero di telefono
            let rawVictim = targetMention || null;
            if (!rawVictim) {
                const restDigits = args.slice(1).join('').replace(/[^0-9]/g, '');
                if (restDigits.length >= 6) {
                    rawVictim = `${restDigits}@s.whatsapp.net`;
                }
            }

            if (!rawVictim) {
                const activeList = Object.values(economyData.recentRobberies)
                    .filter(r => r && !r.rescued && (now - (r.ts || 0)) <= POLICE_RESCUE_WINDOW)
                    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

                if (activeList.length === 0) {
                    await sendHumanMessage(
                        sock,
                        chatJid,
                        `🚓 *SEZIONE POLIZIA*\n\nAl momento non ci sono rapine recenti da fermare (entro 30 minuti).\n\nUso:\n\`polizia @utente\` oppure \`polizia 393531234567\``
                    );
                    return true;
                }

                const mentions = activeList.map(r => r.victimKey);
                let text = `🚓 *SEZIONE POLIZIA — RAPINE RECENTI*\n\n`;
                for (const r of activeList) {
                    const leftMs = POLICE_RESCUE_WINDOW - (now - r.ts);
                    text += `• @${r.victimKey.split('@')[0]} — rubate *${formatCoins(r.amount)}* (scade tra ${formatRemaining(leftMs)})\n`;
                }
                text += `\nUsa \`polizia @utente\` o \`polizia <numero>\` per salvarli!`;
                await sendHumanMessage(sock, chatJid, text, { mentions });
                return true;
            }

            const victimKey = normalizeUserKey(rawVictim);
            const victimDigits = victimKey.replace(/[^0-9]/g, '');
            const matchedEntryKey = Object.keys(economyData.recentRobberies).find(k =>
                normalizeUserKey(k).replace(/[^0-9]/g, '') === victimDigits
            );
            const record = matchedEntryKey ? economyData.recentRobberies[matchedEntryKey] : null;

            if (!record) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🚓 Nessuna rapina recente trovata per @${victimKey.split('@')[0]}.`,
                    { mentions: [victimKey] }
                );
                return true;
            }

            if (record.rescued) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `✅ @${victimKey.split('@')[0]} è già stato salvato dalla polizia!`,
                    { mentions: [victimKey] }
                );
                return true;
            }

            if (now - (record.ts || 0) > POLICE_RESCUE_WINDOW) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `⏳ Troppo tardi! Sono passati più di 30 minuti dalla rapina subita da @${victimKey.split('@')[0]}. Il ladro è scappato.`,
                    { mentions: [victimKey] }
                );
                return true;
            }

            const { key: robberKey, data: robber } = getUser(record.robberKey);
            const { key: savedVictimKey, data: victim } = getUser(record.victimKey);

            if (userKey === robberKey) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🤨 @${userKey.split('@')[0]}, non puoi chiamare la polizia contro te stesso dopo la rapina!`,
                    { mentions: [userKey] }
                );
                return true;
            }

            const refundAmount = Math.max(0, Number(record.amount) || 0);
            const extraFine = randInt(50, 150);
            let totalToTake = refundAmount + extraFine;

            const takenFromWallet = Math.min(robber.wallet, totalToTake);
            robber.wallet -= takenFromWallet;
            totalToTake -= takenFromWallet;

            const takenFromBank = Math.min(robber.bank, totalToTake);
            robber.bank -= takenFromBank;
            const totalTaken = takenFromWallet + takenFromBank;
            const actualFine = Math.max(0, totalTaken - refundAmount);

            victim.wallet += refundAmount;

            let heroBonus = 0;
            if (userKey !== savedVictimKey) {
                heroBonus = 50;
                user.wallet += heroBonus;
            }

            record.rescued = true;
            record.rescuedBy = userKey;
            record.rescuedAt = now;
            saveEconomy();

            const mentions = Array.from(new Set([userKey, savedVictimKey, robberKey]));
            let msg = `🚨 *POLIZIA INTERVENUTA!*\n\n`;
            msg += `@${userKey.split('@')[0]} ha salvato @${savedVictimKey.split('@')[0]}!\n`;
            msg += `• Il ladro @${robberKey.split('@')[0]} è stato fermato e ha perso *${formatCoins(totalTaken)}* (refurtiva + multa finta di *${formatCoins(actualFine)}*).\n`;
            msg += `• Restituiti *${formatCoins(refundAmount)}* nel portafoglio di @${savedVictimKey.split('@')[0]}.`;
            if (heroBonus > 0) {
                msg += `\n• Ricompensa civica per @${userKey.split('@')[0]}: *+${formatCoins(heroBonus)}*!`;
            }

            await sendHumanMessage(sock, chatJid, msg, { mentions });
            return true;
        }

        case 'deposita': {
            const raw = args[1]?.toLowerCase();
            if (!raw) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `deposita [somma]` oppure `deposita tutto`");
                return true;
            }
            const amount = raw === 'tutto' ? user.wallet : parseInt(raw, 10);
            if (isNaN(amount) || amount <= 0 || amount > user.wallet) {
                await sendHumanMessage(sock, chatJid, `⚠️ Importo non valido. Nel portafoglio hai *${formatCoins(user.wallet)}*.`);
                return true;
            }
            user.wallet -= amount;
            user.bank += amount;
            saveEconomy();
            await sendHumanMessage(sock, chatJid, `🏦 Depositati *${formatCoins(amount)}* in banca.\n• Portafoglio: *${formatCoins(user.wallet)}*\n• Banca: *${formatCoins(user.bank)}*`);
            return true;
        }

        case 'preleva': {
            const raw = args[1]?.toLowerCase();
            if (!raw) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `preleva [somma]` oppure `preleva tutto`");
                return true;
            }
            const amount = raw === 'tutto' ? user.bank : parseInt(raw, 10);
            if (isNaN(amount) || amount <= 0 || amount > user.bank) {
                await sendHumanMessage(sock, chatJid, `⚠️ Importo non valido. In banca hai *${formatCoins(user.bank)}*.`);
                return true;
            }
            user.bank -= amount;
            user.wallet += amount;
            saveEconomy();
            await sendHumanMessage(sock, chatJid, `💵 Prelevati *${formatCoins(amount)}* dalla banca.\n• Portafoglio: *${formatCoins(user.wallet)}*\n• Banca: *${formatCoins(user.bank)}*`);
            return true;
        }

        case 'paga': {
            if (!targetMention) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `paga @utente [somma]`");
                return true;
            }
            const amount = parseInt(args[args.length - 1], 10);
            if (isNaN(amount) || amount <= 0 || amount > user.wallet) {
                await sendHumanMessage(sock, chatJid, `⚠️ Importo non valido. Nel portafoglio hai *${formatCoins(user.wallet)}*.`);
                return true;
            }
            const { key: destKey, data: dest } = getUser(targetMention);
            if (destKey === userKey) {
                await sendHumanMessage(sock, chatJid, "😅 Non puoi pagare te stesso!");
                return true;
            }
            user.wallet -= amount;
            dest.wallet += amount;
            saveEconomy();
            await sendHumanMessage(
                sock,
                chatJid,
                `💸 @${userKey.split('@')[0]} ha inviato *${formatCoins(amount)}* a @${destKey.split('@')[0]}!`,
                { mentions: [userKey, destKey] }
            );
            return true;
        }

        case 'quiz': {
            const existing = activeQuizzes.get(chatJid);
            if (existing && existing.expiresAt > now) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `❓ C'è già un quiz attivo!\n\n*${existing.q}*\n${existing.o.join('\n')}\n\nRispondi con \`rispondi A\`, \`B\`, \`C\` o \`D\`.`
                );
                return true;
            }
            const picked = QUIZ_QUESTIONS[randInt(0, QUIZ_QUESTIONS.length - 1)];
            activeQuizzes.set(chatJid, {
                ...picked,
                reward: 300,
                expiresAt: now + QUIZ_TIMEOUT
            });
            await sendHumanMessage(
                sock,
                chatJid,
                `🧠 *QUIZ! (Premio: 300 monete finte)*\n\n*${picked.q}*\n\n${picked.o.join('\n')}\n\nScrivi \`rispondi A\`, \`B\`, \`C\` o \`D\` (tempo: 2 minuti).`
            );
            return true;
        }

        case 'rispondi': {
            const quiz = activeQuizzes.get(chatJid);
            if (!quiz || quiz.expiresAt <= now) {
                activeQuizzes.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "⚠️ Nessun quiz attivo al momento! Avviane uno con `quiz`.");
                return true;
            }
            const answer = (args[1] || '').trim().toUpperCase().replace(/[^A-D]/g, '').slice(0, 1);
            if (!answer) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `rispondi A`, `rispondi B`, `rispondi C` oppure `rispondi D`");
                return true;
            }
            if (answer === quiz.a) {
                let reward = quiz.reward;
                const hasLuck = user.luckyUntil > now;
                if (hasLuck) reward *= 2;
                user.wallet += reward;
                user.wins = (user.wins || 0) + 1;
                activeQuizzes.delete(chatJid);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎉 *RISPOSTA ESATTA!* Bravo @${userKey.split('@')[0]}!\nLa risposta era *${quiz.a}*. Hai vinto *${formatCoins(reward)}*${hasLuck ? ' (🍀 bonus x2!)' : ''}!`,
                    { mentions: [userKey] }
                );
            } else {
                await sendHumanMessage(sock, chatJid, `❌ Risposta *${answer}* sbagliata! Riprova o lascia provare qualcun altro.`);
            }
            return true;
        }

        case 'scommessa': {
            const amount = parseInt(args[1], 10);
            const choice = (args[2] || '').toLowerCase();
            if (isNaN(amount) || amount <= 0 || !['testa', 'croce'].includes(choice)) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `scommessa [somma] [testa/croce]`\nEsempio: `scommessa 100 testa`");
                return true;
            }
            if (amount > user.wallet) {
                await sendHumanMessage(sock, chatJid, `⚠️ Non hai abbastanza monete nel portafoglio (*${formatCoins(user.wallet)}*).`);
                return true;
            }
            const outcome = Math.random() < 0.5 ? 'testa' : 'croce';
            if (outcome === choice) {
                user.wallet += amount;
                saveEconomy();
                await sendHumanMessage(sock, chatJid, `🪙 È uscito *${outcome}*! Hai *VINTO* *${formatCoins(amount)}*!\nPortafoglio: *${formatCoins(user.wallet)}*`);
            } else {
                user.wallet -= amount;
                saveEconomy();
                await sendHumanMessage(sock, chatJid, `🪙 È uscito *${outcome}*. Hai perso *${formatCoins(amount)}*.\nPortafoglio: *${formatCoins(user.wallet)}*`);
            }
            return true;
        }

        case 'classifica':
        case 'ricchi': {
            const entries = Object.entries(economyData.users)
                .map(([jid, d]) => ({ jid, total: (d.wallet || 0) + (d.bank || 0) }))
                .sort((a, b) => b.total - a.total)
                .slice(0, 10);

            if (entries.length === 0) {
                await sendHumanMessage(sock, chatJid, "🏆 Nessun giocatore registrato ancora! Prova `daily` o `lavora`.");
                return true;
            }
            const medals = ['🥇', '🥈', '🥉'];
            let out = `🏆 *CLASSIFICA PIÙ RICCHI (monete finte)*\n\n`;
            entries.forEach((e, idx) => {
                const prefix = medals[idx] || `${idx + 1}.`;
                out += `${prefix} @${e.jid.split('@')[0]} — *${formatCoins(e.total)}*\n`;
            });
            await sendHumanMessage(sock, chatJid, out, { mentions: entries.map(e => e.jid) });
            return true;
        }

        case 'negozio':
        case 'shop': {
            let out = `🛒 *NEGOZIO (monete finte)*\n\n`;
            SHOP_ITEMS.forEach(item => {
                out += `• \`${item.id}\` — *${item.name}* — *${formatCoins(item.price)}*\n\n`;
            });
            out += `Per acquistare scrivi: \`compra [id]\` (es. \`compra scudo\`)`;
            await sendHumanMessage(sock, chatJid, out);
            return true;
        }

        case 'compra': {
            const itemId = (args[1] || '').toLowerCase().trim();
            const item = SHOP_ITEMS.find(i => i.id === itemId);
            if (!item) {
                await sendHumanMessage(sock, chatJid, "⚠️ Oggetto non trovato! Scrivi `negozio` per vedere la lista.");
                return true;
            }
            if (user.wallet < item.price) {
                await sendHumanMessage(sock, chatJid, `⚠️ Non hai abbastanza monete nel portafoglio! Ti servono *${formatCoins(item.price)}*, hai *${formatCoins(user.wallet)}*.`);
                return true;
            }
            user.wallet -= item.price;
            if (item.id === 'scudo') {
                user.shieldUntil = Math.max(user.shieldUntil || 0, now) + item.durationMs;
            } else if (item.id === 'fortuna') {
                user.luckyUntil = Math.max(user.luckyUntil || 0, now) + item.durationMs;
            } else {
                user.items = user.items || {};
                user.items[item.id] = (user.items[item.id] || 0) + 1;
            }
            saveEconomy();
            await sendHumanMessage(sock, chatJid, `✅ Hai comprato *${item.name}* per *${formatCoins(item.price)}*!\nPortafoglio rimanente: *${formatCoins(user.wallet)}*`);
            return true;
        }
    }

    return executeMinigame(command, {
        ...ctx,
        userKey,
        user,
        now,
        getUser,
        saveEconomy,
        formatCoins,
        formatRemaining,
        randInt
    });
}
