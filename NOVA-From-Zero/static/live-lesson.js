(() => {
  "use strict";
  const by = id => document.getElementById(id);
  if (!by("live-lesson")) return;
  const prefix = "/api/tutors";
  const title = by("live-lesson-name"), selected = by("tutor-selection");
  const start = by("live-lesson-start"), stop = by("live-lesson-stop"), save = by("live-lesson-save");
  const send = by("live-lesson-send"), input = by("live-lesson-message"), target = by("live-lesson-target");
  const saved = by("live-lesson-saved"), open = by("live-lesson-open"), fresh = by("live-lesson-new");
  const log = by("live-lesson-transcript"), status = by("live-lesson-status"), saveState = by("live-lesson-save-state");
  const cap = 400;
  let sessionId = null, teacher = "", teacherName = "", turns = [], next = "teacher";
  let running = false, inFlight = false, single = false, writing = false, loading = false, dirty = false;
  let revision = 0, version = 0, timer = null;

  const who = speaker => speaker === "nova" ? "NOVA (From Zero)" : teacherName || "Teacher";
  const other = speaker => speaker === "nova" ? "teacher" : "nova";
  const available = choice => [...selected.options].find(option => option.value === choice && choice);
  const choice = () => teacher || selected.value;
  function controls() {
    const ready = !!available(choice()) && !loading && !writing;
    start.disabled = !ready || running || inFlight || !title.value.trim() || turns.length >= cap;
    stop.disabled = !running;
    send.disabled = !ready || (inFlight && !running) || turns.length >= cap - 1;
    save.disabled = loading || writing || !choice() || !title.value.trim();
    open.disabled = loading || writing || running || inFlight || !saved.value;
    fresh.disabled = loading || writing || running || inFlight;
    title.disabled = writing || loading;
  }
  function markDirty() {
    dirty = true; version++;
    saveState.textContent = "Unsaved changes.";
    controls();
  }
  function bindTeacher(value) {
    teacher = value;
    teacherName = available(value)?.textContent || "Teacher";
  }
  function renderTurn(turn) {
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    const row = document.createElement("li"), label = document.createElement("strong");
    row.className = "live-speaker-" + turn.speaker;
    label.textContent = turn.speaker === "user" ? "You to " + who(turn.target) : who(turn.speaker);
    row.append(label, document.createTextNode(turn.text || "[No reply]"));
    log.append(row);
    if (atEnd || turn.speaker === "user") log.scrollTop = log.scrollHeight;
  }
  function addTurn(turn) {
    turns.push(turn);
    renderTurn(turn);
    markDirty();
  }
  function inferNext() {
    const last = turns.at(-1);
    return !last ? "teacher" : last.speaker === "user" ? last.target : other(last.speaker);
  }
  async function api(path, payload) {
    const res = await fetch(prefix + path, payload === undefined ? {cache:"no-store"} : {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload),
    });
    let data;
    try { data = await res.json(); }
    catch { throw new Error("Could not reach Live Lesson. Restart From Zero if you haven't loaded the update yet."); }
    if (!res.ok) throw new Error(data.error || "The lesson request failed.");
    return data;
  }
  function pause(message) {
    running = false; single = false; revision++;
    clearTimeout(timer); timer = null;
    status.textContent = message;
    controls();
  }
  function plan(delay = 450) {
    clearTimeout(timer); timer = null;
    if ((!running && !single) || inFlight) return;
    if (turns.length >= cap) {
      pause("This session reached 400 messages. Save it and start a new session to continue.");
      return;
    }
    timer = setTimeout(step, delay);
  }
  async function step() {
    timer = null;
    if ((!running && !single) || inFlight) return;
    const speaker = next, atRevision = revision;
    inFlight = true;
    status.textContent = who(speaker) + " is replying…";
    controls();
    try {
      const data = await api("/session-turn", {
        title: title.value.trim() || "Untitled lesson", selected:teacher, speaker, messages:turns.slice(-12)
      });
      if (revision !== atRevision) return;
      const reply = String(data.reply ?? "").trim();
      if (speaker === "nova" && (data.no_reply || !reply)) {
        pause("NOVA could not finish a reply. Try sending Hi directly, or use Academy → First Replies to practise greetings, then start again.");
        return;
      }
      addTurn({speaker,text:reply || "[No reply]"});
      next = other(speaker);
      if (single) {
        single = false;
        status.textContent = who(speaker) + " replied. Start Lesson to continue automatically.";
      } else {
        status.textContent = "Next: " + who(next);
      }
    } catch (error) {
      if (revision === atRevision) pause(error.message);
    } finally {
      inFlight = false;
      controls();
      plan(revision === atRevision ? 650 : 0);
    }
  }
  async function listSessions(prefer = saved.value) {
    const data = await api("/sessions");
    saved.replaceChildren(new Option("Choose a saved session",""));
    for (const entry of data.sessions || []) {
      saved.add(new Option(entry.title + " (" + entry.count + " messages)",entry.id));
    }
    if ([...saved.options].some(option => option.value === prefer)) saved.value = prefer;
    controls();
  }
  start.addEventListener("click", () => {
    if (start.disabled) return;
    if (!teacher) bindTeacher(selected.value);
    running = true; single = false; next = inferNext();
    status.textContent = "Lesson started with " + who("teacher") + ".";
    controls();
    plan(0);
  });
  stop.addEventListener("click", () => {
    pause("Lesson stopped. You can save it or start again.");
  });
  by("live-lesson-message-form").addEventListener("submit", event => {
    event.preventDefault();
    if (send.disabled || !input.value.trim()) return;
    if (!teacher) bindTeacher(selected.value);
    const addressed = target.value;
    addTurn({speaker:"user",target:addressed,text:input.value.trim()});
    input.value = "";
    revision++;
    next = addressed;
    single = !running;
    status.textContent = "Message queued for " + who(next) + ".";
    controls();
    plan(0);
  });
  save.addEventListener("click", async () => {
    if (save.disabled) return;
    if (!teacher) bindTeacher(selected.value);
    writing = true;
    const atVersion = version;
    controls();
    try {
      const session = await api("/sessions", {
        ...(sessionId ? {id:sessionId} : {}), title:title.value.trim(), selected:teacher, messages:turns.slice()
      });
      sessionId = session.id;
      dirty = atVersion !== version;
      saveState.textContent = dirty ? "Saved a snapshot. New replies are unsaved." : "Session saved.";
      listSessions(sessionId).catch(() => {});
    } catch (error) { saveState.textContent = error.message; }
    finally { writing = false; controls(); }
  });
  open.addEventListener("click", async () => {
    if (open.disabled || (dirty && !confirm("Open another session without saving these changes?"))) return;
    loading = true;
    controls();
    try {
      const data = await api("/sessions/" + encodeURIComponent(saved.value));
      sessionId = data.id;
      title.value = data.title;
      bindTeacher(data.selected);
      if (available(teacher)) {
        selected.value = teacher;
        selected.dispatchEvent(new Event("change"));
      }
      turns = data.messages;
      log.replaceChildren();
      turns.forEach(renderTurn);
      next = inferNext();
      dirty = false;
      saveState.textContent = "Saved session opened.";
      status.textContent = available(teacher) ? "Session opened with " + who("teacher") + ". It is stopped."
        : "Saved transcript is available, but this session’s teacher isn't installed.";
    } catch (error) { saveState.textContent = error.message; }
    finally { loading = false; controls(); }
  });
  fresh.addEventListener("click", () => {
    if (fresh.disabled || (dirty && !confirm("Start a new session without saving these changes?"))) return;
    pause("New session. Pick a teacher and name your lesson.");
    sessionId = null; title.value = ""; teacher = ""; teacherName = ""; turns = []; next = "teacher";
    input.value = ""; saved.value = ""; log.replaceChildren(); dirty = false; saveState.textContent = "";
    controls();
  });
  title.addEventListener("input", markDirty);
  saved.addEventListener("change", controls);
  selected.addEventListener("change", controls);
  target.addEventListener("change", () => {
    input.maxLength = target.value === "nova" ? 100 : 500;
    input.placeholder = target.value === "nova" ? "Ask NOVA directly…" : "Give the teacher a prompt…";
    if (input.value.length > input.maxLength) input.value = input.value.slice(0,input.maxLength);
  });
  new MutationObserver(controls).observe(selected,{childList:true,subtree:true});
  document.querySelector('[data-tab="tutors"]')?.addEventListener("click", () => {
    listSessions().catch(error => { saveState.textContent = error.message; });
  });
  if (location.hash === "#tutors") listSessions().catch(error => { saveState.textContent = error.message; });
  window.addEventListener("pagehide", () => pause("Lesson stopped."));
  controls();
})();
