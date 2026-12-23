import fs from 'fs';

const TICKETS_FILE = './bot_tickets.json';

let ticketStore = {
    nextId: 1,
    tickets: []
};

function loadTickets() {
    try {
        if (fs.existsSync(TICKETS_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(TICKETS_FILE, 'utf8'));
            if (parsed && Array.isArray(parsed.tickets)) {
                ticketStore = {
                    nextId: Number.isInteger(parsed.nextId) && parsed.nextId > 0 ? parsed.nextId : parsed.tickets.length + 1,
                    tickets: parsed.tickets
                };
            }
        }
    } catch (e) {}
}

function saveTickets() {
    try {
        fs.writeFileSync(TICKETS_FILE, JSON.stringify(ticketStore, null, 2));
    } catch (e) {}
}

loadTickets();

function normalizeUserJid(jid) {
    const clean = String(jid || '').split(':')[0].replace(/[^0-9]/g, '');
    return clean ? `${clean}@s.whatsapp.net` : String(jid || '');
}

function formatTicketId(num) {
    return `TKT-${String(num).padStart(4, '0')}`;
}

function findTicket(rawId) {
    const cleaned = String(rawId || '').trim().toUpperCase().replace(/^#/, '');
    if (!cleaned) return null;
    if (/^\d+$/.test(cleaned)) {
        const padded = formatTicketId(parseInt(cleaned, 10));
        return ticketStore.tickets.find(t => t.id === padded) || null;
    }
    return ticketStore.tickets.find(t => t.id.toUpperCase() === cleaned) || null;
}

function formatDateIT(ts) {
    try {
        return new Date(ts).toLocaleString('it-IT', { timeZone: 'Europe/Rome' });
    } catch (e) {
        return new Date(ts).toLocaleString('it-IT');
    }
}

export const TICKET_COMMANDS = [
    'supporto',
    'chiedialessio',
    'ticket',
    'listaticket',
    'risponditicket',
    'chiuditicket'
];

export async function executeTicketCommand(command, ctx) {
    if (!TICKET_COMMANDS.includes(command)) return false;

    const {
        sock, chatJid, sender, isGroup, cleanMessageText, args,
        isOwner, ownerJid, groupName, sendHumanMessage
    } = ctx;

    const userJid = normalizeUserJid(sender);
    const userNum = userJid.split('@')[0];
    const cleanOwnerJid = normalizeUserJid(ownerJid);

    // 1. Apertura ticket (utenti nei gruppi o in chat privata)
    if (command === 'supporto' || command === 'chiedialessio') {
        const text = cleanMessageText.replace(/^!?(?:supporto|chiedialessio)\b/i, '').trim();
        if (!text) {
            await sendHumanMessage(
                sock,
                chatJid,
                `🎫 *CENTRO ASSISTENZA — APERTURA TICKET*\n\n` +
                `Ciao! Per aprire un ticket con il nostro *Team di Assistenza*, scrivi:\n` +
                `\`supporto [descrivi qui il tuo problema]\`\n\n` +
                `Riceverai la conferma e le risposte direttamente nella tua *chat privata*.`
            );
            return true;
        }

        const now = Date.now();
        const ticketId = formatTicketId(ticketStore.nextId++);
        const originLabel = isGroup ? (groupName || chatJid) : 'Chat privata';

        const ticket = {
            id: ticketId,
            userJid,
            userNumber: userNum,
            groupJid: isGroup ? chatJid : null,
            groupName: originLabel,
            message: text,
            status: 'APERTO',
            createdAt: now,
            replies: []
        };
        ticketStore.tickets.push(ticket);
        saveTickets();

        const dateLabel = formatDateIT(now);

        // Messaggio stile "team di assistenza" inviato direttamente nella chat privata dell'utente
        const userDmMsg =
            `🎫 *TICKET DI ASSISTENZA APERTO*\n\n` +
            `• Codice ticket: *#${ticketId}*\n` +
            `• Stato: *APERTO 🟢*\n` +
            `• Origine: *${originLabel}*\n` +
            `• Data e ora: *${dateLabel}*\n\n` +
            `📝 *La tua richiesta:*\n"${text}"\n\n` +
            `👋 Ciao! Grazie per aver contattato il *Team di Assistenza*.\n` +
            `Abbiamo preso in carico il tuo ticket: un operatore ti risponderà qui in chat privata il prima possibile.`;

        let dmDelivered = false;
        if (!isGroup && userJid === normalizeUserJid(chatJid)) {
            await sendHumanMessage(sock, chatJid, userDmMsg);
            dmDelivered = true;
        } else {
            try {
                await sendHumanMessage(sock, userJid, userDmMsg);
                dmDelivered = true;
            } catch (e) {
                dmDelivered = false;
            }
            if (isGroup) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    dmDelivered
                        ? `🎫 *Ticket #${ticketId} aperto!* @${userNum}, ti abbiamo inviato la conferma e la presa in carico nella tua *chat privata*.`
                        : `🎫 *Ticket #${ticketId} aperto!* @${userNum}, la richiesta è stata inoltrata al Team di Assistenza (verifica di avere la chat privata aperta con il bot per ricevere la risposta).`,
                    { mentions: [userJid] }
                );
            }
        }

        // Notifica completa in chat privata all'owner (salta solo se è lo stesso owner in chat privata con se stesso)
        if (cleanOwnerJid && userJid !== cleanOwnerJid) {
            const ownerMsg =
                `📥 *NUOVO TICKET DI ASSISTENZA*\n\n` +
                `• Ticket: *#${ticketId}*\n` +
                `• Utente: @${userNum} (${userNum})\n` +
                `• Provenienza: *${originLabel}*\n` +
                `• Data e ora: *${dateLabel}*\n\n` +
                `💬 *Richiesta:*\n"${text}"\n\n` +
                `🔧 Rispondi in privato all'utente:\n\`risponditicket ${ticketId} <risposta>\`\n\n` +
                `✅ Chiudi il ticket:\n\`chiuditicket ${ticketId} [nota]\``;
            await sendHumanMessage(sock, cleanOwnerJid, ownerMsg, { mentions: [userJid] }).catch(() => {});
        } else if (cleanOwnerJid && isGroup) {
            const ownerMsg =
                `📥 *NUOVO TICKET DI ASSISTENZA (test owner)*\n\n` +
                `• Ticket: *#${ticketId}*\n` +
                `• Provenienza: *${originLabel}*\n` +
                `• Richiesta: "${text}"`;
            await sendHumanMessage(sock, cleanOwnerJid, ownerMsg).catch(() => {});
        }

        return true;
    }

    // 2. Comandi di gestione ticket riservati all'owner
    if (!isOwner(sender, sock)) {
        await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* Solo il Team di Assistenza (owner) può gestire i ticket.");
        return true;
    }

    if (command === 'ticket' || command === 'listaticket') {
        const openTickets = ticketStore.tickets.filter(t => t.status === 'APERTO');
        const closedCount = ticketStore.tickets.length - openTickets.length;

        if (openTickets.length === 0) {
            await sendHumanMessage(
                sock,
                chatJid,
                `🎫 *PANNELLO TICKET ASSISTENZA*\n\nNessun ticket aperto al momento! ✅\nTicket chiusi in archivio: *${closedCount}*`
            );
            return true;
        }

        let out = `🎫 *TICKET APERTI (${openTickets.length})* _(chiusi: ${closedCount})_\n\n`;
        const mentions = [];
        for (const t of openTickets.slice(-15)) {
            const preview = t.message.length > 80 ? `${t.message.slice(0, 80)}...` : t.message;
            out += `• *#${t.id}* — @${t.userNumber} (${t.groupName})\n  "${preview}"\n\n`;
            mentions.push(t.userJid);
        }
        out += `Usa:\n\`risponditicket TKT-0001 <risposta>\`\n\`chiuditicket TKT-0001 [nota]\``;
        await sendHumanMessage(sock, chatJid, out, { mentions });
        return true;
    }

    if (command === 'risponditicket') {
        const rawId = args[1];
        const replyText = args.slice(2).join(' ').trim();
        if (!rawId || !replyText) {
            await sendHumanMessage(sock, chatJid, "⚠️ Uso: `risponditicket <ID_ticket> <risposta>`\nEsempio: `risponditicket TKT-0001 Ciao, come posso aiutarti?`");
            return true;
        }
        const ticket = findTicket(rawId);
        if (!ticket) {
            await sendHumanMessage(sock, chatJid, `⚠️ Ticket *${rawId}* non trovato.`);
            return true;
        }

        ticket.replies = ticket.replies || [];
        ticket.replies.push({ from: 'staff', text: replyText, at: Date.now() });
        saveTickets();

        await sendHumanMessage(
            sock,
            ticket.userJid,
            `💬 *RISPOSTA TEAM DI ASSISTENZA — #${ticket.id}*\n\n${replyText}\n\n_(Se hai bisogno di altro, puoi aprire un nuovo ticket con \`supporto [messaggio]\`.)_`
        );
        await sendHumanMessage(
            sock,
            chatJid,
            `✅ Risposta inviata in chat privata a @${ticket.userNumber} per il ticket *#${ticket.id}*.`,
            { mentions: [ticket.userJid] }
        );
        return true;
    }

    if (command === 'chiuditicket') {
        const rawId = args[1];
        const note = args.slice(2).join(' ').trim();
        if (!rawId) {
            await sendHumanMessage(sock, chatJid, "⚠️ Uso: `chiuditicket <ID_ticket> [nota opzionale]`");
            return true;
        }
        const ticket = findTicket(rawId);
        if (!ticket) {
            await sendHumanMessage(sock, chatJid, `⚠️ Ticket *${rawId}* non trovato.`);
            return true;
        }
        if (ticket.status === 'CHIUSO') {
            await sendHumanMessage(sock, chatJid, `ℹ️ Il ticket *#${ticket.id}* è già chiuso.`);
            return true;
        }

        ticket.status = 'CHIUSO';
        ticket.closedAt = Date.now();
        ticket.closeNote = note || '';
        saveTickets();

        let closeMsg =
            `🔒 *TICKET CHIUSO — #${ticket.id}*\n\n` +
            `Il tuo ticket di assistenza è stato segnato come *RISOLTO / CHIUSO* dal *Team di Assistenza*.`;
        if (note) {
            closeMsg += `\n\n📌 *Nota dell'operatore:*\n${note}`;
        }
        closeMsg += `\n\nGrazie per averci contattato! Se ti serve altro, scrivi pure \`supporto [messaggio]\`.`;

        await sendHumanMessage(sock, ticket.userJid, closeMsg).catch(() => {});
        await sendHumanMessage(
            sock,
            chatJid,
            `✅ Ticket *#${ticket.id}* chiuso e @${ticket.userNumber} avvisato in chat privata.`,
            { mentions: [ticket.userJid] }
        );
        return true;
    }

    return false;
}
