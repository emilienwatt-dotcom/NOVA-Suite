
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge",headless=True)
    pg=b.new_page()
    chats=[]; turns=[]
    pg.route("**/api/memory/event",lambda r:r.fulfill(json={"saved":True}))
    pg.route("**/api/lbw/chat",lambda r:(chats.append(1),r.fulfill(json={"reply":"Hi."})))
    def turn(r):
        data=r.request.post_data_json
        turns.append(data)
        if len(turns)==1:r.fulfill(json={"choice":data["options"].index("Walk north")})
    pg.route("**/api/turn",turn)
    try:
        pg.goto("http://127.0.0.1:8765/")
        pg.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        expect(pg.get_by_role("button",name="Send as task",exact=True)).to_be_enabled(timeout=17000)
        inp=pg.get_by_role("textbox",name="Chat message");send=pg.get_by_role("button",name="Send",exact=True)
        inp.fill("Get a log");send.click()
        log=pg.locator("#lbw-chat-log")
        for name in ("Mira","Rowan","Sol"):
            expect(log).to_contain_text(name+" · Task receipt: Okay.")
        assert log.locator("li").count()==3 and not chats and not turns
        inp.fill("Hey Mira, walk north one block");send.click()
        expect(log).to_contain_text("Mira · Task receipt: Okay. I’ll walk north 1 block when villagers resume.")
        assert log.locator("li").count()==4
        # Isolate one actual agent for a deterministic game confirmation.
        pg.evaluate("""() => { people=people.slice(0,1); blockRoster(); blockConfig(); }""")
        pg.get_by_role("button",name="Start villagers").click()
        expect(pg.locator("#lbw-events")).to_contain_text("Mira: Moved north.",timeout=14000)
        expect(log).to_contain_text("Mira · Game update: The game confirmed this task is complete",timeout=14000)
        assert not chats
        print("PASS task replies: All got three separate named receipts, named Mira only, actual confirmed movement and one task-completion update, no chat inference.")
    finally:
        if pg.locator("#lbw-run").is_visible() and "Pause" in pg.locator("#lbw-run").inner_text():pg.locator("#lbw-run").click()
        b.close()
