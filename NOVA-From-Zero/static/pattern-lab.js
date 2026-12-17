(() => {
    "use strict";
    const get = id => document.getElementById(id);
    const lab = get("pattern-lab");
    if (!lab) return;
    const picker = get("pattern-lesson");
    const learn = get("pattern-learn");
    const test = get("pattern-test");
    const form = get("pattern-try");
    const input = get("pattern-input");
    const predict = get("pattern-predict");
    const prediction = get("pattern-prediction");
    const status = get("pattern-status");
    const scores = get("pattern-scores");
    const examples = get("pattern-examples");
    const list = get("pattern-example-list");
    let lessons = [], reports = {}, checks = {}, busy = false;
    const percent = n => Number(n).toLocaleString(undefined, {maximumFractionDigits: 1}) + "%";
    const amount = m => `${percent(m.accuracy)} (${m.correct}/${m.total})`;
    const pretty = value => Array.isArray(value) ? value.join(" ") : String(value ?? "No prediction");

    function score(label, value) {
        const cell = document.createElement("div");
        const name = document.createElement("dt");
        const result = document.createElement("dd");
        name.textContent = label;
        result.textContent = value;
        cell.append(name, result);
        scores.append(cell);
    }
    function show() {
        const lesson = lessons.find(entry => entry.id === picker.value);
        if (!lesson) return;
        const report = reports[lesson.id];
        const metrics = checks[lesson.id] || report?.after;
        input.placeholder = {repeating: "A B A B", counting: "3 6 9 12", alternating: "3 5 9 11 15 17"}[lesson.id] || "";
        prediction.textContent = "";
        get("pattern-description").textContent =
            `${lesson.description} ${lesson.train_count} practice examples · ${lesson.test_count} held-out examples.`;
        scores.replaceChildren();
        list.replaceChildren();
        if (report) {
            score("Before training", amount(report.before));
            score("After training", amount(report.after));
            const delta = Number(report.improvement_pp);
            score("Change", `${delta > 0 ? "+" : ""}${delta.toLocaleString(undefined, {maximumFractionDigits: 1})} points`);
        }
        if (checks[lesson.id]) score("Latest test", amount(checks[lesson.id]));
        if (metrics) {
            for (const sample of metrics.examples || []) {
                const row = document.createElement("li");
                row.textContent = `${sample.correct ? "Correct" : "Miss"}: ${pretty(sample.input)} → ${pretty(sample.predicted)} (expected ${pretty(sample.expected)})`;
                list.append(row);
            }
        }
        scores.hidden = !scores.children.length;
        examples.hidden = !list.children.length;
        examples.open = false;
        status.textContent = checks[lesson.id] ? "Test complete. The model was not changed."
            : report ? "Last training run scored on held-out examples."
            : "Run a baseline test, or learn this lesson first.";
    }
    async function request(url, payload) {
        const response = await fetch(url, payload ? {
            method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload)
        } : {cache: "no-store"});
        let data = {};
        try { data = await response.json(); } catch { /* Some errors return HTML. */ }
        if (!response.ok) throw new Error(data.error || data.detail || `Pattern Lab request failed (${response.status}).`);
        return data;
    }
    function disable(value) {
        busy = value;
        picker.disabled = learn.disabled = test.disabled = predict.disabled = value || !lessons.length;
    }
    async function run(kind) {
        if (busy || !picker.value) return;
        const selected = picker.value;
        disable(true);
        status.textContent = kind === "learn" ? "Learning patterns and checking the held-out test…" : "Testing on held-out examples…";
        try {
            const result = await request(`/api/patterns/${kind}`, {lesson: selected});
            if (kind === "learn") {
                reports[selected] = result;
                delete checks[selected];
            } else {
                checks[selected] = result.metrics;
            }
            show();
        } catch (error) {
            status.textContent = error.message || "Pattern Lab could not finish that run.";
        } finally {
            disable(false);
        }
    }
    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (busy || !picker.value || !input.value.trim()) return;
        disable(true);
        prediction.textContent = "Predicting…";
        try {
            const data = await request("/api/patterns/predict", {lesson: picker.value, sequence: input.value.trim()});
            prediction.textContent = `Prediction: ${pretty(data.prediction)}.` +
                (data.trained ? "" : " This lesson hasn't been trained yet.");
        } catch (error) {
            prediction.textContent = error.message || "Couldn't predict this sequence.";
        } finally {
            disable(false);
        }
    });
    picker.addEventListener("change", show);
    learn.addEventListener("click", () => run("learn"));
    test.addEventListener("click", () => run("test"));
    (async () => {
        try {
            const catalog = await request("/api/patterns");
            lessons = catalog.lessons || [];
            reports = catalog.reports || {};
            for (const lesson of lessons) picker.add(new Option(lesson.title, lesson.id));
            if (lessons.length) show();
            else status.textContent = "No pattern lessons are available.";
        } catch (error) {
            status.textContent = error.message || "Could not load the pattern lessons.";
        } finally {
            disable(false);
        }
    })();
})();
