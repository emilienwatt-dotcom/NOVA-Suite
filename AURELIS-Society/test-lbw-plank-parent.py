
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="msedge",headless=True)
    pg=b.new_page()
    turns=[];writes=[]
    pg.route("**/api/memory/event",lambda r:(writes.append(r.request.post_data_json),r.fulfill(json={"saved":True})))
    pg.route("**/api/turn",lambda r:(turns.append(r.request.post_data_json),r.fulfill(status=503,json={"error":"Isolated no-model test"})))
    try:
        pg.goto("http://127.0.0.1:8765/")
        pg.evaluate("() => {people=people.slice(0,1);}")
        pg.get_by_role("button",name="Little Block Wilderness",exact=True).click()
        expect(pg.locator("#lbw-run")).to_be_enabled(timeout=17000)
        options=pg.evaluate("""() => {
           const p={x:0,y:2,z:0}, id='synthetic-test';
           const observation=parseBlockObservation({position:p,nearby:[],exits:{east:{x:1,y:2,z:0},south:{x:0,y:2,z:1}},
              hunger:8,health:9,monsters:[{distance:1.5,direction:'north'}],
              tactics:{saferExits:[{direction:'south',distance:4}],reachableResources:['log'],canForage:false},
              recentActions:[{action:{type:'move',direction:'east'},result:'That direction is blocked.'}]});
           wilderness.attempts.set(id,[{action:{type:'move',direction:'east'},result:'That direction is blocked.',position:p,taskId:null}]);
           const opts=adaptedBlockOptions({id,observation,taskId:null},null);
           return {opts, observation};
        }""")
        assert not any(row.get("direction")=="east" for row in options["opts"]),options
        assert any(row.get("direction")=="south" for row in options["opts"]),options
        assert options["observation"]["threats"][0]["direction"]=="north"
        pg.get_by_role("textbox",name="Chat message").fill("get one plank")
        pg.get_by_role("button",name="Send",exact=True).click()
        expect(pg.locator("#lbw-task-status")).to_contain_text("Craft 1 plank")
        pg.locator("#lbw-run").click()
        expect(pg.locator("#lbw-events")).to_contain_text("Mira: Gathered log.",timeout=55000)
        expect(pg.locator("#lbw-events")).to_contain_text("Mira: Crafted 4 planks from one log.",timeout=15000)
        expect(pg.locator("#lbw-chat-log")).to_contain_text("The game confirmed this task is complete: Craft 1 plank.",timeout=10000)
        child=pg.frame(url=lambda u:":8782/" in u)
        inv=child.evaluate("JSON.parse(localStorage.getItem('lbw-society-agents-v1'))['society:resident-0'].inventory")
        assert inv.get("log",0)==0 and inv.get("planks")==4,inv
        assert not turns,turns
        print("PASS transcript’s ‘get one plank’: real tree logged, real 4-plank batch, verified chat, no model turns. Tactical feedback suppresses synthetic blocked option and preserves available alternatives.")
    finally:
        if pg.locator("#lbw-run").is_visible() and "Pause" in pg.locator("#lbw-run").inner_text():pg.locator("#lbw-run").click()
        b.close()
