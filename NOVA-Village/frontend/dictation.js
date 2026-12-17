(() => {
    // Agent previews are read-only; never start or offer the mic there.
    if (new URLSearchParams(location.search).get("view") === "agent") return;
    if (window.parent !== window) {
        try {
            if (new URLSearchParams(window.parent.location.search).get("view") === "agent") return;
        } catch (_) { return; }
    }
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    const css = document.createElement("style");
    css.textContent = `
        .nova-dictation { position:fixed; bottom:62px; right:16px; display:flex; align-items:center; gap:8px;
            z-index:99999; color:#e1f4ff; font:13px/1.35 system-ui,sans-serif; max-width:calc(100vw - 32px); }
        .nova-dictation button { color:#e1f4ff; background:#15314b; padding:8px 12px; border:1px solid #526f8a; border-radius:9px; cursor:pointer; white-space:nowrap; }
        .nova-dictation button[aria-pressed="true"] { color:#fff; background:#713042; border-color:#e48ea9; }
        .nova-dictation span:not(:empty) { background:#112236; border:1px solid #3e5771; padding:6px 9px; border-radius:8px; }
    `;
    document.head.append(css);
    const widget = document.createElement("div");
    widget.className = "nova-dictation";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Dictate";
    button.setAttribute("aria-pressed", "false");
    button.title = "Dictate into a text box. Your browser may use online speech recognition. Windows fallback: Win+H.";
    widget.append(status, button);
    document.body.append(widget);
    let selected = null;
    let recognition = null;
    function eligible(field) {
        if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) ||
            field.disabled || field.readOnly || !field.isConnected || !field.getClientRects().length) return false;
        if (field instanceof HTMLInputElement && !["text", "search", "url", "tel"].includes(field.type)) return false;
        return !/pass(word|code)?|secret|api.?key|access.?token|one-time|pin(?:$|[^a-z])/i.test(
            [field.name, field.id, field.autocomplete, field.placeholder, field.getAttribute("aria-label")].join(" ")
        );
    }
    function stop() {
        if (!recognition) return;
        const active = recognition;
        recognition = null;
        button.textContent = "Dictate";
        button.setAttribute("aria-pressed", "false");
        active.abort();
    }
    document.addEventListener("focusin", (event) => {
        if (event.target === button) return;
        if (recognition && event.target !== selected) stop();
        selected = eligible(event.target) ? event.target : null;
        status.textContent = "";
    });
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) stop();
    });
    button.addEventListener("pointerdown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
        if (recognition) {
            stop();
            status.textContent = "Dictation stopped.";
            return;
        }
        if (!eligible(selected)) {
            status.textContent = "Select a text box first. Passwords and keys are excluded.";
            return;
        }
        const field = selected;
        if (!Speech) {
            field.focus();
            status.textContent = "Use Windows key + H to dictate here.";
            return;
        }
        const active = new Speech();
        recognition = active;
        active.lang = navigator.language || "en-AU";
        active.continuous = true;
        active.interimResults = false;
        active.onstart = () => {
            button.textContent = "Stop dictation";
            button.setAttribute("aria-pressed", "true");
            status.textContent = "Listening. Nothing is sent or submitted automatically.";
        };
        active.onresult = (event) => {
            if (recognition !== active || field !== selected || !eligible(field)) return;
            const phrase = [...Array(event.results.length - event.resultIndex)]
                .map((_, offset) => event.results[event.resultIndex + offset])
                .filter(result => result.isFinal)
                .map(result => result[0].transcript.trim())
                .filter(Boolean).join(" ");
            if (!phrase) return;
            const start = field.selectionStart ?? field.value.length;
            const end = field.selectionEnd ?? start;
            const prefix = start && !/\s/.test(field.value[start - 1]) ? " " : "";
            const maximum = field.maxLength < 0 ? Infinity : Math.max(0, field.maxLength - field.value.length + end - start);
            const insert = (prefix + phrase).slice(0, maximum);
            if (!insert.trim()) return;
            field.setRangeText(insert, start, end, "end");
            field.dispatchEvent(new Event("input", {bubbles: true}));
        };
        active.onerror = () => {
            if (recognition !== active) return;
            recognition = null;
            button.textContent = "Dictate";
            button.setAttribute("aria-pressed", "false");
            field.focus();
            status.textContent = "Browser dictation unavailable. Try Windows key + H.";
        };
        active.onend = () => {
            if (recognition !== active) return;
            recognition = null;
            button.textContent = "Dictate";
            button.setAttribute("aria-pressed", "false");
            status.textContent = "Dictation finished.";
        };
        try { active.start(); }
        catch (_) { active.onerror(); }
    });
})();
