// Minigiochi collegati all'economia a soldi finti (bot_economy.json)

const FISH_COOLDOWN = 3 * 60 * 1000;      // 3 minuti
const GAME_TIMEOUT = 3 * 60 * 1000;       // 3 minuti per i giochi di gruppo
const DUEL_TIMEOUT = 2 * 60 * 1000;       // 2 minuti per accettare duello/tris

const SLOT_SYMBOLS = ['🍒', '🍋', '🍇', '🍉', '🔔', '💎', '7️⃣'];
const ROULETTE_REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const HANGMAN_WORDS = [
    'PIZZA', 'CHITARRA', 'COMPUTER', 'TELEFONO', 'PALLONE', 'VULCANO', 'DELFINO', 'SCOIATTOLO',
    'CIOCCOLATO', 'BICICLETTA', 'AEROPLANO', 'BIBLIOTECA', 'OROLOGIO', 'FOTOGRAFIA', 'GELATO',
    'MONTAGNA', 'OCEANO', 'FORESTA', 'STADIO', 'CASTELLO', 'ROBOT', 'DRAGO', 'TESORO', 'BUSSOLA',
    'PIANETA', 'STELLA', 'FULMINE', 'ARCOBALENO', 'CARNEVALE', 'VACANZA', 'SPIAGGIA', 'PANTERA'
];

const ANAGRAM_WORDS = [
    'AMICO', 'PIZZA', 'CUORE', 'SCUOLA', 'TRENO', 'FIORE', 'SOLE', 'LUNA', 'MARE', 'VENTO',
    'TIGRE', 'LEONE', 'GATTO', 'CANE', 'LIBRO', 'TAVOLO', 'SEDIA', 'PORTA', 'NOTTE', 'GIORNO',
    'MUSICA', 'SPORT', 'CALCIO', 'NUOTO', 'TORTA', 'PASTA', 'PESCE', 'CARNE', 'ACQUA', 'FUOCO'
];

const TRUE_FALSE_QUESTIONS = [
    { q: 'I pinguini vivono allo stato selvatico anche al Polo Nord.', a: false },
    { q: 'La Torre Eiffel si trova a Parigi.', a: true },
    { q: 'Un polpo ha tre cuori.', a: true },
    { q: 'Il Sole è un pianeta.', a: false },
    { q: 'L\'acqua bolle a 100°C a livello del mare.', a: true },
    { q: 'I delfini sono pesci.', a: false },
    { q: 'Il diamante è il materiale naturale più duro conosciuto.', a: true },
    { q: 'La capitale dell\'Australia è Sydney.', a: false },
    { q: 'Un anno bisestile ha 366 giorni.', a: true },
    { q: 'Le banane crescono sugli alberi.', a: false },
    { q: 'Il Monte Everest è la montagna più alta sopra il livello del mare.', a: true },
    { q: 'Gli squali hanno le ossa fatte di calcio come gli umani.', a: false },
    { q: 'La luce viaggia più veloce del suono.', a: true },
    { q: 'Il simbolo chimico dell\'oro è Au.', a: true },
    { q: 'La Gioconda si trova al museo Uffizi di Firenze.', a: false },
    { q: 'Il cuore umano batte in media circa 60–100 volte al minuto a riposo.', a: true },
    { q: 'I pipistrelli sono completamente ciechi.', a: false },
    { q: 'La Luna ha la propria luce naturale.', a: false }
];

const FISH_CATCHES = [
    { name: 'Scarpone vecchio', min: 10, max: 25, emoji: '🥾' },
    { name: 'Acciuga', min: 30, max: 60, emoji: '🐟' },
    { name: 'Orata', min: 70, max: 130, emoji: '🐠' },
    { name: 'Polpo furbo', min: 110, max: 180, emoji: '🐙' },
    { name: 'Granchio reale', min: 150, max: 240, emoji: '🦀' },
    { name: 'Tonno gigante', min: 200, max: 320, emoji: '🐟' },
    { name: 'Squalo raro', min: 320, max: 520, emoji: '🦈' },
    { name: 'Forziere del tesoro!', min: 500, max: 900, emoji: '🧰' }
];

const SCRATCH_SYMBOLS = ['⭐', '🍀', '💎', '🪙', '🎁', '🍒', '🔔'];

// Stato in memoria per chat
const activeGuess = new Map();     // chatJid -> { number, attempts, expiresAt }
const activeAnagram = new Map();   // chatJid -> { word, scrambled, reward, expiresAt }
const activeMath = new Map();      // chatJid -> { expr, answer, reward, expiresAt }
const activeVoF = new Map();       // chatJid -> { q, a, reward, expiresAt }
const activeHangman = new Map();   // chatJid -> { word, guessed: Set<string>, wrong, maxWrong, reward, expiresAt }
const activeDuels = new Map();     // chatJid -> { challenger, opponent, amount, expiresAt }
const activeTris = new Map();      // chatJid -> { p1, p2, board, turn, stake, expiresAt }

export const MINIGAME_COMMANDS = [
    'slot',
    'cfs',
    'gratta',
    'roulette',
    'indovina',
    'anagramma', 'parola', 'risolvi',
    'matematica', 'calcolo',
    'vof', 'veroofalso',
    'impiccato',
    'pesca',
    'duello', 'accetta', 'rifiuta',
    'tris', 'mossa'
];

export const MINIGAME_MENU_SECTION =
`🕹️ *ALTRI MINIGIOCHI (PUOI VINCERE SOLDI FINTI)*\n\n` +
`- slot [somma] — Slot machine 3 rulli: puoi vincere fino a 10x in soldi finti!\n\n` +
`- cfs [sasso/carta/forbice] [somma] — Sasso, carta, forbice: raddoppi la puntata in soldi finti\n\n` +
`- gratta — Gratta e vinci da 100 monete: puoi vincere fino a 1.000 soldi finti!\n\n` +
`- roulette [somma] [rosso/nero/pari/dispari/0-36] — Vinci 2x (o 15x col numero esatto!) in soldi finti\n\n` +
`- indovina [avvia | 1-100] — Indovina il numero segreto e vinci +250 soldi finti\n\n` +
`- anagramma / parola [testo] — Riordina la parola mescolata e vinci +220 soldi finti\n\n` +
`- matematica / calcolo [numero] — Risolvi il calcolo lampo e vinci +200 soldi finti\n\n` +
`- vof [vero/falso] (o veroofalso) — Rispondi alla domanda e vinci +180 soldi finti\n\n` +
`- impiccato [avvia | lettera | parola] — Indovina la parola prima che finiscano le vite e vinci +300 soldi finti\n\n` +
`- pesca — Pesca un pesce o un tesoro raro e guadagna soldi finti (ogni 3 min)\n\n` +
`- duello @utente [somma] (+ accetta / rifiuta) — Sfida a dadi 1v1 per vincere il piatto in soldi finti\n\n` +
`- tris @utente [somma] (+ mossa 1-9) — Partita 1v1 a Tris: vinci +250 soldi finti o il piatto scommesso!`;

function scrambleWord(word) {
    const letters = word.split('');
    if (letters.length <= 2) return letters.reverse().join('');
    let scrambled = word;
    for (let attempt = 0; attempt < 10 && scrambled === word; attempt++) {
        for (let i = letters.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [letters[i], letters[j]] = [letters[j], letters[i]];
        }
        scrambled = letters.join('');
    }
    return scrambled;
}

function renderHangman(word, guessed, wrong, maxWrong) {
    const stages = [
        '😄 (0 errori)',
        '🙂 (1 errore)',
        '😐 (2 errori)',
        '😟 (3 errori)',
        '😰 (4 errori)',
        '😱 (5 errori)',
        '💀 (persa!)'
    ];
    const display = word.split('').map(ch => guessed.has(ch) ? ch : '_').join(' ');
    const stage = stages[Math.min(wrong, stages.length - 1)];
    return `Parola: *${display}*\nStato: ${stage} — Errori: *${wrong}/${maxWrong}*`;
}

function renderTrisBoard(board) {
    const numEmoji = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
    const cell = (i) => board[i] === 'X' ? '❌' : board[i] === 'O' ? '⭕' : numEmoji[i];
    return `${cell(0)}${cell(1)}${cell(2)}\n${cell(3)}${cell(4)}${cell(5)}\n${cell(6)}${cell(7)}${cell(8)}`;
}

function checkTrisWinner(board) {
    const lines = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6]
    ];
    for (const [a, b, c] of lines) {
        if (board[a] && board[a] === board[b] && board[b] === board[c]) {
            return board[a];
        }
    }
    return board.every(Boolean) ? 'DRAW' : null;
}

function getLuckyMultiplier(user, now) {
    return (user.luckyUntil && user.luckyUntil > now) ? 2 : 1;
}

function addWin(user, amount) {
    user.wallet += amount;
    user.wins = (user.wins || 0) + 1;
}

export async function executeMinigame(command, ctx) {
    const {
        sock, chatJid, isGroup, args, targetMention,
        sendHumanMessage, userKey, user, now,
        getUser, saveEconomy, formatCoins, formatRemaining, randInt
    } = ctx;

    switch (command) {
        case 'slot': {
            const raw = args[1]?.toLowerCase();
            const bet = !raw ? 50 : (raw === 'tutto' ? user.wallet : parseInt(raw, 10));
            if (isNaN(bet) || bet < 10) {
                await sendHumanMessage(sock, chatJid, "⚠️ Puntata minima: *10 soldi finti*.\nUso: `slot [somma]` (puoi vincere fino a 10x in soldi finti!)");
                return true;
            }
            if (bet > user.wallet) {
                await sendHumanMessage(sock, chatJid, `⚠️ Non hai abbastanza soldi finti! Portafoglio: *${formatCoins(user.wallet)}*.`);
                return true;
            }

            const r1 = SLOT_SYMBOLS[randInt(0, SLOT_SYMBOLS.length - 1)];
            const r2 = SLOT_SYMBOLS[randInt(0, SLOT_SYMBOLS.length - 1)];
            const r3 = SLOT_SYMBOLS[randInt(0, SLOT_SYMBOLS.length - 1)];
            const line = `[ ${r1} | ${r2} | ${r3} ]`;

            if (r1 === r2 && r2 === r3) {
                const mult = r1 === '7️⃣' ? 10 : r1 === '💎' ? 7 : 5;
                const profit = bet * (mult - 1);
                addWin(user, profit);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎰 *SLOT MACHINE*\n\n${line}\n\n🎉 *JACKPOT x${mult}!* Hai vinto *+${formatCoins(profit)}* (soldi finti)!\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            } else if (r1 === r2 || r2 === r3 || r1 === r3) {
                const profit = Math.floor(bet * 0.5);
                addWin(user, profit);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎰 *SLOT MACHINE*\n\n${line}\n\n✨ *Due uguali!* Hai vinto *+${formatCoins(profit)}* (soldi finti)!\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            } else {
                user.wallet -= bet;
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎰 *SLOT MACHINE*\n\n${line}\n\n😅 Niente stavolta: hai perso *${formatCoins(bet)}* (soldi finti).\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            }
            return true;
        }

        case 'cfs': {
            const pick = (args[1] || '').toLowerCase();
            if (!['sasso', 'carta', 'forbice'].includes(pick)) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `cfs [sasso/carta/forbice] [somma]`\nVinci il doppio della puntata in *soldi finti*!");
                return true;
            }
            const rawBet = args[2]?.toLowerCase();
            const bet = !rawBet ? 50 : (rawBet === 'tutto' ? user.wallet : parseInt(rawBet, 10));
            if (isNaN(bet) || bet < 10) {
                await sendHumanMessage(sock, chatJid, "⚠️ Puntata minima: *10 soldi finti*.");
                return true;
            }
            if (bet > user.wallet) {
                await sendHumanMessage(sock, chatJid, `⚠️ Hai solo *${formatCoins(user.wallet)}* nel portafoglio.`);
                return true;
            }

            const choices = ['sasso', 'carta', 'forbice'];
            const emoji = { sasso: '✊', carta: '✋', forbice: '✌️' };
            const botPick = choices[randInt(0, 2)];

            if (pick === botPick) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🤝 *Pareggio!*\nTu: ${emoji[pick]} ${pick} | Bot: ${emoji[botPick]} ${botPick}\nNessun soldo finto perso.`
                );
                return true;
            }

            const won =
                (pick === 'sasso' && botPick === 'forbice') ||
                (pick === 'carta' && botPick === 'sasso') ||
                (pick === 'forbice' && botPick === 'carta');

            if (won) {
                addWin(user, bet);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎉 *HAI VINTO!*\nTu: ${emoji[pick]} ${pick} | Bot: ${emoji[botPick]} ${botPick}\nPremio: *+${formatCoins(bet)}* (soldi finti)!\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            } else {
                user.wallet -= bet;
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `😢 *Hai perso!*\nTu: ${emoji[pick]} ${pick} | Bot: ${emoji[botPick]} ${botPick}\nHai perso: *${formatCoins(bet)}* (soldi finti).\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            }
            return true;
        }

        case 'gratta': {
            const cost = 100;
            if (user.wallet < cost) {
                await sendHumanMessage(sock, chatJid, `⚠️ Il Gratta e Vinci costa *${formatCoins(cost)}* (soldi finti). Portafoglio: *${formatCoins(user.wallet)}*.`);
                return true;
            }
            user.wallet -= cost;
            const grid = Array.from({ length: 9 }, () => SCRATCH_SYMBOLS[randInt(0, SCRATCH_SYMBOLS.length - 1)]);
            const counts = {};
            for (const s of grid) counts[s] = (counts[s] || 0) + 1;
            const bestCount = Math.max(...Object.values(counts));
            const bestSym = Object.keys(counts).find(k => counts[k] === bestCount);

            let prize = 0;
            if (bestCount >= 4) prize = bestSym === '💎' ? 1000 : 600;
            else if (bestCount === 3) prize = bestSym === '💎' ? 500 : 250;
            else if (Math.random() < 0.25) prize = 120;

            const luck = getLuckyMultiplier(user, now);
            const finalPrize = prize * luck;
            if (finalPrize > 0) addWin(user, finalPrize);
            saveEconomy();

            const board =
                `${grid[0]} ${grid[1]} ${grid[2]}\n` +
                `${grid[3]} ${grid[4]} ${grid[5]}\n` +
                `${grid[6]} ${grid[7]} ${grid[8]}`;

            if (finalPrize > 0) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎟️ *GRATTA E VINCI* _(costo ${formatCoins(cost)})_\n\n${board}\n\n🎉 *BIGLIETTO VINCENTE!* Hai vinto *+${formatCoins(finalPrize)}* (soldi finti)${luck > 1 ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            } else {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎟️ *GRATTA E VINCI* _(costo ${formatCoins(cost)})_\n\n${board}\n\n😕 Non hai vinto questa volta. Riprova per provare a vincere fino a *1.000 soldi finti*!\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            }
            return true;
        }

        case 'roulette': {
            const rawBet = args[1]?.toLowerCase();
            const pick = (args[2] || '').toLowerCase();
            if (!rawBet || !pick) {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    "⚠️ Uso: `roulette [somma] [rosso | nero | pari | dispari | 0-36]`\n• Colore/pari/dispari: vinci *2x* in soldi finti\n• Numero esatto: vinci *15x* in soldi finti!"
                );
                return true;
            }
            const bet = rawBet === 'tutto' ? user.wallet : parseInt(rawBet, 10);
            if (isNaN(bet) || bet < 10 || bet > user.wallet) {
                await sendHumanMessage(sock, chatJid, `⚠️ Importo non valido. Portafoglio: *${formatCoins(user.wallet)}*.`);
                return true;
            }

            const numPick = parseInt(pick, 10);
            const isValidNum = !isNaN(numPick) && String(numPick) === pick && numPick >= 0 && numPick <= 36;
            const isValidWord = ['rosso', 'nero', 'pari', 'dispari'].includes(pick);
            if (!isValidNum && !isValidWord) {
                await sendHumanMessage(sock, chatJid, "⚠️ Scegli `rosso`, `nero`, `pari`, `dispari` oppure un numero tra `0` e `36`.");
                return true;
            }

            const result = randInt(0, 36);
            const color = result === 0 ? 'verde' : (ROULETTE_REDS.has(result) ? 'rosso' : 'nero');
            const colorEmoji = result === 0 ? '🟢' : (color === 'rosso' ? '🔴' : '⚫');

            let won = false;
            let mult = 2;
            if (isValidNum) {
                won = result === numPick;
                mult = 15;
            } else if (pick === 'rosso' || pick === 'nero') {
                won = color === pick;
            } else if (pick === 'pari') {
                won = result !== 0 && result % 2 === 0;
            } else if (pick === 'dispari') {
                won = result % 2 === 1;
            }

            if (won) {
                const profit = bet * (mult - 1);
                addWin(user, profit);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎡 *ROULETTE*\nÈ uscito ${colorEmoji} *${result}* (${color})!\n\n🎉 *HAI VINTO x${mult}!* Premio: *+${formatCoins(profit)}* (soldi finti)!\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            } else {
                user.wallet -= bet;
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎡 *ROULETTE*\nÈ uscito ${colorEmoji} *${result}* (${color}).\n\n😅 Hai perso *${formatCoins(bet)}* (soldi finti).\nPortafoglio: *${formatCoins(user.wallet)}*`
                );
            }
            return true;
        }

        case 'indovina': {
            const sub = (args[1] || '').toLowerCase();
            const existing = activeGuess.get(chatJid);

            if (!sub || sub === 'avvia' || sub === 'nuovo') {
                const number = randInt(1, 100);
                activeGuess.set(chatJid, { number, attempts: 0, expiresAt: now + GAME_TIMEOUT });
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🔢 *INDOVINA IL NUMERO (1 - 100)*\n\nHo scelto un numero segreto tra *1* e *100*!\nScrivi \`indovina [numero]\` per tentare.\n💰 Premio per chi indovina: *250 soldi finti*!`
                );
                return true;
            }

            if (!existing || existing.expiresAt < now) {
                activeGuess.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessuna partita attiva! Avviane una con `indovina avvia` (puoi vincere *250 soldi finti*!).");
                return true;
            }

            const guess = parseInt(sub, 10);
            if (isNaN(guess) || guess < 1 || guess > 100) {
                await sendHumanMessage(sock, chatJid, "⚠️ Scrivi un numero valido tra `1` e `100` (es. `indovina 42`).");
                return true;
            }

            existing.attempts += 1;
            if (guess === existing.number) {
                activeGuess.delete(chatJid);
                const luck = getLuckyMultiplier(user, now);
                const reward = 250 * luck;
                addWin(user, reward);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎉 *BRAVISSIMO!* @${userKey.split('@')[0]} ha indovinato il numero *${guess}* in *${existing.attempts}* tentativi!\n💰 Hai vinto *+${formatCoins(reward)}* (soldi finti)${luck > 1 ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`,
                    { mentions: [userKey] }
                );
            } else {
                const hint = guess < existing.number ? '📈 *PIÙ ALTO!*' : '📉 *PIÙ BASSO!*';
                await sendHumanMessage(sock, chatJid, `${hint} (${guess} non è giusto — tentativo #${existing.attempts})`);
            }
            return true;
        }

        case 'anagramma': {
            const word = ANAGRAM_WORDS[randInt(0, ANAGRAM_WORDS.length - 1)];
            const scrambled = scrambleWord(word);
            const reward = 220;
            activeAnagram.set(chatJid, { word, scrambled, reward, expiresAt: now + GAME_TIMEOUT });
            await sendHumanMessage(
                sock,
                chatJid,
                `🔤 *ANAGRAMMA*\n\nRiordina queste lettere:\n👉 *${scrambled.split('').join(' ')}*\n\nRispondi con \`parola [la tua risposta]\` (o \`risolvi [parola]\`).\n💰 Premio: *${formatCoins(reward)}* (soldi finti)!`
            );
            return true;
        }

        case 'parola':
        case 'risolvi': {
            const active = activeAnagram.get(chatJid);
            if (!active || active.expiresAt < now) {
                activeAnagram.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessun anagramma attivo! Scrivi `anagramma` per iniziare e vincere *soldi finti*.");
                return true;
            }
            const guess = (args.slice(1).join('') || '').toUpperCase().trim();
            if (!guess) {
                await sendHumanMessage(sock, chatJid, "⚠️ Scrivi la parola dopo il comando. Esempio: `parola AMICO`");
                return true;
            }
            if (guess === active.word) {
                activeAnagram.delete(chatJid);
                const luck = getLuckyMultiplier(user, now);
                const prize = active.reward * luck;
                addWin(user, prize);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎉 *ESATTO!* @${userKey.split('@')[0]} ha risolto l'anagramma: *${active.word}*!\n💰 Premio: *+${formatCoins(prize)}* (soldi finti)${luck > 1 ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`,
                    { mentions: [userKey] }
                );
            } else {
                await sendHumanMessage(sock, chatJid, `❌ *${guess}* non è la parola corretta! Riprova.`);
            }
            return true;
        }

        case 'matematica': {
            const ops = ['+', '-', '×'];
            const op = ops[randInt(0, ops.length - 1)];
            let a, b, answer;
            if (op === '+') { a = randInt(12, 95); b = randInt(12, 95); answer = a + b; }
            else if (op === '-') { a = randInt(30, 120); b = randInt(5, a - 1); answer = a - b; }
            else { a = randInt(3, 15); b = randInt(3, 12); answer = a * b; }

            const expr = `${a} ${op} ${b}`;
            const reward = 200;
            activeMath.set(chatJid, { expr, answer, reward, expiresAt: now + GAME_TIMEOUT });
            await sendHumanMessage(
                sock,
                chatJid,
                `🧮 *GARA DI MATEMATICA*\n\nQuanto fa *${expr}*?\nRispondi per primo con \`calcolo [numero]\`!\n💰 Premio: *${formatCoins(reward)}* (soldi finti)!`
            );
            return true;
        }

        case 'calcolo': {
            const active = activeMath.get(chatJid);
            if (!active || active.expiresAt < now) {
                activeMath.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessuna gara attiva! Scrivi `matematica` per iniziare e vincere *soldi finti*.");
                return true;
            }
            const ans = parseInt(args[1] || '', 10);
            if (isNaN(ans)) {
                await sendHumanMessage(sock, chatJid, "⚠️ Scrivi un numero! Esempio: `calcolo 42`");
                return true;
            }
            if (ans === active.answer) {
                activeMath.delete(chatJid);
                const luck = getLuckyMultiplier(user, now);
                const prize = active.reward * luck;
                addWin(user, prize);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `⚡ *ESATTO!* @${userKey.split('@')[0]}: *${active.expr} = ${active.answer}*!\n💰 Premio: *+${formatCoins(prize)}* (soldi finti)${luck > 1 ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`,
                    { mentions: [userKey] }
                );
            } else {
                await sendHumanMessage(sock, chatJid, `❌ Sbagliato! *${ans}* non è la risposta giusta.`);
            }
            return true;
        }

        case 'vof':
        case 'veroofalso': {
            const sub = (args[1] || '').toLowerCase();
            const active = activeVoF.get(chatJid);

            if (!sub || !['vero', 'falso', 'v', 'f'].includes(sub)) {
                const picked = TRUE_FALSE_QUESTIONS[randInt(0, TRUE_FALSE_QUESTIONS.length - 1)];
                const reward = 180;
                activeVoF.set(chatJid, { q: picked.q, a: picked.a, reward, expiresAt: now + GAME_TIMEOUT });
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `❓ *VERO O FALSO?*\n\n"${picked.q}"\n\nRispondi con \`vof vero\` oppure \`vof falso\`!\n💰 Premio: *${formatCoins(reward)}* (soldi finti)!`
                );
                return true;
            }

            if (!active || active.expiresAt < now) {
                activeVoF.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessuna domanda attiva! Scrivi `vof` per avviarne una e vincere *soldi finti*.");
                return true;
            }

            const userAnswer = sub === 'vero' || sub === 'v';
            activeVoF.delete(chatJid);
            if (userAnswer === active.a) {
                const luck = getLuckyMultiplier(user, now);
                const prize = active.reward * luck;
                addWin(user, prize);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎉 *RISPOSTA ESATTA!* @${userKey.split('@')[0]}, era *${active.a ? 'VERO' : 'FALSO'}*!\n💰 Premio: *+${formatCoins(prize)}* (soldi finti)${luck > 1 ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`,
                    { mentions: [userKey] }
                );
            } else {
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `❌ Peccato @${userKey.split('@')[0]}! La risposta giusta era *${active.a ? 'VERO' : 'FALSO'}*.`,
                    { mentions: [userKey] }
                );
            }
            return true;
        }

        case 'impiccato': {
            const sub = (args[1] || '').toUpperCase().trim();
            const active = activeHangman.get(chatJid);

            if (!sub || sub === 'AVVIA' || sub === 'NUOVO') {
                const word = HANGMAN_WORDS[randInt(0, HANGMAN_WORDS.length - 1)];
                const game = { word, guessed: new Set(), wrong: 0, maxWrong: 6, reward: 300, expiresAt: now + GAME_TIMEOUT * 2 };
                activeHangman.set(chatJid, game);
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🪢 *GIOCO DELL'IMPICCATO*\n\n${renderHangman(word, game.guessed, 0, game.maxWrong)}\n\nUsa \`impiccato [lettera]\` o \`impiccato [parola]\`.\n💰 Premio: *300 soldi finti*!`
                );
                return true;
            }

            if (!active || active.expiresAt < now) {
                activeHangman.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessuna partita attiva! Scrivi `impiccato avvia` (puoi vincere *300 soldi finti*!).");
                return true;
            }

            if (!/^[A-Z]+$/.test(sub)) {
                await sendHumanMessage(sock, chatJid, "⚠️ Inserisci solo lettere (es. `impiccato A` oppure `impiccato PIZZA`).");
                return true;
            }

            if (sub.length === 1) {
                if (active.guessed.has(sub)) {
                    await sendHumanMessage(sock, chatJid, `ℹ️ La lettera *${sub}* è già stata provata!`);
                    return true;
                }
                active.guessed.add(sub);
                if (!active.word.includes(sub)) {
                    active.wrong += 1;
                }
            } else if (sub === active.word) {
                for (const ch of active.word) active.guessed.add(ch);
            } else {
                active.wrong += 1;
            }

            const completed = active.word.split('').every(ch => active.guessed.has(ch));
            if (completed) {
                activeHangman.delete(chatJid);
                const luck = getLuckyMultiplier(user, now);
                const prize = active.reward * luck;
                addWin(user, prize);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🎉 *PAROLA INDOVINATA!* @${userKey.split('@')[0]} ha salvato l'omino!\nLa parola era: *${active.word}*\n💰 Premio: *+${formatCoins(prize)}* (soldi finti)${luck > 1 ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`,
                    { mentions: [userKey] }
                );
                return true;
            }

            if (active.wrong >= active.maxWrong) {
                activeHangman.delete(chatJid);
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `💀 *GAME OVER!*\n${renderHangman(active.word, active.guessed, active.wrong, active.maxWrong)}\nLa parola era: *${active.word}*. Riprova con \`impiccato avvia\`!`
                );
                return true;
            }

            await sendHumanMessage(
                sock,
                chatJid,
                `🪢 *IMPICCATO*\n\n${renderHangman(active.word, active.guessed, active.wrong, active.maxWrong)}\nLettere provate: ${Array.from(active.guessed).join(', ') || 'nessuna'}`
            );
            return true;
        }

        case 'pesca': {
            const elapsed = now - (user.lastFish || 0);
            if (elapsed < FISH_COOLDOWN) {
                await sendHumanMessage(sock, chatJid, `⏳ I pesci devono riposare! Torna tra *${formatRemaining(FISH_COOLDOWN - elapsed)}*.`);
                return true;
            }
            user.lastFish = now;
            const roll = Math.random();
            let idx = 0;
            if (roll > 0.96) idx = 7;
            else if (roll > 0.88) idx = 6;
            else if (roll > 0.74) idx = 5;
            else if (roll > 0.58) idx = 4;
            else if (roll > 0.40) idx = 3;
            else if (roll > 0.22) idx = 2;
            else if (roll > 0.08) idx = 1;

            const caught = FISH_CATCHES[idx];
            const luck = getLuckyMultiplier(user, now);
            const reward = randInt(caught.min, caught.max) * luck;
            user.wallet += reward;
            saveEconomy();
            await sendHumanMessage(
                sock,
                chatJid,
                `🎣 Hai pescato: ${caught.emoji} *${caught.name}*!\n💰 Venduto subito per *+${formatCoins(reward)}* (soldi finti)${luck > 1 ? ' (🍀 bonus x2!)' : ''}!\nPortafoglio: *${formatCoins(user.wallet)}*`
            );
            return true;
        }

        case 'duello': {
            if (!isGroup) {
                await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* `duello` funziona solo nei gruppi.");
                return true;
            }
            if (!targetMention) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `duello @utente [somma]`\nChi vince il tiro di dadi prende il piatto in *soldi finti*!");
                return true;
            }
            const { key: oppKey, data: opp } = getUser(targetMention);
            if (oppKey === userKey) {
                await sendHumanMessage(sock, chatJid, "😅 Non puoi sfidare te stesso!");
                return true;
            }
            const rawBet = args.slice(1).find(a => /^\d+$/.test(a));
            const bet = rawBet ? parseInt(rawBet, 10) : 100;
            if (isNaN(bet) || bet < 10) {
                await sendHumanMessage(sock, chatJid, "⚠️ Puntata minima: *10 soldi finti*.");
                return true;
            }
            if (user.wallet < bet) {
                await sendHumanMessage(sock, chatJid, `⚠️ Non hai *${formatCoins(bet)}* nel portafoglio.`);
                return true;
            }
            if (opp.wallet < bet) {
                await sendHumanMessage(sock, chatJid, `⚠️ @${oppKey.split('@')[0]} non ha abbastanza soldi finti per questa sfida.`, { mentions: [oppKey] });
                return true;
            }
            activeDuels.set(chatJid, { challenger: userKey, opponent: oppKey, amount: bet, expiresAt: now + DUEL_TIMEOUT });
            await sendHumanMessage(
                sock,
                chatJid,
                `⚔️ *SFIDA A DUELLO (DADI)!*\n\n@${userKey.split('@')[0]} sfida @${oppKey.split('@')[0]} per *${formatCoins(bet)}* a testa (piatto totale: *${formatCoins(bet * 2)}* in soldi finti)!\n\n@${oppKey.split('@')[0]}, scrivi \`accetta\` o \`rifiuta\` entro 2 minuti.`,
                { mentions: [userKey, oppKey] }
            );
            return true;
        }

        case 'accetta': {
            const duel = activeDuels.get(chatJid);
            if (!duel || duel.expiresAt < now) {
                activeDuels.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessun duello in attesa da accettare.");
                return true;
            }
            if (userKey !== duel.opponent) {
                await sendHumanMessage(sock, chatJid, `⚠️ Solo @${duel.opponent.split('@')[0]} può accettare questa sfida.`, { mentions: [duel.opponent] });
                return true;
            }
            const { key: cKey, data: cData } = getUser(duel.challenger);
            const { key: oKey, data: oData } = getUser(duel.opponent);
            if (cData.wallet < duel.amount || oData.wallet < duel.amount) {
                activeDuels.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "⚠️ Uno dei giocatori non ha più abbastanza soldi finti! Duello annullato.");
                return true;
            }
            activeDuels.delete(chatJid);

            const roll1 = randInt(1, 6) + randInt(1, 6);
            const roll2 = randInt(1, 6) + randInt(1, 6);
            let msg = `🎲 *RISULTATO DUELLO*\n• @${cKey.split('@')[0]}: *${roll1}*\n• @${oKey.split('@')[0]}: *${roll2}*\n\n`;

            if (roll1 === roll2) {
                msg += `🤝 *Pareggio!* Nessun soldo finto scambiato.`;
            } else if (roll1 > roll2) {
                cData.wallet += duel.amount;
                oData.wallet -= duel.amount;
                cData.wins = (cData.wins || 0) + 1;
                msg += `🏆 Vince @${cKey.split('@')[0]} e porta a casa *+${formatCoins(duel.amount)}* (soldi finti)!`;
            } else {
                oData.wallet += duel.amount;
                cData.wallet -= duel.amount;
                oData.wins = (oData.wins || 0) + 1;
                msg += `🏆 Vince @${oKey.split('@')[0]} e porta a casa *+${formatCoins(duel.amount)}* (soldi finti)!`;
            }
            saveEconomy();
            await sendHumanMessage(sock, chatJid, msg, { mentions: [cKey, oKey] });
            return true;
        }

        case 'rifiuta': {
            const duel = activeDuels.get(chatJid);
            if (!duel || duel.expiresAt < now) {
                activeDuels.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessun duello in attesa da rifiutare.");
                return true;
            }
            if (userKey !== duel.opponent && userKey !== duel.challenger) {
                await sendHumanMessage(sock, chatJid, "⚠️ Non fai parte di questo duello.");
                return true;
            }
            activeDuels.delete(chatJid);
            await sendHumanMessage(sock, chatJid, `❌ Duello annullato da @${userKey.split('@')[0]}.`, { mentions: [userKey] });
            return true;
        }

        case 'tris': {
            if (!isGroup) {
                await sendHumanMessage(sock, chatJid, "⛔ *Errore di sistema:* `tris` funziona solo nei gruppi.");
                return true;
            }
            // Se viene passato un numero 1-9 e c'è una partita attiva, esegue direttamente la mossa!
            if (/^[1-9]$/.test(args[1] || '') && activeTris.has(chatJid)) {
                return executeMinigame('mossa', ctx);
            }
            if (!targetMention) {
                await sendHumanMessage(sock, chatJid, "⚠️ Uso: `tris @utente [somma opzionale]`\nChi vince prende *+250 soldi finti* (o il doppio della puntata)!");
                return true;
            }
            const { key: oppKey, data: opp } = getUser(targetMention);
            if (oppKey === userKey) {
                await sendHumanMessage(sock, chatJid, "😅 Non puoi giocare a Tris contro te stesso!");
                return true;
            }
            const rawStake = args.slice(1).find(a => /^\d+$/.test(a));
            const stake = rawStake ? parseInt(rawStake, 10) : 0;
            if (stake > 0) {
                if (user.wallet < stake || opp.wallet < stake) {
                    await sendHumanMessage(sock, chatJid, `⚠️ Entrambi i giocatori devono avere almeno *${formatCoins(stake)}* (soldi finti).`);
                    return true;
                }
            }
            const board = Array(9).fill(null);
            activeTris.set(chatJid, { p1: userKey, p2: oppKey, board, turn: userKey, stake, expiresAt: now + GAME_TIMEOUT * 2 });
            const prizeText = stake > 0 ? `*+${formatCoins(stake)}* (piatto scommesso)` : `*250 soldi finti*`;
            await sendHumanMessage(
                sock,
                chatJid,
                `❌⭕ *TRIS INIZIATO!*\n• ❌ @${userKey.split('@')[0]}\n• ⭕ @${oppKey.split('@')[0]}\n• Premio: ${prizeText}\n\n${renderTrisBoard(board)}\n\nTocca a @${userKey.split('@')[0]}! Scrivi \`mossa [1-9]\` (o \`tris [1-9]\`).`,
                { mentions: [userKey, oppKey] }
            );
            return true;
        }

        case 'mossa': {
            const game = activeTris.get(chatJid);
            if (!game || game.expiresAt < now) {
                activeTris.delete(chatJid);
                await sendHumanMessage(sock, chatJid, "ℹ️ Nessuna partita a Tris attiva! Avviane una con `tris @utente`.");
                return true;
            }
            if (userKey !== game.p1 && userKey !== game.p2) {
                await sendHumanMessage(sock, chatJid, "⚠️ Non stai partecipando a questa partita di Tris.");
                return true;
            }
            if (userKey !== game.turn) {
                await sendHumanMessage(sock, chatJid, `⏳ Non è il tuo turno! Tocca a @${game.turn.split('@')[0]}.`, { mentions: [game.turn] });
                return true;
            }
            const pos = parseInt(args[1] || '', 10);
            if (isNaN(pos) || pos < 1 || pos > 9 || game.board[pos - 1]) {
                await sendHumanMessage(sock, chatJid, "⚠️ Scegli una casella libera tra `1` e `9`.");
                return true;
            }
            const mark = userKey === game.p1 ? 'X' : 'O';
            game.board[pos - 1] = mark;
            game.expiresAt = now + GAME_TIMEOUT * 2;

            const result = checkTrisWinner(game.board);
            const boardText = renderTrisBoard(game.board);

            if (result === 'X' || result === 'O') {
                activeTris.delete(chatJid);
                const winnerKey = result === 'X' ? game.p1 : game.p2;
                const loserKey = result === 'X' ? game.p2 : game.p1;
                const { data: winner } = getUser(winnerKey);
                const { data: loser } = getUser(loserKey);
                let prize = 250;
                if (game.stake > 0 && loser.wallet >= game.stake) {
                    prize = game.stake;
                    loser.wallet -= game.stake;
                }
                addWin(winner, prize);
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🏆 *TRIS — VITTORIA!*\n\n${boardText}\n\n@${winnerKey.split('@')[0]} ha battuto @${loserKey.split('@')[0]} e vince *+${formatCoins(prize)}* (soldi finti)!`,
                    { mentions: [winnerKey, loserKey] }
                );
                return true;
            }

            if (result === 'DRAW') {
                activeTris.delete(chatJid);
                const { data: p1Data } = getUser(game.p1);
                const { data: p2Data } = getUser(game.p2);
                p1Data.wallet += 50;
                p2Data.wallet += 50;
                saveEconomy();
                await sendHumanMessage(
                    sock,
                    chatJid,
                    `🤝 *TRIS — PAREGGIO!*\n\n${boardText}\n\n+50 soldi finti a testa per la bella partita!`,
                    { mentions: [game.p1, game.p2] }
                );
                return true;
            }

            game.turn = userKey === game.p1 ? game.p2 : game.p1;
            await sendHumanMessage(
                sock,
                chatJid,
                `❌⭕ *TRIS*\n\n${boardText}\n\nTocca a @${game.turn.split('@')[0]}! (\`mossa [1-9]\`)`,
                { mentions: [game.turn] }
            );
            return true;
        }
    }

    return false;
}
