import { GoogleGenAI } from '@google/genai';
import fs from 'fs';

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
    return process.env.GEMINI_API_KEY || '';
}

export const EYE_GUARD_COMMANDS = ['eyeguard'];

export const EYE_GUARD_MENU =
`- eyeguard [@utente | <numero>] — Attiva la protezione IA mirata su un utente\n\n` +
`- eyeguard off [@utente | <numero>] — Disattiva la protezione IA mirata su un utente`;

export async function evaluateInsultWithGemini(messageText) {
    const apiKey = getApiKey();
    if (!apiKey) {
        console.warn('⚠️ EyeGuard: nessuna chiave API Gemini trovata.');
        return false;
    }

    try {
        const ai = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });

        const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            system_instruction: 'Sei un filtro di moderazione per chat WhatsApp. Devi valutare severamente se un messaggio contiene insulti pesanti, offese gravi, minacce o turpiloquio tossico.',
            input: `Analizza questo messaggio inviato in un gruppo:\n"${messageText}"\n\nContiene insulti pesanti, offese gravi o attacchi tossici verso qualcuno? Rispondi ESCLUSIVAMENTE con la parola SI oppure NO.`,
            store: false
        });

        const answer = String(interaction.outputs?.[0]?.text || interaction.text || '').trim().toUpperCase();
        console.log(`🛡️ EyeGuard check ("${messageText}") -> Gemini response: "${answer}"`);
        return answer.includes('SI');
    } catch (e) {
        console.error('❌ EyeGuard Gemini evaluation error:', e);
        return false;
    }
}

export async function executeEyeGuardCommand(command, ctx) {
    if (!EYE_GUARD_COMMANDS.includes(command)) return false;

    const { sock, chatJid, sender, isGroup, args, targetMention, isOwner, config, sendHumanMessage, saveBotState } = ctx;

    if (!isGroup) {
        await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* `eyeguard` può essere usato solo all'interno di un gruppo.");
        return true;
    }

    if (!isOwner(sender, sock)) {
        await sendHumanMessage(sock, chatJid, "⛔ Solo l'owner o i co-owner possono gestire `eyeguard`.");
        return true;
    }

    if (!config.eyeGuardUsers) {
        config.eyeGuardUsers = new Set();
    }

    const sub = (args[1] || '').toLowerCase();
    const isOff = sub === 'off';
    const targetArgIndex = isOff ? 2 : 1;
    const rawTarget = targetMention || args[targetArgIndex];

    let targetJid = '';
    if (rawTarget) {
        const cleanNum = rawTarget.replace(/[^0-9]/g, '');
        if (cleanNum.length >= 6) {
            targetJid = `${cleanNum}@s.whatsapp.net`;
        }
    }

    if (!targetJid) {
        const activeList = Array.from(config.eyeGuardUsers);
        let out = `👁️ *EYEGUARD (Protezione IA Mirata)*\n\n`;
        if (activeList.length === 0) {
            out += `Nessun utente sotto sorveglianza EyeGuard in questo gruppo.\n\n`;
        } else {
            out += `Utenti sotto sorveglianza:\n`;
            activeList.forEach(jid => {
                out += `• @${jid.split('@')[0]}\n`;
            });
            out += `\n`;
        }
        out += `Uso:\n- \`eyeguard @utente\` (o numero)\n- \`eyeguard off @utente\` (o numero)`;
        await sendHumanMessage(sock, chatJid, out, { mentions: activeList });
        return true;
    }

    const targetNum = targetJid.split('@')[0];

    if (isOff) {
        config.eyeGuardUsers.delete(targetJid);
        if (saveBotState) saveBotState();
        await sendHumanMessage(
            sock,
            chatJid,
            `✅ EyeGuard disattivato per @${targetNum}. L'utente non è più sotto sorveglianza mirata.`,
            { mentions: [targetJid] }
        );
        return true;
    }

    config.eyeGuardUsers.add(targetJid);
    if (saveBotState) saveBotState();

    await sendHumanMessage(
        sock,
        chatJid,
        `👁️🟢 EyeGuard *attivato* per @${targetNum}!\nSe questo utente pubblicherà insulti pesanti o tossici, Gemini lo bannerà istantaneamente e in silenzio.`,
        { mentions: [targetJid] }
    );
    return true;
}

export async function handleEyeGuardMessage(ctx) {
    const { sock, m, chatJid, sender, messageText, isGroup, isOwner, config } = ctx;
    if (!isGroup || !messageText || !config?.eyeGuardUsers || config.eyeGuardUsers.size === 0) return false;
    if (m?.key?.fromMe) return false;
    if (isOwner(sender, sender.includes('@s.whatsapp.net') ? sender : (sock.user?.id ? sock.user.id.split(':')[0] + '@s.whatsapp.net' : ""))) return false;

    const senderClean = String(sender || '').split('@')[0].replace(/[^0-9]/g, '');
    const isWatched = Array.from(config.eyeGuardUsers).some(jid =>
        jid.replace(/[^0-9]/g, '') === senderClean
    );

    if (!isWatched) return false;
    if (messageText.length < 2) return false;

    console.log(`👁️ EyeGuard inspecting message from watched user @${senderClean}: "${messageText}"`);

    const isToxic = await evaluateInsultWithGemini(messageText);
    if (!isToxic) return false;

    console.log(`🚨 EyeGuard detected toxic insult from @${senderClean}. Executing silent ban...`);

    try {
        await sock.sendMessage(chatJid, { delete: m.key });
    } catch (e) {}

    try {
        await sock.groupParticipantsUpdate(chatJid, [sender], "remove");
    } catch (e) {}

    return true;
}
