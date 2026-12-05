// Prova le lezioni del tutorial (blocco TUTORIAL-DATI della pagina): le parole sul campo sono nel dizionario
// e ogni sequenza di lettere è una parola, la mossa di esempio di ogni passo è valida e supera la lezione,
// e senza il pulsante giusto (Attacca, Consacra, Falò) la stessa posa non basta.
// uso dalla root del repository: node prototipo/strumenti/prova_tutorial.js [pagina]   (predefinita: prototipo/index.html;
// per la versione online: online/public/app.js)
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const proto = path.join(__dirname, "..");
const G = require(path.join(proto, "engine.js"));
const txt = fs.readFileSync(process.argv[2] || path.join(proto, "index.html"), "utf8");
const blocco = txt.slice(txt.indexOf("// TUTORIAL-DATI-INIZIO"), txt.indexOf("// TUTORIAL-DATI-FINE"));
const { TUT_TAVOLE, TUT_LEZIONI, tutPartita } = new Function("G", blocco + "\nreturn { TUT_TAVOLE, TUT_LEZIONI, tutPartita };")(G);
const FILE = { it: "parole.txt.gz", en: "words-en.txt.gz" };
let errori = 0;
const no = m => { errori++; console.log("  ✗ " + m); };
for (const lingua of ["it", "en"]) {
  G.applyCfg(Object.assign({}, G.PRESETS.s3, { hp: 30, dizionari: [lingua] }));
  G.setDict(new Set(zlib.gunzipSync(fs.readFileSync(path.join(proto, FILE[lingua]))).toString("utf8").replace(/\r/g, "").split("\n")), lingua);
  TUT_LEZIONI.forEach((L, i) => {
    const T = TUT_TAVOLE[lingua][L.id];
    let s = tutPartita(i, lingua, { tok: "io", nome: "Io" });
    console.log(lingua + " " + L.id + ": parole " + Object.values(s.words).map(w => w.o + ":" + w.text).join(" ") + " | mano " + s.hands.A.join(""));
    Object.values(s.words).forEach(w => {
      if (!G.isWord(w.text)) no("parola non nel dizionario: " + w.text);
      w.cells.forEach((k, j) => { if (s.tiles[k].l !== w.text[j]) no("incrocio sbagliato in " + w.text); });
    });
    // ogni sequenza di 2 o più lettere sul campo dev'essere una delle parole
    const get = (r, c) => (s.tiles[G.key(r, c)] || {}).l;
    for (let r = 0; r < G.ROWS; r++) for (let c = 0; c < G.COLS; c++) for (const [dr, dc] of [[0, 1], [1, 0]]) {
      if (!get(r, c) || get(r - dr, c - dc)) continue;
      let t = "", ks = [], rr = r, cc = c;
      while (get(rr, cc)) { t += get(rr, cc); ks.push(G.key(rr, cc)); rr += dr; cc += dc; }
      if (t.length < 2) continue;
      if (!Object.values(s.words).some(w => w.cells.slice().sort().join() === ks.slice().sort().join())) no("sequenza senza parola: " + t + " da " + r + "," + c);
    }
    // i segnaposto dei testi ({w}, {b}…) hanno un valore nella tavola
    (L.intro.concat(L.passi.map(p => p.testo), [L.bravo]).join(" ").match(/\{(\w+)\}/g) || []).forEach(m => { if (!(m.slice(1, -1) in (T.x || {}))) no("manca " + m); });
    // la mossa di esempio di ogni passo
    (T.passi || [{ sol: T.sol }]).forEach((P, n) => {
      if (n > 0) { s.turn = "A"; s.hands.A = P.mano.split(""); }
      const sol = P.sol, prima = s;
      let r;
      if (sol.trasf) { const a = Object.keys(G.VAL).find(x => G.puoTrasformare(sol.trasf, x)); r = G.trasforma(s, "A", sol.trasf, a, Math.random); }
      else if (sol.alch) r = G.alchimia(s, "A", Math.random, sol.alch.split(""));
      else {
        const [dr, dc] = sol.dir === "v" ? [-1, 0] : [0, 1], placed = [];
        for (let j = 0; j < sol.w.length; j++) {
          const rr = sol.r + dr * j, cc = sol.c + dc * j, t = s.tiles[G.key(rr, cc)];
          if (t) { if (t.l !== sol.w[j]) no("esempio: casella occupata da " + t.l); continue; }
          placed.push({ r: rr, c: cc, l: sol.w[j] });
        }
        const o = { falo: sol.modo === "falo", consacra: sol.modo === "consacra", attacca: sol.modo === "attacca" };
        const v = G.validate(s, "A", placed, o);
        if (!v.ok) { no("esempio non valido: " + v.err); return; }
        const extra = {};
        if (v.type === "attacco") {
          const pv = G.previewLaunches(s, "A", placed);
          console.log("   lanci " + JSON.stringify(pv) + ", potenza " + v.score);
          extra.launch = Object.keys(pv).sort((x, y) => pv[y] - pv[x])[0];
        }
        r = G.play(s, "A", placed, Object.assign(o, extra));
        if (sol.modo) { const r0 = G.play(prima, "A", placed, {}); if (r0.ok && L.passi[n].meta(prima, r0.state)) no("la mossa basta anche senza «" + sol.modo + "»"); }
      }
      if (!r.ok) { no("mossa rifiutata: " + r.err); return; }
      const ok = L.passi[n].meta(prima, r.state);
      console.log("   passo " + (n + 1) + ": " + (ok ? "riuscito" : "NON riuscito") + (r.state.hp.B < prima.hp.B ? ", danno " + (prima.hp.B - r.state.hp.B) : ""));
      if (!ok) no("lezione non superata");
      s = r.state;
    });
  });
}
console.log(errori ? errori + " errori" : "tutto a posto");
process.exit(errori ? 1 : 0);
