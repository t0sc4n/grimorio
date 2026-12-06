// Grimorio — dashboard di amministrazione: partite in corso, in attesa e finite di recente.
// La chiave (sulla VPS: sudo cat /var/lib/grimorio/admin.key) resta solo in questo browser.
"use strict";
(function () {
  const KEY = "grimorio-admin-key", REFRESH_MS = 30e3;
  const app = document.getElementById("app");
  let data = null, filtro = "corso", aperte = new Set(), timer = null, errore = "";

  function h(tag, attrs, kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === "class") e.className = attrs[k];
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    for (const c of [kids].flat(Infinity)) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
    return e;
  }
  const chiave = () => localStorage.getItem(KEY) || "";

  function fra(ms) {
    const a = Math.abs(ms), m = Math.round(a / 60e3), o = Math.round(a / 3600e3), g = Math.round(a / 86400e3);
    return a < 60e3 ? "meno di un minuto" : m < 60 ? m + " min" : o < 48 ? o + (o === 1 ? " ora" : " ore") : g + " giorni";
  }
  const fa = t => fra(data.now - t) + " fa";
  const dataOra = t => new Date(t).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  async function carica() {
    clearTimeout(timer);
    if (!chiave()) return render();
    try {
      const r = await fetch("/api/magicdesk/overview", { headers: { "X-Admin-Key": chiave() }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403) { localStorage.removeItem(KEY); errore = "Chiave non valida."; data = null; return render(); }
      if (!r.ok) throw new Error(j.error || "errore " + r.status);
      data = j; errore = "";
    } catch (e) { errore = "Non riesco a caricare i dati: " + e.message; }
    render();
    timer = setTimeout(carica, REFRESH_MS);
  }

  function login() {
    const inp = h("input", { type: "password", placeholder: "Chiave di amministrazione", autocomplete: "current-password" });
    const vai = () => { const v = inp.value.trim(); if (!v) return; localStorage.setItem(KEY, v); carica(); };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") vai(); });
    setTimeout(() => inp.focus(), 0);
    return h("div", { id: "login", class: "card" }, [
      h("h1", null, "Grimorio · Amministrazione"),
      h("div", { class: "muted small" }, ["Sulla VPS la chiave si legge con ", h("code", null, "sudo cat /var/lib/grimorio/admin.key"), ". Resta salvata solo in questo browser."]),
      inp, h("button", { onclick: vai }, "Entra"),
      errore ? h("div", { class: "err" }, errore) : null
    ]);
  }

  const nome = (t, cls) => t ? h("span", { class: cls }, [t.nome || "?", t.online ? h("span", { class: "dot", title: "collegato adesso" }) : null]) : h("span", { class: "muted" }, "(posto libero)");
  function barra(v, max, col) { return h("span", { class: "bar" }, h("i", { style: "width:" + Math.max(0, Math.min(100, 100 * v / (max || 1))) + "%;background:" + col })); }

  function tabellone(g) {
    const b = h("div", { class: "board", style: "grid-template-columns:repeat(" + g.cols + ",24px)" });
    // il Mago Rosso in alto, il Blu in basso
    for (let r = g.rows - 1; r >= 0; r--) for (let c = 0; c < g.cols; c++) {
      const t = g.tiles[r + "," + c];
      const zona = r < 3 ? "sA" : r >= g.rows - 3 ? "sB" : r === g.staffa ? "st" : "";
      b.append(h("div", { class: t ? "t" + (t.o === "A" || t.o === "B" ? t.o : "N") : zona }, t ? t.l : ""));
    }
    return b;
  }

  function dettaglio(g) {
    const righe = [
      h("div", null, [h("b", { class: "rosso" }, "Mano rossa: "), h("span", { class: "hand" }, (g.hands.B || []).join(" ") || "—")]),
      h("div", null, [h("b", { class: "blu" }, "Mano blu: "), h("span", { class: "hand" }, (g.hands.A || []).join(" ") || "—")]),
      h("div", { class: "muted" }, "Lettere nella Sacca: " + g.bag),
      h("div", null, [h("b", null, "Parole: "), g.parole.length ? g.parole.map((w, i) => h("span", { class: w.o === "A" ? "blu" : w.o === "B" ? "rosso" : "" }, (i ? ", " : "") + w.t + (w.cons ? " ✦" : ""))) : h("span", { class: "muted" }, "nessuna")]),
      h("div", { class: "muted small" }, "Creata il " + dataOra(g.created) + " · ultima mossa " + fa(g.updated) + (g.ultima ? " · registro: " + g.ultima : "")),
      g.A && g.A.id ? h("div", { class: "muted small" }, "Id giocatori: blu " + g.A.id + (g.B && g.B.id ? " · rosso " + g.B.id : "")) : null,
      h("div", null, h("a", { href: "/#g=" + g.id, target: "_blank", rel: "noopener" }, "Apri la partita da spettatore ↗"))
    ];
    return h("div", { class: "detail", onclick: e => e.stopPropagation() }, [tabellone(g), h("div", { class: "info" }, righe)]);
  }

  function riga(g) {
    const badges = [
      g.tipo === "computer" ? "contro il computer (" + g.livello + ")" : g.tipo === "solo" ? "da solo su un dispositivo" : "tra due persone",
      "regole " + g.regole, g.dizionari.join("+").toUpperCase(), g.hpMax + " PV"
    ].map(x => h("span", { class: "badge" }, x));
    if (g.timeouts && (g.timeouts.A || g.timeouts.B)) badges.push(h("span", { class: "badge warn" }, "turni scaduti: blu " + (g.timeouts.A || 0) + ", rosso " + (g.timeouts.B || 0)));
    let stato;
    if (g.stato === "finita") stato = h("span", null, ["Ha vinto ", g.winner === "A" ? nome(g.A, "blu") : nome(g.B, "rosso")]);
    else if (g.stato === "attesa") stato = h("span", { class: "muted" }, "In attesa dello sfidante");
    else stato = h("span", null, ["Tocca a ", g.turn === "A" ? nome(g.A, "blu") : nome(g.B, "rosso"), g.deadline ? h("span", { class: "muted" }, g.deadline > data.now ? " · scade tra " + fra(g.deadline - data.now) : " · tempo scaduto") : null]);
    const aperta = aperte.has(g.id);
    return h("div", { class: "card game", onclick: () => { aperta ? aperte.delete(g.id) : aperte.add(g.id); render(); } }, [
      h("div", { class: "top" }, [
        h("div", { class: "who" }, [nome(g.A, "blu"), h("span", { class: "muted" }, " contro "), nome(g.B, "rosso")]),
        h("span", { class: "muted small" }, "mossa " + g.moveNo + " · " + fa(g.updated))
      ]),
      h("div", null, badges),
      h("div", { class: "hp" }, [stato, h("span", null, ["Blu ", barra(g.hp.A, g.hpMax, "var(--blu)"), g.hp.A]), h("span", null, ["Rosso ", barra(g.hp.B, g.hpMax, "var(--rosso)"), g.hp.B])]),
      aperta ? dettaglio(g) : null
    ]);
  }

  function render() {
    app.textContent = "";
    if (!chiave()) return app.append(login());
    if (!data) return app.append(h("div", { class: "card empty" }, errore || "Carico…"));
    const G = data.games, conta = st => G.filter(g => g.stato === st).length;
    const corso = G.filter(g => g.stato === "corso");
    app.append(...[
      h("header", null, [
        h("h1", null, "Grimorio · Amministrazione"),
        h("span", { class: "muted small" }, "aggiornato alle " + new Date(data.now).toLocaleTimeString("it-IT")),
        h("button", { onclick: carica }, "Aggiorna"),
        h("button", { onclick: () => { localStorage.removeItem(KEY); data = null; render(); } }, "Esci")
      ]),
      errore ? h("div", { class: "err", style: "margin-bottom:10px" }, errore) : null,
      h("div", { class: "stats" }, [
        ["In corso", corso.length, corso.filter(g => g.tipo === "persone").length + " tra persone, " + corso.filter(g => g.tipo === "computer").length + " col computer"],
        ["In attesa dello sfidante", conta("attesa")],
        ["Finite (7 giorni)", conta("finita")],
        ["Giocatori collegati ora", data.giocatori.connessi],
        ["Giocatori registrati", data.giocatori.totali, data.giocatori.nuovi7g + " nuovi in 7 giorni · " + data.giocatori.conNotifiche + " con notifiche"],
        ["Turni del computer in coda", data.computer.coda]
      ].map(([l, n, sub]) => h("div", { class: "card stat" }, [h("div", { class: "n" }, n), h("div", { class: "l" }, l), sub ? h("div", { class: "muted small" }, sub) : null]))),
      h("div", { class: "tabs" }, [["corso", "In corso"], ["attesa", "In attesa"], ["finita", "Finite"], ["tutte", "Tutte"]].map(([k, l]) =>
        h("button", { class: filtro === k ? "on" : "", onclick: () => { filtro = k; render(); } }, l + " (" + (k === "tutte" ? G.length : conta(k)) + ")"))),
      (() => { const L = G.filter(g => filtro === "tutte" || g.stato === filtro); return h("div", { class: "games" }, L.length ? L.map(riga) : h("div", { class: "card empty muted" }, "Nessuna partita.")); })()
    ].filter(Boolean));
  }

  document.addEventListener("visibilitychange", () => { if (!document.hidden && chiave()) carica(); });
  carica();
})();
