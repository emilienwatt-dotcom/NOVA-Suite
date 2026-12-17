
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="msedge",headless=True)
    page=browser.new_page(viewport={"width":1360,"height":850})
    page.on("pageerror",lambda exc:print("PAGE ERROR",exc))
    page.on("console",lambda msg:print("CONSOLE ERROR",msg.text) if msg.type=="error" else None)
    hold=[]
    page.route("**/api/memory/event",lambda route:route.fulfill(json={"saved":True}))
    page.route("**/api/turn",lambda route:hold.append(route))
    try:
        page.goto("http://127.0.0.1:8765/")
        page.evaluate("() => { people=[people[2]]; window.lbwTest=[]; window.addEventListener('message',e=>{if(e.origin==='http://127.0.0.1:8782')lbwTest.push(e.data);}); }")
        page.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        expect(page.get_by_role("button",name="Start villagers")).to_be_enabled(timeout=20000)
        follow=page.get_by_role("combobox",name="Spectator camera")
        expect(follow.locator("option").first).to_have_text("Free camera")
        follow.select_option(label="Follow Sol")
        follow.select_option(label="Free camera")
        page.get_by_role("button",name="Start villagers").click()
        for _ in range(150):
            if hold: break
            page.wait_for_timeout(80)
        assert hold,"initial local decision never arrived"
        request=hold[0].request.post_data_json
        print("INITIAL OPTIONS",request["options"])
        assert "Current player task" not in request["state"]
        page.locator("#lbw-task").fill("Explore around camp")
        page.get_by_role("button",name="Assign",exact=True).click()
        expect(page.locator("#lbw-task-status")).to_contain_text("Explore around camp")
        # An older pending answer arrives AFTER a new task.
        choice=next((i for i,s in enumerate(request["options"]) if s.startswith("Walk")),0)
        hold[0].fulfill(json={"choice":choice})
        for _ in range(150):
            if len(hold)>=2: break
            page.wait_for_timeout(80)
        assert len(hold)>=2,"task did not trigger new decision"
        assert not page.evaluate("lbwTest.some(x=>x.kind==='lbw-result')"), page.evaluate("lbwTest")
        priority=hold[1].request.post_data_json
        assert "Explore around camp" in priority["state"] and "Sol" in priority["state"]
        print("PRIORITY OPTIONS",priority["options"])
        choice=next(i for i,s in enumerate(priority["options"]) if s.startswith("Walk") or s.startswith("Gather"))
        hold[1].fulfill(json={"choice":choice})
        page.wait_for_function("lbwTest.some(x=>x.kind==='lbw-result')",timeout=15000)
        print("CHILD RESULTS",page.evaluate("lbwTest.filter(x=>x.kind==='lbw-result')"))
        expect(page.locator("#lbw-events")).to_contain_text("Sol:")
        expect(page.locator("#lbw-task-status")).to_contain_text("Explore around camp")
        page.get_by_role("button",name="Pause villagers").click()
        expect(page.get_by_role("button",name="Start villagers")).to_be_enabled()
        assert "paused" in page.locator("#lbw-status").inner_text().lower()
        page.get_by_role("button",name="Aurelis City",exact=True).click()
        expect(page.locator("#city-world")).to_be_visible()
        expect(page.locator("#lbw-world")).to_be_hidden()
        page.get_by_role("button",name="AICiv Survival",exact=True).click()
        expect(page.locator("#aiciv-world")).to_be_visible()
        print("PASS integrated world: camera, old decision cancellation, priority task, verified action log, pause, preserved city and AICiv tabs.")
    finally:
        if page.locator("#lbw-run").is_visible() and "Pause" in page.locator("#lbw-run").inner_text():page.locator("#lbw-run").click()
        browser.close()
