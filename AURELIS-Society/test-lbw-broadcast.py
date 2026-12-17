
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="msedge",headless=True)
    page=browser.new_page(viewport={"width":1360,"height":850})
    hold=[]; saved=[]
    page.route("**/api/memory/event",lambda r:(saved.append(r.request.post_data_json),r.fulfill(json={"saved":True})))
    page.route("**/api/turn",lambda route:hold.append(route))
    try:
        page.goto("http://127.0.0.1:8765/")
        page.evaluate("""() => {people=people.slice(0,2);window.broadcastEvents=[];
          window.addEventListener('message',e=>{if(e.origin==='http://127.0.0.1:8782')broadcastEvents.push(e.data);});}""")
        page.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        expect(page.get_by_role("button",name="Assign to all",exact=True)).to_be_enabled(timeout=18000)
        page.get_by_role("button",name="Start villagers",exact=True).click()
        def wait_for_requests(n):
            for _ in range(150):
                if len(hold)>=n:return
                page.wait_for_timeout(80)
            assert False, ("Missing request",n,page.locator("#lbw-status").inner_text())
        wait_for_requests(1)
        original=hold[0].request.post_data_json
        page.locator("#lbw-task").fill("Gather something together")
        page.get_by_role("button",name="Assign to all",exact=True).click()
        expect(page.locator("#lbw-task-status")).to_contain_text("All 2 villagers: Gather something together")
        hold[0].fulfill(json={"choice":next((i for i,s in enumerate(original["options"]) if s.startswith("Walk")),0)})
        wait_for_requests(2)
        assert not page.evaluate("broadcastEvents.some(x=>x.kind==='lbw-result')")
        updated=[]
        for i in (1,2):
            wait_for_requests(i+1)
            req=hold[i].request.post_data_json
            assert "Gather something together" in req["state"]
            assert len(req["options"])<=12
            option=next(j for j,s in enumerate(req["options"]) if s.startswith("Gather") or s.startswith("Walk"))
            updated.append(req["memory_id"])
            hold[i].fulfill(json={"choice":option})
        assert len(set(updated))==2,updated
        page.wait_for_function("new Set(broadcastEvents.filter(x=>x.kind==='lbw-result').map(x=>x.taskId)).size===2")
        results=page.evaluate("broadcastEvents.filter(x=>x.kind==='lbw-result')")
        assert len({r["id"] for r in results})==2 and all(r["taskId"] for r in results), results
        requests=[x for x in saved if x["role"]=="user"]
        assert len({x["id"] for x in requests})==2,requests
        expect(page.get_by_role("button",name="Assign",exact=True)).to_be_enabled()
        print("PASS broadcast fresh per-villager tasks, stale decision ignored, distinct verified results and memory entries, individual Assign intact:",results)
    finally:
        if page.locator("#lbw-run").is_visible() and "Pause" in page.locator("#lbw-run").inner_text():
            page.locator("#lbw-run").click()
        browser.close()
