// GetBready content script: runs on Poshmark, Mercari and Depop.
// If this tab was opened for a GetBready job, it shows a small panel that can
// fill the listing form. It never clicks "List"/"Publish" itself: you do.
//
// Marketplaces change their pages often, so fields are found by their visible
// label/placeholder text instead of brittle CSS paths. Anything it can't find
// stays in the panel with a copy button.

(() => {
  if (window.top !== window || window.__getbready) return;
  window.__getbready = true;

  const SITES = {
    poshmark: {
      fields: {
        title: ["title", "what are you selling"],
        description: ["description", "describe it"],
        price: ["listing price", "your price", "price"],
        brand: ["brand"],
        color: ["color"],
      },
    },
    mercari: {
      fields: {
        title: ["title", "what are you selling"],
        description: ["description", "describe"],
        price: ["price", "list price"],
        brand: ["brand"],
        color: ["color"],
      },
    },
    depop: {
      fields: {
        description: ["description", "describe"],
        price: ["price", "item price"],
        brand: ["brand"],
      },
    },
  };

  const host = location.hostname;
  const siteKey = host.includes("poshmark") ? "poshmark" : host.includes("mercari") ? "mercari" : host.includes("depop") ? "depop" : null;
  if (!siteKey) return;

  const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, res));

  // ---------- form helpers ----------

  function describe(el) {
    const bits = [el.getAttribute("aria-label"), el.placeholder, el.name, el.id, el.getAttribute("data-testid")];
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) bits.push(lbl.textContent);
    }
    const wrap = el.closest("label");
    if (wrap) bits.push(wrap.textContent);
    // Nearby text above the field (many sites use a div as the "label").
    let p = el.parentElement;
    for (let i = 0; i < 3 && p; i++, p = p.parentElement) {
      const t = (p.firstElementChild && p.firstElementChild !== el && p.firstElementChild.textContent) || "";
      if (t && t.length < 60) bits.push(t);
    }
    return bits.filter(Boolean).join(" | ").toLowerCase();
  }

  function visible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }

  function findField(keywords, used) {
    const els = [...document.querySelectorAll("input:not([type=file]):not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea")].filter(
      (el) => visible(el) && !el.disabled && !el.readOnly && !used.has(el),
    );
    let best = null;
    let bestScore = 0;
    for (const el of els) {
      const d = describe(el);
      keywords.forEach((k, i) => {
        if (d.includes(k)) {
          const score = 100 - i * 10 - Math.min(d.length, 80) / 10; // earlier keyword + tighter label wins
          if (score > bestScore) {
            bestScore = score;
            best = el;
          }
        }
      });
    }
    return best;
  }

  // React/Vue-friendly value setter: set through the native prototype, then fire events.
  function setValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  async function dataUrlToFile(dataUrl, name) {
    const blob = await (await fetch(dataUrl)).blob();
    return new File([blob], name, { type: blob.type || "image/jpeg" });
  }

  async function uploadPhotos(urls, status) {
    const input = [...document.querySelectorAll('input[type=file]')].find((i) => !i.accept || /image|jpe?g|png/i.test(i.accept));
    if (!input) return "No photo upload box found: drag the photos in by hand (Save photos below).";
    status("Downloading photos…");
    const { photos = [], error } = await send({ type: "getPhotos", urls });
    if (error) return `Photos: ${error}`;
    const dt = new DataTransfer();
    for (const [i, d] of photos.entries()) dt.items.add(await dataUrlToFile(d, `photo-${i + 1}.jpg`));
    if (!input.multiple && dt.files.length > 1) {
      // Single-file inputs: add them one at a time.
      for (const f of dt.files) {
        const one = new DataTransfer();
        one.items.add(f);
        input.files = one.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 700));
      }
    } else {
      input.files = dt.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return `Added ${dt.files.length} photo${dt.files.length === 1 ? "" : "s"}.`;
  }

  async function fill(task, status) {
    const L = task.listing;
    const values = {
      title: L.title,
      description: L.description,
      price: L.price,
      brand: L.brand,
      color: L.color,
    };
    const used = new Set();
    const filled = [];
    const missed = [];
    for (const [field, keywords] of Object.entries(SITES[siteKey].fields)) {
      const v = values[field];
      if (!v) continue;
      const el = findField(keywords, used);
      if (el) {
        used.add(el);
        setValue(el, v);
        filled.push(field);
      } else missed.push(field);
    }
    const photoMsg = L.photos.length ? await uploadPhotos(L.photos, status) : "No photos on this item.";
    return { filled, missed, photoMsg };
  }

  // ---------- panel ----------

  function panel(task) {
    const hostEl = document.createElement("div");
    hostEl.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;";
    const root = hostEl.attachShadow({ mode: "open" });
    const L = task.listing;
    const isDelist = task.action === "delist";
    root.innerHTML = `
      <style>
        .p{width:320px;max-height:70vh;overflow:auto;background:#fff;color:#1c1917;border:1px solid #e7e3dc;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);font:14px/1.4 system-ui,sans-serif}
        .h{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #eee;font-weight:700}
        .logo{width:24px;height:24px;border-radius:7px;background:#d98722;color:#fff;display:grid;place-items:center;font-weight:900}
        .b{padding:12px 14px;display:flex;flex-direction:column;gap:8px}
        button{min-height:38px;border-radius:10px;border:1px solid #e7e3dc;background:#fff;font:600 13px system-ui;cursor:pointer;padding:0 12px}
        .pri{background:#d98722;border-color:#d98722;color:#fff}
        .row{display:flex;gap:6px}.row>*{flex:1}
        .f{display:flex;align-items:center;gap:6px;border:1px solid #eee;border-radius:10px;padding:6px 8px}
        .f span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
        .f b{font-size:11px;color:#78716c;display:block}
        .f button{min-height:28px;padding:0 8px}
        .s{font-size:12px;color:#57534e;white-space:pre-line}
        .hint{background:#fdf7ec;border-radius:10px;padding:8px;font-size:12px}
        .x{margin-left:auto;min-height:28px;border:0}
      </style>
      <div class="p">
        <div class="h"><div class="logo">B</div>GetBready · ${task.marketplaceName}<button class="x" id="min">–</button></div>
        <div class="b" id="body">
          <div><b>${isDelist ? "Remove this listing" : task.action === "relist" ? "Relist" : "New listing"}</b><div class="s">${escapeHtml(L.title || L.sku)}</div></div>
          ${
            isDelist
              ? `<div class="hint">This sold somewhere else. Delete it (or mark it sold) on ${task.marketplaceName}, then tap Done.</div>`
              : `<button class="pri" id="fill">Fill the form</button>
                 <div class="s" id="status"></div>
                 <div class="hint">Pick these yourself (dropdowns differ per site):<br>
                   <b>Category:</b> ${escapeHtml(L.category || "-")}<br>
                   <b>Size:</b> ${escapeHtml(L.size || "-")}<br>
                   <b>Condition:</b> ${escapeHtml(L.condition || "-")}${siteKey === "poshmark" ? "<br><b>Original price:</b> enter the real retail price if you know it" : ""}</div>
                 <div id="fields"></div>`
          }
          <div class="row">
            <button class="pri" id="done">${isDelist ? "Done, removed" : "Done, I listed it"}</button>
            <button id="fail">Couldn't</button>
          </div>
          <div class="s">Review everything, then click ${task.marketplaceName}'s own List button. GetBready never posts for you.</div>
        </div>
      </div>`;
    document.documentElement.appendChild(hostEl);
    const $ = (id) => root.getElementById(id);
    const status = (t) => $("status") && ($("status").textContent = t);

    if (!isDelist) {
      const copyable = [
        ["Title", L.title],
        ["Description", L.description],
        ["Price", L.price],
        ["Brand", L.brand],
        ["Size", L.size],
        ["Color", L.color],
        ["Tags", (L.tags || []).join(", ")],
      ].filter(([, v]) => v);
      $("fields").innerHTML = copyable
        .map(([k, v], i) => `<div class="f"><span><b>${k}</b>${escapeHtml(String(v).slice(0, 80))}</span><button data-i="${i}">Copy</button></div>`)
        .join("");
      $("fields").addEventListener("click", async (e) => {
        const i = e.target.dataset && e.target.dataset.i;
        if (i == null) return;
        await navigator.clipboard.writeText(String(copyable[i][1]));
        e.target.textContent = "Copied";
        setTimeout(() => (e.target.textContent = "Copy"), 1200);
      });
      $("fill").addEventListener("click", async () => {
        $("fill").disabled = true;
        status("Filling…");
        try {
          const r = await fill(task, status);
          status(
            `Filled: ${r.filled.join(", ") || "nothing"}${r.missed.length ? `\nCouldn't find: ${r.missed.join(", ")} (use Copy)` : ""}\n${r.photoMsg}`,
          );
        } catch (err) {
          status(`Something went wrong: ${err.message}. Use the Copy buttons.`);
        }
        $("fill").disabled = false;
      });
    }

    $("done").addEventListener("click", async () => {
      $("done").disabled = true;
      // Only keep the URL if we've moved off the "create listing" page onto the live listing.
      const stillOnForm = location.pathname.replace(/\/$/, "") === new URL(task.newListingUrl).pathname.replace(/\/$/, "");
      const r = await send({ type: "complete", status: "done", url: isDelist || stillOnForm ? null : location.href });
      if (r && r.ok) hostEl.remove();
      else {
        $("done").disabled = false;
        alert(`GetBready: ${(r && r.error) || "could not reach the app"}`);
      }
    });
    $("fail").addEventListener("click", async () => {
      const why = prompt("What went wrong? (saved to the item's history)") || "Skipped";
      await send({ type: "complete", status: "failed", error: why });
      hostEl.remove();
    });
    $("min").addEventListener("click", () => {
      const b = $("body");
      b.style.display = b.style.display === "none" ? "" : "none";
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  // Single-page apps: the panel survives in-site navigation because the
  // content script stays loaded; we only need to ask once.
  send({ type: "getTask" }).then((r) => {
    if (r && r.task) panel(r.task);
  });
})();
