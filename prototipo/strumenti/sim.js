// Simulazione di partite Grimorio tra due giocatori automatici.
// uso: node sim.js <cartella proto> <numero partite> [seed] [decay]
const fs = require("fs");
const dir = process.argv[2], N = +(process.argv[3] || 10);
let seed = +(process.argv[4] || 7);
const G = require(dir + "/engine.js");
if (process.argv[5]) G.CFG.decay = +process.argv[5];
if (process.argv[6] === "radici") G.CFG.radici = "designer";
if (G.PRESETS[process.argv[6]]) G.applyCfg(G.PRESETS[process.argv[6]]);
const OUT = process.argv[7] || "sim_result.json";
// dizionari dal preset: s1en gioca in inglese, s1iten con italiano e inglese insieme
const FILE_DIZ = { it: "/parole.txt", en: "/words-en.txt" };
const testi = G.CFG.dizionari.map(l => { const t = fs.readFileSync(dir + FILE_DIZ[l], "utf8").replace(/\r/g, "").trim(); G.setDict(new Set(t.split("\n")), l); return t; });
const words = G.unisciTesti(testi).split("\n");
const LINGUA = G.CFG.lingua;  // "it", "en", "it+en"
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// parole come conteggi di lettere
const WL = words.filter(w => w.length >= 2 && w.length <= 9).map(w => {
  const cnt = {}; for (const ch of w) cnt[ch] = (cnt[ch] || 0) + 1; return { w, cnt };
});
if (LINGUA === "it") for (const el of Object.keys(G.LESSICO)) for (const w of G.LESSICO[el].split(" ")) if (!words.includes(w)) { const cnt = {}; for (const ch of w) cnt[ch] = (cnt[ch] || 0) + 1; WL.push({ w, cnt }); }

// frequenza delle lettere nel dizionario (per la Trasformazione)
const FREQ = {}; for (const it of WL) for (const ch in it.cnt) FREQ[ch] = (FREQ[ch] || 0) + 1;
function genMoves(s, p) {
  const par = LIVELLI ? parametri(livelloDi(p)) : null;
  const hand = {}; for (const l of s.hands[p]) hand[l] = (hand[l] || 0) + 1;
  const board = {}; for (const k in s.tiles) { const l = s.tiles[k].l; board[l] = (board[l] || 0) + 1; }
  const cands = [];
  for (const it of WL) {
    if (par && (it.w.length > par.maxLen || hashParola(it.w) >= par.vocab)) continue;
    let def = 0, ok = true;
    for (const ch in it.cnt) {
      const need = it.cnt[ch] - (hand[ch] || 0);
      if (need > 0) { if ((board[ch] || 0) < need) { ok = false; break; } def += need; if (def > 2) { ok = false; break; } }
    }
    if (ok) cands.push(it.w);
  }
  const moves = [];
  const T = s.tiles;
  for (const w0 of cands) {
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const w = dr === 1 && G.CFG.letturaDalLato && p === "A" ? [...w0].reverse().join("") : w0;
      const maxR = G.ROWS - dr * (w.length - 1), maxC = G.COLS - dc * (w.length - 1);
      for (let r = 0; r < maxR; r++) for (let c = 0; c < maxC; c++) {
        if (T[G.key(r - dr, c - dc)] || T[G.key(r + dr * w.length, c + dc * w.length)]) continue;
        const h = Object.assign({}, hand), placed = []; let bad = false;
        for (let i = 0; i < w.length; i++) {
          const rr = r + dr * i, cc = c + dc * i, t = T[G.key(rr, cc)];
          if (t) { if (t.l !== w[i]) { bad = true; break; } }
          else { if (!h[w[i]]) { bad = true; break; } h[w[i]]--; placed.push({ r: rr, c: cc, l: w[i] }); }
        }
        if (bad || !placed.length) continue;
        moves.push(placed);
      }
    }
  }
  return moves;
}

function evalState(s, p) {
  const e = G.enemy(p);
  if (s.winner === p) return 1e6;
  let v = (s.hp[p] - s.hp[e]) * 4;
  const bp = G.bridgeActive(s, p), be = G.bridgeActive(s, e);
  v += bp ? 12 : 0; v -= be ? 12 : 0;
  if (!bp) { // avanzamento verso la Staffa
    const net = G.network(s.words, p); let best = 0;
    for (const id in net) for (const k of s.words[id].cells) { const r = G.parse(k)[0]; const adv = p === "A" ? r : G.ROWS - 1 - r; if (adv > best) best = adv; }
    v += Math.min(best, G.STAFFA) * 2;
  }
  for (const id in s.words) { const w = s.words[id]; if (w.type === "difesa") v += (w.o === p ? 1 : -1) * Math.min(w.stab, 15) * 0.2; }
  for (const q of [p, e]) { // colonne del Sanctum coperte da difese con resistenza utile
    const cols = {};
    for (const id in s.words) { const w = s.words[id]; if (w.type !== "difesa" || w.o !== q || w.stab < 3) continue;
      for (const k of w.cells) { const [r, c] = G.parse(k); if (G.zoneOf(r) !== q) continue; for (let d = -G.CFG.difesaLarga; d <= G.CFG.difesaLarga; d++) if (c + d >= 0 && c + d < G.COLS) cols[c + d] = 1; } }
    v += (q === p ? 1 : -1) * Object.keys(cols).length * 1.2;
  }
  const vow = s.hands[p].filter(l => "AEIOU".includes(l)).length;
  if (vow === 0 || vow > 5) v -= 3;
  return v;
}

let STATS = { valid: 0, turns: 0, noMove: 0 };
// livelli dei giocatori: SIM_LIVELLI="normale,facile" = il primo livello gioca col Blu nelle partite pari e col Rosso nelle dispari
const LIVELLI = process.env.SIM_LIVELLI ? process.env.SIM_LIVELLI.split(",") : null;
let G_IDX = 0;
const livelloDi = p => !LIVELLI ? "normale" : LIVELLI[(p === "A" ? 0 : 1) ^ (G_IDX % 2)];
// parametri di un livello: vocabolario (frazione di parole conosciute), lunghezza massima, imprecisione nella scelta
function parametri(liv) {
  const m = /^v([\d.]+)\/l(\d+)\/n([\d.]+)$/.exec(liv || "");
  return m ? { vocab: +m[1], maxLen: +m[2], noise: +m[3] } : null;
}
// una parola è "conosciuta" se il suo hash cade sotto la soglia: lo stesso vocabolario in tutte le partite
function hashParola(w) { let h = 2166136261; for (let i = 0; i < w.length; i++) { h ^= w.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
function aiTurn(s, p) {
  const facile = livelloDi(p) === "facile", scelte = [];
  // prima si tengono solo le mosse valide, poi (se sono tante) se ne valuta un campione
  let moves = [];
  for (const pl of genMoves(s, p)) { const v = G.validate(s, p, pl, {}); if (v.ok) moves.push([pl, v]); }
  STATS.valid += moves.length; STATS.turns++; if (!moves.length) STATS.noMove++;
  const nAtk = moves.filter(m => m[1].launches && m[1].launches.length).length; // mosse da cui si potrebbe lanciare
  STATS.nAtk = nAtk; STATS.nValid = moves.length;
  const cap = facile ? 60 : 400;  // come il livello facile del gioco: valuta meno mosse
  if (moves.length > cap) { for (let i = moves.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [moves[i], moves[j]] = [moves[j], moves[i]]; } moves = moves.slice(0, cap); }
  let best = null, bestV = -Infinity;
  for (const [pl, v] of moves) {
    const opts = [{}];
    if (v.type === "attacco") {
      const pv = G.previewLaunches(s, p, pl); let bk = null, bd = -1;
      for (const k in pv) if (pv[k] > bd) { bd = pv[k]; bk = k; }
      opts[0] = { launch: bk };
    }
    if (G.CFG.attaccoLibero && v.type === "neutra" && v.launches.length) {
      const pv = G.previewLaunches(s, p, pl); let bk = null, bd = -1;
      for (const k in pv) if (pv[k] > bd) { bd = pv[k]; bk = k; }
      if (bk) opts.push({ attacca: true, launch: bk });
    }
    if (G.CFG.consacrazione && v.type === "neutra") { const cv = G.validate(s, p, pl, { consacra: true }); if (cv.ok) opts.push({ consacra: true }); }
    const fv = G.validate(s, p, pl, { falo: true });
    if (fv.ok && fv.targets.some(id => s.words[id].o !== p)) opts.push({ falo: true });
    for (const o of opts) {
      const r = G.play(s, p, pl, o, rng); if (!r.ok) continue;
      const pz = LIVELLI ? parametri(livelloDi(p)) : null;
      const val = evalState(r.state, p) + rng() * (pz ? pz.noise : 0.5);
      if (val > bestV) { bestV = val; best = r; }
      if (facile) scelte.push([val, r]);
    }
  }
  if (facile && scelte.length > 1) { scelte.sort((x, y) => y[0] - x[0]); const k = scelte[Math.floor(rng() * Math.min(4, scelte.length))]; best = k[1]; bestV = k[0]; }
  // Trasformazione (se attiva): al posto della mossa trasforma la lettera più pesante nella lettera permessa più frequente
  // nel dizionario (una vocale se in mano ce ne sono meno di 2). Viene scelta se in mano ci sono almeno 2 lettere pesanti, o se la mossa migliore guadagna meno di 3.
  if (G.CFG.trasformazione) {
    const pes = s.hands[p].filter(l => Object.keys(G.VAL).some(x => G.puoTrasformare(l, x))).sort((x, y) => G.VAL[y] - G.VAL[x]);
    if (pes.length) {
      const da = pes[0], vow = s.hands[p].filter(l => "AEIOU".includes(l)).length;
      const amm = Object.keys(G.VAL).filter(x => G.puoTrasformare(da, x) && (vow >= 2 || "AEIOU".includes(x)));
      const a = amm.sort((x, y) => (FREQ[y] || 0) - (FREQ[x] || 0))[0];
      if (a) { const r = G.trasforma(s, p, da, a, rng); if (r.ok) { const gain = best ? bestV - evalState(s, p) : -Infinity; if (!best || pes.length >= 2 || gain < 3) { STATS.trasf = (STATS.trasf || 0) + 1; return { state: r.state, report: r.state.last }; } } }
    }
  }
  if (!best) {
    // Alchimia: con l'Alchimia parziale cambia solo le lettere pesanti (H, Q, Z) se ne ha, altrimenti tutta la mano
    const heavy = s.hands[p].filter(l => G.VAL[l] >= 8);
    const part = G.CFG.consumoNeutre && heavy.length ? heavy : undefined;
    const r = s.bag.length || s.focolare.length ? G.alchimia(s, p, rng, part) : G.pass(s, p, rng);
    return { state: r.state, report: r.state.last };
  }
  return best;
}

const all = [];
for (let g = 0; g < N; g++) {
  G_IDX = g;
  let s = G.newGame(rng);
  const st = { winner: null, moves: 0, dmg: { A: 0, B: 0 }, dmgByZone: { casa: 0, centro: 0, invasione: 0 }, attacks: 0, attacksHit: 0, absorbedStops: 0, disintegrated: 0, falo: 0, storms: 0, crolli: 0, defenses: 0, alchimia: 0, passa: 0, bridgeTurn: { A: null, B: null }, faded: 0, scores: [], words: [] };
  const t0 = Date.now(); STATS = { valid: 0, turns: 0, noMove: 0 };
  while (!s.winner && s.moveNo < 200) {
    const prevS = s, p = s.turn, r = aiTurn(s, p), rep = r.report || r.state.last;
    s = r.state; st.moves++;
    if (rep.kind === "alchimia") st.alchimia++;
    else if (rep.kind === "trasforma") st.trasforma = (st.trasforma || 0) + 1;
    else if (rep.kind === "passa") st.passa++;
    else {
      st.words.push(rep.word);
      if (rep.type === "falo") st.falo++;
      const vert = rep.cells && rep.cells.length > 1 && G.parse(rep.cells[0])[1] === G.parse(rep.cells[1])[1];
      if (vert) st.vert = (st.vert || 0) + 1;
      if (rep.type === "falo") for (const d of rep.destroyed) if (d.o !== p && d.cells && d.cells.length > 1 && G.parse(d.cells[0])[1] === G.parse(d.cells[1])[1]) st.faloVert = (st.faloVert || 0) + 1;
      if (rep.type === "difesa") st.defenses++;
      if (rep.type === "bloccato") st.blocked = (st.blocked || 0) + 1;
      if (rep.type === "difesa" && s.words && Object.values(r.state.words).some(w => w.text === rep.word && w.consacrata)) st.consacrate = (st.consacrate || 0) + 1;
      if (rep.type === "cataclisma") st.cataclismi = (st.cataclismi || 0) + 1;
      if (rep.type === "attacco") {
        if (rep.consumed && G.bridgeActive(prevS, p) && !G.bridgeActive(s, p)) st.ponteRotto = (st.ponteRotto || 0) + 1;
        st.attacks++; st.scores.push(rep.score);
        if (rep.furia) { st.furiaN = (st.furiaN || 0) + 1; st.furiaTot = (st.furiaTot || 0) + rep.furia; } // bonus della Furia
        const lr = G.parse(rep.launch)[0], z = G.zoneOf(lr);
        // profondità del lancio nel Sanctum nemico: 0 = bordo esterno, 2 = riga d'ingresso
        const depth = p === "A" ? G.ROWS - 1 - lr : lr;
        st.launchDepth = st.launchDepth || [0, 0, 0, 0]; st.launchDepth[Math.min(depth, 3)]++;
        if (rep.damage) { st.hitDepth = st.hitDepth || [0, 0, 0, 0]; st.hitDepth[Math.min(depth, 3)]++; }
        const zone = z === p ? "casa" : z === "M" ? "centro" : "invasione";
        if (rep.capped) st.capped = (st.capped || 0) + 1;
        if (rep.damage) { st.attacksHit++; st.dmg[p] += rep.damage; st.dmgByZone[zone] += rep.damage; }
        if (rep.path.some(x => x.kind === "assorbito")) st.absorbedStops++;
        if (rep.path.some(x => x.def)) st.intercepted = (st.intercepted || 0) + 1;
        if (rep.path.some(x => x.kind === "disintegra")) st.broken = (st.broken || 0) + 1;
      }
      st.disintegrated += rep.destroyed.filter(d => d.mode === "return").length;
      if (rep.storm) { st.storms++; st.crolli += rep.destroyed.filter(d => d.mode === "crollo").length; }
    }
    if (rep.faded) st.faded += rep.faded.length;
    if (process.env.SIM_TRACE) {
      // registro mossa per mossa: giocatore, tipo, parola, danno, PV, ponti, mosse valide e mosse da cui si poteva lanciare
      const tipo = rep.kind === "alchimia" || rep.kind === "passa" || rep.kind === "trasforma" ? rep.kind : rep.type;
      const cons = Object.values(s.words).filter(w => w.consacrata);
      (st.trace = st.trace || []).push([s.moveNo, p, tipo, rep.word || "", rep.type === "attacco" ? rep.damage || 0 : "", rep.type === "attacco" && rep.launch ? (p === "A" ? G.ROWS - 1 - G.parse(rep.launch)[0] : G.parse(rep.launch)[0]) : "",
        s.hp.A, s.hp.B, G.bridgeActive(s, "A") ? 1 : 0, G.bridgeActive(s, "B") ? 1 : 0, STATS.nValid, STATS.nAtk,
        cons.filter(w => w.o === "A").map(w => w.text + ":" + w.stab).join(","), cons.filter(w => w.o === "B").map(w => w.text + ":" + w.stab).join(","), Object.keys(s.tiles).length, s.hands.A.length, s.hands.B.length, s.hands[p].filter(l => G.VAL[l] >= 8).length]);  // + lettere in mano e lettere pesanti di chi ha mosso
    }
    for (const q of ["A", "B"]) if (st.bridgeTurn[q] === null && G.bridgeActive(s, q)) st.bridgeTurn[q] = s.moveNo;
  }
  console.log(`   turni senza nessuna mossa valida: ${STATS.noMove}/${STATS.turns} | mosse valide medie per turno: ${(STATS.valid / STATS.turns).toFixed(0)} | tessere sul campo a fine partita: ${Object.keys(s.tiles).length}/90 | sacca ${s.bag.length} | mani ${s.hands.A.join("")} ${s.hands.B.join("")}`);
  if (LIVELLI) st.livelli = { A: livelloDi("A"), B: livelloDi("B") };
  st.winner = s.winner || "pareggio"; st.hp = s.hp; st.sec = ((Date.now() - t0) / 1000).toFixed(1);
  all.push(st);
  fs.writeFileSync(dir + "/../" + OUT, JSON.stringify(all, null, 1)); // salvataggio dopo ogni partita: un'interruzione non fa perdere tutto
  console.log(`Partita ${g + 1}: vince ${st.winner} in ${st.moves} mosse | PV A ${s.hp.A} B ${s.hp.B} | attacchi ${st.attacks} (a segno ${st.attacksHit}) | colpi tagliati dal tetto ${st.capped || 0} | danni casa/centro/invasione ${st.dmgByZone.casa}/${st.dmgByZone.centro}/${st.dmgByZone.invasione} | difese ${st.defenses} (consacrate ${st.consacrate || 0}) | intercettati ${st.intercepted || 0}, fermati ${st.absorbedStops}, sfondate ${st.broken || 0}, lanci bloccati ${st.blocked || 0} | falò ${st.falo}, tempeste ${st.storms}, crolli ${st.crolli} | ponte A@${st.bridgeTurn.A} B@${st.bridgeTurn.B} | cataclismi ${st.cataclismi || 0} | ponti rotti attaccando ${st.ponteRotto || 0} | alchimie ${st.alchimia} passi ${st.passa} | ${st.sec}s`);
  console.log("   parole: " + st.words.join(" "));
}
fs.writeFileSync(dir + "/../" + OUT, JSON.stringify(all, null, 1));
module.exports = { aiTurn, genMoves, G, rng };
