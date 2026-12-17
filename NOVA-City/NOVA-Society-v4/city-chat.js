/* City chat and browser-local portability. City chat is read-only. */
(() => {
  const roster = $("chatCitizen");
  const status = $("chatStatus");
  const send = $("chatSend");
  const secureOrigin = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
  let pending = false;
  let rosterSignature = "";
  function syncRoster() {
    const signature = JSON.stringify(s.agents.map(a => [a.id, a.name]));
    if (signature === rosterSignature) return;
    rosterSignature = signature;
    const prior = roster.value;
    roster.replaceChildren(...s.agents.map(a => new Option(a.name, String(a.id))));
    if ([...roster.options].some(o => o.value === prior)) roster.value = prior;
  }
  syncRoster();
  new MutationObserver(syncRoster).observe($("agents"), {childList: true});
  if (!secureOrigin) {
    send.disabled = true;
    status.textContent = "Connected chat needs the City launcher. You can export this local save and import it in the launcher version.";
  }
  async function loadModels() {
    if (!secureOrigin) return;
    try {
      const response = await fetch("/api/models");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Ollama is unavailable.");
      $("cityModels").replaceChildren(...data.models.map(name => new Option(name)));
      if (!pending) status.textContent = data.models.length
        ? "Select a citizen. Their installed model replies; it cannot change the city."
        : "No local Ollama models are installed.";
    } catch (error) {
      if (!pending) status.textContent = String(error.message || "Local Ollama is unavailable.");
    }
  }
  $("cityRefreshModels").addEventListener("click", loadModels);
  loadModels();

  $("speak").onsubmit = async event => {
    event.preventDefault();
    if (!secureOrigin || pending) return;
    const person = s.agents.find(a => String(a.id) === roster.value);
    const message = $("message").value.trim();
    if (!person || !message) return;
    const world = s, key = String(person.id);
    const conversations = world.citizenConversations || (world.citizenConversations = {});
    const history = Array.isArray(conversations[key]) ? conversations[key].slice(-8) : [];
    const body = {
      model: person.model, message, history,
      citizen: {name: person.name, district: person.district, job: person.job, behavior: person.behavior,
        goals: person.goals, cash: person.cash, cars: person.car, scrap: person.scrap, skill: person.skill},
      city: {day: world.day, population: world.agents.length, treasury: world.treasury,
        food: world.food, tax: world.tax, buses: world.buses}
    };
    pending = true;
    send.disabled = true;
    status.textContent = person.name + " is replying using " + person.model + ".";
    try {
      const response = await fetch("/api/chat", {method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body)});
      const data = await response.json();
      if (world !== s) return;
      if (!response.ok) throw new Error(data.error || "The citizen model did not respond.");
      add("You → " + person.name, message);
      add(person.name + " · Ollama", data.reply);
      conversations[key] = history.concat({role: "user", content: message},
        {role: "assistant", content: data.reply}).slice(-8);
      if ($("message").value.trim() === message) $("message").value = "";
      status.textContent = person.name + " replied. No simulation action was taken.";
      save();
      render();
    } catch (error) {
      if (s === world) status.textContent = String(error.message || "The citizen model did not respond.");
    } finally {
      pending = false;
      send.disabled = !secureOrigin;
      if (world !== s) status.textContent = "City switched. Pick a citizen to start a new turn.";
    }
  };

  const isRecord = x => x && typeof x === "object" && !Array.isArray(x);
  const inRange = (n, lo, hi) => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
  const short = (val, cap, empty = false) => typeof val === "string" && val.length <= cap && (empty || !!val.trim());
  function validated(raw) {
    if (!isRecord(raw) || raw.format !== "nova-city-v4" || raw.version !== 1 || !isRecord(raw.city)) return null;
    const world = raw.city;
    const out = initial();
    const ledgerKeys = ["wages", "taxes", "spending", "unmet", "rent"];
    const int = (value, max = 1e9) => Number.isSafeInteger(value) && inRange(value, 0, max);
    if (typeof world.admin !== "boolean" || !Number.isSafeInteger(world.day) || !inRange(world.day, 1, 1e7)
        || !short(world.vote, 200) || !isRecord(world.policy) || !isRecord(world.last) || !isRecord(world.market)) return null;
    for (const key of ["treasury", "bank", "food", "tax", "buses"]) {
      if (!inRange(world[key], 0, key === "tax" ? 50 : 1e9)) return null;
      out[key] = world[key];
    }
    for (const [key, [label, value, min, max]] of Object.entries(policyDefs)) {
      if (!inRange(world.policy[key], min, max)) return null;
      out.policy[key] = world.policy[key];
    }
    for (const key of ["car", "scrap"]) {
      if (!int(world.market[key])) return null;
      out.market[key] = world.market[key];
    }
    for (const key of ledgerKeys) {
      const value = world.last[key] ?? (key === "rent" ? 0 : null);
      if (!inRange(value, 0, 1e9)) return null;
      out.last[key] = value;
    }
    if (!Array.isArray(world.agents) || !inRange(world.agents.length, 1, 8)
        || !Array.isArray(world.chat) || world.chat.length > 100) return null;
    const ids = new Set();
    out.agents = [];
    for (const a of world.agents) {
      if (!isRecord(a) || !int(a.id, Number.MAX_SAFE_INTEGER) || ids.has(a.id)
          || !short(a.name, 40) || !short(a.model, 80) || !short(a.goals, 400, true)
          || !Object.hasOwn(jobs, a.job) || !districts.some(d => d.name === a.district)
          || !["Balanced", "Frugal", "Ambitious"].includes(a.behavior) || !inRange(a.cash, 0, 1e9)
          || !int(a.car) || !int(a.scrap) || !int(a.skill) || a.skill < 1) return null;
      ids.add(a.id);
      const {id, name, model, district, job, goals, behavior, cash, car, scrap, skill} = a;
      out.agents.push({id, name, model, district, job, goals, behavior, cash, car, scrap, skill});
    }
    if (!world.chat.every(line => Array.isArray(line) && line.length === 2 && short(line[0], 90) && short(line[1], 1000))) return null;
    out.chat = world.chat;
    out.day = world.day;
    out.admin = world.admin;
    out.vote = world.vote;
    out.citizenConversations = {};
    if (isRecord(world.citizenConversations)) {
      for (const id of ids) {
        const entries = world.citizenConversations[id];
        if (Array.isArray(entries) && entries.length <= 8 && entries.every(item => isRecord(item)
              && ["user", "assistant"].includes(item.role) && short(item.content, 420))) {
          out.citizenConversations[id] = entries.map(({role, content}) => ({role, content}));
        }
      }
    }
    return out;
  }
  $("exportCity").addEventListener("click", () => {
    const file = new Blob([JSON.stringify({format: "nova-city-v4", version: 1, city: s}, null, 2)], {type: "application/json"});
    const url = URL.createObjectURL(file), a = document.createElement("a");
    a.href = url;
    a.download = "nova-city-day-" + s.day + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  });
  $("importCity").addEventListener("click", () => $("cityFile").click());
  $("cityFile").addEventListener("change", async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 256_000) return alert("This file is too large to be a City save.");
    let restored;
    try { restored = validated(JSON.parse(await file.text())); } catch {}
    if (!restored) return alert("This is not a valid NOVA City save.");
    if (!confirm("Replace this browser's current city with the imported save? Export your current city first if you want to keep it.")) return;
    if (timer) $("play").click();
    s = restored;
    for (const key of Object.keys(policyDefs)) $("policy_"+key).value = s.policy[key];
    edit(null);
    save();
    render();
  });
})();
