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
    return '';
}

export const AI_GUARD_COMMANDS = ['aiguard', 'guardiaia', 'guardia'];

export const AI_GUARD_MENU =
`- aiguard on/off — Attiva la Guardia IA di Gemini: banna istantaneamente e silenziosamente chi insulta pesantemente`;

/**
 * Valuta con Gemini se un messaggio contiene insulti gravi, bullismo o minacce dirette verso qualcuno.
 * Restituisce true se l'utente deve essere bannato istantaneamente.
 */
export async function evaluateInsultWithGemini(messageText) {
    const apiKey = getApiKey();
    if (!apiKey) return false;

    try {
        const ai = new GoogleGenAI({ apiKey });
        const prompt =
            `Analizza il seguente messaggio inviato in una chat di gruppo WhatsApp.\n` +
            `Determina se il messaggio contiene insulti pesanti, offese gravi, bullismo o minacce dirette rivolte a una o più persone.\n` +
            `Rispondi ESCLUSIVAMENTE con la parola "SI" se è un insulto grave/tossico/minaccioso, oppure "NO" se è un linguaggio normale o conversazione comune.\n\n` +
            `Messaggio: "${messageText}"`;

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt
        });

        const answer = response.text ? response.text.trim().toUpperCase() : '';
        return answer.includes('SI');
    } catch (e) {
        return false;
    }
}

/**
 * Gestisce il comando `aiguard` (attivabile solo da owner o co-owner).
 */
export async function executeAiGuardCommand(command, ctx) {
    if (!AI_GUARD_COMMANDS.includes(command)) return false;

    const { sock, chatJid, sender, isGroup, args, isOwner, config, sendHumanMessage, saveBotState } = ctx;

    if (!isGroup) {
        await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* `aiguard` può essere attivato solo all'interno di un gruppo.");
        return true;
    }

    if (!isOwner(sender, sock)) {
        await sendHumanMessage(sock, chatJid, "⛔ Solo l'owner o i co-owner possono attivare o disattivare la Guardia IA.");
        return true;
    }

    const sub = (args[1] || '').toLowerCase();
    if (sub !== 'on' && sub !== 'off') {
        const status = config.aiGuardActive ? 'ATTIVA 🟢' : 'DISATTIVATA ⏸️';
        await sendHumanMessage(
            sock,
            chatJid,
            `🛡️ *GUARDIA IA (GEMINI)*\n\n` +
            `• Stato nel gruppo: *${status}*\n\n` +
            `Quando è attiva, l'IA analizza i messaggi e banna istantaneamente e in modo silenzioso chi insulta pesantemente gli altri.\n\n` +
            `Uso:\n- \`aiguard on\`\n- \`aiguard off\``
        );
        return true;
    }

    config.aiGuardActive = (sub === 'on');
    if (saveBotState) saveBotState();

    await sendHumanMessage(
        sock,
        chatJid,
        config.aiGuardActive
            ? `🟢 Guardia IA *attivata*! Gemini controllerà i messaggi e bannerà istantaneamente i trasgressori in silenzio.`
            : `⏸️ Guardia IA *disattivata* in questo gruppo.`
    );
    return true;
}

/**
 * Controlla i messaggi in tempo reale nei gruppi con `aiGuardActive` attivo.
 * Se Gemini rileva insulti gravi, banna l'utente all'istante senza avvisi o risposte.
 */
export async function handleAiGuardMessage(ctx) {
    const { sock, m, chatJid, sender, messageText, isGroup, isOwner, config } = ctx;
    if (!isGroup || !messageText || !config?.aiGuardActive) return false;
    if (m?.key?.fromMe) return false;
    if (isOwner(sender, sock)) return false;

    // Controllo rapido preliminare per evitare chiamate API superflue su messaggi troppo corti
    if (messageText.length < 4) return false;

    const isToxic = await evaluateInsultWithGemini(messageText);
    if (!isToxic) return false;

    // Azione istantanea e silenziosa: cancella il messaggio ed espelle (banna) l'utente dal gruppo
    try {
        await sock.sendMessage(chatJid, { delete: m.key });
    } catch (e) {}

    try {
        await sock.groupParticipantsUpdate(chatJid, [sender], "remove");
    } catch (e) {}

    return true;
}
