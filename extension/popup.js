const $ = (id) => document.getElementById(id);
const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, res));

function verb(a) {
  return a === "delist" ? "Remove from" : a === "relist" ? "Relist on" : "List on";
}

async function render() {
  const { tasks = [], lastError, appUrl, token, autoContinue } = await chrome.storage.local.get(["tasks", "lastError", "appUrl", "token", "autoContinue"]);
  $("appUrl").value = appUrl || "";
  $("token").value = token || "";
  $("auto").checked = !!autoContinue;
  $("err").textContent = lastError || "";
  if (!appUrl || !token) $("pairing").open = true;
  $("queue").innerHTML = tasks.length
    ? `<b>${tasks.length} job${tasks.length === 1 ? "" : "s"} waiting</b><ul>${tasks
        .slice(0, 8)
        .map((t) => `<li>${verb(t.action)} ${t.marketplaceName}: ${escape(t.listing.title || t.listing.sku)}</li>`)
        .join("")}</ul>`
    : `<span class="muted">No jobs. Crosslist to Poshmark, Mercari or Depop in GetBready and they'll show up here.</span>`;
  $("next").disabled = !tasks.length;
}

function escape(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

$("save").addEventListener("click", async () => {
  let appUrl = $("appUrl").value.trim().replace(/\/$/, "");
  const token = $("token").value.trim();
  if (!/^https?:\/\//.test(appUrl)) appUrl = `https://${appUrl}`;
  // Ask Chrome for permission to talk to your app's domain (only that domain).
  const origin = `${new URL(appUrl).origin}/*`;
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) {
    $("pairStatus").textContent = "Permission denied: the extension can't reach your app without it.";
    return;
  }
  await chrome.storage.local.set({ appUrl, token });
  $("pairStatus").textContent = "Testing…";
  const r = await send({ type: "test" });
  $("pairStatus").textContent = r && r.ok ? `Paired with ${r.email}` : `Failed: ${(r && r.error) || "no response"}`;
  await send({ type: "refresh" });
  render();
});

$("next").addEventListener("click", async () => {
  const r = await send({ type: "startNext" });
  $("err").textContent = r.error || "";
  if (r.started) window.close();
});

$("auto").addEventListener("change", (e) => chrome.storage.local.set({ autoContinue: e.target.checked }));

send({ type: "refresh" }).then(render);
render();
