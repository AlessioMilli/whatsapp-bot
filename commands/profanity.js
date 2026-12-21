import fs from 'fs';

const PROFANITY_FILE = './bot_profanity.json';

let profanityStore = {
    customWords: []
};

function loadProfanityStore() {
    try {
        if (fs.existsSync(PROFANITY_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(PROFANITY_FILE, 'utf8'));
            if (parsed && Array.isArray(parsed.customWords)) {
                profanityStore = {
                    customWords: Array.from(new Set(
                        parsed.customWords
                            .map(w => String(w || '').trim().toLowerCase())
                            .filter(Boolean)
                    ))
                };
            }
        }
    } catch (e) {}
}

function saveProfanityStore() {
    try {
        fs.writeFileSync(PROFANITY_FILE, JSON.stringify(profanityStore, null, 2));
    } catch (e) {}
}

loadProfanityStore();

export const PROFANITY_COMMANDS = ['antibestemmia'];

// Mappa caratteri leetspeak/sostituzioni comuni
const LEET_MAP = {
    '0': 'o',
    '1': 'i',
    '3': 'e',
    '4': 'a',
    '5': 's',
    '7': 't',
    '8': 'b',
    '@': 'a',
    '$': 's',
    '!': 'i',
    '|': 'i',
    '€': 'e',
    '£': 'l'
};

// Espressioni comuni e innocue da escludere dai controlli di bestemmia
const SAFE_BLASPHEMY_PHRASES = [
    'grazie a dio',
    'mio dio',
    'oh mio dio',
    'o mio dio',
    'dio mio',
    'dio santo',
    'santo dio',
    'santo cielo',
    'se dio vuole',
    'per amor di dio',
    'per l amor di dio',
    'per piacere di dio',
    'dio ti benedica',
    'dio voglia',
    'dio buono',
    'dio solo sa',
    'madonna mia',
    'oh madonna',
    'gesu mio',
    'oh gesu',
    'cristo santo'
];

// Liste base di bestemmie composte/dirette (it/en/es/fr) controllate anche su testo compattato (es. p.o.r.c.o d.i.o)
const BLASPHEMY_COMPOUND_WORDS = [
    // Italiano - Dio
    'porcodio', 'porcoddio', 'dioporco', 'dioporko', 'porkodio',
    'diocane', 'canedio', 'canedidio',
    'dioboia', 'boiaddio', 'boiadio',
    'diobestia', 'bestiadio',
    'diomerda', 'merdadio',
    'diocazzo', 'cazzodio',
    'diostronzo', 'stronzodio',
    'diobastardo', 'bastardodio',
    'diomaledetto', 'maledettodio',
    'dioinfame', 'infamedio',
    'diomaiale', 'maialedio',
    'dioladro', 'ladrodio',
    'diopeste', 'pestedio',
    'diocancro', 'cancrodio',
    'diotiranno', 'dioserpe', 'diorospo', 'dioschifoso',
    'diovacca', 'diosuino', 'dioputtana', 'diotroia', 'diozoccola',
    'diofottuto', 'dioscemo', 'diocoglione',
    'diosporco', 'diorugoso', 'diocapra', 'dioscimmia',
    'orcodio', 'orcoddio', 'orcocane', 'orcamadonna', 'orcocristo',
    'dioscannato', 'dioimpiccato', 'diobruciato', 'diomorto',
    // Italiano - Madonna / Maria / Vergine
    'porcamadonna', 'madonnaporca', 'porkamadonna',
    'madonnaputtana', 'puttanamadonna',
    'madonnatroia', 'troiamadonna',
    'madonnacane', 'canemadonna',
    'madonnabastarda', 'bastardamadonna',
    'madonnamerda', 'merdamadonna',
    'madonnastronza', 'stronzamadonna',
    'madonnalurida', 'madonnaschifosa',
    'madonnainfame', 'madonnavacca', 'madonnamaiala',
    'madonnasbudellata', 'madonnaimpiccata', 'madonnazoccola',
    'madonnamignotta', 'madonnaboia', 'madonnabestia',
    'porcamaria', 'mariaputtana', 'mariatroia', 'mariacane',
    'porcavergine', 'vergineputtana', 'verginetroia',
    // Italiano - Cristo / Gesu / Santi / Allah
    'porcocristo', 'cristoporco', 'porkocristo',
    'cristocane', 'canecristo', 'cristoboia',
    'cristomerda', 'cristobastardo', 'cristomaledetto',
    'cristoimpiccato', 'cristoschifoso', 'cristoinfame',
    'cristomaiale', 'cristozoccolo', 'cristoputtana',
    'porcogesu', 'gesuporco', 'gesucane', 'gesumerda',
    'gesubastardo', 'gesumaledetto', 'gesuschifoso',
    'gesuimpiccato', 'gesuinfame',
    'porcodioallah', 'allahporco', 'allahcane', 'allahmerda',
    'porcosanto', 'porchisanti', 'santimerdosi',
    // Inglese / Spagnolo / Francese
    'fuckgod', 'fuckjesus', 'fuckallah', 'damnjesus', 'goddamngod',
    'putodios', 'mecagoendios', 'cagoendios', 'cagoenlavirgen', 'mecagoenlavirgen',
    'putaindedieu', 'bordeldedieu'
];

// Pattern combinatori: termine sacro + insulto (in qualsiasi ordine ravvicinato)
const SACRED_TERMS = 'dio|ddio|madonna|madon|gesu|cristo|crist|maria|vergine|allah|santi';
const BLASPHEMY_INSULTS =
    'porc[oaie]|pork[oaie]|can[ei]?|boia|bastard[oaie]|merd[oaie]|puttan[aei]|troi[aei]|' +
    'zoccol[aei]|mignott[aei]|stronz[oaie]|cazz[oi]|fottut[oaie]|infam[ei]|maledett[oaie]|' +
    'schifos[oaie]|lurid[oaie]|maial[eai]|vacc[ae]|suin[oi]|besti[ae]|ladr[oi]|pest[ei]|' +
    'cancr[oi]|serp[ei]|rosp[oi]|impiccat[oi]|scannat[oi]|bruciat[oi]|sbudellat[ae]|' +
    'coglion[ei]|scem[oa]|assassin[oi]|sterc[oa]|fogna|letame|troglodit[ae]';

const BLASPHEMY_PAIR_REGEX_1 = new RegExp(`\\b(?:${SACRED_TERMS})\\s+(?:e\\s+un\\s+|sei\\s+un\\s+|di\\s+)?(?:${BLASPHEMY_INSULTS})\\b`, 'i');
const BLASPHEMY_PAIR_REGEX_2 = new RegExp(`\\b(?:${BLASPHEMY_INSULTS})\\s+(?:di\\s+un\\s+|di\\s+)?(?:${SACRED_TERMS})\\b`, 'i');
const BLASPHEMY_FOREIGN_REGEX = new RegExp(
    '\\b(?:god\\s*damn\\s*(?:it|you|all)|fuck(?:ing)?\\s+(?:god|jesus|christ|allah)|' +
    'me\\s+cago\\s+en\\s+(?:dios|la\\s+virgen|cristo)|puto\\s+dios|puta\\s+virgen|' +
    'putain\\s+de\\s+dieu|nom\\s+de\\s+dieu)\\b',
    'i'
);

// Liste strutturate di parolacce e insulti gravi (per lingua)
const PROFANITY_LIST_IT = [
    'vaffanculo', 'affanculo', 'fanculo', 'fanculizzati', 'fanculizzare',
    'cazzo', 'cazzi', 'cazzata', 'cazzate', 'cazzaro', 'cazzone', 'cazzoni', 'sticazzi', 'stocazzo',
    'coglione', 'coglioni', 'cogliona', 'coglionata', 'coglionate', 'coglionazzo', 'cojone', 'cojoni', 'mecojoni',
    'stronzo', 'stronza', 'stronzi', 'stronze', 'stronzata', 'stronzate', 'stronzetto', 'strunz',
    'merda', 'merde', 'merdoso', 'merdosa', 'merdosi', 'merdata', 'merdaccia',
    'puttana', 'puttane', 'puttanaio', 'puttanata', 'puttanella', 'puttaniere',
    'troia', 'troie', 'troione', 'troiata', 'troietta',
    'zoccola', 'zoccole', 'zoccolona',
    'mignotta', 'mignotte', 'mignottone',
    'baldracca', 'bagascia', 'battona',
    'bastardo', 'bastarda', 'bastardi', 'bastarde',
    'fottiti', 'fottuto', 'fottuta', 'fottuti', 'fottute', 'fottere', 'fottetevi',
    'minchia', 'minchiata', 'minchiate', 'minchione', 'minchioni',
    'figa', 'fighe', 'fica', 'fiche', 'figona',
    'sborra', 'sborrare', 'sborrata', 'sborrone',
    'segaiolo', 'segaioli', 'pompino', 'pompini', 'pompinara', 'pompinaro', 'bocchino', 'bucchino',
    'inculare', 'inculato', 'inculata', 'inculati', 'rottinculo', 'culattone', 'culattoni',
    'succhiamelo', 'succhiacazzi', 'sucamelo', 'suca', 'suka', 'leccaculo',
    'rompicoglioni', 'rompicazzo', 'scassacazzi', 'scassapalle',
    'chiavare', 'chiavata', 'chiavato',
    'cacare', 'cagata', 'cagare', 'cagate', 'cagone',
    'frocio', 'froci', 'ricchione', 'ricchioni',
    'negro', 'negra', 'negri', 'negre',
    'mongoloide', 'ritardato', 'ritardata', 'handicappato',
    'cornuto', 'cornuta', 'cornuti', 'sporcaccione', 'pirla', 'bischero',
    'ammazzati', 'suicidati', 'cretino', 'imbecille', 'idiota', 'deficiente', 'demente',
    'sfigato', 'sfigata', 'pisciasotto', 'culona', 'culone', 'culo'
];

const PROFANITY_LIST_EN = [
    'fuck', 'fucker', 'fuckers', 'fucking', 'fucked', 'fuckoff', 'motherfucker', 'motherfucking',
    'shit', 'shitty', 'shithead', 'bullshit', 'dipshit',
    'bitch', 'bitches', 'bitching',
    'asshole', 'assholes', 'dumbass', 'jackass', 'bastard', 'bastards',
    'dick', 'dickhead', 'cock', 'cocksucker', 'pussy', 'cunt', 'cunts',
    'slut', 'sluts', 'whore', 'whores',
    'faggot', 'faggots', 'nigger', 'niggers', 'nigga', 'niggas',
    'retard', 'retarded', 'wanker', 'twat', 'prick',
    'blowjob', 'handjob', 'cumshot', 'stfu', 'wtf', 'kys'
];

const PROFANITY_LIST_ES = [
    'puta', 'puto', 'putas', 'putos', 'hijoputa',
    'cabron', 'cabrona', 'cabrones', 'gilipollas', 'joder',
    'hostia', 'ostia', 'mierda', 'capullo', 'pendejo', 'pendeja',
    'maricon', 'marica', 'zorra', 'malparido', 'gonorrea',
    'chingar', 'chingada', 'pinche', 'verga', 'mamaguevo',
    'mamon', 'culero', 'follar', 'carajo'
];

const PROFANITY_LIST_FR = [
    'putain', 'pute', 'merde', 'salope', 'connard', 'connasse',
    'encule', 'enculer', 'enculee', 'nique', 'niquer',
    'tagueule', 'batard', 'petasse', 'bordel', 'couilles',
    'branleur', 'branleuse', 'enfoire', 'fdp', 'chier'
];

const MULTI_WORD_PROFANITIES = [
    'figlio di puttana', 'figlia di puttana', 'figli di puttana',
    'figlio di troia', 'figlia di troia', 'figli di troia',
    'pezzo di merda', 'pezzi di merda', 'faccia di merda', 'faccia di cazzo',
    'testa di cazzo', 'testa di minchia', 'mortacci tua', 'mortacci loro',
    'mortacci vostri', 'li mortacci', 'vattene affanculo', 'che cazzo',
    'son of a bitch', 'piece of shit', 'suck my dick', 'fuck you', 'go fuck yourself',
    'hijo de puta', 'hija de puta', 'vete a la mierda', 'me cago en',
    'fils de pute', 'ta gueule', 'va te faire', 'casse couilles', 'fait chier'
];

const BUILTIN_PROFANITY_SET = new Set([
    ...PROFANITY_LIST_IT,
    ...PROFANITY_LIST_EN,
    ...PROFANITY_LIST_ES,
    ...PROFANITY_LIST_FR
]);

function stripAccents(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function applyLeet(str) {
    let out = '';
    for (const ch of str) {
        out += LEET_MAP[ch] || ch;
    }
    return out;
}

function collapseRepeats(str) {
    // Riduce 3+ lettere uguali a 1 (es. cazzoooo -> cazzo, diiiio -> dio) e 2+ per controllo extra
    return str.replace(/(.)\1{2,}/g, '$1');
}

function collapseAllRepeats(str) {
    return str.replace(/(.)\1+/g, '$1');
}

function normalizeText(input) {
    const rawLower = String(input || '').toLowerCase();
    const hasConoTilde = rawLower.includes('coño');
    const noAccents = stripAccents(rawLower);
    const leet = applyLeet(noAccents);

    // Versione con parole separate da spazi (p.o.r.c.o -> p o r c o, cazzo! -> cazzo)
    const spacedBase = leet
        .replace(/[^a-z\s]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const spaced = collapseRepeats(spacedBase);
    const spacedSingle = collapseAllRepeats(spacedBase);

    // Versione senza spazi/separatori per catturare bestemmie spezzate (es. p.o.r.c.o d.i.o, d i o c a n e)
    const compact = collapseRepeats(spacedBase.replace(/\s+/g, ''));
    const compactSingle = collapseAllRepeats(spacedBase.replace(/\s+/g, ''));

    // Versione dove solo le lettere singole separate da spazi/punti vengono ricompattate
    // es: "p o r c o d i o" -> "porcodio", "p.o.r.c.o" -> "porco"
    const rejoinedSingles = spacedBase.replace(/(?:\b[a-z]\b\s+){2,}\b[a-z]\b/g, (m) => m.replace(/\s+/g, ''));
    const rejoinedSpaced = collapseRepeats(rejoinedSingles);

    return {
        rawLower,
        hasConoTilde,
        spaced,
        spacedSingle,
        rejoinedSpaced,
        compact,
        compactSingle
    };
}

function isSafeBlasphemyOnly(spacedText) {
    // Rimuove eventuali espressioni innocue prima di valutare i pattern di bestemmia
    let cleaned = spacedText;
    for (const phrase of SAFE_BLASPHEMY_PHRASES) {
        const re = new RegExp(`\\b${phrase}\\b`, 'gi');
        cleaned = cleaned.replace(re, ' ');
    }
    return cleaned.replace(/\s+/g, ' ').trim();
}

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Rileva bestemmie e parolacce in un testo.
 * Ritorna: { matched: boolean, type: 'bestemmia' | 'parolaccia' | null, term: string | null }
 */
export function detectProfanityOrBlasphemy(text) {
    if (!text || typeof text !== 'string' || !text.trim()) {
        return { matched: false, type: null, term: null };
    }

    const norm = normalizeText(text);
    if (!norm.spaced && !norm.compact && !norm.hasConoTilde) {
        return { matched: false, type: null, term: null };
    }

    // 1. Controllo bestemmie (priorità massima)
    const blasphemyText = isSafeBlasphemyOnly(norm.rejoinedSpaced);
    const blasphemyCompact = isSafeBlasphemyOnly(norm.spaced).replace(/\s+/g, '');
    const blasphemyCompactSingle = collapseAllRepeats(blasphemyCompact);

    for (const comp of BLASPHEMY_COMPOUND_WORDS) {
        const compSingle = collapseAllRepeats(comp);
        if (
            blasphemyCompact.includes(comp) ||
            blasphemyCompactSingle.includes(compSingle) && compSingle.length >= 6 ||
            norm.compact.includes(comp)
        ) {
            return { matched: true, type: 'bestemmia', term: comp };
        }
    }

    if (
        BLASPHEMY_PAIR_REGEX_1.test(blasphemyText) ||
        BLASPHEMY_PAIR_REGEX_2.test(blasphemyText) ||
        BLASPHEMY_FOREIGN_REGEX.test(blasphemyText)
    ) {
        return { matched: true, type: 'bestemmia', term: 'espressione blasfema' };
    }

    // 2. Controllo espressione spagnola "coño" (prima della rimozione accenti per evitare falsi positivi con "cono")
    if (norm.hasConoTilde) {
        return { matched: true, type: 'parolaccia', term: 'coño' };
    }

    // 3. Controllo frasi multi-parola
    for (const phrase of MULTI_WORD_PROFANITIES) {
        const re = new RegExp(`\\b${escapeRegex(phrase)}\\b`, 'i');
        if (re.test(norm.spaced) || re.test(norm.rejoinedSpaced)) {
            return { matched: true, type: 'parolaccia', term: phrase };
        }
    }

    // 4. Controllo parole singole (built-in)
    const tokens = new Set([
        ...norm.spaced.split(' '),
        ...norm.rejoinedSpaced.split(' ')
    ]);

    for (const token of tokens) {
        if (token && BUILTIN_PROFANITY_SET.has(token)) {
            return { matched: true, type: 'parolaccia', term: token };
        }
    }

    // Controllo varianti con lettere doppie esagerate (es. "cazzoo", "meerrdaa")
    for (const rawTok of norm.spacedSingle.split(' ')) {
        if (rawTok.length < 4) continue;
        for (const word of BUILTIN_PROFANITY_SET) {
            if (word.length >= 4 && collapseAllRepeats(word) === rawTok) {
                return { matched: true, type: 'parolaccia', term: word };
            }
        }
    }

    // 5. Controllo parole personalizzate aggiunte dall'utente con `antibestemmia aggiungi <parola>`
    if (profanityStore.customWords.length > 0) {
        for (const custom of profanityStore.customWords) {
            const cNorm = normalizeText(custom);
            if (!cNorm.spaced) continue;
            if (cNorm.spaced.includes(' ')) {
                const re = new RegExp(`\\b${escapeRegex(cNorm.spaced)}\\b`, 'i');
                if (re.test(norm.spaced) || re.test(norm.rejoinedSpaced)) {
                    return { matched: true, type: 'parolaccia', term: custom };
                }
            } else {
                const re = new RegExp(`\\b${escapeRegex(cNorm.spaced)}\\b`, 'i');
                if (re.test(norm.spaced) || re.test(norm.rejoinedSpaced) || (cNorm.compact.length >= 5 && norm.compact.includes(cNorm.compact))) {
                    return { matched: true, type: 'parolaccia', term: custom };
                }
            }
        }
    }

    return { matched: false, type: null, term: null };
}

/**
 * Gestisce automaticamente un messaggio in ingresso nei gruppi attivi.
 * Ritorna true se il messaggio è stato bloccato/gestito.
 */
export async function handleProfanityMessage(ctx) {
    const { sock, m, chatJid, sender, messageText, isGroup, isOwner, config, sendInstantMessage } = ctx;
    if (!isGroup || !messageText || !config?.profanityFilter) return false;
    if (m?.key?.fromMe) return false;
    if (isOwner(sender, sock)) return false;

    const result = detectProfanityOrBlasphemy(messageText);
    if (!result.matched) return false;

    const mode = config.profanityAction || 'entrambi'; // 'avvisa' | 'cancella' | 'entrambi'

    if (mode === 'cancella' || mode === 'entrambi') {
        try {
            await sock.sendMessage(chatJid, { delete: m.key });
        } catch (e) {}
    }

    if (mode === 'avvisa' || mode === 'entrambi') {
        const senderNum = sender.split('@')[0];
        const warningText = result.type === 'bestemmia'
            ? `⛔ @${senderNum}, attenzione! Non è consentito scrivere bestemmie in questo gruppo.${mode === 'entrambi' ? ' Il messaggio è stato rimosso.' : ''}`
            : `⚠️ @${senderNum}, attenzione! Evita parolacce e linguaggio volgare in questo gruppo.${mode === 'entrambi' ? ' Il messaggio è stato rimosso.' : ''}`;

        await sendInstantMessage(sock, chatJid, warningText, { mentions: [sender] });
    }

    return true;
}

async function isGroupAdminOrOwner(sock, chatJid, sender, isOwner) {
    if (isOwner(sender, sock)) return true;
    try {
        const metadata = await sock.groupMetadata(chatJid);
        const senderNum = sender.replace(/[^0-9]/g, '');
        const part = metadata.participants.find(p => p.id.replace(/[^0-9]/g, '') === senderNum);
        return Boolean(part && (part.admin === 'admin' || part.admin === 'superadmin'));
    } catch (e) {
        return false;
    }
}

/**
 * Gestisce il comando `antibestemmia`.
 * Sintassi:
 * - antibestemmia (mostra stato e guida)
 * - antibestemmia on / off
 * - antibestemmia modo avvisa | cancella | entrambi
 * - antibestemmia aggiungi <parola>
 * - antibestemmia rimuovi <parola>
 * - antibestemmia lista
 */
export async function executeProfanityCommand(command, ctx) {
    if (command !== 'antibestemmia') return false;

    const { sock, chatJid, sender, isGroup, args, isOwner, config, sendInstantMessage, saveBotState } = ctx;
    if (!isGroup) {
        await sendInstantMessage(sock, chatJid, "⛔ *Errore di sistema:* `antibestemmia` funziona solo all'interno di un gruppo.");
        return true;
    }

    const sub = (args[1] || '').toLowerCase();

    if (!sub) {
        const status = config.profanityFilter ? 'ATTIVO ✅' : 'DISATTIVATO ⏸️';
        const mode = config.profanityAction || 'entrambi';
        const totalBuiltin = BLASPHEMY_COMPOUND_WORDS.length + BUILTIN_PROFANITY_SET.size + MULTI_WORD_PROFANITIES.length;
        await sendInstantMessage(
            sock,
            chatJid,
            `🛡️ *FILTRO ANTIBESTEMMIA E PAROLACCE*\n\n` +
            `• Stato gruppo: *${status}*\n` +
            `• Modalità attuale: *${mode}*\n` +
            `• Voci integrate: *${totalBuiltin}* (più pattern di combinazioni blasfeme e anti-offuscamento)\n` +
            `• Parole personalizzate aggiunte: *${profanityStore.customWords.length}*\n\n` +
            `Comandi:\n` +
            `- \`antibestemmia on\` / \`off\`\n` +
            `- \`antibestemmia modo avvisa|cancella|entrambi\`\n` +
            `- \`antibestemmia aggiungi <parola>\`\n` +
            `- \`antibestemmia rimuovi <parola>\`\n` +
            `- \`antibestemmia lista\``
        );
        return true;
    }

    const allowed = await isGroupAdminOrOwner(sock, chatJid, sender, isOwner);
    if (!allowed) {
        await sendInstantMessage(sock, chatJid, "⛔ Solo gli admin del gruppo o l'owner possono configurare il filtro `antibestemmia`.");
        return true;
    }

    if (sub === 'on' || sub === 'off') {
        config.profanityFilter = (sub === 'on');
        if (!config.profanityAction) config.profanityAction = 'entrambi';
        saveBotState();
        await sendInstantMessage(
            sock,
            chatJid,
            config.profanityFilter
                ? `✅ Filtro *antibestemmia e parolacce* ATTIVATO in questo gruppo (modalità: *${config.profanityAction}*).`
                : `⏸️ Filtro *antibestemmia e parolacce* DISATTIVATO in questo gruppo.`
        );
        return true;
    }

    if (sub === 'modo') {
        const nextMode = (args[2] || '').toLowerCase();
        if (!['avvisa', 'cancella', 'entrambi'].includes(nextMode)) {
            await sendInstantMessage(sock, chatJid, "⚠️ Modalità non valida.\nUsa: `antibestemmia modo avvisa`, `antibestemmia modo cancella` oppure `antibestemmia modo entrambi`.");
            return true;
        }
        config.profanityAction = nextMode;
        saveBotState();
        const desc = nextMode === 'avvisa'
            ? 'solo avviso'
            : nextMode === 'cancella'
                ? 'solo eliminazione silenziosa'
                : 'eliminazione + avviso';
        await sendInstantMessage(sock, chatJid, `✅ Modalità filtro aggiornata a *${nextMode}* (${desc}).`);
        return true;
    }

    if (sub === 'aggiungi') {
        const word = args.slice(2).join(' ').trim().toLowerCase();
        if (!word || word.length < 2) {
            await sendInstantMessage(sock, chatJid, "⚠️ Uso: `antibestemmia aggiungi <parola o frase>`");
            return true;
        }
        if (profanityStore.customWords.includes(word)) {
            await sendInstantMessage(sock, chatJid, `ℹ️ La parola è già presente nella lista personalizzata.`);
            return true;
        }
        profanityStore.customWords.push(word);
        saveProfanityStore();
        await sendInstantMessage(sock, chatJid, `✅ Aggiunta nuova voce al filtro personalizzato! Totale voci extra: *${profanityStore.customWords.length}*.`);
        return true;
    }

    if (sub === 'rimuovi') {
        const word = args.slice(2).join(' ').trim().toLowerCase();
        if (!word) {
            await sendInstantMessage(sock, chatJid, "⚠️ Uso: `antibestemmia rimuovi <parola o frase>`");
            return true;
        }
        const before = profanityStore.customWords.length;
        profanityStore.customWords = profanityStore.customWords.filter(w => w !== word);
        if (profanityStore.customWords.length === before) {
            await sendInstantMessage(sock, chatJid, `ℹ️ Questa parola non era presente nella lista personalizzata.`);
            return true;
        }
        saveProfanityStore();
        await sendInstantMessage(sock, chatJid, `🗑️ Parola rimossa dal filtro personalizzato. Totale voci extra: *${profanityStore.customWords.length}*.`);
        return true;
    }

    if (sub === 'lista') {
        if (profanityStore.customWords.length === 0) {
            await sendInstantMessage(sock, chatJid, "ℹ️ Non ci sono ancora parole personalizzate aggiunte.\nUsa `antibestemmia aggiungi <parola>` per aggiungerne di nuove.");
            return true;
        }
        const preview = profanityStore.customWords.map((w, i) => `${i + 1}. ${w}`).join('\n');
        await sendInstantMessage(
            sock,
            chatJid,
            `📋 *PAROLE PERSONALIZZATE NEL FILTRO (${profanityStore.customWords.length})*\n\n${preview}`
        );
        return true;
    }

    await sendInstantMessage(
        sock,
        chatJid,
        "⚠️ Sottocomando non riconosciuto.\nUsa: `antibestemmia on/off`, `modo avvisa|cancella|entrambi`, `aggiungi <parola>`, `rimuovi <parola>` o `lista`."
    );
    return true;
}
