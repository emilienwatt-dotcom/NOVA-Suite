
import asyncio
import json
import logging
import re
import sqlite3
from time import monotonic
from dataclasses import dataclass, field

from backend import agent_memory
from backend.agents import get_agent
from backend.discussions import ask_agent, ask_ollama, get_agent_conversation
from backend.computers.manager import computer_manager
from backend.computers.local_tools import point_at_nova_control, run_local_desktop_goal

logger = logging.getLogger(__name__)


async def _remember_verified(agent_id, result):
    try:
        await asyncio.to_thread(agent_memory.append, agent_id, "novaos-desktop", "event", result)
    except (OSError, sqlite3.Error, ValueError):
        logger.warning("Local agent memory could not record a verified NovaOS action.")


@dataclass
class AgentRuntime:
    agent_id: str
    status: str = "stopped"
    task: asyncio.Task | None = None
    stop_event: asyncio.Event = field(default_factory=asyncio.Event)
    pause_event: asyncio.Event = field(default_factory=asyncio.Event)
    last_activity: str = "Not started"
    home_url: str | None = None
    desktop_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    next_desktop_turn: float = 0.0


class RuntimeManager:

    def __init__(self):
        self.agents = {}
        self.background_model_lock = asyncio.Lock()
        self.active_chats = 0

    def get_runtime(self, agent_id):
        if agent_id not in self.agents:
            self.agents[agent_id] = AgentRuntime(agent_id)

        return self.agents[agent_id]


    async def start(self, agent_id, home_url=None):
        agent = get_agent(agent_id)

        if not agent:
            raise ValueError("Agent not found.")

        runtime = self.get_runtime(agent_id)

        if runtime.status == "starting" or (runtime.task and not runtime.task.done()):
            return self.get_status(agent_id)

        runtime.stop_event = asyncio.Event()
        runtime.pause_event = asyncio.Event()
        runtime.pause_event.set()

        runtime.home_url = home_url
        runtime.next_desktop_turn = 0.0
        runtime.status = "starting"
        runtime.last_activity = "Starting agent computer"

        try:
            await computer_manager.start(agent_id, home_url)

            runtime.status = "running"
            runtime.last_activity = "Agent computer started"

            runtime.task = asyncio.create_task(
                self._agent_loop(agent_id)
            )

        except Exception as error:
            runtime.status = "error"
            runtime.last_activity = f"Computer startup failed: {error}"
            logger.exception("Could not start agent computer: %s", agent_id)

        return self.get_status(agent_id)

    async def pause(self, agent_id):
        runtime = self.get_runtime(agent_id)

        if runtime.task and not runtime.task.done():
            runtime.pause_event.clear()
            runtime.status = "paused"
            runtime.last_activity = "Paused by user"

        return self.get_status(agent_id)

    async def resume(self, agent_id):
        runtime = self.get_runtime(agent_id)

        if runtime.task and not runtime.task.done():
            runtime.pause_event.set()
            runtime.status = "running"
            runtime.last_activity = "Resumed by user"

        return self.get_status(agent_id)

    async def stop(self, agent_id):
        runtime = self.get_runtime(agent_id)

        runtime.stop_event.set()
        runtime.pause_event.set()

        if runtime.task and not runtime.task.done():
            runtime.task.cancel()

            try:
                await runtime.task
            except asyncio.CancelledError:
                pass

        await computer_manager.stop(agent_id)

        runtime.status = "stopped"
        runtime.task = None
        runtime.last_activity = "Stopped by user"

        return self.get_status(agent_id)

    async def _ensure_nova_app(self, page, app_id):
        await page.evaluate("(id) => openApp(id)", app_id)
        window = page.locator(f"#{app_id}")
        await window.wait_for(state="visible", timeout=1800)
        return window

    async def _use_local_nova_app(self, page, kind, value):
        if kind == "calculate":
            await self._ensure_nova_app(page, "calculator")
            # Only a validated pair of numbers and one arithmetic operator
            # reaches NovaOS's calculator. Never pass user-written JavaScript.
            answer = await page.evaluate("""(expression) => {
                clearCalc();
                for (const character of expression) calc(character);
                calculate();
                return document.getElementById('calcDisplay').value;
            }""", value)
            if not re.fullmatch(r"-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:e[+\-]?[0-9]+)?", answer):
                return "Calculator didn’t return a finite number."
            return f"Calculator shows {answer}."
        if kind == "note":
            await self._ensure_nova_app(page, "notepad")
            notes = page.locator("#notepad #notes")
            current = await notes.input_value(timeout=1800)
            updated = current + ("\n" if current and not current.endswith("\n") else "") + value
            await notes.fill(updated, timeout=1800)
            if await notes.input_value(timeout=1800) != updated:
                return "I couldn’t verify that Notepad received the text."
            return "I added the text in Notepad without replacing your existing text or saving it."
        if kind == "line":
            await self._ensure_nova_app(page, "paint")
            canvas = page.locator("#paint #paintCanvas")
            await canvas.scroll_into_view_if_needed(timeout=1800)
            await page.locator("#paintColor").fill(value, timeout=1800)
            previous = await canvas.evaluate("(canvas) => canvas.toDataURL()")
            bounds = await canvas.bounding_box(timeout=1800)
            if not bounds:
                return "I couldn’t see the Paint canvas."
            left = bounds["x"] + bounds["width"] * .2
            right = bounds["x"] + bounds["width"] * .62
            y = bounds["y"] + bounds["height"] * .38
            await page.mouse.move(left, y)
            await page.mouse.down()
            try:
                await page.mouse.move(right, y, steps=6)
            finally:
                await page.mouse.up()
            if await canvas.evaluate("(canvas) => canvas.toDataURL()") == previous:
                return "I couldn’t verify that the Paint canvas changed."
            return "I drew the line on the Paint canvas and left the existing drawing in place."
        raise ValueError("Unknown NovaOS action.")

    async def try_desktop_request(self, agent, message, home_url):
        if agent["provider"].lower() != "ollama" or not message.strip() or len(message) > 2000:
            return None
        text = message.strip()
        pointer = re.fullmatch(
            r"(?:please\s+)?move\s+(?:the\s+)?(?:mouse|cursor|pointer)\s+(?:to|over)\s+(?:the\s+)?"
            r"(calculator|notepad|paint|app store|settings|files|(?:nova\s+)?browser)(?:\s+icon)?[.!?]*",
            text, re.IGNORECASE,
        )
        if pointer:
            key = re.sub(r"\s", "", pointer.group(1).lower())
            app = {"appstore":"store","novabrowser":"browser"}.get(key,key)
            runtime = self.get_runtime(agent["id"])
            computer = computer_manager.get_computer(agent["id"])
            async with runtime.desktop_lock:
                current = computer.page
                if current is None or current.is_closed() or current.url != home_url:
                    return "Open the agent’s NovaOS desktop first."
                computer.showing_search = False
                target = current.locator(f'#desktop .icon[ondblclick="openApp(\'{app}\')"]').first
                try:
                    moved = await point_at_nova_control(current,target)
                except Exception:
                    moved = False
                if not moved:
                    return "I couldn’t verify the cursor over that icon. It may be covered by a window."
                runtime.last_activity = f"Moved the cursor over {pointer.group(1)}."
                await _remember_verified(agent["id"], runtime.last_activity)
                return runtime.last_activity

        # Voice typing sometimes inserts separators: “click, close, Calculator”.
        clicked = re.fullmatch(
            r"(?:please\s+)?click[\s,]+(?:the[\s,]+)?(close|open)[\s,]+"
            r"(?:(?:button|icon)\s+(?:on|for)\s+)?(?:the\s+)?"
            r"(cal[\s-]*cu[\s-]*lator|calc|notepad|paint|app[\s-]*store|settings|files|(?:nova\s+)?browser)"
            r"(?:\s+(?:in|on)\s+nova[\s-]*os)?[.!?]*",
            text, re.IGNORECASE,
        )
        if clicked:
            text = f"{clicked.group(1)} {clicked.group(2)}"
        elif re.match(r"(?:please\s+)?click\b", text, re.IGNORECASE):
            text = "use the desktop to " + text
        desktop_goal = re.fullmatch(
            r"(?:please\s+)?use\s+(?:the\s+)?(?:nova[\s-]*os\s+)?desktop\s+to\s+(.{1,600})",
            text, re.IGNORECASE | re.DOTALL,
        )
        if desktop_goal:
            runtime = self.get_runtime(agent["id"])
            computer = computer_manager.get_computer(agent["id"])
            async with runtime.desktop_lock:
                page = computer.page
                if page is None or page.is_closed() or page.url != home_url:
                    return "Open the agent’s NovaOS desktop first."
                computer.showing_search = False
                def still_open():
                    return computer.page is page and not page.is_closed() and page.url == home_url
                result = await run_local_desktop_goal(page, agent, desktop_goal.group(1), ask_ollama, still_open)
                runtime.last_activity = result
                if result.startswith("Verified desktop actions: "):
                    await _remember_verified(agent["id"], result)
                return result
        query = re.fullmatch(
            r"(?:please\s+)?(?:(?:can|could|would) you\s+)?"
            r"(?:search(?:\s+(?:the\s+web|(?:the\s+)?(?:nova\s+)?browser))?\s+for|look\s+up)\s+(.{1,200})",
            text, re.IGNORECASE,
        )
        on_desktop = re.fullmatch(r"(?:please\s+)?(?:go back to|show|return to)\s+(?:the\s+)?nova[\s-]*os(?:\s+desktop)?[.!?]*", text, re.IGNORECASE)
        if query or on_desktop:
            agent_id = agent["id"]
            runtime = self.get_runtime(agent_id)
            computer = computer_manager.get_computer(agent_id)
            async with runtime.desktop_lock:
                page = computer.page
                if page is None or page.is_closed() or page.url != home_url:
                    return "Open this agent’s NovaOS desktop first."
                if on_desktop:
                    computer.showing_search = False
                    runtime.last_activity = "Showing the NovaOS desktop."
                    await _remember_verified(agent_id, runtime.last_activity)
                    return runtime.last_activity
                query_text = re.sub(r"\s+in\s+(?:the\s+)?(?:nova\s+)?browser[.!?]*$", "", query.group(1), flags=re.IGNORECASE).strip()
                if not query_text:
                    return "What would you like to search for?"
                await self._ensure_nova_app(page, "browser")
                try:
                    result = await computer.search_public_web(query_text)
                except Exception:
                    result = "I couldn’t load the search page. Use Back to NovaOS to return."
                runtime.last_activity = result
                return result
        calculation = re.fullmatch(
            r"(?:please\s+)?(?:calculate|compute)\s+"
            r"(-?[0-9]{1,9}(?:\.[0-9]{1,8})?)\s*([+*/x×÷-])\s*"
            r"(-?[0-9]{1,9}(?:\.[0-9]{1,8})?)"
            r"(?:\s+(?:in|on)\s+(?:the\s+)?(?:nova[\s-]*os\s+)?calculator)?[.!?]*",
            text, re.IGNORECASE,
        )
        note = re.fullmatch(r"(?:please\s+)?(?:write|type|append)\s+(?:in|to)\s+(?:the\s+)?notepad\s*:\s*(.+)", text, re.IGNORECASE | re.DOTALL)
        line = re.fullmatch(
            r"(?:please\s+)?draw\s+(?:a\s+)?(?:(red|blue|green|black|purple|orange)\s+)?line\s+in\s+paint[.!?]*",
            text, re.IGNORECASE,
        )
        app_task = None
        if calculation:
            left, operator, right = calculation.groups()
            operator = {"x":"*", "×":"*", "÷":"/"}.get(operator.lower(), operator)
            if operator == "/" and float(right) == 0:
                return "I didn’t enter that into Calculator because division by zero is undefined."
            app_task = ("calculate", f"({left}){operator}({right})")
        elif note and note.group(1).strip():
            app_task = ("note", note.group(1))
        elif line:
            colors = {"red":"#d82238", "blue":"#2465df", "green":"#23935a", "black":"#111111", "purple":"#7d42cb", "orange":"#ed7624"}
            app_task = ("line", colors[(line.group(1) or "blue").lower()])
        # Parse all parts before changing anything. Never silently run half
        # of a request that includes an unsupported second step.
        apps = {"calculator": "Calculator", "notepad": "Notepad", "paint": "Paint", "browser": "Nova Browser", "store": "App Store", "settings": "Settings", "files": "Files"}
        clause = re.compile(
            r"\s*(?:(?:can|could|would) you\s+)?(?:please\s+)?"
            r"(open|launch|start|show|close|shut|dismiss|exit|hide)\s+"
            r"(?:(?:up|down|out of)\s+)?(?:the\s+)?"
            r"(cal[\s-]*cu[\s-]*lator|calc|notepad|paint|(?:nova\s+)?browser|app[\s-]*store|settings|files)(?:\s+app)?"
            r"(?:\s+(?:(?:in|on)\s+(?:the\s+)?nova[\s-]*os|for me|now|please))*[.!?]*\s*",
            re.IGNORECASE,
        )
        pieces = re.split(r"\s*,\s*(?:(?:and(?:\s+then)?|then)\s+)?|\s+(?:and(?:\s+then)?|then)\s+", text, flags=re.IGNORECASE)
        matches = [clause.fullmatch(piece) for piece in pieces]
        if not app_task and (not all(matches) or len(matches) > 4):
            if matches[0] or re.match(r"\s*(?:please\s+)?(?:open|close|launch|shut)\s+", message, re.IGNORECASE):
                return "I can open or close Calculator, Notepad, Paint, Nova Browser, App Store, Settings, and Files. I didn’t change the desktop for that request."
            return None

        agent_id = agent["id"]
        runtime = self.get_runtime(agent_id)
        computer = computer_manager.get_computer(agent_id)
        async with runtime.desktop_lock:
            page = computer.page
            if page is None or page.is_closed() or page.url != home_url:
                return "Open this agent’s NovaOS desktop first. I didn’t change any windows."
            runtime.next_desktop_turn = max(runtime.next_desktop_turn, monotonic() + 45)
            computer.showing_search = False
            if app_task:
                try:
                    result = await self._use_local_nova_app(page, *app_task)
                except Exception:
                    result = "I couldn’t verify the change in NovaOS."
                runtime.last_activity = result
                if result.startswith(("Calculator shows ", "I added the text in Notepad", "I drew the line ")):
                    await _remember_verified(agent_id, result)
                return result
            results = []
            for match in matches:
                wording, target = (item.lower() for item in match.groups())
                target = re.sub(r"[\s-]", "", target)
                app_id = {"calc": "calculator", "novabrowser": "browser", "appstore": "store"}.get(target, target)
                label = apps[app_id]
                should_open = wording in {"open", "launch", "start", "show"}
                window = page.locator(f"#{app_id}")
                try:
                    if page is not computer.page or page.is_closed() or page.url != home_url:
                        raise RuntimeError("NovaOS desktop changed")
                    was_open = await window.is_visible()
                    if was_open != should_open:
                        hit = False
                        if clicked:
                            if should_open:
                                target = page.locator(f'#desktop .icon[ondblclick="openApp(\'{app_id}\')"]').first
                            else:
                                target = window.locator("button.winbtn.close").first
                            if await target.count():
                                hit = await point_at_nova_control(page,target)
                                if hit:
                                    if should_open:
                                        await target.dblclick(timeout=900)
                                    else:
                                        await target.click(timeout=900)
                        if not hit:
                            await page.evaluate(
                                "([id, open]) => open ? openApp(id) : closeApp(id)",
                                [app_id, should_open],
                            )
                        await window.wait_for(state="visible" if should_open else "hidden", timeout=2500)
                except Exception:
                    results.append(f"I couldn’t verify that {label} {'opened' if should_open else 'closed'}.")
                    if len(results) < len(matches):
                        results.append("I stopped before the remaining steps.")
                    break
                state = "open" if should_open else "closed"
                results.append(f"{label} is {'already ' if was_open == should_open else 'now '}{state}.")
                if was_open != should_open:
                    await _remember_verified(agent_id, f"{label} is now {state}.")
            runtime.last_activity = " ".join(results)
            return runtime.last_activity

    async def _nova_desktop_turn(self, agent, runtime, page):
        # Keep background activity local to these three browser apps. The
        # model never supplies selectors, external destinations or scripts.
        if agent["provider"].lower() != "ollama":
            runtime.next_desktop_turn = monotonic() + 30
            runtime.last_activity = "Local desktop activity needs an Ollama model."
            return
        if self.background_model_lock.locked():
            return
        async with self.background_model_lock:
            if self.active_chats or monotonic() < runtime.next_desktop_turn:
                return
            runtime.next_desktop_turn = monotonic() + 20
            scheduled_turn = runtime.next_desktop_turn
            actions = {}
            for app_id, label in (("calculator", "Calculator"), ("notepad", "Notepad"), ("paint", "Paint"), ("store", "App Store"), ("settings", "Settings"), ("files", "Files")):
                opened = await page.locator(f"#{app_id}").is_visible()
                verb = "close" if opened else "open"
                actions[f"{verb}-{app_id}"] = (app_id, label, not opened)
            runtime.last_activity = "Ollama is choosing a local desktop action."
            try:
                reply = await asyncio.to_thread(
                    ask_ollama, agent, [
                        {"role": "system", "content": (
                            'Explore this local desktop. Pick one listed action and return '
                            'only JSON with an action key and its exact ID. You can return wait '
                            'when none of the available local actions would be useful.'
                        )},
                        {"role": "user", "content": json.dumps({
                            "available_actions": list(actions),
                        })},
                    ], True, options={"num_predict": 32, "temperature": 0.2}, keep_alive="5m",
                )
                result = json.loads(reply)
                action = result.get("action") if isinstance(result, dict) else None
            except (RuntimeError, ValueError, TypeError):
                runtime.last_activity = "Ollama did not return a usable desktop action. Will retry."
                return
            async with runtime.desktop_lock:
                # A chat can arrive while Ollama is deciding; discard stale choices.
                if self.active_chats or runtime.next_desktop_turn != scheduled_turn:
                    return
                if runtime.stop_event.is_set() or not runtime.pause_event.is_set() or page.is_closed() or page.url != runtime.home_url:
                    return
                if action == "wait":
                    runtime.next_desktop_turn = monotonic() + 30
                    runtime.last_activity = "Agent chose to wait."
                    return
                if not isinstance(action, str) or action not in actions:
                    runtime.last_activity = "No local action selected. Waiting for the next turn."
                    return
                app_id, label, should_open = actions[action]
                window = page.locator(f"#{app_id}")
                try:
                    changed = await window.is_visible() != should_open
                    if changed:
                        if should_open:
                            await page.locator(f"#desktop-{app_id}").dblclick(timeout=5000)
                        else:
                            await window.locator("button.winbtn.close").click(timeout=5000)
                        await window.wait_for(state="visible" if should_open else "hidden", timeout=5000)
                except Exception:
                    runtime.last_activity = f"Could not verify the change to {label}."
                    return
                runtime.last_activity = f"Agent {'opened' if should_open else 'closed'} {label} on NovaOS."

                if changed:
                    await _remember_verified(agent["id"], runtime.last_activity)

    def _parse_action(self, response):
        if isinstance(response, dict):
            return response

        text = str(response).strip()

        try:
            return json.loads(text)
        except json.JSONDecodeError:
            pass

        match = re.search(r"\{.*\}", text, re.DOTALL)

        if match:
            try:
                return json.loads(match.group(0))
            except json.JSONDecodeError:
                pass

        return None

    async def _safe_click(self, agent_id, selector):
        computer = computer_manager.get_computer(agent_id)

        if not computer.page:
            raise RuntimeError("Agent browser is not running.")

        locator = computer.page.locator(selector).first

        details = await locator.evaluate("""
            (element) => ({
                tag: element.tagName,
                type: element.getAttribute("type") || "",
                text: element.innerText || element.value || "",
                label: element.getAttribute("aria-label") || "",
                href: element.getAttribute("href") || ""
            })
        """)

        description = " ".join([
            details["type"],
            details["text"],
            details["label"],
            details["href"]
        ]).lower()

        blocked_words = [
            "purchase", "buy now", "checkout", "payment",
            "pay now", "delete", "remove account",
            "send", "submit", "post message",
            "confirm order", "place order"
        ]

        if details["type"].lower() == "submit":
            raise ValueError("Blocked: form submission needs user approval.")

        if any(word in description for word in blocked_words):
            raise ValueError("Blocked: this action may have an external effect.")

        return await computer_manager.click(agent_id, selector)


    async def _get_page_elements(self, agent_id):
        computer = computer_manager.get_computer(agent_id)

        if not computer.page:
            raise RuntimeError("Agent browser is not running.")

        elements = await computer.page.locator(
            "a, button, input, textarea, select"
        ).evaluate_all("""
            elements => elements.slice(0, 60).map((element, index) => ({
                index: index,
                selector: element.id
                    ? "#" + CSS.escape(element.id)
                    : element.getAttribute("name")
                    ? element.tagName.toLowerCase() + '[name="' +
                      CSS.escape(element.getAttribute("name")) + '"]'
                    : null,
                tag: element.tagName.toLowerCase(),
                text: (
                    element.innerText ||
                    element.value ||
                    element.getAttribute("aria-label") ||
                    element.getAttribute("placeholder") ||
                    ""
                ).trim().slice(0, 120),
                type: element.getAttribute("type") || "",
                href: element.getAttribute("href") || "",
                placeholder: element.getAttribute("placeholder") || ""
            }))
        """)

        return elements


    async def _perform_action(self, agent_id, action):
        action_name = str(action.get("action", "")).lower()

        if action_name == "navigate":
            url = str(action.get("url", "")).strip()

            if not url.startswith(("http://", "https://")):
                raise ValueError("Only HTTP and HTTPS websites are allowed.")

            result = await computer_manager.navigate(agent_id, url)
            return f"Opened {result.get('url')}"

        if action_name == "click":
            selector = str(action.get("selector", "")).strip()

            if not selector:
                raise ValueError("The AI did not provide a selector.")

            await self._safe_click(agent_id, selector)
            return f"Clicked {selector}"

        if action_name == "type":
            selector = str(action.get("selector", "")).strip()
            text = str(action.get("text", ""))

            if not selector:
                raise ValueError("The AI did not provide a selector.")

            computer = computer_manager.get_computer(agent_id)

            if not computer.page:
                raise RuntimeError("Agent browser is not running.")

            locator = computer.page.locator(selector).first

            details = await locator.evaluate("""
                element => ({
                    tag: element.tagName.toLowerCase(),
                    type: (element.getAttribute("type") || "").toLowerCase(),
                    name: (element.getAttribute("name") || "").toLowerCase(),
                    placeholder: (element.getAttribute("placeholder") || "").toLowerCase(),
                    label: (element.getAttribute("aria-label") || "").toLowerCase()
                })
            """)

            if details["tag"] not in ("input", "textarea"):
                raise ValueError("Typing is only allowed in text input fields.")

            if details["type"] in ("password", "hidden", "submit", "button"):
                raise ValueError("This input type is not allowed.")

            description = " ".join([
                details["name"],
                details["placeholder"],
                details["label"]
            ])

            blocked = [
                "donat", "payment", "credit", "card",
                "password", "email", "phone", "address"
            ]

            if any(word in description for word in blocked):
                raise ValueError("This field requires user approval.")

            await computer_manager.type_text(agent_id, selector, text)

            return f"Entered text into {selector}"

        if action_name in ("wait", "finish", "done"):
            return "Agent is waiting for its next activity."

        raise ValueError(f"Unsupported browser action: {action_name}")

    async def _agent_loop(self, agent_id):
        runtime = self.get_runtime(agent_id)

        try:
            # Start this agent's own persistent browser.
            await computer_manager.start(agent_id, runtime.home_url)

            runtime.last_activity = "Browser computer started"

            while not runtime.stop_event.is_set():

                await runtime.pause_event.wait()

                if runtime.stop_event.is_set():
                    break

                agent = get_agent(agent_id)

                if not agent:
                    runtime.last_activity = "Agent no longer exists"
                    break

                current = computer_manager.get_computer(agent_id).page
                if runtime.home_url and current is not None and not current.is_closed() and current.url == runtime.home_url:
                    if monotonic() >= runtime.next_desktop_turn and not self.active_chats and not computer_manager.get_computer(agent_id).showing_search:
                        await self._nova_desktop_turn(agent, runtime, current)
                    await asyncio.sleep(1)
                    continue

                runtime.last_activity = "Reading current webpage"

                try:
                    page = await computer_manager.read_page(agent_id)

                except Exception as error:
                    logger.exception(
                        "Agent %s could not read its browser page",
                        agent_id
                    )

                    runtime.last_activity = f"Browser read failed: {error}"

                    await asyncio.sleep(5)
                    continue

                history = get_agent_conversation(agent_id)

                if page.get("url") == "about:blank":
                    prompt = f"""
You are {agent['name']}, an autonomous AI agent in NOVA OS.

Your browser is currently blank.

Your role is: {agent.get('role', 'independent explorer')}.
Your personality is: {agent.get('personality', 'curious and helpful')}.

Choose an interesting, safe, publicly accessible website
that fits your role and interests.

You must choose the website yourself.

Return exactly one JSON object:
{{"action":"navigate","url":"https://YOUR_CHOSEN_WEBSITE"}}

Do not choose example.com.
Do not choose login, payment or restricted websites.
Return JSON only.
"""
                else:
                    prompt = f"""
You are an autonomous AI agent inside NOVA OS.

You have your own browser computer. Choose ONE useful
next action based on the actual webpage.

CURRENT WEBPAGE:
URL: {page.get('url', '')}
TITLE: {page.get('title', '')}
PAGE CONTENT:
{page.get('content', '')[:8000]}

Choose ONE useful next action.

Available actions:

1. Navigate:
{{"action":"navigate","url":"https://website.com"}}

2. Click:
{{"action":"click","selector":"CSS_SELECTOR"}}

3. Type:
{{"action":"type","selector":"CSS_SELECTOR","text":"TEXT"}}

4. Wait:
{{"action":"wait"}}

5. Finish:
{{"action":"finish"}}

Rules:
- Return exactly one JSON object and nothing else.
- Base decisions on the actual webpage.
- Do not purchase anything or submit forms.
- Do not send messages, publish posts or delete data.
- Do not enter passwords or sensitive personal information.
- If a page asks for login or payment, choose wait.
- Never invent page elements.
- Choose useful, constructive browsing activities.
"""

                runtime.last_activity = "AI is deciding its next browser action"

                elements = await self._get_page_elements(agent_id)
                elements_text = json.dumps(elements, separators=(",", ":"))


                browser_messages = [
                    {
                        "role": "system",
                        "content": (
                            f"You are {agent['name']}, operating your own browser "
                            "computer in NOVA OS. You must choose one useful browser "
                            "action based on the webpage provided. "
                            "Return ONLY one valid JSON object. "
                            "Never include markdown or explanations. "
                            "Allowed actions: navigate, click, type, wait, finish. "
                            'Example: {"action":"wait"}'
                        )
                    },
{
    "role": "user",
    "content": (
        prompt
        + "\n\nACTUAL ELEMENTS FOUND ON THE PAGE:\n"
        + elements_text
        + "\n\nIMPORTANT: Only click or type using elements "
          "listed above. Use their actual CSS selectors."
    )
}
                ]

                response = await asyncio.to_thread(
                    ask_ollama,
                    agent,
                    browser_messages,
                    True
                )


                if runtime.stop_event.is_set():
                    break

                action = self._parse_action(response)
                action_name = action.get("action") if isinstance(action, dict) else None
                if not isinstance(action, dict):
                    action_issue = "reply is not a JSON object"
                elif not isinstance(action_name, str) or not action_name.strip():
                    action_issue = "action is missing, blank, or not text"
                elif action_name.lower() not in {"navigate", "click", "type", "wait", "finish"}:
                    action_issue = "action is not supported"
                else:
                    action_issue = None

                if action_issue:
                    runtime.last_activity = f"Invalid Ollama reply: {action_issue}. Retrying."
                    logger.warning("Agent %s invalid Ollama reply: %s", agent_id, action_issue)
                    await asyncio.sleep(5)
                    continue

                await runtime.pause_event.wait()

                if runtime.stop_event.is_set():
                    break

                runtime.last_activity = (
                    f"Executing: {action.get('action', 'unknown')}"
                )

                try:
                    result = await self._perform_action(agent_id, action)
                    runtime.last_activity = result

                except Exception as error:
                    runtime.last_activity = f"Action failed: {error}"
                    logger.warning(
                        "Agent %s browser action failed: %s",
                        agent_id,
                        error
                    )

                # Give the webpage time to update before the next observation.
                await asyncio.sleep(3)

        except asyncio.CancelledError:
            raise

        except Exception:
            logger.exception("Agent runtime failed: %s", agent_id)
            runtime.status = "error"
            runtime.last_activity = "Runtime error. Check the server terminal."

        finally:
            try:
                await computer_manager.stop(agent_id)
            except Exception:
                logger.exception(
                    "Could not close browser for agent %s",
                    agent_id
                )

            if runtime.status != "error":
                runtime.status = "stopped"

    def get_status(self, agent_id):
        runtime = self.get_runtime(agent_id)

        return {
            "agent_id": agent_id,
            "status": runtime.status,
            "last_activity": runtime.last_activity,
            "running": (
                runtime.task is not None
                and not runtime.task.done()
            )
        }


runtime_manager = RuntimeManager()
