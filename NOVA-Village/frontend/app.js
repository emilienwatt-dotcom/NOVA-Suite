
const API = "";

// -------------------------
// PAGE NAVIGATION
// -------------------------

function showPage(pageId) {
    document.querySelectorAll(".page").forEach(page => {
        page.classList.remove("active");
    });

    document.querySelectorAll(".sidebar nav [data-page]").forEach(button => {
        if (button.dataset.page === pageId) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });
    const selectedPage = document.getElementById(pageId);

    if (selectedPage) {
        selectedPage.classList.add("active");
    }

    if (pageId === "workspace") {
        loadWorkspaceAgents();
        startComputerViewer();
    } else {
        stopComputerViewer();
    }
    if (pageId === "open-computers") startOpenComputers();
    else stopOpenComputers();
    if (pageId === "code-studio") loadStudioAgents();
    if (pageId === "agents") loadAgents();
    if (pageId === "models") loadModelLibrary();
    if (pageId === "chat") {
        loadDiscussionAgents();
        loadDiscussions();
    }
}




// -------------------------
// MODEL LIBRARY
// -------------------------

const models = {
    ollama: [],

    huggingface: [
        {
            name: "Llama 3.1 8B Instruct (HF)",
            value: "meta-llama/Llama-3.1-8B-Instruct"
        }
    ],

    hf: [
        {
            name: "Llama 3.1 8B Instruct (HF)",
            value: "meta-llama/Llama-3.1-8B-Instruct"
        }
    ]
};


// Automatically discover Ollama models
async function loadOllamaModels() {
    try {
        const response = await fetch(`${API}/models`);

        if (!response.ok) {
            throw new Error("Could not load Ollama models");
        }

        const data = await response.json();

        models.ollama = data.models.map(model => ({
            name: `${model.name} (${model.parameter_size || "Unknown size"})`,
            value: model.name
        }));

        updateModels();

        console.log("NOVA Model Library loaded:", models.ollama);

    } catch (error) {
        console.error("Model Library error:", error);
    }
}


// Update Create Agent model selector
function updateModels() {
    const provider = document
        .getElementById("provider").value.toLowerCase();

    const modelSelect = document.getElementById("model");

    modelSelect.innerHTML = "";

    if (!models[provider]) {
        modelSelect.disabled = true;
        modelSelect.innerHTML =
            "<option value=''>Choose a provider first...</option>";
        return;
    }

    modelSelect.disabled = false;
    modelSelect.innerHTML =
        "<option value=''>Choose a model...</option>";

    models[provider].forEach(model => {
        const option = document.createElement("option");
        option.value = model.value;
        option.textContent = model.name;
        modelSelect.appendChild(option);
    });
}


document.getElementById("provider")
    .addEventListener("change", updateModels);


// Load models when NOVA starts
loadOllamaModels();


async function loadModelLibrary() {
    const container = document.getElementById("model-library-list");
    const count = document.getElementById("model-count");

    container.textContent = "Loading models...";

    try {
        const response = await fetch(`${API}/models`);

        if (!response.ok) {
            throw new Error("Could not load models");
        }

        const data = await response.json();

        container.innerHTML = "";
        count.textContent = data.total;

        if (!data.models || data.models.length === 0) {
            container.textContent = "No Ollama models found.";
            return;
        }

        data.models.forEach(model => {
            const card = document.createElement("div");
            card.className = "card";

            const name = document.createElement("h3");
            name.textContent = model.name;

            const details = document.createElement("p");
            details.textContent =
                `Size: ${(model.size / (1024 ** 3)).toFixed(2)} GB`;

            const parameters = document.createElement("p");
            parameters.textContent =
                `Parameters: ${model.parameter_size || "Unknown"}`;

            const provider = document.createElement("p");
            provider.textContent = "Provider: Ollama";


card.append(name, details, parameters, provider);

// Create Agent button
const createButton = document.createElement("button");
createButton.textContent = "Create Agent with this Model";

createButton.addEventListener("click", () => {
    const providerSelect = document.getElementById("provider");
    const modelSelect = document.getElementById("model");

    const ollamaOption = Array.from(providerSelect.options).find(
        option =>
            option.value.toLowerCase() === "ollama" ||
            option.textContent.toLowerCase() === "ollama"
    );

    if (ollamaOption) {
        providerSelect.value = ollamaOption.value;
    }

    updateModels();
    modelSelect.value = model.name;

    showPage("create");
});

card.appendChild(createButton);
container.appendChild(card);

        });

    } catch (error) {
        container.textContent = "Could not connect to Ollama.";
        console.error("Model Library error:", error);
    }
}


// -------------------------
// LOAD AGENTS
// -------------------------

async function loadAgents() {
    try {
        const response = await fetch(`${API}/agents`);

        if (!response.ok) throw new Error("Could not load agents");

        const agents = await response.json();

        document.getElementById("agent-count").textContent = agents.length;

        const list = document.getElementById("agent-list");
        list.innerHTML = "";

        if (agents.length === 0) {
            list.textContent = "You haven't created any agents yet.";
            return;
        }

        agents.forEach(agent => {
            const card = document.createElement("div");
            card.className = "card";

            const title = document.createElement("h3");
            title.textContent = agent.name;

            const role = document.createElement("p");
            role.textContent = `Role: ${agent.role}`;

            const provider = document.createElement("p");
            provider.textContent = `Provider: ${agent.provider}`;

            const model = document.createElement("p");
            model.textContent = `Model: ${agent.model}`;

            const personality = document.createElement("p");
            personality.textContent = `Personality: ${agent.personality}`;

            const computerButton = document.createElement("button");
            computerButton.type = "button";
            computerButton.textContent = "Open Computer";
            computerButton.title = agent.provider === "ollama"
                ? "Open this agent's Ubuntu computer, with NovaOS available."
                : "Open this agent's NovaOS computer.";
            const desktopHint = document.createElement("small");
            desktopHint.textContent = agent.provider === "ollama" ? " Ubuntu when available" : " NovaOS";
            const novaButton = document.createElement("button");
            novaButton.type = "button";
            novaButton.textContent = "Open NovaOS";
            novaButton.addEventListener("click", () => openAgentWorkspace(agent));
            computerButton.addEventListener("click",
                () => launchAgentComputer(agent, computerButton));


            const deleteButton = document.createElement("button");
            deleteButton.textContent = "Delete Agent";

            deleteButton.addEventListener("click", async () => {
                if (!confirm(`Delete ${agent.name}?`)) return;

                const result = await fetch(`${API}/agents/${agent.id}`, {
                    method: "DELETE"
                });

                if (result.ok) {
                    loadAgents();
                } else {
                    alert("Could not delete agent.");
                }
            });

            card.append(title, role, provider, model, personality, computerButton, desktopHint);
            if (agent.provider === "ollama") card.append(novaButton);
            card.append(deleteButton);
            list.appendChild(card);
        });

    } catch (error) {
        console.error(error);
    }
}


// -------------------------
// CREATE AGENT
// -------------------------

document.getElementById("agent-form").addEventListener("submit", async event => {
    event.preventDefault();

    const message = document.getElementById("form-message");

    const agent = {
        name: document.getElementById("name").value,
        provider: document.getElementById("provider").value,
        model: document.getElementById("model").value,
        personality: document.getElementById("personality").value,
        role: document.getElementById("role").value,
        instructions: document.getElementById("instructions").value
    };

    message.textContent = "Creating agent...";

    try {
        const response = await fetch(`${API}/agents`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(agent)
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.detail || "Could not create agent");
        }

        message.textContent = "Agent created successfully!";

        document.getElementById("agent-form").reset();
        updateModels();
        loadAgents();

    } catch (error) {
        message.textContent = error.message;
    }
});


// -------------------------
// DISCUSSION PARTICIPANTS
// -------------------------

async function loadDiscussionAgents() {
    const container = document.getElementById("discussion-agents");

    container.textContent = "Loading agents...";

    try {
        const response = await fetch(`${API}/agents`);

        if (!response.ok) {
            throw new Error("Could not load agents");
        }

        const agents = await response.json();

        container.innerHTML = "";

        const availableAgents = agents.filter(agent => {
            const provider = (agent.provider || "").toLowerCase();

            return ["ollama", "huggingface", "hf"].includes(provider);
        });

        if (availableAgents.length < 2) {
            container.textContent =
                "You need at least two supported agents to start a discussion.";
            return;
        }

        availableAgents.forEach(agent => {
            const label = document.createElement("label");

            label.style.display = "block";
            label.style.margin = "10px 0";

            const checkbox = document.createElement("input");

            checkbox.type = "checkbox";
            checkbox.value = agent.id;
            checkbox.className = "discussion-agent";

            const details = document.createElement("span");

            details.textContent =
                ` ${agent.name} — ${agent.role} (${agent.provider}: ${agent.model})`;

            label.appendChild(checkbox);
            label.appendChild(details);

            container.appendChild(label);
        });

    } catch (error) {
        container.textContent = error.message;
    }
}


// -------------------------
// START DISCUSSION
// -------------------------

async function startDiscussion() {
    const topic = document.getElementById("discussion-topic").value.trim();

    const selectedAgents = Array.from(
        document.querySelectorAll(".discussion-agent:checked")
    ).map(checkbox => checkbox.value);

    const rounds = Number(
        document.getElementById("discussion-rounds").value
    );

    const status = document.getElementById("discussion-status");
    const messages = document.getElementById("chat-messages");
    const button = document.getElementById("start-discussion");

    if (!topic) {
        status.textContent = "Please enter a discussion topic.";
        return;
    }

    if (selectedAgents.length < 2) {
        status.textContent = "Please select at least two agents.";
        return;
    }

    button.disabled = true;
    status.textContent = "Creating discussion...";
    messages.innerHTML = "<p>Your agents are preparing to talk...</p>";

    try {
        const createResponse = await fetch(`${API}/discussions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                topic: topic,
                agent_ids: selectedAgents
            })
        });

        const created = await createResponse.json();

        if (!createResponse.ok) {
            throw new Error(created.detail || "Could not create discussion");
        }

        status.textContent =
            "Discussion created. Your agents are thinking...";

        const runResponse = await fetch(
            `${API}/discussions/${created.id}/run`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rounds: rounds })
            }
        );

        const result = await runResponse.json();

        if (!runResponse.ok) {
            throw new Error(result.detail || "Discussion failed");
        }

        displayMessages(result.messages);

        status.textContent = "Discussion completed!";

        loadDiscussions();

    } catch (error) {
        status.textContent = `Error: ${error.message}`;
        messages.textContent = "The discussion could not be completed.";
    } finally {
        button.disabled = false;
    }
}


// -------------------------
// DISPLAY CONVERSATION
// -------------------------

function displayMessages(messages) {
    const container = document.getElementById("chat-messages");

    container.innerHTML = "";

    messages.forEach(message => {
        const card = document.createElement("div");
        card.className = "card";

        const name = document.createElement("h3");
        name.textContent = message.agent_name;

        const content = document.createElement("p");
        content.textContent = message.content;
        content.style.whiteSpace = "pre-wrap";

        card.append(name, content);
        container.appendChild(card);
    });
}


// -------------------------
// PREVIOUS DISCUSSIONS
// -------------------------

async function loadDiscussions() {
    const container = document.getElementById("discussion-history");

    try {
        const response = await fetch(`${API}/discussions`);

        if (!response.ok) throw new Error("Could not load discussions");

        const discussions = await response.json();

        container.innerHTML = "";

        if (discussions.length === 0) {
            container.textContent = "No previous discussions yet.";
            return;
        }

        discussions.forEach(discussion => {
            const card = document.createElement("div");
            card.className = "card";

            const title = document.createElement("h3");
            title.textContent = discussion.topic;

            const status = document.createElement("p");
            status.textContent = `Status: ${discussion.status}`;

            const button = document.createElement("button");
            button.textContent = "View Conversation";

            button.addEventListener("click", async () => {
                try {
                    const result = await fetch(
                        `${API}/discussions/${discussion.id}/messages`
                    );

                    if (!result.ok) throw new Error("Could not load messages");

                    const history = await result.json();

                    displayMessages(history);

                    document.getElementById("discussion-topic").value =
                        discussion.topic;

                    document.getElementById("chat-messages")
                        .scrollIntoView({ behavior: "smooth" });

                } catch (error) {
                    alert(error.message);
                }
            });

            card.append(title, status, button);
            container.appendChild(card);
        });

    } catch (error) {
        container.textContent = error.message;
    }
}


// -------------------------
// INITIALISE
// -------------------------

document.getElementById("start-discussion")
    .addEventListener("click", startDiscussion);

loadAgents();

// AGENT WORKSPACE — LOAD AGENTS

async function loadWorkspaceAgents() {
    const selector = document.getElementById("workspace-agent");
    const status = document.getElementById("workspace-agent-status");

    if (!selector) return;

    try {
        const response = await fetch("/agents");

        if (!response.ok) {
            throw new Error("Could not retrieve agents");
        }

        const agents = await response.json();

        selector.innerHTML = '<option value="">Choose an agent...</option>';
        if (selectedWorkspaceAgent && !agents.some(agent => agent.id === selectedWorkspaceAgent)) {
            selectWorkspaceAgent(null);
        }

        agents.forEach(agent => {
            const option = document.createElement("option");

            option.value = agent.id;
            option.dataset.provider = agent.provider;
            option.textContent = `${agent.name} (${agent.model})`;

            selector.appendChild(option);
        });

        selector.value = selectedWorkspaceAgent || "";
        if (agents.length === 0) {
            selector.innerHTML = '<option value="">No agents created yet</option>';
            status.textContent = "Create an agent first!";
        } else {
            status.textContent = `${agents.length} agents available. Choose one!`;
        }

    } catch (error) {
        selector.innerHTML = '<option value="">Could not load agents</option>';
        status.textContent = error.message;
        console.error(error);
    }
}

loadWorkspaceAgents();


// ----------------------------------
// NOVA AGENT WORKSPACE CHAT
// ----------------------------------

let selectedWorkspaceAgent = null;

async function loadWorkspaceConversation(agentId) {
    const messagesBox = document.getElementById("workspace-chat-messages");

    messagesBox.innerHTML = "<p>Loading conversation...</p>";

    try {
        const response = await fetch(
            `/agents/${agentId}/conversation`
        );

        if (!response.ok) {
            throw new Error("Could not load conversation.");
        }

        const history = await response.json();
        if (agentId !== selectedWorkspaceAgent) return;

        messagesBox.innerHTML = "";

        if (history.length === 0) {
            messagesBox.innerHTML =
                "<p>Start a conversation with your agent!</p>";
            return;
        }

        history.forEach(message => {
            addWorkspaceMessage(message.role, message.content);
        });

    } catch (error) {
        if (agentId === selectedWorkspaceAgent) messagesBox.textContent = error.message;
    }
}


function addWorkspaceMessage(role, content) {
    const messagesBox = document.getElementById("workspace-chat-messages");

    const message = document.createElement("div");
    message.className = `workspace-message ${role}`;

    const name = document.createElement("strong");
    name.textContent = role === "user" ? "You" : "Agent";

    const text = document.createElement("p");
    text.textContent = content;

    message.appendChild(name);
    message.appendChild(text);

    messagesBox.appendChild(message);
    messagesBox.scrollTop = messagesBox.scrollHeight;
}



// LIVE AGENT COMPUTER VIEWER

let computerRefreshTimer = null;
let previewRequest = null;
let workspacePollRequest = null;
let workspacePollFailures = 0;
let workspaceRetryAfter = 0;
const WORKSPACE_OFFLINE = "NOVA Village is offline. Start it from your NOVA-Village terminal, or wait if it is restarting.";

function stopComputerViewer() {
    clearInterval(computerRefreshTimer);
    computerRefreshTimer = null;
    if (workspacePollRequest) workspacePollRequest.abort();
    workspacePollRequest = null;
    workspacePollFailures = 0;
    workspaceRetryAfter = 0;
    resetComputerPreview();
}

function resetComputerPreview() {
    const pending = previewRequest;
    previewRequest = null;
    if (pending) pending.abort();
    const screen = document.getElementById("computer-live-screen");
    screen.hidden = true;
    screen.dataset.frameCount = "0";
    const legacy = document.getElementById("computer-preview-legacy");
    legacy.onload = null;
    legacy.onerror = null;
    legacy.removeAttribute("src");
    legacy.hidden = true;
}

function startComputerViewer() {
    if (document.hidden || computerRefreshTimer || !selectedWorkspaceAgent ||
        !document.getElementById("workspace").classList.contains("active")) return;
    computerRefreshTimer = setInterval(refreshWorkspaceActivity, 1500);
    refreshWorkspaceActivity();
}

window.addEventListener("online", () => {
    workspaceRetryAfter = 0;
    refreshWorkspaceActivity();
});

document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopComputerViewer();
    else startComputerViewer();
});

async function refreshComputerScreen() {
    const agentId = selectedWorkspaceAgent;
    if (document.hidden || !agentId || previewRequest || workspacePollFailures ||
        !document.getElementById("workspace").classList.contains("active")) return;

    const screen = document.getElementById("computer-live-screen");
    const status = document.getElementById("computer-live-status");
    const message = document.getElementById("computer-screen-message");
    const request = new AbortController();
    previewRequest = request;
    const context = screen.getContext("2d", {alpha: false});
    let pending = null;
    let decoding = false;

    async function drawLatest() {
        if (decoding) return;
        decoding = true;
        try {
            while (pending && previewRequest === request) {
                const frame = pending;
                pending = null;
                const bitmap = await createImageBitmap(new Blob([frame], {type: "image/jpeg"}));
                try {
                    if (previewRequest !== request) return;
                    if (screen.width !== bitmap.width || screen.height !== bitmap.height) {
                        screen.width = bitmap.width;
                        screen.height = bitmap.height;
                    }
                    context.drawImage(bitmap, 0, 0);
                    screen.dataset.frameCount = String(Number(screen.dataset.frameCount || 0) + 1);
                    screen.hidden = false;
                    message.hidden = true;
                    status.textContent = "LIVE";
                } finally {
                    bitmap.close();
                }
            }
        } catch (_) {
            // Leave the last good frame visible and try the next complete one.
        } finally {
            decoding = false;
        }
    }

    let reader;
    let usingLegacy = false;
    try {
        const response = await fetch(`/agents/${encodeURIComponent(agentId)}/computer/preview?binary=true`, {
            signal: request.signal, cache: "no-store"
        });
        if (!response.ok || !response.body) throw new Error("Preview unavailable.");
        const contentType = response.headers.get("content-type") || "";
        if (contentType.includes("multipart/x-mixed-replace")) {
            // An older backend still serves a valid native image stream.
            usingLegacy = true;
            request.abort();
            const legacy = document.getElementById("computer-preview-legacy");
            legacy.onload = () => {
                if (previewRequest !== request) return;
                legacy.hidden = false;
                message.hidden = true;
                status.textContent = "LIVE";
            };
            legacy.onerror = () => {
                if (previewRequest !== request) return;
                previewRequest = null;
                legacy.hidden = true;
                status.textContent = "OFFLINE";
                message.hidden = false;
            };
            legacy.src = `/agents/${encodeURIComponent(agentId)}/computer/preview?t=${Date.now()}`;
            return;
        }
        if (!contentType.includes("application/octet-stream")) throw new Error("Unsupported preview format.");
        reader = response.body.getReader();

        let header = new Uint8Array(4);
        let headerOffset = 0;
        let body = null;
        let bodyOffset = 0;
        while (previewRequest === request) {
            const {value, done} = await reader.read();
            if (done) break;
            for (let i = 0; i < value.length;) {
                if (!body) {
                    const n = Math.min(4 - headerOffset, value.length - i);
                    header.set(value.subarray(i, i + n), headerOffset);
                    headerOffset += n;
                    i += n;
                    if (headerOffset !== 4) continue;
                    const size = new DataView(header.buffer).getUint32(0);
                    if (!size || size > 2_000_000) throw new Error("Invalid preview frame.");
                    body = new Uint8Array(size);
                    bodyOffset = 0;
                }
                const n = Math.min(body.length - bodyOffset, value.length - i);
                body.set(value.subarray(i, i + n), bodyOffset);
                bodyOffset += n;
                i += n;
                if (bodyOffset === body.length) {
                    pending = body;
                    body = null;
                    headerOffset = 0;
                    void drawLatest();
                }
            }
        }
    } catch (_) {
        // The viewer retries while the workspace is visible.
    } finally {
        request.abort();
        if (reader) reader.releaseLock();
        if (!usingLegacy && previewRequest === request) {
            previewRequest = null;
            screen.hidden = true;
            message.hidden = false;
            status.textContent = "OFFLINE";
            message.textContent = "Waiting for the agent’s computer.";
        }
    }
}

function selectWorkspaceAgent(agentId) {
    stopComputerViewer();
    selectedWorkspaceAgent = agentId || null;
    const chooser = document.getElementById("workspace-agent");
    chooser.value = agentId || "";
    document.getElementById("computer-live-screen").hidden = true;
    const message = document.getElementById("computer-screen-message");
    message.hidden = false;
    message.textContent = agentId ? "Connecting to agent computer..." : "Select an agent.";
    document.getElementById("computer-live-status").textContent = agentId ? "CONNECTING" : "OFFLINE";
    document.getElementById("workspace-chat-status").textContent = "";
    document.getElementById("workspace-runtime-status").textContent =
        agentId ? "Checking the agent." : "Select an agent to begin.";
    document.getElementById("workspace-runtime-state").textContent = agentId ? "CONNECTING" : "IDLE";
    document.getElementById("workspace-runtime-state").dataset.state = "idle";
    const ubuntuSwitch = document.getElementById("workspace-ubuntu");
    ubuntuSwitch.disabled = !agentId;
    document.getElementById("workspace-platform-notice").textContent = "";
    document.querySelectorAll("[data-workspace-command]").forEach(b => { b.disabled = !agentId; });
    document.getElementById("workspace-search-results").hidden = true;
    document.getElementById("workspace-search-list").replaceChildren();
    if (agentId) {
        loadWorkspaceConversation(agentId);
        loadWorkspaceSearchResults(agentId);
    }
    else document.getElementById("workspace-chat-messages").textContent = "Select an agent to start chatting.";
    startComputerViewer();
}

let pendingWorkspaceCommand = null;
async function refreshWorkspaceActivity() {
    const agentId = selectedWorkspaceAgent;
    if (document.hidden || !agentId || pendingWorkspaceCommand ||
        !computerRefreshTimer || workspacePollRequest || Date.now() < workspaceRetryAfter) return;
    const request = new AbortController();
    workspacePollRequest = request;
    const deadline = setTimeout(() => request.abort(), 5000);
    const current = () => workspacePollRequest === request &&
        agentId === selectedWorkspaceAgent && computerRefreshTimer && !pendingWorkspaceCommand;
    let reachable = false;
    let missing = false;
    try {
        const response = await fetch(`/agents/${encodeURIComponent(agentId)}/runtime`, {
            signal: request.signal, cache: "no-store"
        });
        reachable = response.ok || response.status === 404;
        missing = response.status === 404;
        if (!response.ok) throw new Error("Could not check agent runtime.");
        const result = await response.json();
        if (!current()) return;
        workspacePollFailures = 0;
        workspaceRetryAfter = 0;
        const state = document.getElementById("workspace-runtime-state");
        state.textContent = result.running ? "RUNNING" : (result.status || "idle").toUpperCase();
        state.dataset.state = result.status || "idle";
        document.getElementById("workspace-runtime-status").textContent =
            result.last_activity && result.last_activity !== "Not started"
                ? result.last_activity : "Agent is not running.";
        refreshComputerScreen();
    } catch (_) {
        if (!current()) return;
        // One request at a time. Slow down while offline instead of trying both
        // status and video every tick; recover without reloading this page.
        workspacePollFailures = Math.min(workspacePollFailures + 1, 4);
        workspaceRetryAfter = Date.now() + Math.min(30000, 2000 * 2 ** workspacePollFailures);
        resetComputerPreview();
        const state = document.getElementById("workspace-runtime-state");
        const status = document.getElementById("workspace-runtime-status");
        const previewStatus = document.getElementById("computer-live-status");
        const previewMessage = document.getElementById("computer-screen-message");
        state.textContent = reachable ? "UNAVAILABLE" : "OFFLINE";
        state.dataset.state = "offline";
        status.textContent = missing ? "Agent not found. Select another agent." :
            reachable ? "The agent status is unavailable. Retrying." : WORKSPACE_OFFLINE;
        previewStatus.textContent = "OFFLINE";
        previewMessage.hidden = false;
        previewMessage.textContent = status.textContent;
    } finally {
        clearTimeout(deadline);
        if (workspacePollRequest === request) workspacePollRequest = null;
    }
}

async function runWorkspaceCommand(agentId, command) {
    if (!agentId) return;
    const operation = {};
    pendingWorkspaceCommand = operation;
    const note = document.getElementById("workspace-runtime-status");
    const buttons = Array.from(document.querySelectorAll("[data-workspace-command]"));
    buttons.forEach(b => { b.disabled = true; });
    note.textContent = "Working...";
    try {
        const response = await fetch(`/agents/${encodeURIComponent(agentId)}/${command}`, { method: "POST" });
        const result = await response.json();
        if (!response.ok || result.status === "error") {
            throw new Error(result.detail || result.last_activity || "Could not complete the request.");
        }
        if (agentId === selectedWorkspaceAgent) {
            note.textContent = result.last_activity ||
                (command.endsWith("/stop") ? "Agent stopped." : "Browser is open.");
        }
    } catch (error) {
        if (agentId === selectedWorkspaceAgent) {
            note.textContent = error instanceof TypeError ? WORKSPACE_OFFLINE : error.message;
        }
    } finally {
        if (pendingWorkspaceCommand === operation) pendingWorkspaceCommand = null;
        if (agentId === selectedWorkspaceAgent) {
            buttons.forEach(b => { b.disabled = false; });
            workspaceRetryAfter = 0;
            refreshWorkspaceActivity();
        }
    }
}

function openAgentWorkspace(agent, startBrowser = true) {
    const chooser = document.getElementById("workspace-agent");
    if (!Array.from(chooser.options).some(option => option.value === agent.id)) {
        chooser.add(new Option(`${agent.name} (${agent.model})`, agent.id));
    }
    showPage("workspace");
    selectWorkspaceAgent(agent.id);
    if (startBrowser) return runWorkspaceCommand(agent.id, "computer/start");
}

const UBUNTU_LAUNCH_KEY = "nova-ubuntu-open-agent";
let openingAgentComputer = false;

function ubuntuUrl(agentId) {
    const url = new URL("/ubuntu-lab.html", location.origin);
    url.searchParams.set("agent", agentId);
    return url;
}

async function launchAgentComputer(agent, button) {
    if (!agent?.id || openingAgentComputer) return;
    const fromWorkspace = button.id === "workspace-ubuntu";
    const showHint = text => {
        if (fromWorkspace) document.getElementById("workspace-platform-notice").textContent = text;
    };
    if (agent.provider && agent.provider !== "ollama") {
        if (fromWorkspace) showHint("Ubuntu needs a local Ollama agent. You can use NovaOS here.");
        else await openAgentWorkspace(agent);
        return;
    }
    openingAgentComputer = true;
    button.disabled = true;
    try {
        const response = await fetch("/api/ubuntu-lab", {cache:"no-store", signal:AbortSignal.timeout(5000)});
        if (!response.ok) throw new Error("Ubuntu readiness could not be checked.");
        const state = await response.json();
        if (!state.ready && !state.slots?.some(slot => slot.agent_id === agent.id)) {
            throw new Error("Ubuntu is not ready.");
        }
        try {
            sessionStorage.setItem(UBUNTU_LAUNCH_KEY, JSON.stringify({agent:agent.id, time:Date.now()}));
        } catch (_) {
            // A browser blocking session storage still permits manual startup in the Lab.
        }
        location.assign(ubuntuUrl(agent.id).href);
    } catch (_) {
        if (!fromWorkspace) {
            await openAgentWorkspace(agent, false);
        }
        document.getElementById("workspace-platform-notice").textContent =
            "Ubuntu is not ready or could not be reached. NovaOS is available below.";
        // The card's explicit Open Computer click authorizes the NovaOS fallback.
        if (!fromWorkspace && selectedWorkspaceAgent === agent.id) {
            await runWorkspaceCommand(agent.id, "computer/start");
        }
    } finally {
        openingAgentComputer = false;
        if (button.isConnected) button.disabled = fromWorkspace && !selectedWorkspaceAgent;
    }
}

document.getElementById("workspace-ubuntu").addEventListener("click", (event) => {
    const chooser = document.getElementById("workspace-agent");
    if (selectedWorkspaceAgent) {
        launchAgentComputer({id:selectedWorkspaceAgent,
            provider:chooser.selectedOptions[0]?.dataset.provider}, event.currentTarget);
    }
});

document.getElementById("workspace-agent").addEventListener("change", (event) => {
    selectWorkspaceAgent(event.target.value);
});

document.querySelectorAll("[data-workspace-command]").forEach(button => {
    button.addEventListener("click", () => runWorkspaceCommand(selectedWorkspaceAgent, button.dataset.workspaceCommand));
});

// Send a message to the selected agent
async function sendWorkspaceMessage() {
    const input = document.getElementById("workspace-message");
    const button = document.getElementById("workspace-send");
    const status = document.getElementById("workspace-chat-status");

    const message = input.value.trim();
    const agentId = selectedWorkspaceAgent;

    if (!agentId) {
        status.textContent = "Please select an agent first.";
        return;
    }

    if (!message || button.disabled) return;

    button.disabled = true;
    status.textContent = "Agent is thinking...";

    addWorkspaceMessage("user", message);
    input.value = "";

    try {
        const response = await fetch(
            `/agents/${encodeURIComponent(agentId)}/conversation`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ message: message })
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.detail || "Message failed.");
        }

        // Reload the saved conversation
        if (agentId === selectedWorkspaceAgent) {
            await loadWorkspaceConversation(agentId);
            if (agentId === selectedWorkspaceAgent) {
                status.textContent = "Agent replied.";
                loadWorkspaceSearchResults(agentId);
                workspaceRetryAfter = 0;
                refreshWorkspaceActivity();
            }
        }

    } catch (error) {
        if (agentId === selectedWorkspaceAgent) status.textContent = error.message;

    } finally {
        button.disabled = false;
    }
}


// Send button
document.getElementById("workspace-send").addEventListener(
    "click",
    sendWorkspaceMessage
);


// Enter to send, Shift + Enter for a new line
document.getElementById("workspace-message").addEventListener(
    "keydown",
    function (event) {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendWorkspaceMessage();
        }
    }
);

let openComputersTimer = null;
let openComputersRequest = null;
let openComputersSignature = null;

function stopOpenComputers() {
    clearInterval(openComputersTimer);
    openComputersTimer = null;
    openComputersRequest = null;
}

function startOpenComputers() {
    if (openComputersTimer) return;
    document.getElementById("open-computers-status").textContent = "Checking open computers…";
    refreshOpenComputers();
    openComputersTimer = setInterval(refreshOpenComputers, 2000);
}

async function refreshOpenComputers() {
    if (openComputersRequest) return;
    const request = {};
    openComputersRequest = request;
    const status = document.getElementById("open-computers-status");
    const list = document.getElementById("open-computers-list");
    try {
        const response = await fetch("/computers/open", {cache: "no-store"});
        if (!response.ok) throw new Error("Could not check open computers.");
        const computers = await response.json();
        if (request !== openComputersRequest) return;
        status.textContent = computers.length
            ? `${computers.length} open now`
            : "No computers are open. Open one from My Agents.";
        const signature = JSON.stringify(computers);
        if (signature === openComputersSignature) return;
        openComputersSignature = signature;
        const entries = computers.map(agent => {
            const card = document.createElement("article");
            card.className = "card open-computer-card";
            const details = document.createElement("div");
            const title = document.createElement("h3");
            title.textContent = agent.name;
            const meta = document.createElement("p");
            meta.textContent = `${agent.model} · ${agent.status === "idle" ? "Browser open, agent idle" : agent.status}`;
            details.append(title, meta);
            const button = document.createElement("button");
            button.type = "button";
            button.className = "open-computers-button";
            button.textContent = "View Workspace";
            button.addEventListener("click", () => openAgentWorkspace(agent, false));
            card.append(details, button);
            return card;
        });
        list.replaceChildren(...entries);
    } catch (error) {
        if (request !== openComputersRequest) return;
        openComputersSignature = null;
        list.replaceChildren();
        status.textContent = error.message;
    } finally {
        if (request === openComputersRequest) openComputersRequest = null;
    }
}

async function loadStudioAgents() {
    const selector = document.getElementById("studio-agent");
    const selected = selector.value;
    try {
        const response = await fetch("/agents");
        if (!response.ok) throw new Error("Could not load agents.");
        const agents = await response.json();
        const options = agents.filter(agent => agent.provider.toLowerCase() === "ollama")
            .map(agent => new Option(`${agent.name} · ${agent.model}`, agent.id));
        selector.replaceChildren(new Option("Choose an Ollama agent", ""), ...options);
        if (options.some(option => option.value === selected)) selector.value = selected;
        else if (options.length) selector.value = options[0].value;
    } catch (error) {
        document.getElementById("studio-status").textContent = error.message;
    }
}

async function studioRequest(draft) {
    const agent = document.getElementById("studio-agent").value;
    const language = document.getElementById("studio-language").value;
    const prompt = document.getElementById("studio-prompt").value.trim();
    const editor = document.getElementById("studio-editor");
    const status = document.getElementById("studio-status");
    const draftButton = document.getElementById("studio-draft");
    const checkButton = document.getElementById("studio-check");
    if (draft && (!agent || !prompt)) {
        status.textContent = "Choose an Ollama agent and describe what to draft.";
        return;
    }
    if (!draft && !editor.value.trim()) {
        status.textContent = "Paste or draft some code first.";
        return;
    }
    if (draft && editor.value.trim() && !confirm("Replace the current draft in this editor?")) return;
    draftButton.disabled = checkButton.disabled = editor.readOnly = true;
    status.textContent = draft ? "The local model is drafting code…" : "Checking syntax…";
    try {
        const endpoint = draft ? `/agents/${encodeURIComponent(agent)}/code/draft` : "/code/check";
        const response = await fetch(endpoint, {
            method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify(draft ? {language, prompt} : {language, code: editor.value})
        });
        if (response.status === 404) throw new Error("Restart Uvicorn to enable Code Studio.");
        const result = await response.json();
        if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Could not process the draft.");
        if (draft) editor.value = result.code;
        status.textContent = (draft ? result.check : result).detail;
    } catch (error) {
        status.textContent = error.message;
    } finally {
        draftButton.disabled = checkButton.disabled = editor.readOnly = false;
    }
}
document.getElementById("studio-draft").addEventListener("click", () => studioRequest(true));
document.getElementById("studio-check").addEventListener("click", () => studioRequest(false));

const sidebarCodePreference = document.getElementById("show-nova-code");
const sidebarCodeButton = document.querySelector('.sidebar [data-page="code-studio"]');
function syncSidebarCode(value) {
    sidebarCodePreference.checked = value;
    sidebarCodeButton.hidden = !value;
}
try { syncSidebarCode(localStorage.getItem("nova.village.sidebar.code") !== "off"); }
catch (_) { syncSidebarCode(true); }
sidebarCodePreference.addEventListener("change", () => {
    syncSidebarCode(sidebarCodePreference.checked);
    try { localStorage.setItem("nova.village.sidebar.code", sidebarCodePreference.checked ? "on" : "off"); }
    catch (_) { /* Setting still applies until the tab is closed. */ }
});
window.addEventListener("storage", (event) => {
    if (event.key === "nova.village.sidebar.code") syncSidebarCode(event.newValue !== "off");
});
const embeddedCode = new URLSearchParams(window.location.search).get("embed") === "nova-code";
if (embeddedCode) {
    document.body.classList.add("studio-embedded");
    showPage("code-studio");
} else if (window.location.hash === "#nova-code") {
    showPage("code-studio");
}
window.addEventListener("hashchange", () => {
    if (window.location.hash === "#nova-code") showPage("code-studio");
});

async function loadWorkspaceSearchResults(agentId) {
    try {
        const response = await fetch(`/agents/${encodeURIComponent(agentId)}/computer/search-results`);
        if (!response.ok) return;
        const results = await response.json();
        if (selectedWorkspaceAgent !== agentId || !Array.isArray(results)) return;
        const list = document.getElementById("workspace-search-list");
        const panel = document.getElementById("workspace-search-results");
        list.replaceChildren(...results.map(item => {
            const row = document.createElement("li");
            const label = document.createElement("strong");
            label.textContent = item.title;
            const excerpt = document.createElement("p");
            excerpt.textContent = item.excerpt;
            const open = document.createElement("button");
            open.type = "button";
            open.className = "village-secondary";
            open.textContent = "Open in preview";
            open.addEventListener("click", async () => {
                if (selectedWorkspaceAgent !== agentId) return;
                const status = document.getElementById("workspace-chat-status");
                open.disabled = true;
                status.textContent = "Opening the selected site…";
                try {
                    const res = await fetch(`/agents/${encodeURIComponent(agentId)}/computer/search-results/${encodeURIComponent(item.id)}/open`, {method:"POST"});
                    const info = await res.json();
                    if (selectedWorkspaceAgent === agentId) status.textContent = info.last_activity || info.detail || "Site unavailable.";
                } catch (_) {
                    if (selectedWorkspaceAgent === agentId) status.textContent = "Could not open the selected result.";
                } finally {
                    open.disabled = false;
                }
            });
            row.append(label, excerpt, open);
            try {
                const url = new URL(item.url);
                if (url.protocol === "https:" && !url.username && !url.password) {
                    const link = document.createElement("a");
                    link.href = url.href;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.textContent = "Open in my browser";
                    row.append(link);
                }
            } catch (_) {}
            return row;
        }));
        panel.hidden = !results.length;
    } catch (_) {
        // Regular chat still works if the search-results endpoint is unavailable.
    }
}


(() => {
    const link = new URLSearchParams(location.search);
    const agentId = link.get("agent");
    if (link.get("desktop") === "novaos" && agentId && agentId.length <= 180) {
        showPage("workspace");
        selectWorkspaceAgent(agentId);
        const query = new URLSearchParams(location.hash.slice(1)).get("webDraft");
        if (query !== null) {
            history.replaceState(history.state, "", location.pathname + location.search);
            if (query.trim() && query.length <= 180 && !/[\r\n]/.test(query)) {
                const input = document.getElementById("workspace-message");
                input.value = "Search for " + query.trim() + " in Nova Browser";
                document.getElementById("workspace-platform-notice").textContent =
                    "Web search draft from Ubuntu. If the NovaOS browser is off, click Open Browser first, then Send. Opening this tab alone does not search or start an agent.";
            }
        }
    }
})();
