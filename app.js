(function () {
  const STORE_ANSWERS = "clearbill_answers";
  const STORE_UNLOCK = "clearbill_unlock";
  const STORE_DOWNLOADED = "clearbill_downloaded";
  const UNLOCK_TOKEN = "cb9-3v7k2m";
  const PAYMENT_LINK = "https://buy.stripe.com/cNi6oIfdrdy0aSa0OKefC0c";
  const Core = window.ClearBillCore;

  const screens = {
    hero: document.getElementById("screen-hero"),
    form: document.getElementById("screen-form"),
    preview: document.getElementById("screen-preview"),
    proposal: document.getElementById("screen-proposal"),
  };

  let currentProposal = null;

  function show(name) {
    Object.values(screens).forEach((el) => el.classList.remove("active"));
    screens[name].classList.add("active");
    window.scrollTo(0, 0);
  }

  function setError(id, message) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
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
    document.getElementById("price").value = answers.price == null ? "" : String(answers.price);
    document.getElementById("currency").value = answers.currency || "";
    document.getElementById("freelancerName").value = answers.freelancerName || "";
    document.getElementById("businessName").value = answers.businessName || "";
    document.getElementById("clientName").value = answers.clientName || "";
  }

  function saveAnswers(answers) {
    localStorage.setItem(STORE_ANSWERS, JSON.stringify(answers));
  }

  function loadAnswers() {
    try {
      return JSON.parse(localStorage.getItem(STORE_ANSWERS) || "null");
    } catch {
      return null;
    }
  }

  function persistUnlock() {
    localStorage.setItem(STORE_UNLOCK, UNLOCK_TOKEN);
  }

  function isUnlocked() {
    return localStorage.getItem(STORE_UNLOCK) === UNLOCK_TOKEN;
  }

  function markDownloaded() {
    localStorage.setItem(STORE_DOWNLOADED, "1");
  }

  function renderList(el, items) {
    el.replaceChildren();
    (items || []).forEach((item) => {
      const li = document.createElement("li");
      li.textContent = typeof item === "string" ? item : item.when + ": " + item.note;
      el.appendChild(li);
    });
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

  function renderPreview(preview) {
    document.getElementById("preview-title").textContent = preview.title;
    document.getElementById("preview-summary").textContent = preview.summary;
    renderList(document.getElementById("preview-scope"), preview.scopePreview);
    document.getElementById("preview-remaining").textContent =
      preview.remainingNote + " Scope items in the full proposal: " + preview.scopeCount + ".";
    document.getElementById("preview-price").textContent = preview.investmentDisplay;
    renderList(document.getElementById("preview-gaps"), preview.gaps);
    show("preview");
    document.getElementById("preview-title").focus();
  }

  function renderProposal(proposal) {
    currentProposal = proposal;
    document.getElementById("proposal-title").textContent = proposal.title;
    document.getElementById("proposal-meta").textContent =
      "Prepared for " + proposal.preparedFor + " by " + proposal.preparedBy + ".";
    const body = document.getElementById("proposal-body");
    body.replaceChildren();

    const summary = document.createElement("p");
    summary.textContent = proposal.summary;
    body.appendChild(block("Summary", summary));

    const scope = document.createElement("ul");
    proposal.scope.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      scope.appendChild(li);
    });
    body.appendChild(block("Scope", scope));

    const timeline = document.createElement("ul");
    proposal.timeline.forEach((row) => {
      const li = document.createElement("li");
      li.textContent = row.when + ": " + row.note;
      timeline.appendChild(li);
    });
    body.appendChild(block("Timeline", timeline));

    const price = document.createElement("p");
    price.className = "price-display";
    price.textContent = proposal.investment.display;
    const note = document.createElement("p");
    note.textContent = proposal.investment.note;
    const invest = document.createElement("div");
    invest.appendChild(price);
    invest.appendChild(note);
    body.appendChild(block("Investment", invest));

    const gaps = document.createElement("ul");
    gaps.className = "gap-list";
    proposal.gaps.forEach((g) => {
      const li = document.createElement("li");
      li.textContent = g;
      gaps.appendChild(li);
    });
    body.appendChild(block("Gaps to fill before sending", gaps));
    setError("proposal-message", "");
    show("proposal");
    document.getElementById("proposal-title").focus();
  }

  function buildFromStoredOrForm() {
    const raw = loadAnswers() || readAnswers();
    const checked = Core.validateAnswers(raw);
    if (!checked.ok) return { ok: false, errors: checked.errors };
    return { ok: true, answers: checked.answers };
  }

  function makeProposal() {
    setError("form-error", "");
    const answers = readAnswers();
    saveAnswers(answers);
    const checked = Core.validateAnswers(answers);
    if (!checked.ok) {
      setError("form-error", checked.errors.join(" "));
      return;
    }
    saveAnswers({
      brief: checked.answers.brief,
      price: checked.answers.price,
      currency: checked.answers.currency || "",
      freelancerName: checked.answers.freelancerName || "",
      businessName: checked.answers.businessName || "",
      clientName: checked.answers.clientName || "",
    });
    try {
      if (isUnlocked()) {
        renderProposal(Core.generateProposal(checked.answers));
      } else {
        renderPreview(Core.generatePreview(checked.answers));
      }
    } catch (err) {
      setError("form-error", (err && err.message) || "Could not make a proposal from this brief.");
    }
  }

  function startCheckout(event) {
    const answers = readAnswers();
    if (answers.brief || answers.price) saveAnswers(answers);
    else if (loadAnswers()) {
      /* keep stored answers */
    }
    if (event && event.currentTarget && event.currentTarget.tagName === "A") {
      return;
    }
    window.location.href = PAYMENT_LINK;
  }

  function downloadHtml() {
    if (!isUnlocked() || !currentProposal) {
      setError("proposal-message", "The full proposal unlocks after payment.");
      return;
    }
    const html = Core.proposalToHtml(currentProposal);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "clearbill-proposal.html";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    markDownloaded();
    setError("proposal-message", "Proposal downloaded. Fill every gap before you send it.");
  }

  function cleanUnlockQuery() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("unlock")) return;
    url.searchParams.delete("unlock");
    const next = url.pathname + (url.searchParams.toString() ? "?" + url.searchParams.toString() : "") + url.hash;
    window.history.replaceState({}, "", next);
  }

  const LEGAL = {
    disclaimer: {
      title: "Disclaimer",
      paragraphs: [
        "ClearBill rewrites the brief you paste using deterministic local rules in your browser. It is not server-side AI. It does not invent prices, rates, tiers, credentials, contracts, or legal terms.",
        "You remain responsible for what you send to a client. Fill every visible gap before you send the proposal.",
      ],
    },
    terms: {
      title: "Terms",
      paragraphs: [
        "ClearBill is a one-time digital download for US$9. There is no account and no subscription.",
        "The paid file is a structured proposal with visible gaps for you to fill. Payment is handled by Stripe. After Stripe confirms payment, it returns you to this site so the full proposal can unlock in this browser.",
        "Support: gwen@evecount.com.",
      ],
    },
    refunds: {
      title: "Refunds",
      paragraphs: [
        "ClearBill is a digital product. There are no refunds after the proposal HTML file has been downloaded.",
        "If payment succeeded and this browser did not unlock the proposal, email gwen@evecount.com with the Stripe receipt before you download the file.",
      ],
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
    makeProposal();
  });
  ["brief", "price", "currency", "freelancerName", "businessName", "clientName"].forEach((id) => {
    document.getElementById(id).addEventListener("input", () => saveAnswers(readAnswers()));
  });
  document.getElementById("btn-checkout").addEventListener("click", startCheckout);
  document.getElementById("btn-edit").addEventListener("click", () => {
    fillForm(loadAnswers());
    show("form");
  });
  document.getElementById("btn-restart").addEventListener("click", () => {
    localStorage.removeItem(STORE_ANSWERS);
    show("hero");
  });
  document.getElementById("btn-print").addEventListener("click", () => window.print());
  document.getElementById("btn-download").addEventListener("click", downloadHtml);
  document.getElementById("btn-proposal-edit").addEventListener("click", () => {
    fillForm(loadAnswers());
    show("form");
  });
  document.getElementById("btn-proposal-home").addEventListener("click", () => show("hero"));

  document.querySelectorAll("[data-legal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = LEGAL[btn.getAttribute("data-legal")];
      document.getElementById("legal-title").textContent = item.title;
      const body = document.getElementById("legal-body");
      body.replaceChildren();
      item.paragraphs.forEach((text) => {
        const p = document.createElement("p");
        p.textContent = text;
        body.appendChild(p);
      });
      document.getElementById("legal-dialog").showModal();
    });
  });
  document.getElementById("btn-legal-close").addEventListener("click", () => {
    document.getElementById("legal-dialog").close();
  });

  fillForm(loadAnswers());

  const params = new URLSearchParams(window.location.search);
  if (params.has("unlock")) {
    const token = params.get("unlock") || "";
    if (token === UNLOCK_TOKEN) {
      persistUnlock();
      cleanUnlockQuery();
      const built = buildFromStoredOrForm();
      if (built.ok) {
        try {
          renderProposal(Core.generateProposal(built.answers));
        } catch (err) {
          fillForm(loadAnswers());
          show("form");
          setError("form-error", (err && err.message) || "Payment unlocked this browser. Make the proposal again.");
        }
      } else {
        fillForm(loadAnswers());
        show("form");
        setError("form-error", "Payment unlocked this browser. Paste the brief and enter your price to open the full proposal.");
      }
    } else {
      cleanUnlockQuery();
      show("hero");
      setError("unlock-error", "That unlock token was rejected. The full proposal stays locked.");
    }
  } else if (isUnlocked()) {
    const built = buildFromStoredOrForm();
    if (built.ok) {
      try {
        renderProposal(Core.generateProposal(built.answers));
      } catch {
        show("hero");
      }
    }
  }
})();
