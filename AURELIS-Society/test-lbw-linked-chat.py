
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="msedge",headless=True)
    page=browser.new_page()
    chats=[]; turns=[]; writes=[]
    page.route("**/api/memory/event",lambda r:(writes.append(r.request.post_data_json),r.fulfill(json={"saved":True})))
    def chat(r):
        call=r.request.post_data_json;chats.append(call)
        state=call["state"]
        reply=f'I am here at {state.get("position")}.' if not state.get("last_action") else "The game confirms: "+state["last_action"]
        r.fulfill(json={"reply":reply,"verified":True})
    page.route("**/api/lbw/chat",chat)
    def move(r):
        args=r.request.post_data_json;turns.append(args)
        if len(turns)==1:r.fulfill(json={"choice":args["options"].index("Walk north")})
    page.route("**/api/turn",move)
    try:
        page.goto("http://127.0.0.1:8765/")
        page.evaluate("() => {people=people.slice(0,1);}")
        page.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        input=page.get_by_role("textbox",name="Chat message")
        page.get_by_role("combobox",name="Chat recipient").select_option(label="Mira")
        send=page.get_by_role("button",name="Send",exact=True)
        task=page.get_by_role("button",name="Send as task",exact=True)
        expect(task).to_be_enabled(timeout=17000)
        input.fill("Where are you?")
        send.click()
        expect(page.locator("#lbw-chat-status")).to_have_text("1 reply.")
        one=chats[0];before=one["state"]
        assert one["resident_id"]=="society:resident-0" and one["name"]=="Mira",one
        assert before["availability"]=="current" and before["inventory"]["berries"]==2 and before["health"]==10,before
        assert before["running"] is False and not turns
        input.fill("Walk north one block")
        task.click()
        expect(page.locator("#lbw-chat-status")).to_contain_text("Assigned, not completed: Mira")
        assert len(chats)==1 and not turns
        assert writes[-1]["id"]=="society:resident-0"
        page.locator("#lbw-run").click()
        expect(page.locator("#lbw-events")).to_contain_text("Mira: Moved north.",timeout=15000)
        page.locator("#lbw-run").click()
        input.fill("What did you just do?")
        send.click()
        expect(page.locator("#lbw-chat-log")).to_contain_text("The game confirms: Moved north.")
        expect(page.locator("#lbw-chat-log")).to_contain_text("Where are you?")
        two=chats[1]
        assert two["resident_id"]==one["resident_id"]==writes[0]["id"] and not turns
        assert two["state"]["availability"]=="current" and two["state"]["running"] is False
        assert two["state"]["last_action"]=="Moved north." and two["state"]["position"]["z"]==before["position"]["z"]-1,two
        assert "Where are you?" in str(two["history"])
        print("PASS actual same agent paused snapshots, separate chat→task produced real movement, verified state and old conversation reach next local chat request")
    finally:
        if page.locator("#lbw-run").is_visible() and "Pause" in page.locator("#lbw-run").inner_text():page.locator("#lbw-run").click()
        browser.close()
