// GetBready extension background worker.
// Polls the app for list/delist jobs, opens the marketplace tab for each,
// and hands the listing data to the content script on that tab.

const POLL_MINUTES = 1;

async function settings() {
  const { appUrl = "", token = "" } = await chrome.storage.local.get(["appUrl", "token"]);
  return { appUrl: appUrl.replace(/\/$/, ""), token };
}

async function api(path, init = {}) {
  const { appUrl, token } = await settings();
  if (!appUrl || !token) throw new Error("Not paired. Open the extension popup and paste your App URL and token.");
  const res = await fetch(`${appUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `GetBready returned ${res.status}`);
  return json;
}

async function fetchTasks() {
  try {
    const { tasks } = await api("/api/ext/tasks");
    await chrome.storage.local.set({ tasks, lastError: null, lastSync: Date.now() });
    const queued = tasks.filter((t) => t.status === "queued").length;
    await chrome.action.setBadgeText({ text: queued ? String(queued) : "" });
    await chrome.action.setBadgeBackgroundColor({ color: "#d98722" });
    return tasks;
  } catch (e) {
    await chrome.storage.local.set({ lastError: String(e.message || e) });
    await chrome.action.setBadgeText({ text: "!" });
    return [];
  }
}

// tabId -> task, so the content script on that tab knows what to do.
async function assign(tabId, task) {
  const { assigned = {} } = await chrome.storage.session.get("assigned");
  assigned[tabId] = task;
  await chrome.storage.session.set({ assigned });
}

async function taskForTab(tabId) {
  const { assigned = {} } = await chrome.storage.session.get("assigned");
  return assigned[tabId] || null;
}

async function release(tabId) {
  const { assigned = {} } = await chrome.storage.session.get("assigned");
  delete assigned[tabId];
  await chrome.storage.session.set({ assigned });
}

async function startTask(task) {
  const url = task.action === "delist" ? task.listingUrl || task.newListingUrl : task.newListingUrl;
  const tab = await chrome.tabs.create({ url, active: true });
  await assign(tab.id, task);
  await api(`/api/ext/tasks/${task.id}`, { method: "PATCH", body: JSON.stringify({ status: "opened" }) }).catch(() => {});
  return tab.id;
}

async function startNext() {
  const tasks = await fetchTasks();
  const { assigned = {} } = await chrome.storage.session.get("assigned");
  const busy = new Set(Object.values(assigned).map((t) => t.id));
  const next = tasks.find((t) => !busy.has(t.id));
  if (!next) return { started: false, message: "Nothing in the queue" };
  await startTask(next);
  return { started: true, message: `Opened ${next.marketplaceName}: ${next.listing.title || next.listing.sku}` };
}

// Download photos here (the extension can reach the app; the marketplace page can't).
async function photosAsDataUrls(urls) {
  const out = [];
  for (const u of urls) {
    const res = await fetch(u);
    if (!res.ok) continue;
    const blob = await res.blob();
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    out.push(`data:${blob.type || "image/jpeg"};base64,${btoa(bin)}`);
  }
  return out;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    try {
      switch (msg.type) {
        case "getTask":
          return reply({ task: sender.tab ? await taskForTab(sender.tab.id) : null });
        case "getPhotos":
          return reply({ photos: await photosAsDataUrls(msg.urls || []) });
        case "complete": {
          const task = await taskForTab(sender.tab.id);
          if (!task) return reply({ ok: false, error: "No job on this tab" });
          await api(`/api/ext/tasks/${task.id}`, {
            method: "PATCH",
            body: JSON.stringify({ status: msg.status, url: msg.url, error: msg.error }),
          });
          await release(sender.tab.id);
          await fetchTasks();
          const { autoContinue } = await chrome.storage.local.get("autoContinue");
          if (autoContinue && msg.status === "done") await startNext();
          return reply({ ok: true });
        }
        case "startNext":
          return reply(await startNext());
        case "refresh":
          return reply({ tasks: await fetchTasks() });
        case "test":
          return reply(await api("/api/ext/ping"));
        default:
          return reply({ error: "unknown message" });
      }
    } catch (e) {
      reply({ error: String(e.message || e) });
    }
  })();
  return true; // async reply
});

chrome.tabs.onRemoved.addListener((tabId) => release(tabId));
chrome.runtime.onInstalled.addListener(() => chrome.alarms.create("poll", { periodInMinutes: POLL_MINUTES }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create("poll", { periodInMinutes: POLL_MINUTES }));
chrome.alarms.onAlarm.addListener((a) => a.name === "poll" && fetchTasks());
