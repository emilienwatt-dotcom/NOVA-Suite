
import importlib.util, json, threading, urllib.request, urllib.error
from pathlib import Path
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect

spec=importlib.util.spec_from_file_location("society_test_server",Path(__file__).with_name("server.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
calls=[]
def fake(path,data):
    calls.append((path,data))
    return {"message":{"content":json.dumps({"reply":"A local plain-text reply."})}}
m.call=fake
with ThreadingHTTPServer(("127.0.0.1",0),m.Handler) as server:
    t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
    root=f"http://127.0.0.1:{server.server_port}"
    payload={"resident_id":"society:resident-2","state":{"availability":"current","position":{"x":2,"y":5,"z":7},"health":9,"inventory":{"berries":2}},"model":"gemma3:1b","name":"Sol","traits":"Friendly","message":"How is camp?","history":[]}
    def send(data,origin=root):
        request=urllib.request.Request(root+"/api/lbw/chat",data=json.dumps(data).encode(),
            headers={"Origin":origin,"Content-Type":"application/json"})
        try:
            with urllib.request.urlopen(request,timeout=3) as r:return r.status,json.load(r)
        except urllib.error.HTTPError as e:return e.code,json.load(e)
    try:
        assert send(payload,"http://example.invalid")[0]==403
        assert send({**payload,"model":"unknown"})[0]==400
        assert send({**payload,"history":[{"role":"system","content":"not allowed"}]})[0]==400
        assert not calls
        with m.GPU:
            assert send(payload)[0]==409
            assert not calls
        assert send(payload)==(200,{"reply":"A local plain-text reply."})
        assert len(calls)==1 and calls[0][0]=="/api/chat"
        model=calls[0][1]
        assert model["model"]=="gemma3:1b" and "tools" not in model and "same villager" in model["messages"][0]["content"] and "berries" in model["messages"][0]["content"]
        m.call=lambda *a:{"message":{"content":""}}
        assert send(payload)[1].get("fallback") is True
        def offline(*a):raise OSError
        m.call=offline
        assert send(payload)[0]==503
    finally:
        server.shutdown()
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge",headless=True)
    tab=b.new_page()
    sends=[]
    turns=[]
    def chat(route):
        req=route.request.post_data_json
        sends.append(req)
        if len(sends)==1: route.fulfill(status=409,json={"error":"Ollama busy"});return
        route.fulfill(json={"reply":"Hello from "+req["name"]})
    tab.route("**/api/lbw/chat",chat)
    tab.route("**/api/turn",lambda r:(turns.append(r.request.url),r.fulfill(json={"choice":0})))
    def open_world():
        tab.goto("http://127.0.0.1:8765/")
        tab.get_by_role("button",name="Little Block Wilderness",exact=True).click()
    try:
        open_world()
        expect(tab.locator("#lbw-run")).to_have_text("Start villagers")
        target=tab.get_by_role("combobox",name="Chat recipient")
        target.select_option(label="Sol")
        target_input=tab.get_by_role("textbox",name="Chat message")
        target_input.fill("Only Sol hears this")
        tab.get_by_role("button",name="Send",exact=True).click()
        expect(tab.locator("#lbw-chat-log")).to_contain_text("Sol: Hello from Sol")
        assert tab.locator("#lbw-chat-log img").count()==0
        expect(tab.locator("#lbw-chat-status")).to_have_text("1 reply.")
        target.select_option(label="All villagers")
        target_input.fill("How is everyone?")
        tab.get_by_role("button",name="Send",exact=True).click()
        expect(tab.locator("#lbw-chat-status")).to_have_text("3 replies.",timeout=12000)
        assert len(sends)==5
        assert [r["name"] for r in sends]==["Sol","Sol","Mira","Rowan","Sol"],sends
        assert "Only Sol hears this" not in str(sends[2:4])
        assert "Only Sol hears this" in str(sends[4]["history"])
        expect(tab.locator("#lbw-run")).to_have_text("Start villagers")
        assert not turns
        open_world()
        expect(tab.locator("#lbw-chat-log")).to_contain_text("You to all villagers: How is everyone?")
        expect(tab.locator("#lbw-chat-log")).to_contain_text("Mira: Hello from Mira")
        print("PASS paused single and all chat, local history on reload, one at a time with 409 retry, private recipient history, no game actions, safe plain text")
    finally:
        b.close()
