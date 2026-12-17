
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge",headless=True)
    pg=b.new_page()
    replies=[]; held=[]; turns=[]
    pg.route("**/api/memory/event",lambda r:r.fulfill(json={"saved":True}))
    def turn(r):
        data=r.request.post_data_json;turns.append(data)
        r.fulfill(json={"choice":data["options"].index("Wait and observe")})
    pg.route("**/api/turn",turn)
    def chat(r):
        data=r.request.post_data_json;replies.append(data)
        if len(replies) in (1,2):
            line="Hello Rowan, would you like to share a campfire?" if len(replies)==1 else "I'd enjoy that, Mira."
            r.fulfill(json={"reply":line})
        else:held.append(r)
    pg.route("**/api/lbw/chat",chat)
    try:
        pg.goto("http://127.0.0.1:8765/")
        pg.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        toggle=pg.get_by_role("checkbox",name="Villager conversations")
        expect(toggle).not_to_be_checked()
        expect(pg.locator("#lbw-run")).to_be_enabled(timeout=17000)
        pg.locator("#lbw-run").click()
        pg.wait_for_timeout(300)
        assert not replies
        toggle.check()
        def bump():
            pg.evaluate("() => {clearTimeout(blockSocialTimer); blockSocialTimer=0; void blockSocialExchange();}")
        bump()
        log=pg.locator("#lbw-chat-log")
        expect(log).to_contain_text("Mira → Rowan · Villager chat: Hello Rowan",timeout=18000)
        expect(log).to_contain_text("Rowan → Mira · Villager chat: I'd enjoy that, Mira.",timeout=18000)
        assert len(replies)==2 and replies[0]["resident_id"]!=replies[1]["resident_id"]
        assert replies[0]["model"]!=replies[1]["model"]
        assert "Hello Rowan, would you like to share a campfire?" in replies[1]["message"]
        assert all(req["state"].get("position") for req in replies)
        bump()
        for _ in range(200):
            if held:break
            pg.wait_for_timeout(80)
        assert held
        pg.get_by_role("textbox",name="Chat message").fill("Get a log")
        pg.get_by_role("button",name="Send",exact=True).click()
        expect(log).to_contain_text("Mira · Task receipt")
        try:held[0].fulfill(json={"reply":"This cancelled line must not display."})
        except Exception:pass
        pg.wait_for_timeout(200)
        assert len(replies)==3 and log.get_by_text("This cancelled line must not display.").count()==0
        pg.get_by_role("button",name="Aurelis City",exact=True).click()
        assert pg.evaluate("!blockSocialEligible() && blockSocialTimer===0")
        print("PASS real game UI with mocked local models: opt-in only, separate named models, B receives A's real line, real in-game state, human task cancels pending exchange, no more calls after switch.")
    finally:
        b.close()
