"""Observed, bounded NovaOS controls. No website or host desktop actions."""

import asyncio
import json
import re

# The library discovers buttons in these scopes from the current page.
# It never relies on HTML, CSS selectors, scripts, or URLs produced by the model.
OBSERVE = r"""
() => {
    const names = {
        calculator: "Calculator", notepad: "Notepad", paint: "Paint",
        store: "App Store", settings: "Settings", files: "Files", browser: "Nova Browser",
    };
    const controls = [];
    const visible = el => el && el.getClientRects().length > 0
        && getComputedStyle(el).visibility === "visible" && !el.disabled;
    function add(el, id, label, kind, verify = null) {
        if (!visible(el)) return;
        el.dataset.novaTool = id;
        controls.push({id, label, kind, verify});
    }
    for (const node of document.querySelectorAll("#desktop .icon")) {
        const match = /^openApp\('([a-z]+)'\)$/.exec(node.getAttribute("ondblclick") || "");
        if (match && Object.hasOwn(names, match[1]))
            add(node, "open-" + match[1], "Open " + names[match[1]], "double", ["visible",match[1]]);
    }
    for (const [id,label] of Object.entries(names)) {
        const win = document.getElementById(id);
        if (!visible(win)) continue;
        for (const button of win.querySelectorAll(":scope > .titlebar button")) {
            const handler = /^(minimize|maximize|closeApp)\('([a-z]+)'\)$/.exec(button.getAttribute("onclick") || "");
            if (!handler || handler[2] !== id) continue;
            const verb = {minimize:"Minimize", maximize:"Maximize", closeApp:"Close"}[handler[1]];
            add(button, verb.toLowerCase()+"-"+id, verb+" "+label, "click", [verb === "Maximize" ? "bounds" : "hidden",id]);
        }
    }
    if (visible(document.getElementById("calculator"))) {
        for (const button of document.querySelectorAll("#calculator .calc-grid button")) {
            const fn = button.getAttribute("onclick") || "";
            const key = /^calc\('([0-9+*/.\-])'\)$/.exec(fn);
            const names = {"+":"plus","-":"minus","*":"times","/":"divide",".":"decimal"};
            if (key) {
                const name = names[key[1]] || key[1];
                add(button,"calc-"+name,"Calculator "+name,"click",["display","calculator"]);
            } else if (fn === "calculate()") add(button,"calc-equals","Calculator equals","click",["display","calculator"]);
        }
    }
    if (visible(document.getElementById("notepad")))
        add(document.getElementById("notes"), "notepad-text", "Notepad text box (append only)", "type", ["note","notepad"]);
    return {controls, calculator: visible(document.getElementById("calculator"))
        ? document.getElementById("calcDisplay").value.slice(0,60) : null};
}
"""


async def point_at_nova_control(page, target):
    box = await target.bounding_box(timeout=900)
    if box is None:
        return False
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    if not await page.evaluate("([x,y]) => x>=0 && y>=0 && x<innerWidth && y<innerHeight", [x,y]):
        return False
    await page.mouse.move(x,y,steps=4)
    await page.evaluate("""([x,y]) => {
        let cursor = document.getElementById("nova-agent-pointer");
        if (!cursor) {
            cursor = document.createElement("span");
            cursor.id = "nova-agent-pointer";
            cursor.setAttribute("aria-hidden","true");
            Object.assign(cursor.style,{
                position:"fixed",width:"16px",height:"16px",left:"0",top:"0",
                pointerEvents:"none",zIndex:"2147483646",borderRadius:"50%",
                border:"2px solid white",boxShadow:"0 0 0 2px #08a8cf,0 0 9px #08a8cf",
                background:"#00c3ed52",transition:"transform 100ms ease-out"
            });
            document.body.append(cursor);
        }
        cursor.style.transform = `translate(${x - 8}px, ${y - 8}px)`;
    }""",[x,y])
    return await target.evaluate("""el => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return at === el || el.contains(at);
    }""")


async def run_local_desktop_goal(page, agent, goal, ask_model, still_open):
    actions = []
    completed_controls = set()
    quoted = re.search(r"""["“]([^"”]{1,350})["”]""", goal)
    permitted_text = quoted.group(1) if quoted and re.search(r"\b(?:type|write|append|enter)\b", goal, re.I) else None
    goal_outline = goal[:quoted.start()] + " " + goal[quoted.end():] if quoted else goal
    app_names = {"calculator":r"calculator|calc", "notepad":r"notepad", "paint":r"paint",
                 "store":r"app store", "settings":r"settings", "files":r"files",
                 "browser":r"(?:nova )?browser"}
    matching_apps = {key for key, name in app_names.items()
                     if re.search(r"\b(?:" + name + r")\b", goal_outline, re.I)}
    if not matching_apps:
        return "Name the NovaOS app you want me to use."
    single = re.fullmatch(
        r"\s*(open|close|minimize|maximize)\s+(?:the\s+)?(?:"+
        "|".join(app_names.values())+r")(?:\s+window)?[.!?]*\s*",
        goal_outline, re.I,
    )
    expected_end = (single.group(1).lower() + "-" + next(iter(matching_apps))
                    if single and len(matching_apps) == 1 else None)
    loop = asyncio.get_running_loop()
    deadline = loop.time() + 22
    for _ in range(7):
        if not still_open() or loop.time() >= deadline:
            break
        try:
            observed = await page.evaluate(OBSERVE)
        except Exception:
            break
        available = {control["id"]: control for control in observed["controls"]
                     if control["verify"][1] in matching_apps
                     and (control["kind"] != "type" or permitted_text)
                     and (control["id"].startswith("calc-") or control["id"] not in completed_controls)}
        if expected_end:
            available = {key: control for key, control in available.items() if key == expected_end}
        if not available:
            break
        schema = {
            "type":"object", "properties":{
                "action":{"type":"string","enum":["click","type","done"]},
                "control":{"type":"string","enum":["",*available]},
            }, "required":["action","control"],"additionalProperties":False,
        }
        messages = [
            {"role":"system","content":(
                "Pick one local desktop action that directly advances the goal. "
                "Use click for a listed button, type for the listed Notepad text box "
                "(the user's quoted text is inserted for you), or done once the goal is met "
                "or when no listed tool can do it. Use only the exact control ID. "
                "Never repeat something already achieved. You may need to open an app before its controls appear."
            )},
            {"role":"user","content":json.dumps({
                "goal":goal,"observed_controls":[{"id":v["id"],"label":v["label"]} for v in available.values()],
                "calculator_display":observed["calculator"],"verified_actions":actions,
            })},
        ]
        try:
            reply = await asyncio.wait_for(
                asyncio.to_thread(ask_model, agent, messages, options={"temperature":0,"num_predict":70},
                                  keep_alive="5m",json_schema=schema),
                timeout=max(0.1,deadline-loop.time()),
            )
            pick = json.loads(reply)
        except (ValueError, TypeError, TimeoutError, RuntimeError):
            break
        if not isinstance(pick,dict) or pick.get("action") == "done" or not still_open():
            break
        chosen = pick.get("control")
        if not isinstance(chosen, str) or chosen not in available:
            break
        tool = available[chosen]
        expected = "type" if tool["kind"] == "type" else "click"
        if pick.get("action") != expected or (actions and actions[-1] == tool["label"] and not chosen.startswith("calc-")):
            break
        try:
            current = await page.evaluate(OBSERVE)
            if tool not in current["controls"] or not still_open():
                break
            target = page.locator(f'[data-nova-tool="{chosen}"]')
            if await target.count() != 1:
                break
            mode, app = tool["verify"]
            window = page.locator("#"+app)
            if mode in {"visible","hidden"}:
                old_visible = await window.is_visible()
                if old_visible == (mode == "visible"):
                    break
            if mode == "bounds":
                old_bounds = await window.bounding_box()
            await point_at_nova_control(page,target)
            if expected == "type":
                old = await target.input_value(timeout=1500)
                new = old + ("\n" if old and not old.endswith("\n") else "") + permitted_text
                await target.fill(new,timeout=1500)
                if await target.input_value(timeout=1500) != new:
                    break
            else:
                if tool["kind"] == "double":
                    await target.dblclick(timeout=1500)
                else:
                    await target.click(timeout=1500)
                if mode in {"visible","hidden"}:
                    await window.wait_for(state=mode,timeout=1500)
                elif mode == "bounds" and old_bounds == await window.bounding_box():
                    break
                elif mode == "display":
                    new_display = await page.locator("#calcDisplay").input_value(timeout=1500)
                    if current["calculator"] == new_display:
                        break
            completed_controls.add(chosen)
            actions.append(tool["label"] if expected != "type" else "Appended the quoted text in Notepad")
            # A quoted-text request may be fulfilled once, never repeated
            # just because a small model asks for the same tool again.
            if expected == "type" or chosen == expected_end:
                break
        except Exception:
            break
    if not actions:
        return "I didn’t verify a desktop change for that goal. Try a smaller task or quote the exact text to type."
    return "Verified desktop actions: " + "; ".join(actions) + "."
