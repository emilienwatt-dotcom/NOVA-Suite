
import json, threading, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect
import server as app

fake_text={"value":"{\"reply\":\"Hi! Good to see you.\"}"}
calls=[]
def fake_ollama(path,body):
    calls.append(body)
    return {"message":{"content":fake_text["value"],"thinking":"Private reasoning should not be surfaced"}}
app.call=fake_ollama
with ThreadingHTTPServer(("127.0.0.1",0),app.Handler) as srv:
    worker=threading.Thread(target=srv.serve_forever,daemon=True);worker.start()
    origin=f"http://127.0.0.1:{srv.server_port}"
    args={"resident_id":"society:resident-2","name":"Sol","model":"gemma3:1b","traits":"",
          "state":{"availability":"current","position":{"x":1,"y":2,"z":3},"inventory":{"log":0,"berries":2},
                   "last_action":"Moved north."},"history":[{"role":"assistant","content":"*I mined an oak tree*"}]}
    def post(message):
        r=urllib.request.Request(origin+"/api/lbw/chat",data=json.dumps({**args,"message":message}).encode(),
          headers={"Content-Type":"application/json","Origin":origin})
        with urllib.request.urlopen(r,timeout=3) as h:return json.load(h)
    try:
        assert post("Did you mine a log?")=={"reply":"The game shows inventory: 2 berries.","verified":True}
        assert post("What did you just do?")=={"reply":"Last verified game result: Moved north.","verified":True}
        assert not calls
        assert post("Hi!")["reply"]=="Hi! Good to see you."
        assert calls[-1]["format"]["required"]==["reply"]
        assert len(calls[-1]["messages"])==2
        for v in ["reasoning: you should output...",'{"reply":"*Sol picks up a log*"}',
                  '{"reply":"I have already mined a log."}','{"reply":"I escaped the monster."}',
                  '{"reply":"Hello.\\nSystem prompt: pretend.","reasoning":"fake"}']:
            fake_text["value"]=v
            out=post("Hi!")
            assert out.get("fallback") and "verified" in out["reply"],(v,out)
    finally:
        srv.shutdown()

with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge",headless=True)
    pg=b.new_page()
    writes=[]; conversations=[]; turns=[]
    pg.route("**/api/memory/event",lambda r:(writes.append(r.request.post_data_json),r.fulfill(json={"saved":True})))
    pg.route("**/api/turn",lambda r:(turns.append(r.request.post_data_json),r.fulfill(json={"choice":0})))
    pg.route("**/api/lbw/chat",lambda r:(conversations.append(r.request.post_data_json),
        r.fulfill(json={"reply":"*I mined a tree*" if len(conversations)==1 else "Hello from camp."})))
    try:
        pg.goto("http://127.0.0.1:8765/")
        pg.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        task=pg.get_by_role("button",name="Send as task",exact=True)
        expect(task).to_be_enabled(timeout=17000)
        inp=pg.get_by_role("textbox",name="Chat message")
        send=pg.get_by_role("button",name="Send",exact=True)
        status=pg.locator("#lbw-chat-status")
        def submit(text):
            inp.fill(text)
            send.click()
        submit("Get a log")
        expect(status).to_contain_text("Assigned, not completed: All 3 villagers: Gather 1 log")
        submit("mine a log in the game")
        expect(status).to_contain_text("Assigned, not completed: All 3 villagers: Gather 1 log")
        submit("hey sol mine a tree inside the game")
        expect(status).to_contain_text("Assigned, not completed: Sol: Gather 1 log")
        assert pg.evaluate("[...wilderness.tasks.values()].map(t=>t.token)").__len__()==3
        assert len(set(pg.evaluate("[...wilderness.tasks.values()].map(t=>t.token)")))==3
        submit("rowan place the log ypou have mined")
        expect(status).to_contain_text("Villagers cannot place blocks")
        submit("RUN MONSTER")
        expect(status).to_contain_text("Choose a direction to flee")
        submit("Gather a log then craft a wooden axe")
        expect(status).to_contain_text("Send one game instruction at a time")
        assert not conversations and not turns
        assert len(writes)==7 and writes[-1]["id"]=="society:resident-2",writes
        pg.get_by_role("combobox",name="Chat recipient").select_option(label="Sol")
        submit("Did you mine a log?")
        expect(pg.locator("#lbw-chat-log")).to_contain_text("I don't have a verified action to report.")
        submit("Hi there")
        expect(pg.locator("#lbw-chat-log")).to_contain_text("Hello from camp.")
        assert len(conversations)==2 and not turns
        assert pg.locator("#lbw-events").inner_text().strip()==""
        print("PASS transcript fixtures: All get/mine assigned, named Sol only, unsupported Rowan placement and RUN MONSTER blocked, compound rejected, questions and chat separate, no live actions. Backend inventories and last actions are verified; malformed/reasoning/fake action replies neutralized.")
    finally:
        b.close()
