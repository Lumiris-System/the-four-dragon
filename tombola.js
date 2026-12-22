(function () {
  "use strict";
  var API = String(window.TOMBOLA_API_URL || "").replace(/\/+$/, "");
  var root = document.getElementById("tombola");
  if (!root) return;

  var $ = function (id) { return document.getElementById(id); };
  var listBox = $("tb-list"), resultBox = $("tb-result"), orderBox = $("tb-order"), mineBox = $("tb-mine");
  var stateBox = $("tb-state"), tabs = $("tb-tabs");

  // ── Utilitaires ──────────────────────────────────────────────────────────
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "class") n.className = props[k];
      else if (k === "text") n.textContent = props[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), props[k]);
      else if (props[k] !== false && props[k] != null) n.setAttribute(k, props[k] === true ? "" : props[k]);
    });
    [].concat(kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function money(n) { return Number(n).toLocaleString("fr-FR") + " $"; }
  function when(t) { return new Date(t).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" }); }
  function note(text, kind) { return el("p", { class: "tb-msg" + (kind ? " " + kind : ""), role: kind === "err" ? "alert" : "status", text: text }); }
  function showMsg(box, text, kind) { clear(box); box.appendChild(note(text, kind)); box.hidden = false; }

  // Mémoire locale : sert uniquement à retrouver ses commandes et ses tickets depuis ce navigateur.
  var KEY = "fd_tombola_v1";
  function readMem() {
    try { var m = JSON.parse(localStorage.getItem(KEY) || "{}"); return { participant: m.participant || null, orders: Array.isArray(m.orders) ? m.orders : [] }; }
    catch (e) { return { participant: null, orders: [] }; }
  }
  function writeMem(m) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* navigation privée : on s'en passe */ } }
  var mem = readMem();
  function remember(code) {
    mem.orders = [code].concat(mem.orders.filter(function (c) { return c !== code; })).slice(0, 20);
    writeMem(mem);
  }

  function api(method, path, body, auth) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 12000);
    var headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (auth && mem.participant) headers.Authorization = "Bearer " + mem.participant.token;
    return fetch(API + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal, cache: "no-store" })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error(j.message || "Erreur " + r.status); e.code = j.error; e.status = r.status; throw e; }
          return j;
        });
      }, function () { throw new Error("Le serveur de la tombola ne répond pas pour le moment. Réessaie dans quelques instants."); })
      .finally(function () { clearTimeout(timer); });
  }

  // ── Onglets ──────────────────────────────────────────────────────────────
  var panels = { buy: $("tb-buy"), track: $("tb-track") };
  function selectTab(name, focus) {
    Object.keys(panels).forEach(function (k) {
      var on = k === name;
      panels[k].hidden = !on;
      var t = $("tb-tab-" + k);
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    if (name === "track") refreshMine();
  }
  tabs.addEventListener("click", function (e) { var b = e.target.closest("[data-tab]"); if (b) selectTab(b.dataset.tab); });
  tabs.addEventListener("keydown", function (e) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    selectTab(panels.buy.hidden ? "buy" : "track", true);
  });

  // ── Liste des tombolas ───────────────────────────────────────────────────
  var limits = { maxPerOrder: 50, expirationHours: 48 };
  var STATE = { open: "Ventes ouvertes", closed: "Ventes fermées", drawn: "Tirage effectué" };

  function loadList() {
    clear(listBox);
    listBox.appendChild(note("Chargement de la tombola…"));
    return api("GET", "/api/tombola").then(function (d) {
      clear(listBox);
      if (d.limits) limits = d.limits;
      var shown = d.tombolas.filter(function (t) { return t.status !== "closed" || t.sold > 0; });
      if (!shown.length) { listBox.appendChild(note("Aucune tombola en cours pour le moment. Reviens bientôt !")); return; }
      shown.forEach(function (t) { listBox.appendChild(card(t)); });
    }).catch(function (e) { clear(listBox); listBox.appendChild(note(e.message, "err")); });
  }

  function card(t) {
    var hasImg = typeof t.image === "string" && /^https:\/\//i.test(t.image);
    var wrap = el("article", { class: "tb-card" + (hasImg ? " has-img" : ""), "aria-labelledby": "tb-h-" + t.id });
    if (hasImg) wrap.appendChild(el("img", { class: "tb-img", src: t.image, alt: "Lot : " + t.name, loading: "lazy", referrerpolicy: "no-referrer" }));
    var body = el("div", { class: "tb-body" });
    body.appendChild(el("h3", { id: "tb-h-" + t.id, text: t.name }));
    body.appendChild(el("p", {}, [el("span", { class: "tb-badge " + t.status, text: STATE[t.status] || t.status })]));
    body.appendChild(el("p", { class: "tb-desc", text: t.description }));
    body.appendChild(el("ul", { class: "tb-facts" }, [
      el("li", {}, [el("b", { text: money(t.unitPrice) }), el("span", { text: "le ticket" })]),
      el("li", {}, [el("b", { text: String(t.available) }), el("span", { text: "tickets disponibles" })]),
      el("li", {}, [el("b", { text: t.sold + " / " + t.stock }), el("span", { text: "vendus" })])
    ]));
    var bar = el("div", { class: "tb-bar", role: "img", "aria-label": Math.round(t.sold / t.stock * 100) + " % des tickets vendus" }, [el("i")]);
    bar.firstChild.style.width = Math.min(100, t.sold / t.stock * 100) + "%";
    body.appendChild(bar);
    body.appendChild(el("p", { class: "tb-small", text: "Empreinte du tirage (publiée avant les ventes) : " + t.commit.slice(0, 16) + "…" }));
    if (t.status === "drawn" && t.draw) body.appendChild(drawBox(t));
    else if (t.status === "open" && t.available > 0) {
      body.appendChild(el("p", { class: "tb-small", text: "Chaque ticket validé donne une chance supplémentaire au tirage. Un gagnant ne peut remporter qu'un seul lot." }));
      body.appendChild(form(t));
    }
    else body.appendChild(note(t.status === "open" ? "Tous les tickets sont réservés ou vendus." : "Les ventes sont fermées. Le tirage aura lieu prochainement."));
    wrap.appendChild(body);
    return wrap;
  }

  // ── Formulaire de commande ───────────────────────────────────────────────
  function form(t) {
    var maxQty = Math.max(1, Math.min(t.available, limits.maxPerOrder));
    var id = "tb-" + t.id;
    var pseudo = el("input", { id: id + "-p", name: "pseudo", type: "text", required: true, minlength: "2", maxlength: "32", autocomplete: "nickname", placeholder: "Ex : Jake Walker" });
    var discord = el("input", { id: id + "-d", name: "discord", type: "text", maxlength: "40", autocomplete: "off", placeholder: "Ex : pseudo#0000 (facultatif)" });
    var qty = el("input", { id: id + "-q", name: "quantity", type: "number", inputmode: "numeric", min: "1", max: String(maxQty), value: "1", required: true });
    var total = el("strong", { id: id + "-t", text: money(t.unitPrice) });
    var submit = el("button", { class: "tb-btn", type: "submit", text: "Générer ma demande" });
    var msg = el("div", { "aria-live": "polite" });

    function qn() { var n = parseInt(qty.value, 10); return isFinite(n) ? Math.min(maxQty, Math.max(1, n)) : 1; }
    function update() { total.textContent = money(qn() * t.unitPrice); }
    function step(d) { return function () { qty.value = String(Math.min(maxQty, Math.max(1, (parseInt(qty.value, 10) || 1) + d))); update(); }; }
    qty.addEventListener("input", update);
    qty.addEventListener("change", function () { qty.value = String(qn()); update(); });

    var f = el("form", { class: "tb-form", novalidate: true }, [
      el("label", { for: id + "-p" }, ["Pseudonyme (nom RP)", pseudo]),
      el("label", { for: id + "-d" }, [el("span", {}, ["Discord ", el("span", { class: "tb-opt", text: "(facultatif)" })]), discord]),
      el("div", { class: "tb-label" }, [
        el("label", { for: id + "-q" }, ["Nombre de tickets (max. " + maxQty + ")"]),
        el("div", { class: "tb-qty" }, [
          el("button", { class: "tb-step", type: "button", "aria-label": "Retirer un ticket", text: "−", onclick: step(-1) }),
          qty,
          el("button", { class: "tb-step", type: "button", "aria-label": "Ajouter un ticket", text: "+", onclick: step(1) })
        ])
      ]),
      el("div", { class: "tb-total", "aria-live": "polite" }, [el("span", { text: "Montant total à régler" }), total]),
      submit, msg
    ]);

    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var name = pseudo.value.trim();
      if (name.length < 2) { showMsg(msg, "Indique ton pseudonyme (2 caractères minimum).", "err"); pseudo.focus(); return; }
      var n = qn(); qty.value = String(n); update();
      submit.disabled = true; submit.textContent = "Création de la demande…";
      var body = { tombolaId: t.id, pseudo: name, discord: discord.value.trim() || undefined, quantity: n, unitPrice: t.unitPrice, total: n * t.unitPrice };
      if (mem.participant) body.participantId = mem.participant.id;
      api("POST", "/api/tombola/order", body, true).then(function (d) {
        if (d.participant) { mem.participant = d.participant; }
        remember(d.order.code);
        showResult(d.order, d.payment);
      }).catch(function (e) {
        if (e.code === "participant_invalide") { mem.participant = null; writeMem(mem); }
        showMsg(msg, e.message, "err");
        if (e.code === "prix_modifie" || e.code === "stock_insuffisant") loadList();
      }).finally(function () { submit.disabled = false; submit.textContent = "Générer ma demande"; });
    });
    return f;
  }

  // ── Résultat de la commande ──────────────────────────────────────────────
  function copyBtn(code) {
    var b = el("button", { class: "tb-btn ghost", type: "button", text: "Copier le code" });
    b.addEventListener("click", function () {
      function done(ok) { b.textContent = ok ? "Code copié ✓" : "Copie impossible : sélectionne le code"; setTimeout(function () { b.textContent = "Copier le code"; }, 2500); }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(false); });
      else done(false);
    });
    return b;
  }

  function showResult(order, payment) {
    clear(resultBox);
    resultBox.className = "tb-result";
    resultBox.appendChild(el("h3", { text: "Demande enregistrée" }));
    resultBox.appendChild(el("p", { text: order.quantity + " ticket" + (order.quantity > 1 ? "s" : "") + " · " + order.tombola.name + " · à régler : " + money(order.total) }));
    resultBox.appendChild(el("p", { class: "tb-small", text: "Ton code de transaction. Garde-le : il identifie ton paiement." }));
    resultBox.appendChild(el("div", { class: "tb-code" }, [el("code", { text: order.code }), copyBtn(order.code)]));
    if (payment) resultBox.appendChild(el("p", { text: payment }));
    resultBox.appendChild(el("p", { class: "tb-small", text: "Le code ne prouve pas le paiement : le personnel vérifie ta commande avant de t'attribuer tes tickets. Sans règlement, elle expire au bout de " + limits.expirationHours + " h." }));
    resultBox.appendChild(el("div", { class: "tb-actions" }, [
      el("button", { class: "tb-btn", type: "button", text: "Suivre cette commande", onclick: function () { selectTab("track", true); openOrder(order.code); } })
    ]));
    resultBox.hidden = false;
    resultBox.tabIndex = -1;
    resultBox.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    resultBox.focus({ preventScroll: true });
    loadList();
  }

  // ── Suivi d'une commande ─────────────────────────────────────────────────
  var poll = null;
  function stopPoll() { if (poll) { clearInterval(poll); poll = null; } }

  function renderOrder(d) {
    var o = d.order;
    clear(orderBox);
    orderBox.className = "tb-order";
    orderBox.appendChild(el("h3", { text: "Commande " + o.code }));
    orderBox.appendChild(el("p", {}, [el("span", { class: "tb-badge " + o.status, text: o.statusLabel }), " ",
      (o.tombola ? o.tombola.name : "") + " · " + o.quantity + " ticket" + (o.quantity > 1 ? "s" : "") + " · " + money(o.total)]));
    if (o.status === "PENDING") {
      if (d.payment) orderBox.appendChild(el("p", { text: d.payment }));
      if (o.expiresAt) orderBox.appendChild(el("p", { class: "tb-small", text: "Expire le " + when(o.expiresAt) + " si elle n'est pas réglée." }));
    }
    if (o.status === "PAID") orderBox.appendChild(el("p", { text: "Ton paiement est signalé. Le personnel va le vérifier, cette page se met à jour toute seule." }));
    if (o.status === "REJECTED") orderBox.appendChild(note("Commande refusée" + (o.motif ? " : " + o.motif : "."), "err"));
    if (o.status === "VALIDATED") {
      orderBox.appendChild(note("Paiement vérifié, bonne chance ! Voici tes numéros :", "good"));
      orderBox.appendChild(tickets(o.tickets, null));
    }
    var mine = mem.participant && mem.orders.indexOf(o.code) > -1;
    var acts = el("div", { class: "tb-actions" });
    if (mine && o.status === "PENDING") acts.appendChild(el("button", { class: "tb-btn", type: "button", text: "J'ai réglé", onclick: function () { act(o.code, "paid", "Signaler mon paiement ?"); } }));
    if (mine && o.status === "PENDING") acts.appendChild(el("button", { class: "tb-btn ghost", type: "button", text: "Annuler la commande", onclick: function () { if (confirm("Annuler cette commande ?")) act(o.code, "cancel"); } }));
    if (acts.firstChild) orderBox.appendChild(acts);
    orderBox.appendChild(el("h4", { text: "Historique" }));
    orderBox.appendChild(el("ol", { class: "tb-timeline" }, o.history.map(function (h) {
      return el("li", {}, [h.label, el("time", { datetime: new Date(h.at).toISOString(), text: when(h.at) })]);
    })));
    orderBox.hidden = false;
    stopPoll();
    if (o.status === "PENDING" || o.status === "PAID") {
      poll = setInterval(function () {
        if (document.hidden || panels.track.hidden) return;
        api("GET", "/api/tombola/order/" + encodeURIComponent(o.code)).then(function (n) {
          if (n.order.status !== o.status) { renderOrder(n); refreshMine(); }
        }).catch(function () { /* on réessaiera */ });
      }, 20000);
    }
  }

  function act(code, what, ask) {
    if (ask && !confirm(ask + " Le personnel sera prévenu.")) return;
    api("POST", "/api/tombola/order/" + encodeURIComponent(code) + "/" + what, { participantId: mem.participant && mem.participant.id }, true)
      .then(function () { return openOrder(code); }).then(loadList)
      .catch(function (e) { orderBox.insertBefore(note(e.message, "err"), orderBox.children[1]); });
  }

  function openOrder(code) {
    code = String(code || "").trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,32}$/.test(code)) { showMsg(orderBox, "Code invalide. Il ressemble à DRAGON-XXXX-XXXX.", "err"); orderBox.className = ""; return Promise.resolve(); }
    $("tb-code").value = code;
    return api("GET", "/api/tombola/order/" + encodeURIComponent(code)).then(function (d) {
      renderOrder(d);
      if (mem.orders.indexOf(code) > -1) remember(code);
    }).catch(function (e) { stopPoll(); orderBox.className = ""; showMsg(orderBox, e.status === 404 ? "Aucune commande avec ce code." : e.message, "err"); });
  }

  $("tb-code-form").addEventListener("submit", function (e) { e.preventDefault(); openOrder($("tb-code").value); });

  function tickets(list, winning) {
    return el("ul", { class: "tb-tickets" }, list.map(function (t) { return el("li", { class: "tb-ticket" + (t === winning ? " win" : ""), text: t }); }));
  }

  function refreshMine() {
    clear(mineBox);
    if (!mem.orders.length && !mem.participant) { mineBox.hidden = true; return; }
    mineBox.hidden = false;
    if (mem.orders.length) {
      mineBox.appendChild(el("h4", { text: "Mes commandes sur cet appareil" }));
      mineBox.appendChild(el("ul", { class: "tb-mine" }, mem.orders.map(function (c) {
        return el("li", {}, [el("button", { class: "tb-btn ghost", type: "button", text: c, onclick: function () { openOrder(c); orderBox.scrollIntoView({ block: "nearest" }); } })]);
      })));
    }
    if (mem.participant) {
      var holder = el("div", { "aria-live": "polite" });
      mineBox.appendChild(el("h4", { text: "Mes tickets" }));
      mineBox.appendChild(holder);
      api("GET", "/api/tombola/tickets/" + encodeURIComponent(mem.participant.id), null, true).then(function (d) {
        if (!d.tickets.length) { holder.appendChild(note("Aucun ticket pour l'instant : ils apparaissent ici dès la validation de ton paiement.")); return; }
        d.tickets.forEach(function (g) { holder.appendChild(el("p", { class: "tb-small", text: g.tombola + " · commande " + g.code })); holder.appendChild(tickets(g.tickets, null)); });
      }).catch(function () { holder.appendChild(note("Impossible de charger tes tickets pour le moment.", "err")); });
    }
  }

  // ── Tirage vérifiable ────────────────────────────────────────────────────
  function sha256(s) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)).then(function (b) {
      return Array.prototype.map.call(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, "0"); }).join("");
    });
  }
  function drawBox(t) {
    var d = t.draw, out = el("div", { "aria-live": "polite" });
    var prizes = Array.isArray(d.prizes) ? d.prizes : [{
      label: "Lot gagnant",
      name: t.description,
      ticket: d.winningTicket,
      winnerPseudo: d.winner
    }];
    var winningLines = prizes.map(function (p) {
      return el("p", {}, [
        el("b", { text: p.label + " : " + p.name }),
        " — Ticket ",
        el("span", { class: "tb-ticket win", text: p.ticket }),
        p.winnerPseudo ? " · " + p.winnerPseudo : ""
      ]);
    });
    var children = [el("h4", { text: "Tirage effectué le " + when(d.at) })].concat(winningLines, [
      el("p", { class: "tb-small", text: "Le tirage est vérifiable : l'empreinte ci-dessous a été publiée avant l'ouverture des ventes, la graine n'a été révélée qu'au tirage." }),
      el("p", { class: "mono", text: "Empreinte : " + t.commit }), el("p", { class: "mono", text: "Graine : " + d.seed }),
      el("p", { class: "tb-small", text: "Règle : " + d.algorithm }),
      el("button", { class: "tb-btn ghost", type: "button", text: "Vérifier le tirage moi-même", onclick: function () {
        if (!window.crypto || !crypto.subtle) { showMsg(out, "Ton navigateur ne permet pas la vérification ici (HTTPS requis).", "err"); return; }
        sha256(d.seed).then(function (h1) {
          var pool = Array.from({ length: d.total }, function (_, i) { return i + 1; });
          var checks = [];
          var chain = Promise.resolve();
          prizes.forEach(function (p, i) {
            chain = chain.then(function () {
              if (!pool.length) { checks.push(false); return; }
              return sha256(d.seed + ":" + t.id + ":" + d.total + ":lot:" + (i + 1)).then(function (h) {
                var remainingIndex = Number(BigInt("0x" + h.slice(0, 16)) % BigInt(pool.length));
                var ticketNumber = pool.splice(remainingIndex, 1)[0];
                var matches = Number(p.ticket.split("-").pop()) === ticketNumber;
                if (d.algorithmVersion !== 2) { checks.push(matches); return; }
                var excluded = Array.isArray(p.excludedTickets) ? p.excludedTickets.map(function (ticket) {
                  return Number(String(ticket).split("-").pop());
                }) : [];
                var allowed = new Set(pool.concat(ticketNumber));
                var validExclusions = excluded.length > 0
                  && excluded.indexOf(ticketNumber) > -1
                  && new Set(excluded).size === excluded.length
                  && excluded.every(function (number) { return Number.isInteger(number) && allowed.has(number); });
                if (validExclusions) {
                  var excludedSet = new Set(excluded);
                  pool = pool.filter(function (number) { return !excludedSet.has(number); });
                }
                checks.push(matches && validExclusions);
              });
            });
          });
          return chain.then(function () {
            var good = h1 === t.commit && checks.every(Boolean);
            showMsg(out, good ? "✓ Vérifié : la graine correspond à l'empreinte publiée, les tickets gagnants sont calculés correctement et chaque gagnant est retiré des lots suivants." : "✗ Les contrôles ne correspondent pas. Préviens la direction.", good ? "good" : "err");
          });
        });
      } }),
      out
    ]);
    var box = el("div", { class: "tb-draw" }, children);
    return box;
  }

  // ── Démarrage ────────────────────────────────────────────────────────────
  if (!/^https:\/\//i.test(API) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(API)) {
    stateBox.hidden = false;
    stateBox.appendChild(note("La tombola ouvre bientôt. Reviens vite !"));
    tabs.hidden = true; panels.buy.hidden = true; panels.track.hidden = true;
    return;
  }
  selectTab("buy");
  loadList();
  var q = new URLSearchParams(location.search).get("commande");
  if (q) { selectTab("track"); openOrder(q); }
})();
