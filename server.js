'use strict';
/* 🎄 Giochi di Natale v2 – server senza dipendenze esterne (solo Node.js 18+).
   Tempo reale: Server-Sent Events (server -> client) con modalità di riserva a polling, + POST (client -> server).
   Il server decide tutto (turni, punteggi, ruoli segreti): nessuno può barare dal telefono. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_PLAYERS = 14;
const QUIZ_TIME = 20000;
const QUIZ_REVEAL = 7000;

/* ===================== CONTENUTI PREDEFINITI ===================== */
let QUESTIONS = [];
try {
  QUESTIONS = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8'))
    .filter(q => q && typeof q.q === 'string' && Array.isArray(q.options) && q.options.length >= 2 &&
                 Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length);
} catch (e) { console.error('questions.json non valido:', e.message); }

const DEF = {
  mimo: ['Babbo Natale che scende dal camino', 'Fare l\'albero di Natale', 'Scartare un regalo brutto', 'Pattinare sul ghiaccio',
    'Cantare nel coro', 'Renna', 'Pupazzo di neve', 'La nonna che cucina', 'Giocare a tombola', 'Tagliare il panettone', 'Sciare',
    'Accendere il camino', 'Fare un brindisi', 'Fuochi d\'artificio', 'Elfo che costruisce giocattoli', 'Battaglia di palle di neve',
    'Mangiare troppo al cenone', 'Dormire sul divano dopo pranzo', 'Incartare un regalo', 'Mettere la stella sull\'albero',
    'Befana sulla scopa', 'Ballare a Capodanno', 'Selfie di famiglia', 'Il Grinch', 'Angelo', 'Pinguino', 'Orso polare', 'Slitta',
    'Suonare le campanelle', 'Re Magi sul cammello', 'Appendere le calze', 'Bacio sotto il vischio', 'Videochiamata con i parenti',
    'Lavare i piatti dopo il cenone', 'Districare le luci dell\'albero', 'Conto alla rovescia di mezzanotte', 'Fare gli struffoli',
    'Scrivere la letterina a Babbo Natale', 'Costruire un igloo', 'Bere la cioccolata calda bollente'],
  impostore: ['Dolci: Panettone', 'Dolci: Pandoro', 'Dolci: Torrone', 'Dolci: Struffoli', 'Dolci: Panforte', 'Dolci: Cioccolata calda',
    'Personaggi: Babbo Natale', 'Personaggi: Befana', 'Personaggi: Grinch', 'Personaggi: Rudolph', 'Personaggi: Elfo', 'Personaggi: Pupazzo di neve',
    'Oggetti: Albero di Natale', 'Oggetti: Presepe', 'Oggetti: Calza', 'Oggetti: Slitta', 'Oggetti: Palline', 'Oggetti: Lucine',
    'Oggetti: Stella cometa', 'Oggetti: Campanella', 'Oggetti: Candela', 'Oggetti: Camino', 'Cibo: Lenticchie', 'Cibo: Cotechino',
    'Cibo: Tortellini in brodo', 'Cibo: Capitone', 'Cibo: Lasagne', 'Bevande: Spumante', 'Luoghi: Polo Nord', 'Luoghi: Pista di pattinaggio',
    'Luoghi: Mercatino di Natale', 'Luoghi: Baita in montagna', 'Attività: Tombola', 'Attività: Scartare i regali', 'Attività: Cenone',
    'Attività: Fuochi d\'artificio', 'Attività: Sciare', 'Attività: Messa di mezzanotte'],
  chi: ['Chi mangia di più al cenone?', 'Chi si addormenta per primo sul divano?', 'Chi aprirebbe i regali prima del tempo?',
    'Chi ricicla i regali?', 'Chi canta peggio?', 'Chi arriva sempre in ritardo?', 'Chi passa più tempo al telefono?',
    'Chi si commuove più facilmente?', 'Chi bara a tombola?', 'Chi fa i regali all\'ultimo minuto?', 'Chi sarebbe il miglior Babbo Natale?',
    'Chi è il più goloso di panettone?', 'Chi farebbe il Grinch?', 'Chi racconta le barzellette peggiori?', 'Chi perde sempre le chiavi?',
    'Chi sopravvivrebbe al Polo Nord?', 'Chi vincerebbe una gara di ballo?', 'Chi è il più competitivo ai giochi?',
    'Chi fa i pacchetti più belli?', 'Chi parla di più a tavola?', 'Chi diventerebbe famoso su internet?', 'Chi si perderebbe in un mercatino di Natale?'],
  disegno: ['Albero di Natale', 'Renna', 'Pupazzo di neve', 'Slitta', 'Stella cometa', 'Regalo', 'Calza', 'Campanella', 'Candela',
    'Panettone', 'Babbo Natale', 'Befana', 'Pinguino', 'Fiocco di neve', 'Camino', 'Angelo', 'Presepe', 'Cammello', 'Elfo',
    'Bastoncino di zucchero', 'Ghirlanda', 'Vischio', 'Igloo', 'Sci', 'Biscotto', 'Cioccolata calda', 'Orso polare', 'Sciarpa', 'Guanti',
    'Cappello di Babbo Natale', 'Fuochi d\'artificio', 'Orologio', 'Tombola', 'Torta', 'Lanterna', 'Pallina', 'Casa innevata',
    'Montagna', 'Gatto', 'Spumante', 'Stella', 'Luna', 'Cupcake', 'Treno', 'Orsacchiotto']
};
const LISTS = ['mimo', 'impostore', 'chi', 'disegno'];

/* ===================== UTILITÀ ===================== */
const rnd = n => Math.floor(Math.random() * n);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const uid = () => crypto.randomBytes(8).toString('hex');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const clean = (s, n) => String(s == null ? '' : s).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const cleanName = s => clean(s, 14).replace(/[&"']/g, '');
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function tally(votes) { const t = {}; for (const v of Object.values(votes)) t[v] = (t[v] || 0) + 1; return t; }
function topOf(t) { let m = 0, ids = []; for (const [k, v] of Object.entries(t)) { if (v > m) { m = v; ids = [k]; } else if (v === m) ids.push(k); } return ids; }
const pick = (v, allowed, def) => { v = +v; return allowed.includes(v) ? v : def; };
const SILENT = Symbol('silent');

/* ===================== SALE E GIOCATORI ===================== */
const rooms = new Map();
const emptyCustom = () => ({ quiz: [], mimo: [], impostore: [], chi: [], disegno: [], only: {} });

function createRoom() {
  let code;
  do { code = Array.from({ length: 4 }, () => ALPHABET[rnd(ALPHABET.length)]).join(''); } while (rooms.has(code));
  const room = { code, hostId: null, players: [], phase: 'lobby', game: null, timers: [], auto: null, bc: null,
                 lastActive: Date.now(), custom: emptyCustom(), santa: null, lastStart: null };
  rooms.set(code, room);
  return room;
}
function addPlayer(room, name) {
  let n = name, i = 2;
  while (room.players.some(p => p.name.toLowerCase() === n.toLowerCase())) n = name.slice(0, 12) + ' ' + i++;
  const p = { id: uid(), token: uid() + uid(), name: n, stars: 0, res: null, online: false, offlineTimer: null, poll: null, sentRev: null, sentN: 0 };
  room.players.push(p);
  return p;
}
const byId = (room, id) => room.players.find(p => p.id === id);
const present = (room, id) => !!byId(room, id);
const onlineIn = (room, ids) => ids.filter(id => { const p = byId(room, id); return p && p.online; });
const star = (room, ids) => ids.forEach(id => { const p = byId(room, id); if (p) p.stars++; });

function addTimer(room, fn, ms) {
  const t = setTimeout(() => {
    room.timers = room.timers.filter(x => x !== t);
    try { fn(); } catch (e) { console.error(e); }
    broadcast(room);
  }, ms);
  room.timers.push(t);
}
function clearTimers(room) {
  room.timers.forEach(clearTimeout); room.timers = [];
  if (room.auto) { clearInterval(room.auto); room.auto = null; }
}

/* ===================== CONTENUTI PERSONALIZZATI ===================== */
function sanitizeCustom(c) {
  const out = emptyCustom();
  if (!c || typeof c !== 'object') return out;
  if (Array.isArray(c.quiz)) for (const q of c.quiz.slice(0, 150)) {
    if (!q) continue;
    const text = clean(q.q, 200), ok = clean(q.ok, 80);
    const wrong = (Array.isArray(q.wrong) ? q.wrong : []).map(w => clean(w, 80)).filter(Boolean).slice(0, 3);
    if (text && ok && wrong.length) out.quiz.push({ q: text, ok, wrong });
  }
  for (const k of LISTS) if (Array.isArray(c[k])) {
    const seen = new Set();
    for (const s of c[k].slice(0, 400)) { const v = clean(s, 80); if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out[k].push(v); } }
    out[k] = out[k].slice(0, 300);
  }
  if (c.only && typeof c.only === 'object') for (const k of ['quiz', ...LISTS]) out.only[k] = !!c.only[k];
  return out;
}
function listPool(room, k) {
  const c = room.custom[k];
  return room.custom.only[k] && c.length ? c.slice() : DEF[k].concat(c);
}

/* ===================== VISTE ===================== */
function viewFor(room, p, opt) {
  const v = {
    code: room.code, you: p.id, host: room.hostId, phase: room.phase,
    players: room.players.map(x => ({ id: x.id, name: x.name, online: x.online, stars: x.stars })),
    counts: Object.fromEntries(['quiz', ...LISTS].map(k => [k, room.custom[k].length])),
    game: null
  };
  if (room.hostId === p.id) v.custom = room.custom;
  if (room.santa && room.santa.pairs[p.id]) v.santa = { to: room.santa.names[room.santa.pairs[p.id]], budget: room.santa.budget };
  const G = GAMES[room.phase];
  if (G && room.game) v.game = G.view(room, p, room.game, opt || {});
  return v;
}
function send1(room, p) {
  if (!p.res) return;
  try { p.res.write('data: ' + JSON.stringify(viewFor(room, p, { sse: true })) + '\n\n'); } catch (e) { /* connessione chiusa */ }
}
function broadcast(room) {
  if (room.bc) { clearTimeout(room.bc); room.bc = null; }
  room.lastActive = Date.now();
  room.players.forEach(p => send1(room, p));
}
function broadcastSoon(room, ms) { if (!room.bc) room.bc = setTimeout(() => { room.bc = null; broadcast(room); }, ms || 120); }

/* ===================== GIOCHI ===================== */
const GAMES = {};

/* ---------- 🎱 TOMBOLA ---------- */
const PRIZES = [
  { key: 'ambo', label: 'Ambo', need: 2 }, { key: 'terno', label: 'Terno', need: 3 },
  { key: 'quaterna', label: 'Quaterna', need: 4 }, { key: 'cinquina', label: 'Cinquina', need: 5 },
  { key: 'tombola', label: 'Tombola!', need: 15 }
];
function genCard() {
  for (;;) {
    const rows = [], colCount = Array(9).fill(0);
    for (let r = 0; r < 3; r++) { const cols = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, 5); rows.push(cols); cols.forEach(c => colCount[c]++); }
    if (!colCount.every(c => c >= 1)) continue;
    const card = [Array(9).fill(null), Array(9).fill(null), Array(9).fill(null)];
    for (let c = 0; c < 9; c++) {
      const lo = c === 0 ? 1 : c * 10, hi = c === 8 ? 90 : c * 10 + 9;
      const pool = []; for (let n = lo; n <= hi; n++) pool.push(n);
      const nums = shuffle(pool).slice(0, colCount[c]).sort((a, b) => a - b);
      let k = 0; for (let r = 0; r < 3; r++) if (rows[r].includes(c)) card[r][c] = nums[k++];
    }
    return card;
  }
}
function tStats(g, pid) {
  const set = new Set(g.drawn); let best = 0, total = 0;
  for (const card of g.cards[pid] || []) {
    let t = 0;
    for (const row of card) { let c = 0; for (const n of row) if (n && set.has(n)) c++; best = Math.max(best, c); t += c; }
    total = Math.max(total, t);
  }
  return { best, total };
}
function tombolaDraw(room) {
  const g = room.game;
  if (room.phase !== 'tombola' || g.finished) return;
  const left = []; for (let n = 1; n <= 90; n++) if (!g.drawn.includes(n)) left.push(n);
  if (!left.length) { g.finished = true; return; }
  const n = left[rnd(left.length)];
  g.drawn.push(n); g.last = n;
  for (const pr of g.prizes) {
    if (pr.winners) continue;
    const w = room.players.filter(p => g.cards[p.id] && (pr.key === 'tombola' ? tStats(g, p.id).total >= 15 : tStats(g, p.id).best >= pr.need));
    if (w.length) { pr.winners = w.map(x => x.name); w.forEach(x => x.stars++); }
  }
  if (g.prizes[g.prizes.length - 1].winners || g.drawn.length >= 90) { g.finished = true; g.auto = false; clearTimers(room); }
}
GAMES.tombola = {
  min: 1,
  start(room, o) {
    const nCards = pick(o.cards, [1, 2, 3], 2);
    const g = { nCards, drawn: [], last: null, auto: false, finished: false, cards: {}, prizes: PRIZES.map(p => ({ ...p, winners: null })) };
    room.players.forEach(p => { g.cards[p.id] = Array.from({ length: nCards }, genCard); });
    room.game = g;
  },
  join(room, p) { const g = room.game; if (!g.drawn.length) g.cards[p.id] = Array.from({ length: g.nCards }, genCard); },
  action(room, pl, b, host) {
    const g = room.game;
    if (b.type === 'draw') { if (!host) return 'Solo l\'host può estrarre'; tombolaDraw(room); return; }
    if (b.type === 'auto') {
      if (!host || g.finished) return 'Non disponibile';
      g.auto = !!b.on;
      if (room.auto) { clearInterval(room.auto); room.auto = null; }
      if (g.auto) room.auto = setInterval(() => { tombolaDraw(room); broadcast(room); }, 5000);
      return;
    }
    return 'Azione sconosciuta';
  },
  view(room, p, g) {
    return {
      drawn: g.drawn, last: g.last, auto: g.auto, finished: g.finished,
      prizes: g.prizes.map(x => ({ label: x.label, winners: x.winners })),
      cards: g.cards[p.id] || null,
      progress: room.players.filter(x => g.cards[x.id]).map(x => ({ id: x.id, ...tStats(g, x.id) }))
    };
  }
};

/* ---------- 🎅 QUIZ ---------- */
function quizNext(room) {
  const g = room.game;
  g.idx++;
  if (g.idx >= g.qs.length) {
    g.state = 'end'; g.q = null;
    const top = Math.max(0, ...Object.values(g.scores));
    if (top > 0) star(room, Object.keys(g.scores).filter(id => g.scores[id] === top));
    return;
  }
  const src = g.qs[g.idx];
  const opts = shuffle(src.options.map((t, i) => ({ t, i })));
  g.q = { text: src.q, options: opts.map(o => o.t), correct: opts.findIndex(o => o.i === src.answer), family: !!src.family };
  g.state = 'question'; g.answers = {}; g.gained = {};
  g.deadline = Date.now() + QUIZ_TIME;
  addTimer(room, () => quizReveal(room), QUIZ_TIME + 300);
}
function quizReveal(room) {
  const g = room.game;
  if (room.phase !== 'quiz' || g.state !== 'question') return;
  clearTimers(room);
  for (const [pid, a] of Object.entries(g.answers)) if (a.i === g.q.correct) {
    g.gained[pid] = 100 + Math.round(100 * Math.max(0, (g.deadline - a.t) / QUIZ_TIME));
    g.scores[pid] = (g.scores[pid] || 0) + g.gained[pid];
  }
  g.state = 'reveal'; g.deadline = Date.now();
  addTimer(room, () => quizNext(room), QUIZ_REVEAL);
}
GAMES.quiz = {
  min: 1,
  start(room, o) {
    const n = pick(o.n, [5, 10, 15], 10);
    const cust = room.custom.quiz.map(q => ({ q: q.q, options: [q.ok, ...q.wrong], answer: 0, family: true }));
    let list = shuffle(cust).slice(0, n);
    if (!(room.custom.only.quiz && cust.length)) list = list.concat(shuffle(QUESTIONS).slice(0, n - list.length));
    if (!list.length) return 'Nessuna domanda disponibile';
    room.game = { qs: shuffle(list), idx: -1, state: 'question', q: null, answers: {}, gained: {}, scores: {}, deadline: 0 };
    room.players.forEach(p => { room.game.scores[p.id] = 0; });
    quizNext(room);
  },
  join(room, p) { room.game.scores[p.id] = 0; },
  action(room, pl, b, host) {
    const g = room.game;
    if (b.type === 'answer') {
      if (g.state !== 'question') return 'Domanda chiusa';
      const i = parseInt(b.i, 10);
      if (!(i >= 0 && i < g.q.options.length)) return 'Risposta non valida';
      if (g.answers[pl.id]) return 'Hai già risposto';
      g.answers[pl.id] = { i, t: Date.now() };
      if (onlineIn(room, room.players.map(p => p.id)).every(id => g.answers[id])) quizReveal(room);
      return;
    }
    if (b.type === 'next') {
      if (!host) return 'Solo l\'host può farlo';
      if (g.state === 'question') quizReveal(room); else if (g.state === 'reveal') { clearTimers(room); quizNext(room); }
      return;
    }
    return 'Azione sconosciuta';
  },
  view(room, p, g) {
    const v = { state: g.state, idx: g.idx, total: g.qs.length, scores: g.scores, total_time: QUIZ_TIME };
    if (g.q) {
      v.text = g.q.text; v.options = g.q.options; v.family = g.q.family;
      v.myAnswer = g.answers[p.id] ? g.answers[p.id].i : null;
      v.answered = Object.keys(g.answers);
      if (g.state === 'question') v.remaining = Math.max(0, g.deadline - Date.now());
      if (g.state === 'reveal') { v.correct = g.q.correct; v.gained = g.gained; }
    }
    return v;
  }
};

/* ---------- 🎄 TRIS e 🔴 FORZA 4 ---------- */
const LINES3 = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function duelFinish(room, g, winner, line) { g.winner = winner; g.line = line; if (winner === 0 || winner === 1) star(room, [g.p[winner]]); }
function duelGame(kind) {
  return {
    min: 2,
    start(room, b) {
      const ids = room.players.map(p => p.id);
      const p1 = ids.includes(b.p1) ? b.p1 : ids[0];
      let p2 = ids.includes(b.p2) ? b.p2 : ids.find(i => i !== p1);
      if (p1 === p2) p2 = ids.find(i => i !== p1);
      room.game = { p: [p1, p2], board: Array(kind === 'tris' ? 9 : 42).fill(null), turn: 0, first: 0, winner: null, line: null };
    },
    action(room, pl, b, host) {
      const g = room.game;
      if (b.type === 'rematch') {
        if (!host && !g.p.includes(pl.id)) return 'Non disponibile';
        if (g.winner === null) return 'La partita è in corso';
        const f = 1 - g.first;
        room.game = { p: g.p, board: Array(g.board.length).fill(null), turn: f, first: f, winner: null, line: null };
        return;
      }
      if (b.type !== 'move') return 'Azione sconosciuta';
      if (g.winner !== null) return 'Partita finita';
      if (g.p[g.turn] !== pl.id) return 'Non è il tuo turno';
      const i = parseInt(b.i, 10);
      if (kind === 'tris') {
        if (!(i >= 0 && i < 9) || g.board[i] !== null) return 'Mossa non valida';
        g.board[i] = g.turn;
        for (const l of LINES3) if (l.every(k => g.board[k] === g.turn)) return duelFinish(room, g, g.turn, l);
      } else {
        if (!(i >= 0 && i < 7)) return 'Mossa non valida';
        let r = 5; while (r >= 0 && g.board[r * 7 + i] !== null) r--;
        if (r < 0) return 'Colonna piena';
        g.board[r * 7 + i] = g.turn;
        for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
          const line = [r * 7 + i];
          for (const s of [1, -1]) {
            let rr = r + dr * s, cc = i + dc * s;
            while (rr >= 0 && rr < 6 && cc >= 0 && cc < 7 && g.board[rr * 7 + cc] === g.turn) { line.push(rr * 7 + cc); rr += dr * s; cc += dc * s; }
          }
          if (line.length >= 4) return duelFinish(room, g, g.turn, line);
        }
      }
      if (g.board.every(x => x !== null)) return duelFinish(room, g, 'draw', null);
      g.turn = 1 - g.turn;
    },
    leave(room, id) { if (room.game.p.includes(id)) backToLobby(room); },
    view(room, p, g) { return { p: g.p, board: g.board, turn: g.turn, winner: g.winner, line: g.line }; }
  };
}
GAMES.tris = duelGame('tris');
GAMES.forza4 = duelGame('forza4');

/* ---------- 🕵️ IMPOSTORE ---------- */
function parseCat(s) { const i = s.indexOf(':'); return i > 0 ? [s.slice(0, i).trim(), s.slice(i + 1).trim()] : ['Natale', s.trim()]; }
function impEnd(room, impWins) {
  const g = room.game;
  g.state = 'end'; g.winner = impWins ? 'imp' : 'town';
  star(room, impWins ? [g.imp] : g.ids.filter(id => id !== g.imp));
}
function impResolve(room) {
  const g = room.game;
  const top = topOf(tally(g.votes));
  g.accused = top.length === 1 ? top[0] : null;
  if (g.accused === g.imp) g.state = 'guess'; else impEnd(room, true);
}
GAMES.impostore = {
  min: 3,
  start(room) {
    const pool = listPool(room, 'impostore');
    if (!pool.length) return 'Nessuna parola disponibile';
    const [cat, word] = parseCat(pool[rnd(pool.length)]);
    const ids = room.players.map(p => p.id);
    room.game = { ids, order: shuffle(ids), imp: ids[rnd(ids.length)], word, cat, state: 'clues', votes: {}, accused: null, guess: null, winner: null };
  },
  action(room, pl, b, host) {
    const g = room.game;
    if (b.type === 'toVote') { if (!host) return 'Solo l\'host può farlo'; if (g.state !== 'clues') return 'Non ora'; g.state = 'vote'; return; }
    if (b.type === 'vote') {
      if (g.state !== 'vote') return 'Votazione chiusa';
      if (!g.ids.includes(pl.id)) return 'Questa manche la guardi da spettatore';
      if (g.votes[pl.id]) return 'Hai già votato';
      if (!g.ids.includes(b.target) || b.target === pl.id || !present(room, b.target)) return 'Voto non valido';
      g.votes[pl.id] = b.target;
      if (onlineIn(room, g.ids).every(id => g.votes[id])) impResolve(room);
      return;
    }
    if (b.type === 'impGuess') {
      if (g.state !== 'guess' || pl.id !== g.imp) return 'Non ora';
      g.guess = clean(b.text, 40);
      const a = norm(g.guess), w = norm(g.word);
      impEnd(room, a === w || (w.length > 4 && lev(a, w) <= 1));
      return;
    }
    if (b.type === 'force') {
      if (!host) return 'Solo l\'host può farlo';
      if (g.state === 'vote') impResolve(room); else if (g.state === 'guess') { g.guess = '—'; impEnd(room, false); }
      return;
    }
    return 'Azione sconosciuta';
  },
  leave(room, id) {
    const g = room.game;
    if (g.state === 'end') return;
    if (id === g.imp) { g.state = 'end'; g.winner = 'left'; return; }
    g.ids = g.ids.filter(x => x !== id); g.order = g.order.filter(x => x !== id); delete g.votes[id];
    for (const [k, v] of Object.entries(g.votes)) if (v === id) delete g.votes[k];
    if (g.ids.length < 3) { g.state = 'end'; g.winner = 'left'; }
  },
  view(room, p, g) {
    const inGame = g.ids.includes(p.id), end = g.state === 'end';
    return {
      ids: g.ids, order: g.order, state: g.state, inGame, isImp: inGame && p.id === g.imp,
      cat: inGame || end ? g.cat : null,
      word: end || (inGame && p.id !== g.imp) ? g.word : null,
      imp: end || g.state === 'guess' ? g.imp : null,
      voted: Object.keys(g.votes), myVote: g.votes[p.id] || null,
      tally: g.state === 'guess' || end ? tally(g.votes) : null,
      accused: g.accused, guess: end ? g.guess : null, winner: g.winner
    };
  }
};

/* ---------- 🎭 MIMO ---------- */
function mimoWord(g) { if (g.used >= g.deck.length) { g.deck = shuffle(g.deck); g.used = 0; } g.word = g.deck[g.used++]; }
function mimoAdvance(room) {
  const g = room.game;
  g.idx++;
  while (g.idx < g.order.length && !present(room, g.order[g.idx])) g.idx++;
  if (g.idx >= g.order.length) {
    g.state = 'end';
    const top = Math.max(0, ...Object.values(g.scores));
    if (top > 0) star(room, Object.keys(g.scores).filter(id => g.scores[id] === top && present(room, id)));
  } else g.state = 'ready';
}
function mimoEndTurn(room) {
  const g = room.game;
  if (g.state !== 'play') return;
  clearTimers(room);
  g.last = { by: g.order[g.idx], list: g.guessed }; g.guessed = []; g.word = null;
  mimoAdvance(room);
}
GAMES.mimo = {
  min: 2,
  start(room, o) {
    const pool = listPool(room, 'mimo');
    if (!pool.length) return 'Nessuna parola disponibile';
    const time = pick(o.time, [45, 60, 90], 60) * 1000, rounds = pick(o.rounds, [1, 2], 1);
    const ids = shuffle(room.players.map(p => p.id));
    let order = []; for (let r = 0; r < rounds; r++) order = order.concat(ids);
    room.game = { order, idx: 0, state: 'ready', time, deadline: 0, word: null, deck: shuffle(pool), used: 0, scores: {}, guessed: [], last: null };
    ids.forEach(id => { room.game.scores[id] = 0; });
  },
  join(room, p) { room.game.scores[p.id] = 0; },
  action(room, pl, b, host) {
    const g = room.game, perf = g.order[g.idx], isPerf = pl.id === perf;
    if (b.type === 'mimoGo') {
      if (g.state !== 'ready') return 'Non ora';
      if (!isPerf && !host) return 'Tocca a chi deve mimare';
      g.state = 'play'; g.deadline = Date.now() + g.time; g.guessed = []; mimoWord(g);
      addTimer(room, () => mimoEndTurn(room), g.time);
      return;
    }
    if (b.type === 'mimoOk' || b.type === 'mimoSkip') {
      if (g.state !== 'play' || !isPerf) return 'Non ora';
      if (b.type === 'mimoOk') {
        if (!present(room, b.target) || b.target === perf) return 'Scegli chi ha indovinato';
        g.scores[perf] = (g.scores[perf] || 0) + 1; g.scores[b.target] = (g.scores[b.target] || 0) + 1;
        g.guessed.push({ w: g.word, by: b.target });
      } else g.guessed.push({ w: g.word, by: null });
      mimoWord(g);
      return;
    }
    if (b.type === 'force') {
      if (!host) return 'Solo l\'host può farlo';
      if (g.state === 'play') mimoEndTurn(room); else if (g.state === 'ready') mimoAdvance(room);
      return;
    }
    return 'Azione sconosciuta';
  },
  leave(room, id) {
    const g = room.game;
    if (g.state !== 'end' && g.order[g.idx] === id) { if (g.state === 'play') mimoEndTurn(room); else mimoAdvance(room); }
  },
  view(room, p, g) {
    const perf = g.order[g.idx];
    const v = { state: g.state, perf: g.state === 'end' ? null : perf, turn: g.idx + 1, turns: g.order.length, scores: g.scores,
                guessed: g.guessed, last: g.last, word: g.state === 'play' && p.id === perf ? g.word : null };
    if (g.state === 'play') { v.remaining = Math.max(0, g.deadline - Date.now()); v.total_time = g.time; }
    return v;
  }
};

/* ---------- 🐺 LUPUS IN TABULA ---------- */
function lupusWin(room) {
  const g = room.game;
  const wolves = g.alive.filter(id => g.roles[id] === 'lupo').length;
  const others = g.alive.length - wolves;
  if (wolves === 0) g.winner = 'villaggio'; else if (wolves >= others) g.winner = 'lupi';
  if (g.winner) { g.state = 'end'; star(room, g.ids.filter(id => (g.roles[id] === 'lupo') === (g.winner === 'lupi'))); }
}
function lupusNightDone(room) {
  const g = room.game;
  const alive = r => g.alive.filter(id => g.roles[id] === r);
  if (!onlineIn(room, alive('lupo')).every(id => g.wolfVotes[id])) return false;
  if (onlineIn(room, alive('veggente')).length && g.seer === null) return false;
  if (onlineIn(room, alive('guardia')).length && g.guard === null) return false;
  return true;
}
function lupusNightResolve(room) {
  const g = room.game;
  const top = topOf(tally(g.wolfVotes));
  const victim = top.length ? top[rnd(top.length)] : null;
  const saved = victim && victim === g.guard;
  if (victim && !saved) g.alive = g.alive.filter(id => id !== victim);
  g.news = { type: 'night', victim: victim && !saved ? victim : null, saved: !!saved };
  g.lastGuard = g.guard; g.wolfVotes = {}; g.seer = null; g.guard = null;
  g.state = 'dawn';
  lupusWin(room);
}
function lupusDayResolve(room) {
  const g = room.game;
  const top = topOf(tally(g.dayVotes));
  const out = top.length === 1 && top[0] !== 'skip' ? top[0] : null;
  if (out) g.alive = g.alive.filter(id => id !== out);
  g.news = { type: 'day', out, role: out ? g.roles[out] : null, tally: tally(g.dayVotes) };
  g.state = 'dusk';
  lupusWin(room);
}
GAMES.lupus = {
  min: 5,
  start(room) {
    const ids = room.players.map(p => p.id), sh = shuffle(ids), n = ids.length;
    const nW = n <= 6 ? 1 : n <= 10 ? 2 : 3;
    const roles = {};
    sh.forEach((id, i) => { roles[id] = i < nW ? 'lupo' : i === nW ? 'veggente' : (i === nW + 1 && n >= 7) ? 'guardia' : 'contadino'; });
    room.game = { ids, roles, alive: ids.slice(), state: 'roles', night: 0, wolfVotes: {}, seer: null, guard: null, lastGuard: null,
                  seen: [], dayVotes: {}, news: null, winner: null };
  },
  action(room, pl, b, host) {
    const g = room.game, me = pl.id, role = g.roles[me], alive = g.alive.includes(me);
    if (b.type === 'next') {
      if (!host) return 'Solo l\'host può farlo';
      if (g.state === 'roles' || g.state === 'dusk') { g.state = 'night'; g.night++; }
      else if (g.state === 'dawn') { g.state = 'day'; g.dayVotes = {}; }
      else return 'Non ora';
      return;
    }
    if (b.type === 'nightAct') {
      if (g.state !== 'night' || !alive) return 'Non ora';
      const t = b.target;
      if (!g.alive.includes(t)) return 'Bersaglio non valido';
      if (role === 'lupo') { if (g.roles[t] === 'lupo') return 'Non puoi scegliere un lupo'; g.wolfVotes[me] = t; }
      else if (role === 'veggente') { if (g.seer !== null) return 'Hai già indagato stanotte'; if (t === me) return 'Scegli un altro'; g.seer = t; g.seen.push({ id: t, wolf: g.roles[t] === 'lupo', night: g.night }); }
      else if (role === 'guardia') { if (g.guard !== null) return 'Hai già scelto'; if (t === me || t === g.lastGuard) return 'Non puoi proteggere questa persona'; g.guard = t; }
      else return 'Stanotte dormi tranquillo 😴';
      if (lupusNightDone(room)) lupusNightResolve(room);
      return;
    }
    if (b.type === 'dayVote') {
      if (g.state !== 'day' || !alive) return 'Non ora';
      if (g.dayVotes[me]) return 'Hai già votato';
      if (b.target !== 'skip' && (!g.alive.includes(b.target) || b.target === me)) return 'Voto non valido';
      g.dayVotes[me] = b.target;
      if (onlineIn(room, g.alive).every(id => g.dayVotes[id])) lupusDayResolve(room);
      return;
    }
    if (b.type === 'force') {
      if (!host) return 'Solo l\'host può farlo';
      if (g.state === 'night') lupusNightResolve(room); else if (g.state === 'day') lupusDayResolve(room);
      return;
    }
    return 'Azione sconosciuta';
  },
  leave(room, id) {
    const g = room.game;
    if (g.state === 'end') return;
    g.alive = g.alive.filter(x => x !== id);
    delete g.wolfVotes[id]; delete g.dayVotes[id];
    lupusWin(room);
    if (g.state === 'night' && lupusNightDone(room)) lupusNightResolve(room);
    else if (g.state === 'day' && onlineIn(room, g.alive).every(x => g.dayVotes[x])) lupusDayResolve(room);
  },
  view(room, p, g) {
    const me = p.id, role = g.roles[me] || null, end = g.state === 'end';
    const dead = role && !g.alive.includes(me);
    let roles = {};
    if (end || dead) roles = g.roles;
    else if (role === 'lupo') g.ids.forEach(id => { if (g.roles[id] === 'lupo') roles[id] = 'lupo'; });
    else if (role) roles[me] = role;
    const v = { state: g.state, night: g.night, ids: g.ids, alive: g.alive, myRole: role, roles, news: g.news, winner: g.winner,
                dayVotes: g.state === 'day' || g.state === 'dusk' ? g.dayVotes : null };
    if (role === 'lupo' && !end) v.wolfVotes = g.wolfVotes;
    if (role === 'veggente') { v.seen = g.seen; v.myAct = g.seer; }
    if (role === 'guardia') { v.myAct = g.guard; v.lastGuard = g.lastGuard; }
    return v;
  }
};

/* ---------- 🎲 GIOCO DELL'OCA NATALIZIO ---------- */
const OCA_END = 40;
const OCA_CELLS = {
  6: { e: '🛷', t: 'Slitta! Vola alla casella 12', to: 12 },
  9: { e: '⛄', t: 'Pupazzo di neve: tira di nuovo!', again: true },
  14: { e: '🍪', t: 'Biscotti! Avanti di 3', to: 17 },
  19: { e: '🌨️', t: 'Bufera di neve: stai fermo un turno', skip: true },
  23: { e: '🎁', t: 'Un regalo: tira di nuovo!', again: true },
  26: { e: '🦌', t: 'Le renne ti portano alla 31', to: 31 },
  30: { e: '🧦', t: 'Calza bucata: indietro di 3', to: 27 },
  33: { e: '😈', t: 'Il Grinch! Torna alla casella 20', to: 20 },
  36: { e: '🧊', t: 'Lastra di ghiaccio: scivoli indietro di 5', to: 31 },
  38: { e: '🥂', t: 'Brindisi: tira di nuovo!', again: true }
};
function ocaAdvance(room, notes) {
  const g = room.game;
  for (let k = 0; k < g.order.length * 2 + 2; k++) {
    g.turn = (g.turn + 1) % g.order.length;
    const id = g.order[g.turn];
    if (!present(room, id)) continue;
    if (g.skip[id]) { delete g.skip[id]; notes.push(byId(room, id).name + ' salta il turno ❄️'); continue; }
    return;
  }
}
GAMES.oca = {
  min: 1,
  start(room) {
    const order = shuffle(room.players.map(p => p.id));
    room.game = { order, pos: Object.fromEntries(order.map(id => [id, 0])), skip: {}, turn: 0, last: null, winner: null, n: 0 };
  },
  action(room, pl, b, host) {
    const g = room.game;
    if (b.type !== 'roll') return 'Azione sconosciuta';
    if (g.winner) return 'Partita finita';
    const cur = g.order[g.turn], cp = byId(room, cur);
    if (pl.id !== cur && !(host && (!cp || !cp.online))) return 'Non è il tuo turno';
    const die = 1 + rnd(6), from = g.pos[cur];
    let to = from + die, bounced = false;
    if (to > OCA_END) { to = OCA_END * 2 - to; bounced = true; }
    const notes = [];
    if (bounced) notes.push('↩️ Rimbalzo! Serviva il numero esatto');
    const cell = OCA_CELLS[to];
    let fin = to, again = false;
    if (cell) { notes.push(cell.e + ' ' + cell.t); if (cell.to != null) fin = cell.to; if (cell.again) again = true; if (cell.skip) g.skip[cur] = 1; }
    g.pos[cur] = fin;
    g.last = { id: cur, die, from, to, fin, notes, n: ++g.n };
    if (fin === OCA_END) { g.winner = cur; star(room, [cur]); return; }
    if (!again) ocaAdvance(room, g.last.notes);
  },
  leave(room, id) { const g = room.game; if (!g.winner && g.order[g.turn] === id) ocaAdvance(room, []); },
  view(room, p, g) { return { order: g.order, pos: g.pos, cur: g.order[g.turn], last: g.last, winner: g.winner, skip: g.skip, cells: OCA_CELLS, end: OCA_END }; }
};

/* ---------- 🧠 MEMORY ---------- */
const MEM_EMOJI = ['🎄', '🎅', '🤶', '⛄', '🦌', '🎁', '🔔', '⭐', '🕯️', '🍪', '🧦', '❄️', '🛷', '🍭', '🧸', '🎀', '🥛', '🧣'];
function memAdvance(room) {
  const g = room.game;
  for (let k = 0; k < g.order.length; k++) { g.turn = (g.turn + 1) % g.order.length; if (present(room, g.order[g.turn])) return; }
}
GAMES.memory = {
  min: 1,
  start(room, o) {
    const pairs = pick(o.pairs, [8, 12, 18], 12);
    const em = shuffle(MEM_EMOJI).slice(0, pairs);
    const order = shuffle(room.players.map(p => p.id));
    room.game = { cards: shuffle(em.concat(em)).map(e => ({ e, owner: null })), order, turn: 0, open: [], lock: false,
                  scores: Object.fromEntries(order.map(id => [id, 0])), winners: null, match: null };
  },
  action(room, pl, b, host) {
    const g = room.game;
    if (b.type !== 'flip') return 'Azione sconosciuta';
    if (g.winners) return 'Partita finita';
    const cur = g.order[g.turn], cp = byId(room, cur);
    if (pl.id !== cur && !(host && (!cp || !cp.online))) return 'Non è il tuo turno';
    if (g.lock) return SILENT;
    const i = parseInt(b.i, 10), c = g.cards[i];
    if (!c || c.owner || g.open.includes(i)) return SILENT;
    g.open.push(i);
    if (g.open.length < 2) return;
    const [a, bb] = g.open;
    if (g.cards[a].e === g.cards[bb].e) {
      g.cards[a].owner = g.cards[bb].owner = cur; g.scores[cur] = (g.scores[cur] || 0) + 1; g.open = [];
      g.match = { by: cur, n: (g.match ? g.match.n : 0) + 1 };
      if (g.cards.every(x => x.owner)) {
        const top = Math.max(...Object.values(g.scores));
        g.winners = Object.keys(g.scores).filter(id => g.scores[id] === top);
        star(room, g.winners);
      }
    } else {
      g.lock = true;
      addTimer(room, () => { g.open = []; g.lock = false; memAdvance(room); }, 1400);
    }
  },
  leave(room, id) { const g = room.game; if (!g.winners && !g.lock && g.order[g.turn] === id) { g.open = []; memAdvance(room); } },
  view(room, p, g) {
    return { cards: g.cards.map((c, i) => ({ e: c.owner || g.open.includes(i) ? c.e : null, o: c.owner })), order: g.order,
             cur: g.order[g.turn], scores: g.scores, lock: g.lock, open: g.open, winners: g.winners, match: g.match };
  }
};

/* ---------- 🙋 CHI È STATO? ---------- */
function chiReveal(room) {
  const g = room.game;
  const t = tally(g.votes);
  const winners = Object.keys(t).length ? topOf(t) : [];
  g.results.push({ q: g.qs[g.idx], winners, tally: t });
  g.state = 'reveal';
}
GAMES.chi = {
  min: 3,
  start(room, o) {
    const n = pick(o.n, [5, 8, 12], 8);
    const qs = shuffle(listPool(room, 'chi')).slice(0, n);
    if (!qs.length) return 'Nessuna domanda disponibile';
    room.game = { qs, idx: 0, state: 'vote', votes: {}, results: [] };
  },
  action(room, pl, b, host) {
    const g = room.game;
    if (b.type === 'vote') {
      if (g.state !== 'vote') return 'Votazione chiusa';
      if (g.votes[pl.id]) return 'Hai già votato';
      if (!present(room, b.target)) return 'Voto non valido';
      g.votes[pl.id] = b.target;
      if (onlineIn(room, room.players.map(p => p.id)).every(id => g.votes[id])) chiReveal(room);
      return;
    }
    if (!host) return 'Solo l\'host può farlo';
    if (b.type === 'force' && g.state === 'vote') return chiReveal(room);
    if (b.type === 'next' && g.state === 'reveal') {
      g.idx++; g.votes = {};
      g.state = g.idx >= g.qs.length ? 'end' : 'vote';
      return;
    }
    return 'Non ora';
  },
  view(room, p, g) {
    return { state: g.state, idx: g.idx, total: g.qs.length, q: g.qs[Math.min(g.idx, g.qs.length - 1)], voted: Object.keys(g.votes),
             myVote: g.votes[p.id] || null, result: g.state === 'reveal' ? g.results[g.results.length - 1] : null,
             results: g.state === 'end' ? g.results : null };
  }
};

/* ---------- 🎨 INDOVINA IL DISEGNO ---------- */
const DS_CHOOSE = 15000, DS_REVEAL = 6000;
function dsBegin(room) {
  const g = room.game;
  while (g.idx < g.order.length && !present(room, g.order[g.idx])) g.idx++;
  if (g.idx >= g.order.length) {
    g.state = 'end'; g.word = null;
    const top = Math.max(0, ...Object.values(g.scores));
    if (top > 0) star(room, Object.keys(g.scores).filter(id => g.scores[id] === top && present(room, id)));
    return;
  }
  g.drawer = g.order[g.idx];
  g.choices = [];
  for (let k = 0; k < 20 && g.choices.length < 3; k++) {
    if (g.used >= g.deck.length) { g.deck = shuffle(g.deck); g.used = 0; }
    const w = g.deck[g.used++]; if (!g.choices.includes(w)) g.choices.push(w);
  }
  g.state = 'choose'; g.word = null; g.strokes = []; g.rev++; g.guessed = {}; g.feed = []; g.hints = [];
  g.deadline = Date.now() + DS_CHOOSE;
  addTimer(room, () => { if (g.state === 'choose') dsPick(room, 0); }, DS_CHOOSE);
}
function dsPick(room, i) {
  const g = room.game;
  clearTimers(room);
  g.word = g.choices[i] || g.choices[0];
  g.state = 'draw'; g.deadline = Date.now() + g.time;
  const letters = [...g.word].map((c, k) => /[a-zàèéìòù0-9]/i.test(c) ? k : -1).filter(k => k >= 0);
  const hint = () => { if (g.state !== 'draw') return; const left = letters.filter(k => !g.hints.includes(k)); if (left.length > 2) g.hints.push(left[rnd(left.length)]); };
  addTimer(room, hint, g.time * 0.5);
  addTimer(room, hint, g.time * 0.75);
  addTimer(room, () => dsReveal(room), g.time);
}
function dsReveal(room) {
  const g = room.game;
  if (g.state !== 'draw' && g.state !== 'choose') return;
  clearTimers(room);
  if (!g.word) g.word = g.choices[0];
  g.state = 'reveal'; g.deadline = Date.now() + DS_REVEAL;
  addTimer(room, () => { g.idx++; dsBegin(room); }, DS_REVEAL);
}
GAMES.disegno = {
  min: 2,
  start(room, o) {
    const pool = listPool(room, 'disegno');
    if (pool.length < 3) return 'Servono almeno 3 parole per il disegno';
    const time = pick(o.time, [60, 80, 100], 80) * 1000, rounds = pick(o.rounds, [1, 2], 1);
    const ids = shuffle(room.players.map(p => p.id));
    let order = []; for (let r = 0; r < rounds; r++) order = order.concat(ids);
    room.game = { order, idx: 0, time, deck: shuffle(pool), used: 0, scores: Object.fromEntries(ids.map(id => [id, 0])), rev: 0,
                  strokes: [], state: 'choose', choices: [], word: null, drawer: null, guessed: {}, feed: [], hints: [], deadline: 0 };
    dsBegin(room);
  },
  join(room, p) { room.game.scores[p.id] = 0; },
  action(room, pl, b, host) {
    const g = room.game, isDrawer = pl.id === g.drawer;
    if (b.type === 'pick') { if (g.state !== 'choose' || !isDrawer) return 'Non ora'; dsPick(room, pick(b.i, [0, 1, 2], 0)); return; }
    if (b.type === 'draw') {
      if (g.state !== 'draw' || !isDrawer) return SILENT;
      if (!Array.isArray(b.p) || b.p.length < 4 || b.p.length > 600 || g.strokes.length > 5000) return SILENT;
      const pts = b.p.map(n => Math.max(0, Math.min(1000, Math.round(+n) || 0)));
      g.strokes.push({ c: pick(b.c, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 0), w: pick(b.w, [4, 10, 22, 40], 10), p: pts });
      broadcastSoon(room, 100);
      return SILENT;
    }
    if (b.type === 'clear') { if (g.state !== 'draw' || !isDrawer) return 'Non ora'; g.strokes = []; g.rev++; return; }
    if (b.type === 'guess') {
      if (g.state !== 'draw') return 'Non ora';
      if (isDrawer) return 'Sei tu che disegni! 😄';
      if (g.guessed[pl.id]) return 'Hai già indovinato!';
      const t = clean(b.text, 40); if (!t) return SILENT;
      const a = norm(t), w = norm(g.word);
      if (a === w) {
        const pts = 50 + Math.round(100 * Math.max(0, (g.deadline - Date.now()) / g.time));
        g.guessed[pl.id] = pts; g.scores[pl.id] = (g.scores[pl.id] || 0) + pts; g.scores[g.drawer] = (g.scores[g.drawer] || 0) + 25;
        g.feed.push({ id: pl.id, ok: true });
        const others = onlineIn(room, room.players.map(p => p.id)).filter(id => id !== g.drawer);
        if (others.every(id => g.guessed[id])) dsReveal(room);
      } else {
        g.feed.push({ id: pl.id, t });
        if (g.feed.length > 40) g.feed = g.feed.slice(-40);
        if (w.length > 3 && lev(a, w) <= 1) { broadcast(room); return { info: 'Ci sei quasi! 🔥' }; }
      }
      return;
    }
    if (b.type === 'force') {
      if (!host) return 'Solo l\'host può farlo';
      if (g.state === 'choose') dsPick(room, 0); else if (g.state === 'draw') dsReveal(room); else if (g.state === 'reveal') { clearTimers(room); g.idx++; dsBegin(room); }
      return;
    }
    return 'Azione sconosciuta';
  },
  leave(room, id) { const g = room.game; if (g.drawer === id && (g.state === 'choose' || g.state === 'draw')) dsReveal(room); },
  view(room, p, g, opt) {
    const isDrawer = p.id === g.drawer, show = isDrawer || g.state === 'reveal' || g.state === 'end' || !!g.guessed[p.id];
    const v = { state: g.state, drawer: g.drawer, turn: g.idx + 1, turns: g.order.length, scores: g.scores, guessed: g.guessed,
                feed: g.feed.slice(-14), choices: isDrawer && g.state === 'choose' ? g.choices : null, word: show ? g.word : null, rev: g.rev };
    if (g.word && g.state === 'draw' && !show) v.mask = [...g.word].map((c, k) => /[a-zàèéìòù0-9]/i.test(c) ? (g.hints.includes(k) ? c : '_') : c);
    if (g.state === 'choose' || g.state === 'draw' || g.state === 'reveal') {
      v.remaining = Math.max(0, g.deadline - Date.now());
      v.total_time = g.state === 'draw' ? g.time : g.state === 'choose' ? DS_CHOOSE : DS_REVEAL;
    }
    // invio incrementale dei tratti: solo quelli che il giocatore non ha ancora
    let from = 0;
    if (opt.sse) { if (p.sentRev === g.rev) from = Math.min(p.sentN, g.strokes.length); p.sentRev = g.rev; p.sentN = g.strokes.length; }
    else if (opt.rev != null && +opt.rev === g.rev && +opt.since >= 0 && +opt.since <= g.strokes.length) from = +opt.since;
    v.sFrom = from; v.strokes = g.strokes.slice(from);
    return v;
  }
};

/* ---------- 🎅 BABBO NATALE SEGRETO ---------- */
GAMES.santa = {
  min: 3,
  start(room, o) {
    const ids = shuffle(room.players.map(p => p.id));
    const pairs = {}; ids.forEach((id, i) => { pairs[id] = ids[(i + 1) % ids.length]; });
    room.santa = { pairs, names: Object.fromEntries(room.players.map(p => [p.id, p.name])), budget: clean(o.budget, 24) };
    room.game = { revealed: [] };
  },
  action(room, pl, b) {
    if (b.type !== 'reveal') return 'Azione sconosciuta';
    if (!room.santa.pairs[pl.id]) return 'Non partecipi a questa estrazione';
    if (!room.game.revealed.includes(pl.id)) room.game.revealed.push(pl.id);
  },
  view(room, p, g) {
    return { ids: Object.keys(room.santa.pairs), revealed: g.revealed, budget: room.santa.budget,
             mine: g.revealed.includes(p.id) && room.santa.pairs[p.id] ? room.santa.names[room.santa.pairs[p.id]] : null };
  }
};

/* ===================== AZIONI ===================== */
function backToLobby(room) { clearTimers(room); room.phase = 'lobby'; room.game = null; }

function startGame(room, b) {
  const G = GAMES[b.game];
  if (!G) return 'Gioco sconosciuto';
  if (room.players.length < G.min) return `Per questo gioco servono almeno ${G.min} giocatori`;
  clearTimers(room);
  room.phase = b.game; room.game = null;
  const e = G.start(room, b);
  if (e) { backToLobby(room); return e; }
  const o = {}; for (const k of ['game', 'cards', 'n', 'time', 'rounds', 'pairs', 'budget', 'p1', 'p2']) if (b[k] !== undefined) o[k] = b[k];
  room.lastStart = o;
  return null;
}

function handleAction(room, pl, b) {
  const isHost = room.hostId === pl.id;
  let out = null;
  switch (b.type) {
    case 'start':
      if (!isHost) return 'Solo chi ha creato la sala può avviare i giochi';
      { const e = startGame(room, b); if (e) return e; }
      break;
    case 'again':
      if (!isHost) return 'Solo l\'host può farlo';
      if (!room.lastStart || room.lastStart.game !== room.phase) return 'Non disponibile';
      { const e = startGame(room, room.lastStart); if (e) return e; }
      break;
    case 'lobby':
      if (!isHost) return 'Solo chi ha creato la sala può farlo';
      backToLobby(room); break;
    case 'custom':
      if (!isHost) return 'Solo l\'host può modificare i contenuti';
      room.custom = sanitizeCustom(b.custom); break;
    case 'leave': {
      room.players = room.players.filter(p => p.id !== pl.id);
      if (pl.res) { try { pl.res.end(); } catch (e) {} pl.res = null; }
      if (pl.offlineTimer) clearTimeout(pl.offlineTimer);
      if (!room.players.length) { clearTimers(room); if (room.bc) clearTimeout(room.bc); rooms.delete(room.code); return null; }
      if (room.hostId === pl.id) room.hostId = (room.players.find(p => p.online) || room.players[0]).id;
      const G = GAMES[room.phase];
      if (G && G.leave && room.game) G.leave(room, pl.id);
      break;
    }
    default: {
      const G = GAMES[room.phase];
      if (!G || !room.game) return 'Nessun gioco in corso';
      const r = G.action(room, pl, b, isHost);
      if (r === SILENT) return null;
      if (typeof r === 'string') return r;
      if (r && r.info) out = r;
    }
  }
  broadcast(room);
  return out;
}

/* ===================== HTTP ===================== */
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 200000) { reject(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function findPlayer(code, token) {
  const room = rooms.get(String(code || '').toUpperCase());
  const pl = room && token && room.players.find(p => p.token === token);
  return pl ? { room, pl } : null;
}
function markOnline(room, pl) {
  if (pl.offlineTimer) { clearTimeout(pl.offlineTimer); pl.offlineTimer = null; }
  if (!pl.online) { pl.online = true; return true; }
  return false;
}
function goneOffline(room, pl) {
  pl.online = false;
  broadcast(room);
  if (pl.offlineTimer) clearTimeout(pl.offlineTimer);
  pl.offlineTimer = setTimeout(() => {   // se l'host sparisce per 15 secondi, il comando passa a un altro
    pl.offlineTimer = null;
    if (room.hostId === pl.id && !pl.online) { const n = room.players.find(x => x.online); if (n) { room.hostId = n.id; broadcast(room); } }
  }, 15000);
}

function handleEvents(req, res, url) {
  const f = findPlayer(url.searchParams.get('code'), url.searchParams.get('pid'));
  if (!f) { res.writeHead(404); return res.end(); }
  const { room, pl } = f;
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  if (pl.res) { try { pl.res.end(); } catch (e) {} }
  pl.res = res; pl.poll = null; pl.sentRev = null; pl.sentN = 0;
  markOnline(room, pl);
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 20000);
  req.on('close', () => { clearInterval(ping); if (pl.res !== res) return; pl.res = null; goneOffline(room, pl); });
  broadcast(room);
}
function handleState(res, url) {
  const f = findPlayer(url.searchParams.get('code'), url.searchParams.get('pid'));
  if (!f) return json(res, 404, { error: 'Sala non trovata' });
  const { room, pl } = f;
  pl.poll = Date.now();
  if (markOnline(room, pl)) broadcast(room);
  json(res, 200, viewFor(room, pl, { since: url.searchParams.get('since'), rev: url.searchParams.get('rev') }));
}
async function handleApi(pathname, b, res) {
  if (pathname === '/api/create') {
    const name = cleanName(b.name);
    if (!name) return json(res, 400, { error: 'Inserisci il tuo nome' });
    const room = createRoom(); const p = addPlayer(room, name); room.hostId = p.id;
    if (b.custom) room.custom = sanitizeCustom(b.custom);
    return json(res, 200, { code: room.code, pid: p.token });
  }
  if (pathname === '/api/join') {
    const name = cleanName(b.name);
    if (!name) return json(res, 400, { error: 'Inserisci il tuo nome' });
    const room = rooms.get(String(b.code || '').toUpperCase().trim());
    if (!room) return json(res, 404, { error: 'Codice non valido' });
    if (room.players.length >= MAX_PLAYERS) return json(res, 400, { error: 'La sala è piena' });
    const p = addPlayer(room, name);
    const G = GAMES[room.phase];
    if (G && G.join && room.game) G.join(room, p);
    broadcast(room);
    return json(res, 200, { code: room.code, pid: p.token });
  }
  if (pathname === '/api/action') {
    const f = findPlayer(b.code, b.pid);
    if (!f) return json(res, 404, { error: 'Sala non trovata' });
    const r = handleAction(f.room, f.pl, b);
    if (typeof r === 'string') return json(res, 400, { error: r });
    return json(res, 200, { ok: true, info: r && r.info });
  }
  json(res, 404, { error: 'Non trovato' });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg' };
function serveStatic(pathname, res) {
  if (pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  let rel; try { rel = decodeURIComponent(pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Non trovato'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/api/events') return handleEvents(req, res, url);
    if (req.method === 'GET' && url.pathname === '/api/state') return handleState(res, url);
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) return await handleApi(url.pathname, await readBody(req), res);
    if (req.method === 'GET') return serveStatic(url.pathname, res);
    res.writeHead(405); res.end();
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 400, { error: 'Richiesta non valida' }); else res.end();
  }
});

// Chi usa la modalità di riserva e non chiede lo stato da 8 secondi risulta offline
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) for (const p of room.players)
    if (!p.res && p.poll && p.online && now - p.poll > 8000) goneOffline(room, p);
}, 4000).unref();

// Pulizia: elimina le sale vuote da più di 30 minuti o inattive da 6 ore
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const idle = now - room.lastActive;
    if ((!room.players.some(p => p.online) && idle > 30 * 60 * 1000) || idle > 6 * 3600 * 1000) { clearTimers(room); rooms.delete(code); }
  }
}, 60 * 1000).unref();

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log('🎄 Giochi di Natale attivo sulla porta ' + PORT);
    console.log('   Apri http://localhost:' + PORT);
    const nets = require('os').networkInterfaces();
    for (const k of Object.keys(nets)) for (const n of nets[k]) if (n.family === 'IPv4' && !n.internal) console.log('   Dagli altri dispositivi in casa: http://' + n.address + ':' + PORT);
  });
}
module.exports = { server, rooms, GAMES };
