
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge",headless=True)
    pg=b.new_page()
    turns=[]; writes=[]
    pg.route("**/api/memory/event",lambda r:(writes.append(r.request.post_data_json),r.fulfill(json={"saved":True})))
    pg.route("**/api/turn",lambda r:(turns.append(r.request.post_data_json),r.fulfill(status=503,json={"error":"Isolated test; unexpected model path"})))
    try:
        pg.goto("http://127.0.0.1:8765/")
        pg.evaluate("() => {people=people.slice(0,1);}")
        pg.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        expect(pg.locator("#lbw-run")).to_be_enabled(timeout=17000)
        pg.get_by_role("textbox",name="Chat message").fill("Mine a tree")
        pg.get_by_role("button",name="Send",exact=True).click()
        expect(pg.locator("#lbw-chat-log")).to_contain_text("Mira · Task receipt")
        pg.locator("#lbw-run").click()
        expect(pg.locator("#lbw-events")).to_contain_text("Mira: Gathered log.",timeout=85000)
        expect(pg.locator("#lbw-chat-log")).to_contain_text("The game confirmed this task is complete",timeout=12000)
        child=pg.frame(url=lambda u:":8782/" in u)
        inventory=child.evaluate("JSON.parse(localStorage.getItem('lbw-society-agents-v1'))['society:resident-0'].inventory")
        assert inventory["log"]==1,inventory
        pg.wait_for_timeout(1500)
        assert not turns,turns
        print("PASS actual tree mission: 1 real log, verified completion, zero /api/turn calls and verified resident chat.")
    finally:
        if pg.locator("#lbw-run").is_visible() and "Pause" in pg.locator("#lbw-run").inner_text():pg.locator("#lbw-run").click()
        b.close()
