"""Bounded goal planner for the offline guest; OCR never leaves this PC."""
from base64 import b64encode
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from threading import Event, Lock
from time import monotonic

APPS = {
    "calculator": {"calculator", "gnome calculator"},
    "text editor": {"text editor", "gedit"},
    "files": {"files"},
    "settings": {"settings"},
    "firefox": {"firefox", "firefox web browser"},
}
MAX_STEPS = 8
TIME_LIMIT = 90
PLAIN = re.compile(r"[A-Za-z0-9 .,'!?-]{1,120}\Z")
OPEN = {"open_" + app.replace(" ", "_"): app for app in APPS}


class GoalStopped(RuntimeError):
    pass


@dataclass
class GoalRun:
    goal: str
    epoch: int
    cancelled: Event = field(default_factory=Event)
    status: str = "running"
    events: list = field(default_factory=list)
    lock: Lock = field(default_factory=Lock)
    until: float = field(default_factory=lambda: monotonic() + TIME_LIMIT)

    def guard(self):
        if self.cancelled.is_set():
            raise GoalStopped("Cancelled. No additional actions were sent.")
        if monotonic() >= self.until:
            raise GoalStopped("Time limit reached. Check the preview to continue.")

    def add(self, text):
        with self.lock:
            self.events.append(text)

    def finish(self, status, note):
        with self.lock:
            self.status = status
            self.events.append(note)

    def view(self):
        with self.lock:
            return {"status": self.status, "events": list(self.events)[-12:]}


def read_screen(picture):
    """Read an ephemeral guest frame with built-in Windows OCR, never a host screen."""
    if not picture or len(picture) > 15_000_000:
        raise RuntimeError("Guest screenshot unavailable.")
    system = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32"
    command = system / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    script = Path(__file__).with_name("ubuntu_ocr.ps1").read_text(encoding="utf-8")
    encoded = b64encode(script.encode("utf-16le")).decode("ascii")
    with TemporaryDirectory(prefix="nova-guest-ocr-") as tmp:
        path = Path(tmp) / "frame.png"
        path.write_bytes(picture)
        try:
            result = subprocess.run([str(command), "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
                env={**os.environ, "NOVA_OCR_IMAGE": str(path)}, capture_output=True, timeout=4,
                creationflags=subprocess.CREATE_NO_WINDOW, check=True)
            return json.loads(result.stdout.decode("utf-8-sig"))["lines"]
        except (OSError, subprocess.SubprocessError, ValueError, KeyError) as exc:
            raise RuntimeError("Local screen reading did not work. No further input was sent.") from exc


def screen_blocker(lines):
    center = (.13, .12, .88, .88)
    if (visible_text_targets(lines, "Try Ubuntu", center) or
        visible_text_targets(lines, "Ubuntu safe graphics", center) or
        visible_text_targets(lines, "Installation Type", center)):
        return "Ubuntu is at its startup or installer screen. Choose Try Ubuntu manually before running a goal."
    home = visible_text_targets(lines, "Home", (.88,.45,1,1))
    install_icon = visible_text_targets(lines, "Install Ubuntu", (.86,.45,1,1))
    if home and install_icon:
        return "Ubuntu is open, but I couldn't read its Activities button. Show the top bar in the preview and try again."
    return "I couldn't recognize a safe Ubuntu desktop. Check the preview for a boot menu, lock screen, or dialog."


def app_in_focus(lines):
    center = (.13, .12, .88, .88)
    if (visible_text_targets(lines, "Try Ubuntu", center) or
        visible_text_targets(lines, "Installation Type", center)):
        return None
    words = [
        (word["text"].lower(), word["x"])
        for line in lines for word in line["words"]
        if 0 <= word["y"] <= .036 and 0 <= word["x"] <= .30
    ]
    words.sort(key=lambda pair: pair[1])
    if not any(text == "activities" and x < .09 for text, x in words):
        return None
    if overview_search(lines):
        return "overview"
    for label, accepted in APPS.items():
        title = " ".join(text for text, x in words if text != "activities")
        if title in accepted:
            return label
    return "desktop"


def visible_text_targets(lines, phrase, bounds):
    """Ground a click on exact OCR words once, inside a trusted UI region."""
    xmin, ymin, xmax, ymax = bounds
    wanted = phrase.lower().split()
    hits = []
    for line in lines:
        words = line["words"]
        for i in range(len(words) - len(wanted) + 1):
            group = words[i:i + len(wanted)]
            if [word["text"].lower().strip(" .:") for word in group] != wanted:
                continue
            left = min(w["x"] for w in group)
            top = min(w["y"] for w in group)
            right = max(w["x"] + w["w"] for w in group)
            bottom = max(w["y"] + w["h"] for w in group)
            if xmin <= left < right <= xmax and ymin <= top < bottom <= ymax:
                hits.append(((left + right) / 2, (top + bottom) / 2))
    return hits


def one_target(lines, phrase, bounds):
    hits = visible_text_targets(lines, phrase, bounds)
    return hits[0] if len(hits) == 1 else None


def overview_search(lines):
    return next((found for label in ("Type to search", "Search your computer")
                 if (found := one_target(lines, label, (.22, .025, .78, .24)))), None)


def open_by_mouse(app, current, capture, engage, run):
    search = overview_search(current)
    if not search:
        activity = one_target(current, "Activities", (0, 0, .11, .045))
        if not activity:
            raise GoalStopped("Could not see a unique Activities button. No launcher shortcut was used.")
        engage("_mouse", "", activity, run)
        search = overview_search(capture())
    if not search:
        raise GoalStopped("Clicked Activities but could not locate the visible search box. No keys were sent.")
    engage("_mouse", "", search, run)
    focused = capture()
    focused_search = overview_search(focused)
    if not focused_search or abs(focused_search[1] - search[1]) > .035:
        raise GoalStopped("Could not confirm the on-screen search box stayed focused. No text was sent.")
    engage("_literal", app, None, run)
    results = capture()
    # Exclude the search field itself: it contains the same words.
    result_top = max(.15, search[1] + .075)
    targets = visible_text_targets(results, app, (.08, result_top, .92, .64))
    if len(targets) != 1:
        raise GoalStopped("Could not locate one matching on-screen app result. No launch click was sent.")
    engage("_mouse", "", targets[0], run)


def editor_document_target(lines):
    """Find known editor chrome before inferring where its document begins."""
    if app_in_focus(lines) != "text editor":
        return None
    if any(re.search(r"\b(save as|open file|authentication|password|are you sure)\b",
                     line["text"], re.I) for line in lines):
        return None
    op = one_target(lines, "Open", (.01, .04, .72, .29))
    save = one_target(lines, "Save", (.06, .04, .99, .29))
    if not op or not save or abs(op[1] - save[1]) > .07 or save[0] <= op[0] + .045:
        return None
    # Only a document with recognizable editor indicators is eligible; do not
    # guess where a browser page, settings screen, or unknown dialog has focus.
    title = any(re.search(r"\buntitled\b", line["text"], re.I)
                and any(.035 <= word["y"] <= .34 for word in line["words"]) for line in lines)
    status = bool(visible_text_targets(lines, "Plain Text", (.02,.37,.98,.99)))
    if not (title or status):
        return None
    return (min(save[0] - .025, op[0] + .075), min(.46, max(op[1], save[1]) + .12))


def calculator_buttons(lines):
    grouped = {}
    for line in lines:
        for word in line["words"]:
            label = word["text"]
            if re.fullmatch(r"[0-9]", label) and .12 < word["y"] < .85 and .02 < word["x"] < .48:
                grouped.setdefault(label, []).append((word["x"] + word["w"]/2, word["y"] + word["h"]/2))
    # Require a recognizable keypad rather than clicking numbers in the display.
    if len(grouped) < 7:
        return {}
    return {"click_" + key: positions[0] for key,positions in grouped.items() if len(positions)==1}


def verify_text(lines, value):
    normalize = lambda x: re.sub(r"[^a-z0-9]+", "", x.lower())
    target = normalize(value)
    visible = " ".join(line["text"] for line in lines if any(word["y"] > .075 for word in line["words"]))
    return bool(target) and target in normalize(visible)


def run_goal(run, agent, capture, engage, ask_model):
    """Perform only a handful of fresh, verified operations in the selected guest."""
    completed = []
    used = set()
    try:
        for _ in range(MAX_STEPS):
            run.guard()
            lines = capture()
            focused = app_in_focus(lines)
            if focused is None:
                raise GoalStopped(screen_blocker(lines))
            controls = calculator_buttons(lines) if focused == "calculator" else {}
            possible = [action for action,app in OPEN.items() if app != focused]
            possible += list(controls)
            if focused == "text editor" and "write" not in used:
                possible.append("write")
            possible.append("done")
            schema = {"type":"object","required":["action","text"],"additionalProperties":False,
                      "properties":{"action":{"type":"string","enum":possible},"text":{"type":"string","maxLength":120}}}
            result = json.loads(ask_model(agent, [
                {"role":"system","content":
                 "Choose one action for the explicit Ubuntu guest goal. Return JSON only. "
                 "Use write to compose a single plain-text line in Text Editor, without scripts or credentials. "
                 "Use done if the goal is satisfied or impossible with these controls. Never repeat a completed step. "
                 "For actions other than write, text must be an empty string. Only the provided actions exist."},
                {"role":"user","content":json.dumps({"goal":run.goal, "focused":focused,
                     "allowed":possible, "verified_so_far":completed})}],
                json_schema=schema, options={"num_ctx":2048,"num_predict":140,"temperature":0}, think=False,
                keep_alive="15s", timeout=max(1,min(16,round(run.until-monotonic())))))
            run.guard()
            if not isinstance(result,dict) or set(result)!={"action","text"} or not isinstance(result["action"],str):
                raise GoalStopped("The model did not return a valid next action.")
            action, value = result["action"], result["text"]
            if action not in possible or not isinstance(value,str) or (action!="write" and value):
                raise GoalStopped("The model chose an unsupported action. No unlisted action was sent.")
            if action == "done":
                run.finish("finished", "Stopped after verified steps. Check the preview for the final state." if completed
                           else "No supported step was taken for this goal.")
                return
            if action in used:
                raise GoalStopped("The model repeated a completed action. No repeated input was sent.")
            if action=="write" and (not PLAIN.fullmatch(value) or not value.strip() or
                                    re.search(r"\b(password|passwd|token|credential|api key)\b", value,re.I)):
                raise GoalStopped("The proposed text was not a supported plain-text line.")
            current = capture()
            run.guard()
            if app_in_focus(current)!=focused:
                raise GoalStopped("The visible app changed before the next step. No input was sent.")
            if action in controls:
                fresh = calculator_buttons(current)
                if action not in fresh:
                    raise GoalStopped("The button moved out of view. No click was sent.")
                target = fresh[action]
            else:
                target = None
            if action in OPEN:
                wanted = OPEN[action]
                open_by_mouse(wanted, current, capture, engage, run)
            elif action == "write":
                if verify_text(current, value):
                    raise GoalStopped("That text was already visible in the editor. No duplicate text was typed.")
                point = editor_document_target(current)
                if not point:
                    raise GoalStopped("Could not safely locate the Text Editor document. No text was sent.")
                engage("_mouse", "", point, run)
                if editor_document_target(capture()) is None:
                    raise GoalStopped("Could not confirm the editor after the mouse click. No text was sent.")
                engage("_literal", value, None, run)
            else:
                engage("_mouse", "", target, run)
            if action in OPEN:
                for _ in range(4):
                    run.guard()
                    if app_in_focus(capture()) == wanted:
                        break
                else:
                    raise GoalStopped("Clicked the visible app result, but the new app could not be confirmed on screen.")
                event = "Clicked the " + wanted + " result and saw the app in focus."
            elif action=="write":
                after = capture()
                if app_in_focus(after) != "text editor" or not verify_text(after,value):
                    raise GoalStopped("Text keys were sent, but the intended text was not confirmed in Text Editor.")
                event = "Confirmed the requested text in the editor."
            else:
                after = capture()
                if after == current or app_in_focus(after) != "calculator":
                    raise GoalStopped("The click was sent, but a Calculator screen change was not confirmed.")
                event = "Clicked Calculator " + action.removeprefix("click_") + "; the visible Calculator changed."
            used.add(action)
            completed.append(event)
            run.add(event)
        run.finish("finished", "Reached the step limit. Only confirmed steps are listed above.")
    except GoalStopped as exc:
        run.finish("cancelled" if run.cancelled.is_set() else "stopped",str(exc))
    except (OSError, RuntimeError, ValueError, TypeError, KeyError):
        run.finish("cancelled" if run.cancelled.is_set() else "stopped",
                   "Goal cancelled." if run.cancelled.is_set() else "The local model or display did not respond. No further input was sent.")
