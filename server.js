'use strict';
/* Giochi di Natale - server senza dipendenze esterne (solo Node.js).
   Tempo reale: Server-Sent Events (server -> client) con modalità di riserva a polling, + POST (client -> server). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_PLAYERS = 12;
const QUIZ_QUESTIONS = 10;
const QUIZ_TIME = 20000;   // ms per domanda
const QUIZ_REVEAL = 7000;  // ms di pausa dopo la risposta

/* ---------- Domande quiz (modificabili in questions.json) ---------- */
let QUESTIONS = [];
try {
  QUESTIONS = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8'))
    .filter(q => q && typeof q.q === 'string' && Array.isArray(q.options) && q.options.length >= 2 &&
                 Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length);
} catch (e) { console.error('questions.json non valido:', e.message); }

/* ---------- Utilità ---------- */
const rnd = n => Math.floor(Math.random() * n);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const uid = () => crypto.randomBytes(8).toString('hex');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const cleanName = s => String(s || '').replace(/[<>&"']/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);

const rooms = new Map();

function createRoom() {
  let code;
  do { code = Array.from({ length: 4 }, () => ALPHABET[rnd(ALPHABET.length)]).join(''); } while (rooms.has(code));
  const room = { code, hostId: null, players: [], phase: 'lobby', game: null, timer: null, auto: null, lastActive: Date.now() };
  rooms.set(code, room);
  return room;
}

function addPlayer(room, name) {
  let n = name, i = 2;
  while (room.players.some(p => p.name.toLowerCase() === n.toLowerCase())) n = name.slice(0, 12) + ' ' + i++;
  const p = { id: uid(), name: n, stars: 0, res: null, online: false, offlineTimer: null, poll: null };
  room.players.push(p);
  return p;
}

function clearTimers(room) {
  if (room.timer) { clearTimeout(room.timer); room.timer = null; }
  if (room.auto) { clearInterval(room.auto); room.auto = null; }
}

/* ---------- Viste (ogni giocatore riceve solo ciò che può vedere) ---------- */
function viewFor(room, p) {
  const v = {
    code: room.code, you: p.id, host: room.hostId, phase: room.phase,
    players: room.players.map(x => ({ id: x.id, name: x.name, online: x.online, stars: x.stars })),
    game: null
  };
  const g = room.game;
  if (!g) return v;
  if (room.phase === 'tombola') {
    v.game = {
      drawn: g.drawn, last: g.last, auto: g.auto, finished: g.finished,
      prizes: g.prizes.map(x => ({ label: x.label, winners: x.winners })),
      cards: g.cards[p.id] || null,
      progress: room.players.filter(x => g.cards[x.id]).map(x => ({ id: x.id, ...playerStats(g, x.id) }))
    };
  } else if (room.phase === 'quiz') {
    const q = g.q;
    v.game = { state: g.state, idx: g.idx, total: g.order.length, scores: g.scores, total_time: QUIZ_TIME };
    if (q) {
      v.game.text = q.text; v.game.options = q.options;
      v.game.myAnswer = g.answers[p.id] ? g.answers[p.id].i : null;
      v.game.answered = Object.keys(g.answers);
      v.game.remaining = Math.max(0, g.deadline - Date.now());
      if (g.state === 'reveal') {
        v.game.correct = q.correct;
        v.game.picks = Object.fromEntries(Object.entries(g.answers).map(([id, a]) => [id, a.i]));
        v.game.gained = g.gained;
      }
    }
  } else if (room.phase === 'tris' || room.phase === 'forza4') {
    v.game = { p: g.p, board: g.board, turn: g.turn, winner: g.winner, line: g.line };
  }
  return v;
}

function send1(room, p) {
  if (!p.res) return;
  try { p.res.write('data: ' + JSON.stringify(viewFor(room, p)) + '\n\n'); } catch (e) { /* connessione chiusa */ }
}
function broadcast(room) { room.lastActive = Date.now(); room.players.forEach(p => send1(room, p)); }

/* ---------- TOMBOLA ---------- */
const PRIZES = [
  { key: 'ambo', label: 'Ambo', need: 2 }, { key: 'terno', label: 'Terno', need: 3 },
  { key: 'quaterna', label: 'Quaterna', need: 4 }, { key: 'cinquina', label: 'Cinquina', need: 5 },
  { key: 'tombola', label: 'Tombola!', need: 15 }
];

function genCard() {
  for (;;) {
    const rows = [], colCount = Array(9).fill(0);
    for (let r = 0; r < 3; r++) {
      const cols = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, 5);
      rows.push(cols); cols.forEach(c => colCount[c]++);
    }
    if (!colCount.every(c => c >= 1)) continue;
    const card = [Array(9).fill(null), Array(9).fill(null), Array(9).fill(null)];
    for (let c = 0; c < 9; c++) {
      const lo = c === 0 ? 1 : c * 10, hi = c === 8 ? 90 : c * 10 + 9;
      const pool = []; for (let n = lo; n <= hi; n++) pool.push(n);
      const nums = shuffle(pool).slice(0, colCount[c]).sort((a, b) => a - b);
      let k = 0;
      for (let r = 0; r < 3; r++) if (rows[r].includes(c)) card[r][c] = nums[k++];
    }
    return card;
  }
}

function playerStats(g, pid) {
  const set = new Set(g.drawn); let best = 0, total = 0;
  for (const card of g.cards[pid] || []) {
    let t = 0;
    for (const row of card) { let c = 0; for (const n of row) if (n && set.has(n)) c++; best = Math.max(best, c); t += c; }
    total = Math.max(total, t);
  }
  return { best, total };
}

function startTombola(room, nCards) {
  nCards = Math.min(3, Math.max(1, parseInt(nCards, 10) || 2));
  const g = { nCards, drawn: [], last: null, auto: false, finished: false, cards: {}, prizes: PRIZES.map(p => ({ key: p.key, label: p.label, need: p.need, winners: null })) };
  room.players.forEach(p => { g.cards[p.id] = Array.from({ length: nCards }, genCard); });
  room.phase = 'tombola'; room.game = g;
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
    const w = room.players.filter(p => {
      if (!g.cards[p.id]) return false;
      const s = playerStats(g, p.id);
      return pr.key === 'tombola' ? s.total >= 15 : s.best >= pr.need;
    });
    if (w.length) { pr.winners = w.map(x => x.name); w.forEach(x => x.stars++); }
  }
  if (g.prizes[g.prizes.length - 1].winners || g.drawn.length >= 90) { g.finished = true; g.auto = false; clearTimers(room); }
  broadcast(room);
}

/* ---------- QUIZ ---------- */
function startQuiz(room) {
  if (!QUESTIONS.length) return 'Nessuna domanda disponibile (controlla questions.json)';
  const order = shuffle(QUESTIONS.map((_, i) => i)).slice(0, QUIZ_QUESTIONS);
  room.game = { order, idx: -1, state: 'question', q: null, answers: {}, gained: {}, scores: {}, deadline: 0 };
  room.players.forEach(p => { room.game.scores[p.id] = 0; });
  room.phase = 'quiz';
  quizNext(room);
  return null;
}

function quizNext(room) {
  const g = room.game;
  if (room.phase !== 'quiz') return;
  clearTimers(room);
  g.idx++;
  if (g.idx >= g.order.length) {
    g.state = 'end'; g.q = null;
    const top = Math.max(0, ...Object.values(g.scores));
    if (top > 0) room.players.forEach(p => { if (g.scores[p.id] === top) p.stars++; });
    return broadcast(room);
  }
  const src = QUESTIONS[g.order[g.idx]];
  const opts = shuffle(src.options.map((t, i) => ({ t, i })));
  g.q = { text: src.q, options: opts.map(o => o.t), correct: opts.findIndex(o => o.i === src.answer) };
  g.state = 'question'; g.answers = {}; g.gained = {};
  g.deadline = Date.now() + QUIZ_TIME;
  room.timer = setTimeout(() => quizReveal(room), QUIZ_TIME + 300);
  broadcast(room);
}

function quizReveal(room) {
  const g = room.game;
  if (room.phase !== 'quiz' || g.state !== 'question') return;
  clearTimers(room);
  for (const [pid, a] of Object.entries(g.answers)) {
    if (a.i === g.q.correct) {
      const bonus = Math.round(100 * Math.max(0, (g.deadline - a.t) / QUIZ_TIME));
      g.gained[pid] = 100 + bonus;
      g.scores[pid] = (g.scores[pid] || 0) + g.gained[pid];
    }
  }
  g.state = 'reveal';
  g.deadline = Date.now();
  room.timer = setTimeout(() => quizNext(room), QUIZ_REVEAL);
  broadcast(room);
}

/* ---------- TRIS e FORZA 4 ---------- */
const LINES3 = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

function startDuel(room, kind, p1, p2, first) {
  room.phase = kind;
  room.game = { p: [p1, p2], board: Array(kind === 'tris' ? 9 : 42).fill(null), turn: first || 0, first: first || 0, winner: null, line: null };
}

function finishDuel(room, g, winner, line) {
  g.winner = winner; g.line = line;
  if (winner === 0 || winner === 1) { const p = room.players.find(x => x.id === g.p[winner]); if (p) p.stars++; }
}

function trisMove(room, g, i) {
  g.board[i] = g.turn;
  for (const l of LINES3) if (l.every(k => g.board[k] === g.turn)) return finishDuel(room, g, g.turn, l);
  if (g.board.every(x => x !== null)) return finishDuel(room, g, 'draw', null);
  g.turn = 1 - g.turn;
}

function forzaMove(room, g, col) {
  let r = 5; while (r >= 0 && g.board[r * 7 + col] !== null) r--;
  if (r < 0) return 'Colonna piena';
  g.board[r * 7 + col] = g.turn;
  for (const [dr, dc] of [[0,1],[1,0],[1,1],[1,-1]]) {
    const line = [r * 7 + col];
    for (const s of [1, -1]) {
      let rr = r + dr * s, cc = col + dc * s;
      while (rr >= 0 && rr < 6 && cc >= 0 && cc < 7 && g.board[rr * 7 + cc] === g.turn) { line.push(rr * 7 + cc); rr += dr * s; cc += dc * s; }
    }
    if (line.length >= 4) return finishDuel(room, g, g.turn, line);
  }
  if (g.board.every(x => x !== null)) return finishDuel(room, g, 'draw', null);
  g.turn = 1 - g.turn;
  return null;
}

/* ---------- Azioni ---------- */
function backToLobby(room) { clearTimers(room); room.phase = 'lobby'; room.game = null; }

function handleAction(room, pl, b) {
  const isHost = room.hostId === pl.id;
  const g = room.game;
  switch (b.type) {
    case 'start': {
      if (!isHost) return 'Solo chi ha creato la sala può avviare i giochi';
      clearTimers(room);
      const game = b.game;
      if (game === 'tombola') startTombola(room, b.cards);
      else if (game === 'quiz') { const e = startQuiz(room); if (e) return e; }
      else if (game === 'tris' || game === 'forza4') {
        if (room.players.length < 2) return 'Servono almeno 2 giocatori';
        const ids = room.players.map(p => p.id);
        let p1 = ids.includes(b.p1) ? b.p1 : ids[0];
        let p2 = ids.includes(b.p2) ? b.p2 : ids.find(i => i !== p1);
        if (p1 === p2) p2 = ids.find(i => i !== p1);
        startDuel(room, game, p1, p2, 0);
      } else return 'Gioco sconosciuto';
      break;
    }
    case 'lobby':
      if (!isHost) return 'Solo chi ha creato la sala può farlo';
      backToLobby(room); break;
    case 'leave': {
      room.players = room.players.filter(p => p.id !== pl.id);
      if (pl.res) { try { pl.res.end(); } catch (e) {} pl.res = null; }
      if (pl.offlineTimer) clearTimeout(pl.offlineTimer);
      if (!room.players.length) { clearTimers(room); rooms.delete(room.code); return null; }
      if (room.hostId === pl.id) room.hostId = (room.players.find(p => p.online) || room.players[0]).id;
      if ((room.phase === 'tris' || room.phase === 'forza4') && g.p.includes(pl.id)) backToLobby(room);
      break;
    }
    case 'draw':
      if (!isHost || room.phase !== 'tombola') return 'Solo l\'host può estrarre';
      tombolaDraw(room); return null;
    case 'auto':
      if (!isHost || room.phase !== 'tombola' || g.finished) return 'Non disponibile';
      g.auto = !!b.on;
      if (room.auto) { clearInterval(room.auto); room.auto = null; }
      if (g.auto) room.auto = setInterval(() => tombolaDraw(room), 5000);
      break;
    case 'answer': {
      if (room.phase !== 'quiz' || g.state !== 'question') return 'Domanda chiusa';
      const i = parseInt(b.i, 10);
      if (!(i >= 0 && i < g.q.options.length)) return 'Risposta non valida';
      if (g.answers[pl.id]) return 'Hai già risposto';
      g.answers[pl.id] = { i, t: Date.now() };
      const online = room.players.filter(p => p.online);
      if (online.every(p => g.answers[p.id])) return quizReveal(room), null;
      break;
    }
    case 'next':
      if (!isHost || room.phase !== 'quiz') return 'Solo l\'host può farlo';
      if (g.state === 'question') quizReveal(room); else if (g.state === 'reveal') quizNext(room);
      return null;
    case 'move': {
      if (room.phase !== 'tris' && room.phase !== 'forza4') return 'Nessuna partita in corso';
      if (g.winner !== null) return 'Partita finita';
      if (g.p[g.turn] !== pl.id) return 'Non è il tuo turno';
      const i = parseInt(b.i, 10);
      if (room.phase === 'tris') {
        if (!(i >= 0 && i < 9) || g.board[i] !== null) return 'Mossa non valida';
        trisMove(room, g, i);
      } else {
        if (!(i >= 0 && i < 7)) return 'Mossa non valida';
        const e = forzaMove(room, g, i); if (e) return e;
      }
      break;
    }
    case 'rematch':
      if (room.phase !== 'tris' && room.phase !== 'forza4') return 'Non disponibile';
      if (!isHost && !g.p.includes(pl.id)) return 'Non disponibile';
      if (g.winner === null) return 'La partita è in corso';
      startDuel(room, room.phase, g.p[0], g.p[1], 1 - g.first);
      break;
    default: return 'Azione sconosciuta';
  }
  broadcast(room);
  return null;
}

/* ---------- HTTP ---------- */
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 20000) { reject(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function handleEvents(req, res, url) {
  const room = rooms.get((url.searchParams.get('code') || '').toUpperCase());
  const pl = room && room.players.find(p => p.id === url.searchParams.get('pid'));
  if (!pl) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  if (pl.res) { try { pl.res.end(); } catch (e) {} }
  pl.res = res; pl.online = true; pl.poll = null;
  if (pl.offlineTimer) { clearTimeout(pl.offlineTimer); pl.offlineTimer = null; }
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 20000);
  req.on('close', () => {
    clearInterval(ping);
    if (pl.res !== res) return;
    pl.res = null; pl.online = false;
    broadcast(room);
    // se l'host sparisce per più di 15 secondi, passa il comando a un altro giocatore
    pl.offlineTimer = setTimeout(() => {
      pl.offlineTimer = null;
      if (room.hostId === pl.id && !pl.online) {
        const n = room.players.find(x => x.online);
        if (n) { room.hostId = n.id; broadcast(room); }
      }
    }, 15000);
  });
  broadcast(room);
}

// Modalità di riserva: se la connessione live (SSE) è bloccata dalla rete, il client chiede lo stato a intervalli
function handleState(res, url) {
  const room = rooms.get((url.searchParams.get('code') || '').toUpperCase());
  const pl = room && room.players.find(p => p.id === url.searchParams.get('pid'));
  if (!pl) return json(res, 404, { error: 'Sala non trovata' });
  pl.poll = Date.now();
  if (!pl.online) {
    pl.online = true;
    if (pl.offlineTimer) { clearTimeout(pl.offlineTimer); pl.offlineTimer = null; }
    broadcast(room);
  }
  json(res, 200, viewFor(room, pl));
}

async function handleApi(pathname, b, res) {
  if (pathname === '/api/create') {
    const name = cleanName(b.name);
    if (!name) return json(res, 400, { error: 'Inserisci il tuo nome' });
    const room = createRoom(); const p = addPlayer(room, name); room.hostId = p.id;
    return json(res, 200, { code: room.code, pid: p.id });
  }
  const code = String(b.code || '').toUpperCase().trim();
  const room = rooms.get(code);
  if (pathname === '/api/join') {
    const name = cleanName(b.name);
    if (!name) return json(res, 400, { error: 'Inserisci il tuo nome' });
    if (!room) return json(res, 404, { error: 'Codice non valido' });
    if (room.players.length >= MAX_PLAYERS) return json(res, 400, { error: 'La sala è piena' });
    const p = addPlayer(room, name);
    if (room.phase === 'tombola' && room.game.drawn.length === 0) room.game.cards[p.id] = Array.from({ length: room.game.nCards }, genCard);
    if (room.phase === 'quiz') room.game.scores[p.id] = 0;
    broadcast(room);
    return json(res, 200, { code, pid: p.id });
  }
  if (pathname === '/api/action') {
    const pl = room && room.players.find(p => p.id === b.pid);
    if (!pl) return json(res, 404, { error: 'Sala non trovata' });
    const err = handleAction(room, pl, b);
    return err ? json(res, 400, { error: err }) : json(res, 200, { ok: true });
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
    if (!res.headersSent) json(res, 400, { error: 'Richiesta non valida' }); else res.end();
  }
});

// Chi usa la modalità di riserva e non chiede lo stato da 8 secondi risulta offline
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    let ch = false;
    for (const p of room.players) if (!p.res && p.poll && p.online && now - p.poll > 8000) { p.online = false; ch = true; }
    if (ch) broadcast(room);
  }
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
module.exports = { server, rooms };
