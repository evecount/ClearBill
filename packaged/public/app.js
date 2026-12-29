(function () {
  const STORE_ORDER = "clearbill_order";
  const STORE_ANSWERS = "clearbill_answers";

  const screens = {
    hero: document.getElementById("screen-hero"),
    form: document.getElementById("screen-form"),
    preview: document.getElementById("screen-preview"),
    status: document.getElementById("screen-status"),
    proposal: document.getElementById("screen-proposal"),
  };

  function show(name) {
    Object.values(screens).forEach((el) => el.classList.remove("active"));
    screens[name].classList.add("active");
    window.scrollTo(0, 0);
  }

  function setError(id, message) {
    const el = document.getElementById(id);
    if (!message) { el.hidden = true; el.textContent = ""; return; }
    el.hidden = false;
    el.textContent = message;
  }

  function readAnswers() {
    return {
      brief: document.getElementById("brief").value,
      price: document.getElementById("price").value,
      currency: document.getElementById("currency").value,
      freelancerName: document.getElementById("freelancerName").value,
      businessName: document.getElementById("businessName").value,
      clientName: document.getElementById("clientName").value,
    };
  }

  function fillForm(answers) {
    if (!answers) return;
    document.getElementById("brief").value = answers.brief || "";
    document.getElementById("price").value = answers.price || "";
    document.getElementById("currency").value = answers.currency || "";
    document.getElementById("freelancerName").value = answers.freelancerName || "";
    document.getElementById("businessName").value = answers.businessName || "";
    document.getElementById("clientName").value = answers.clientName || "";
  }

  function saveAnswers(answers) {
    localStorage.setItem(STORE_ANSWERS, JSON.stringify(answers));
  }

  function loadAnswers() {
    try { return JSON.parse(localStorage.getItem(STORE_ANSWERS) || "null"); }
    catch { return null; }
  }

  function saveOrder(order) {
    localStorage.setItem(STORE_ORDER, JSON.stringify(order));
  }

  function loadOrder() {
    try { return JSON.parse(localStorage.getItem(STORE_ORDER) || "null"); }
    catch { return null; }
  }

  async function api(path, options) {
    const res = await fetch(path, options);
    const type = res.headers.get("content-type") || "";
    const body = type.includes("application/json") ? await res.json() : await res.text();
    return { res, body };
  }

  function renderList(el, items) {
    el.replaceChildren();
    (items || []).forEach((item) => {
      const li = document.createElement("li");
      li.textContent = typeof item === "string" ? item : (item.when + ": " + item.note);
      el.appendChild(li);
    });
  }

  function renderPreview(preview) {
    document.getElementById("preview-title").textContent = preview.title;
    document.getElementById("preview-summary").textContent = preview.summary;
    renderList(document.getElementById("preview-scope"), preview.scopePreview);
    document.getElementById("preview-remaining").textContent =
      preview.remainingNote + " Scope items in the full proposal: " + preview.scopeCount + ".";
    document.getElementById("preview-price").textContent = preview.investmentDisplay;
    renderList(document.getElementById("preview-gaps"), preview.gaps);
    show("preview");
  }

  function block(title, contentNode) {
    const wrap = document.createElement("div");
    wrap.className = "card proposal-block";
    const h = document.createElement("h3");
    h.textContent = title;
    wrap.appendChild(h);
    wrap.appendChild(contentNode);
    return wrap;
  }

  function renderProposal(payload) {
    const p = payload.proposal;
    document.getElementById("proposal-title").textContent = p.title;
    document.getElementById("proposal-meta").textContent =
      "Prepared for " + p.preparedFor + " by " + p.preparedBy + ".";
    const body = document.getElementById("proposal-body");
    body.replaceChildren();

    const summary = document.createElement("p");
    summary.textContent = p.summary;
    body.appendChild(block("Summary", summary));

    const restated = document.createElement("p");
    restated.textContent = p.briefRestated;
    body.appendChild(block("Brief restated", restated));

    const scope = document.createElement("ul");
    p.scope.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      scope.appendChild(li);
    });
    body.appendChild(block("Scope", scope));

    const timeline = document.createElement("ul");
    p.timeline.forEach((row) => {
      const li = document.createElement("li");
      li.textContent = row.when + ": " + row.note;
      timeline.appendChild(li);
    });
    body.appendChild(block("Timeline", timeline));

    const price = document.createElement("p");
    price.className = "price-display";
    price.textContent = p.investment.display;
    const note = document.createElement("p");
    note.textContent = p.investment.note;
    const invest = document.createElement("div");
    invest.appendChild(price);
    invest.appendChild(note);
    body.appendChild(block("Investment", invest));

    const gaps = document.createElement("ul");
    gaps.className = "gap-list";
    p.gaps.forEach((g) => {
      const li = document.createElement("li");
      li.textContent = g;
      gaps.appendChild(li);
    });
    body.appendChild(block("Gaps to fill before sending", gaps));
    document.getElementById("btn-retry-gen").hidden = true;
    show("proposal");
  }

  async function makePreview(answers) {
    setError("form-error", "");
    const { res, body } = await api("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    });
    if (!res.ok) {
      const msg = (body && (body.errors && body.errors.join(" ") || body.message)) || "Could not make a preview.";
      setError("form-error", msg);
      return;
    }
    saveAnswers(answers);
    renderPreview(body.preview);
  }

  async function startCheckout() {
    setError("checkout-error", "");
    const answers = loadAnswers();
    const { res, body } = await api("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    });
    if (!res.ok) {
      const msg = (body && body.message) || "Payments are not configured yet, so checkout is not open. Nothing has been charged.";
      setError("checkout-error", msg);
      return;
    }
    saveOrder({ orderId: body.orderId, accessToken: body.accessToken });
    window.location.href = body.checkoutUrl;
  }

  async function loadPaidProposal(token) {
    const { res, body } = await api("/api/proposal", {
      headers: { Authorization: "Bearer " + token },
    });
    if (res.status === 500 && body && body.retry) {
      document.getElementById("btn-retry-gen").hidden = false;
      setError("proposal-message", body.message);
      show("proposal");
      return;
    }
    if (!res.ok) {
      setError("proposal-message", (body && body.message) || "Could not open the proposal.");
      return;
    }
    renderProposal(body);
  }

  async function pollPaid(orderId, token) {
    show("status");
    document.getElementById("status-title").textContent = "Confirming payment.";
    document.getElementById("status-message").textContent = "Waiting for Stripe to confirm. Do not pay a second time.";
    document.getElementById("btn-status-retry").hidden = true;
    for (let i = 0; i < 15; i += 1) {
      const { res, body } = await api("/api/order-status?orderId=" + encodeURIComponent(orderId), {
        headers: { Authorization: "Bearer " + token },
      });
      if (res.ok && body.status === "paid") {
        if (body.generationFailed) {
          document.getElementById("btn-retry-gen").hidden = false;
          setError("proposal-message", "Could not build the proposal. You can retry without paying again.");
          show("proposal");
          return;
        }
        await loadPaidProposal(token);
        return;
      }
      if (res.ok && body.status === "refunded") {
        document.getElementById("status-message").textContent = "This order was refunded, so the proposal is no longer available.";
        return;
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    document.getElementById("status-title").textContent = "Still confirming.";
    document.getElementById("status-message").textContent = "Payment is still confirming. Do not pay a second time.";
    document.getElementById("btn-status-retry").hidden = false;
  }

  async function downloadHtml(token) {
    const res = await fetch("/api/proposal.html", { headers: { Authorization: "Bearer " + token } });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError("proposal-message", body.message || "Download failed.");
      if (body.retry) document.getElementById("btn-retry-gen").hidden = false;
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "clearbill-proposal.html";
    a.click();
    URL.revokeObjectURL(url);
  }

  const LEGAL = {
    disclaimer: {
      title: "Disclaimer",
      body: "ClearBill restates the brief you paste. It does not invent prices, rates, tiers, credentials, contracts, or legal terms. You remain responsible for what you send to a client.",
    },
    terms: {
      title: "Terms",
      body: "ClearBill is a one-time digital download. There is no account and no subscription. The paid file is a structured proposal with visible gaps for you to fill.",
    },
    refunds: {
      title: "Refunds",
      body: "[OWNER PLACEHOLDER: refund policy wording goes here. Do not launch until this is replaced.]",
    },
  };

  document.getElementById("btn-start").addEventListener("click", () => {
    fillForm(loadAnswers());
    show("form");
    document.getElementById("form-title").focus();
  });
  document.getElementById("btn-form-home").addEventListener("click", () => show("hero"));
  document.getElementById("proposal-form").addEventListener("submit", (e) => {
    e.preventDefault();
    makePreview(readAnswers());
  });
  document.getElementById("btn-checkout").addEventListener("click", startCheckout);
  document.getElementById("btn-edit").addEventListener("click", () => {
    fillForm(loadAnswers());
    show("form");
  });
  document.getElementById("btn-restart").addEventListener("click", () => {
    localStorage.removeItem(STORE_ANSWERS);
    localStorage.removeItem(STORE_ORDER);
    show("hero");
  });
  document.getElementById("btn-status-home").addEventListener("click", () => show("hero"));
  document.getElementById("btn-status-retry").addEventListener("click", () => {
    const order = loadOrder();
    if (order) pollPaid(order.orderId, order.accessToken);
  });
  document.getElementById("btn-print").addEventListener("click", () => window.print());
  document.getElementById("btn-download").addEventListener("click", () => {
    const order = loadOrder();
    if (order) downloadHtml(order.accessToken);
  });
  document.getElementById("btn-copy-link").addEventListener("click", async () => {
    const order = loadOrder();
    if (!order) return;
    const link = location.origin + location.pathname + "#token=" + encodeURIComponent(order.accessToken);
    try {
      await navigator.clipboard.writeText(link);
      setError("proposal-message", "Re-download link copied. Keep it private.");
    } catch {
      setError("proposal-message", link);
    }
  });
  document.getElementById("btn-retry-gen").addEventListener("click", async () => {
    const order = loadOrder();
    if (!order) return;
    const { res, body } = await api("/api/proposal/retry", {
      method: "POST",
      headers: { Authorization: "Bearer " + order.accessToken },
    });
    if (!res.ok) {
      setError("proposal-message", (body && body.message) || "Retry failed. You were not charged again.");
      return;
    }
    renderProposal(body);
  });

  document.querySelectorAll("[data-legal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = LEGAL[btn.getAttribute("data-legal")];
      document.getElementById("legal-title").textContent = item.title;
      const body = document.getElementById("legal-body");
      body.replaceChildren();
      const p = document.createElement("p");
      p.textContent = item.body;
      body.appendChild(p);
      document.getElementById("legal-dialog").showModal();
    });
  });
  document.getElementById("btn-legal-close").addEventListener("click", () => {
    document.getElementById("legal-dialog").close();
  });

  const params = new URLSearchParams(location.search);
  const hash = location.hash || "";
  if (params.get("checkout") === "cancelled") {
    fillForm(loadAnswers());
    show("form");
    setError("form-error", "Checkout was cancelled. Nothing was charged.");
  } else if (params.get("orderId") && params.get("sig")) {
    api("/api/download/proposal?orderId=" + encodeURIComponent(params.get("orderId"))
      + "&sig=" + encodeURIComponent(params.get("sig"))).then(({ res, body }) => {
      if (res.ok) renderProposal(body);
      else {
        show("status");
        document.getElementById("status-title").textContent = "Link not available.";
        document.getElementById("status-message").textContent = (body && body.message) || "That download link is not valid.";
      }
    });
  } else if (params.get("orderId") || /success/i.test(params.get("checkout") || "") || hash === "#/success") {
    const order = loadOrder();
    if (order) pollPaid(params.get("orderId") || order.orderId, order.accessToken);
    else {
      show("status");
      document.getElementById("status-message").textContent = "This browser does not have the order token. Use the emailed download link.";
    }
  } else if (hash.startsWith("#token=")) {
    const token = decodeURIComponent(hash.slice(7));
    loadPaidProposal(token);
  }
})();
