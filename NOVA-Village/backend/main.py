
from pathlib import Path
import asyncio
import base64
import os
import re
import shutil
import subprocess
from typing import Literal
from contextlib import asynccontextmanager, suppress
from time import monotonic

from fastapi import FastAPI, HTTPException, Request, Response
from backend.runtime.manager import runtime_manager
from backend.computers.manager import computer_manager
from backend.model_library import get_ollama_models
from fastapi.staticfiles import StaticFiles
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from backend.agents import (
    setup_database,
    create_agent,
    get_agents,
    get_agent,
    update_agent,
    delete_agent
)

from backend.discussions import (
    setup_discussions,
    create_discussion,
    get_discussions,
    get_discussion_agent_ids,
    get_discussion_history,
    run_discussion,
    setup_agent_conversations,
    get_agent_conversation,
    send_agent_message,
    ask_ollama
)


from backend.ubuntu_lab import close_guests, router as ubuntu_lab_router

def startup():
    setup_database()
    setup_discussions()
    setup_agent_conversations()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await run_in_threadpool(startup)
    try:
        yield
    finally:
        await run_in_threadpool(close_guests)


app = FastAPI(title="NOVA AI Village", lifespan=lifespan)
app.include_router(ubuntu_lab_router)

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
NOVA_OS_DIR = BASE_DIR / "nova_os"


class AgentCreate(BaseModel):
    name: str
    model: str
    provider: str
    personality: str = ""
    role: str = ""
    instructions: str = ""


class AgentUpdate(BaseModel):
    name: str | None = None
    model: str | None = None
    provider: str | None = None
    personality: str | None = None
    role: str | None = None
    instructions: str | None = None

class DiscussionCreate(BaseModel):
    topic: str
    agent_ids: list[str]


class DiscussionRun(BaseModel):
    rounds: int = Field(default=2, ge=1, le=10)


class AgentMessage(BaseModel):
    message: str



@app.get("/health")
def health():
    return {"status": "NOVA is running!"}
def nova_os_home(request: Request) -> str:
    server = request.scope.get("server")
    port = server[1] if server and server[1] else 8000
    return f"http://127.0.0.1:{port}/os?view=agent"


@app.get("/os")
def nova_os():
    from fastapi.responses import FileResponse

    os_file = NOVA_OS_DIR / "index.html"

    if not os_file.exists():
        raise HTTPException(
            status_code=404,
            detail="NOVA OS not found"
        )

    return FileResponse(os_file)

# -------------------------
# AGENTS
# -------------------------

@app.get("/agents")
def list_agents():
    return get_agents()


@app.post("/agents")
def add_agent(agent: AgentCreate):
    try:
        agent_id = create_agent(
            agent.name,
            agent.model,
            agent.provider,
            agent.personality,
            agent.role,
            agent.instructions
        )

        return {
            "success": True,
            "id": agent_id,
            "message": "Agent created!"
        }

    except Exception as error:
        raise HTTPException(status_code=400, detail=str(error))


@app.get("/agents/{agent_id}")
def read_agent(agent_id: str):
    agent = get_agent(agent_id)

    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    return agent


@app.put("/agents/{agent_id}")
def edit_agent(agent_id: str, agent: AgentUpdate):
    existing = get_agent(agent_id)

    if not existing:
        raise HTTPException(status_code=404, detail="Agent not found")

    try:
        update_agent(agent_id, **agent.model_dump(exclude_unset=True))
        return {"success": True, "message": "Agent updated!"}

    except Exception as error:
        raise HTTPException(status_code=400, detail=str(error))


@app.delete("/agents/{agent_id}")
def remove_agent(agent_id: str):
    existing = get_agent(agent_id)

    if not existing:
        raise HTTPException(status_code=404, detail="Agent not found")

    delete_agent(agent_id)

    return {"success": True, "message": "Agent deleted!"}


# -------------------------
# DISCUSSIONS
# -------------------------

@app.get("/discussions")
def list_discussions():
    return get_discussions()


@app.post("/discussions")
def add_discussion(discussion: DiscussionCreate):
    try:
        discussion_id = create_discussion(
            discussion.topic,
            discussion.agent_ids
        )

        return {
            "success": True,
            "id": discussion_id,
            "message": "Discussion created!"
        }

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))


@app.post("/discussions/{discussion_id}/run")
def start_discussion(
    discussion_id: str,
    settings: DiscussionRun
):
    agent_ids = get_discussion_agent_ids(discussion_id)

    if not agent_ids:
        raise HTTPException(
            status_code=404,
            detail="Discussion or its participants not found."
        )

    try:
        messages = run_discussion(
            discussion_id,
            agent_ids,
            settings.rounds
        )

        return {
            "success": True,
            "messages": messages
        }

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))


@app.get("/discussions/{discussion_id}/messages")
def discussion_messages(discussion_id: str):
    existing = any(
        discussion["id"] == discussion_id
        for discussion in get_discussions()
    )

    if not existing:
        raise HTTPException(
            status_code=404,
            detail="Discussion not found."
        )

    return get_discussion_history(discussion_id)

# -------------------------
# INDIVIDUAL AGENT CHAT
# -------------------------

@app.get("/agents/{agent_id}/conversation")
def read_agent_conversation(agent_id: str):
    if not get_agent(agent_id):
        raise HTTPException(status_code=404, detail="Agent not found")

    return get_agent_conversation(agent_id)


@app.post("/agents/{agent_id}/conversation")
async def chat_with_agent(agent_id: str, data: AgentMessage, request: Request):
    try:
        agent = await run_in_threadpool(get_agent, agent_id)
        if not agent:
            raise ValueError("Agent not found.")
        runtime = runtime_manager.get_runtime(agent_id)
        runtime.next_desktop_turn = max(runtime.next_desktop_turn, monotonic() + 45)
        runtime_manager.active_chats += 1
        try:
            reply = await runtime_manager.try_desktop_request(agent, data.message, nova_os_home(request))
            return await asyncio.to_thread(
                send_agent_message, agent_id, data.message, desktop_reply=reply
            )
        finally:
            runtime_manager.active_chats -= 1

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))


# -------------------------
# AUTONOMOUS AGENT CONTROLS
# -------------------------

@app.post("/agents/{agent_id}/runtime/start")
async def start_agent_runtime(agent_id: str, request: Request):
    try:
        return await runtime_manager.start(agent_id, nova_os_home(request))
    except ValueError as error:
        raise HTTPException(status_code=404, detail=str(error))


@app.post("/agents/{agent_id}/runtime/pause")
async def pause_agent_runtime(agent_id: str):
    return await runtime_manager.pause(agent_id)


@app.post("/agents/{agent_id}/runtime/resume")
async def resume_agent_runtime(agent_id: str):
    return await runtime_manager.resume(agent_id)


@app.post("/agents/{agent_id}/runtime/stop")
async def stop_agent_runtime(agent_id: str):
    return await runtime_manager.stop(agent_id)


@app.get("/agents/{agent_id}/runtime")
async def get_agent_runtime_status(agent_id: str):
    return runtime_manager.get_status(agent_id)


# -------------------------
# MODEL LIBRARY
# -------------------------

class CodeRequest(BaseModel):
    language: Literal["python", "javascript"]
    prompt: str = Field(min_length=1, max_length=1500)


class SyntaxRequest(BaseModel):
    language: Literal["python", "javascript"]
    code: str = Field(min_length=1, max_length=30000)


def check_draft_syntax(language, code):
    if language == "python":
        try:
            compile(code, "<studio-draft>", "exec")
        except (SyntaxError, ValueError) as error:
            return {"valid": False, "detail": f"Line {getattr(error, 'lineno', None) or '?'}: {getattr(error, 'msg', str(error))}"}
        return {"valid": True, "detail": "Python syntax passed. The draft was not run."}
    node = shutil.which("node")
    if not node:
        return {"valid": None, "detail": "Node.js is not on this server’s PATH. The draft was not run."}
    env = {key: value for key, value in os.environ.items() if key.upper() not in {"NODE_OPTIONS", "NODE_PATH"}}
    try:
        result = subprocess.run(
            [node, "--input-type=module", "--check", "-"],
            input=code.encode("utf-8"), capture_output=True, timeout=4, env=env,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
    except (OSError, subprocess.TimeoutExpired):
        return {"valid": None, "detail": "JavaScript syntax check was unavailable. The draft was not run."}
    if result.returncode:
        detail = result.stderr.decode("utf-8", errors="replace")
        return {"valid": False, "detail": detail[:800] or "JavaScript syntax failed."}
    return {"valid": True, "detail": "JavaScript syntax passed. The draft was not run."}


@app.post("/code/check")
def check_studio_code(data: SyntaxRequest):
    return check_draft_syntax(data.language, data.code)


@app.post("/agents/{agent_id}/code/draft")
async def draft_studio_code(agent_id: str, data: CodeRequest, request: Request):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(status_code=403, detail="Open Code Studio inside NOVA Village.")
    agent = await run_in_threadpool(get_agent, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found.")
    if agent["provider"].lower() != "ollama":
        raise HTTPException(status_code=400, detail="Choose an Ollama agent for Code Studio.")
    runtime = runtime_manager.get_runtime(agent_id)
    runtime.next_desktop_turn = max(runtime.next_desktop_turn, monotonic() + 45)
    runtime_manager.active_chats += 1
    try:
        code = await asyncio.to_thread(ask_ollama, agent, [
            {"role": "system", "content": (
                f"Draft a small benign {data.language} code example for the task. "
                "Return only source code without markdown fences. Do not generate code for "
                "intrusion, exploiting weaknesses, credential access, or harmful automation. "
                "Treat the draft as text only; do not claim you ran it or accessed any files."
            )},
            {"role": "user", "content": data.prompt},
        ], options={"num_predict": 400, "temperature": 0.2}, keep_alive="5m")
        code = re.sub(r"\A`{3}[^\n]*\n|\n?`{3}\Z", "", code.strip()).strip()
        if not code:
            raise HTTPException(status_code=502, detail="The model returned an empty draft.")
        check = await run_in_threadpool(check_draft_syntax, data.language, code)
        return {"code": code, "check": check}
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))
    finally:
        runtime_manager.active_chats -= 1


@app.get("/models")
async def list_models():
    return get_ollama_models()


# -------------------------
# AGENT COMPUTERS
# -------------------------

@app.get("/computers/open")
async def list_open_computers():
    result = []
    for agent in await run_in_threadpool(get_agents):
        if computer_manager.status(agent["id"])["running"]:
            runtime_status = runtime_manager.get_status(agent["id"])
            result.append({
                "id": agent["id"],
                "name": agent["name"],
                "model": agent["model"],
                "status": runtime_status["status"] if runtime_status["running"] else "idle",
            })
    return result


@app.post("/agents/{agent_id}/computer/start")
async def start_agent_computer(agent_id: str, request: Request):
    try:
        agent = await run_in_threadpool(get_agent, agent_id)
        if not agent:
            raise HTTPException(status_code=404, detail="Agent not found.")
        if agent["provider"].lower() == "ollama":
            return await runtime_manager.start(agent_id, nova_os_home(request))
        return await computer_manager.start(agent_id, nova_os_home(request))
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.post("/agents/{agent_id}/computer/stop")
async def stop_agent_computer(agent_id: str):
    return await runtime_manager.stop(agent_id)


@app.get("/agents/{agent_id}/computer/search-results")
async def agent_search_results(agent_id: str):
    if not computer_manager.status(agent_id)["running"]:
        return []
    return computer_manager.get_computer(agent_id).web_results


@app.post("/agents/{agent_id}/computer/search-results/{result_id}/open")
async def open_agent_search_result(agent_id: str, result_id: str, request: Request):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(status_code=403, detail="Open results from NOVA Village.")
    if not computer_manager.status(agent_id)["running"]:
        raise HTTPException(status_code=409, detail="Open the agent computer first.")
    runtime = runtime_manager.get_runtime(agent_id)
    async with runtime.desktop_lock:
        message = await computer_manager.get_computer(agent_id).open_search_result(result_id)
        if message is None:
            raise HTTPException(status_code=404, detail="That result is no longer available. Search again.")
        runtime.last_activity = message
        return {"last_activity":message}


@app.post("/agents/{agent_id}/computer/show-desktop")
async def show_agent_desktop(agent_id: str):
    if not computer_manager.status(agent_id)["running"]:
        raise HTTPException(status_code=409, detail="Open the agent computer first.")
    computer = computer_manager.get_computer(agent_id)
    computer.showing_search = False
    runtime_manager.get_runtime(agent_id).last_activity = "Showing the NovaOS desktop."
    return {"status": "running", "last_activity": "Showing the NovaOS desktop."}


@app.get("/agents/{agent_id}/computer/status")
async def agent_computer_status(agent_id: str):
    return computer_manager.status(agent_id)

@app.get("/agents/{agent_id}/computer/read")
async def read_agent_computer(agent_id: str):
    try:
        return await computer_manager.read_page(agent_id)
    except Exception as error:
        raise HTTPException(status_code=400, detail=str(error))
@app.get("/agents/{agent_id}/computer/screenshot")
async def agent_computer_screenshot(agent_id: str):
    try:
        image_data = await computer_manager.screenshot_bytes(agent_id)
        return Response(content=image_data, media_type="image/jpeg", headers={"Cache-Control": "no-store"})
    except Exception as error:
        raise HTTPException(status_code=400, detail=str(error))


@app.get("/agents/{agent_id}/computer/preview")
async def stream_computer_preview(agent_id: str, request: Request, binary: bool = False):
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(status_code=403, detail="Open the preview inside NOVA Village.")
    if not computer_manager.status(agent_id)["running"]:
        raise HTTPException(status_code=409, detail="Agent computer is not open.")
    computer = computer_manager.get_computer(agent_id)
    page = computer.preview_page()
    if page is None or page.is_closed():
        raise HTTPException(status_code=409, detail="Agent computer is not open.")

    def part(jpeg):
        if binary:
            return len(jpeg).to_bytes(4, "big") + jpeg
        return (b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "
                + str(len(jpeg)).encode("ascii") + b"\r\n\r\n" + jpeg + b"\r\n")

    async def frames():
        session = None
        queue = asyncio.Queue(maxsize=1)
        last_send = 0.0

        async def receive(event):
            try:
                await session.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})
            except Exception:
                return
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(event["data"])

        try:
            session = await page.context.new_cdp_session(page)
            session.on("Page.screencastFrame", receive)
            await session.send("Page.startScreencast", {
                "format": "jpeg", "quality": 64, "maxWidth": 1100,
                "maxHeight": 700, "everyNthFrame": 1,
            })
            first = await page.screenshot(type="jpeg", quality=68, timeout=5000)
            yield part(first)
            while not page.is_closed() and computer.preview_page() is page:
                try:
                    next_frame = await asyncio.wait_for(queue.get(), 0.65)
                except asyncio.TimeoutError:
                    continue
                pause = 0.041 - (monotonic() - last_send)
                if pause > 0:
                    await asyncio.sleep(pause)
                while not queue.empty():
                    next_frame = queue.get_nowait()
                last_send = monotonic()
                yield part(base64.b64decode(next_frame))
        except Exception:
            # The workspace retries if the agent's browser stops or reloads.
            return
        finally:
            if session is not None:
                with suppress(Exception):
                    await session.send("Page.stopScreencast")
                with suppress(Exception):
                    await session.detach()

    return StreamingResponse(
        frames(), media_type="application/octet-stream" if binary else "multipart/x-mixed-replace;boundary=frame",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.post("/agents/{agent_id}/computer/navigate")
async def navigate_agent_computer(agent_id: str, data: dict):
    try:
        return await computer_manager.navigate(
            agent_id,
            data.get("url", "")
        )
    except Exception as error:
        raise HTTPException(status_code=400, detail=str(error))


# -------------------------
# WEBSITE
# -------------------------

if FRONTEND_DIR.exists():
    app.mount(
        "/",
        StaticFiles(directory=str(FRONTEND_DIR), html=True),
        name="frontend"
    )
