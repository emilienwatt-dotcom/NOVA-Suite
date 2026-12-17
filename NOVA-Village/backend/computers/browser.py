
from pathlib import Path
import asyncio
import html
import ipaddress
from urllib.parse import urlsplit
from backend.search_provider import SearchUnavailable, public_https_shape, search_basic
from playwright.async_api import async_playwright


# Each agent gets its own separate persistent browser profile.
PROJECT_ROOT = Path(__file__).resolve().parents[2]
COMPUTER_DATA = PROJECT_ROOT / "data" / "agent_computers"


class AgentComputer:
    def __init__(self):
        self.playwright = None
        self.context = None
        self.page = None
        self.agent_id = None
        self.search_page = None
        self.showing_search = False
        self.web_results = []
        self._search_network = {}

    def _context_closed(self):
        """Clear references when the browser window is closed."""
        self.context = None
        self.page = None
        self.agent_id = None
        self.search_page = None
        self.showing_search = False
        self.web_results = []
        self._search_network = {}

    async def start(self, agent_id: str, home_url: str | None = None):
        # Reuse an existing healthy browser for this agent.
        if self.context is not None:
            try:
                pages = self.context.pages

                if self.agent_id == agent_id:
                    if self.page is None or self.page.is_closed():
                        self.page = (
                            pages[0] if pages else await self.context.new_page()
                        )

                    if home_url and self.page.url == "about:blank":
                        await self.page.goto(home_url, wait_until="domcontentloaded", timeout=10000)

                    return {
                        "status": "already_running",
                        "agent_id": agent_id
                    }

                raise RuntimeError("This computer is already in use.")

            except RuntimeError:
                raise
            except Exception:
                # The old browser context has closed or become unusable.
                self._context_closed()

        profile = COMPUTER_DATA / agent_id
        profile.mkdir(parents=True, exist_ok=True)

        if self.playwright is None:
            self.playwright = await async_playwright().start()

        try:
            self.context = await self.playwright.chromium.launch_persistent_context(
                user_data_dir=str(profile),
                channel="chromium", headless=True,
                viewport={"width": 1280, "height": 800}
            )

            self.agent_id = agent_id

            self.page = (
                self.context.pages[0]
                if self.context.pages
                else await self.context.new_page()
            )

            self.context.on("close", lambda: self._context_closed())
            if home_url:
                await self.page.goto(home_url, wait_until="domcontentloaded", timeout=10000)

            return {
                "status": "running",
                "agent_id": agent_id,
                "message": "Agent browser computer started."
            }

        except Exception:
            await self._cleanup()
            raise

    async def _ensure_page(self):
        if self.context is None:
            raise RuntimeError("Start the computer first.")

        try:
            if self.page is None or self.page.is_closed():
                pages = self.context.pages
                self.page = (
                    pages[0] if pages else await self.context.new_page()
                )

            return self.page

        except Exception as error:
            self._context_closed()
            raise RuntimeError(
                "The browser was closed. Start the computer again."
            ) from error

    async def navigate(self, url: str):
        page = await self._ensure_page()

        if not url.startswith(("http://", "https://")):
            raise ValueError("Only HTTP and HTTPS addresses are allowed.")

        await page.goto(
            url,
            wait_until="domcontentloaded",
            timeout=30000
        )

        return {
            "status": "success",
            "url": page.url,
            "title": await page.title()
        }

    async def click(self, selector: str):
        page = await self._ensure_page()
        await page.locator(selector).click()
        return {"status": "success"}

    async def type_text(self, selector: str, text: str):
        page = await self._ensure_page()
        await page.locator(selector).fill(text)
        return {"status": "success"}

    async def read_page(self):
        page = await self._ensure_page()

        return {
            "status": "success",
            "url": page.url,
            "title": await page.title(),
            "content": (await page.locator("body").inner_text())[:12000]
        }

    async def screenshot(self, path: str):
        page = await self._ensure_page()
        await page.screenshot(path=path)
        return {"status": "success", "path": path}

    def preview_page(self):
        if self.showing_search and self.search_page is not None and not self.search_page.is_closed():
            return self.search_page
        return self.page

    async def _guard_result_request(self, route):
        request = route.request
        url = request.url
        if request.method not in {"GET", "HEAD"} or not public_https_shape(url):
            await route.abort()
            return
        host = urlsplit(url).hostname
        if host not in self._search_network:
            try:
                values = await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(host, 443), 2.0)
                allowed = bool(values) and all(ipaddress.ip_address(item[4][0]).is_global for item in values)
            except (OSError, ValueError, TimeoutError):
                allowed = False
            self._search_network[host] = allowed
        if self._search_network[host]:
            await route.continue_()
        else:
            await route.abort()

    async def _search_view(self):
        if self.search_page is None or self.search_page.is_closed():
            self.search_page = await self.context.new_page()
            await self.search_page.route("**/*", self._guard_result_request)
        return self.search_page

    async def search_public_web(self, query: str):
        await self._ensure_page()
        try:
            results = await asyncio.to_thread(search_basic, query)
        except SearchUnavailable as error:
            return str(error)
        self.web_results = results
        self._search_network.clear()
        self.showing_search = True
        if self.search_page is not None and not self.search_page.is_closed():
            await self.search_page.close()
        self.search_page = None
        page = await self._search_view()
        cards = "".join(
            f'<article><h2>{html.escape(item["title"])}</h2>'
            f'<small>{html.escape(urlsplit(item["url"]).hostname or "")}</small>'
            f'<p>{html.escape(item["excerpt"])}</p></article>'
            for item in results
        )
        await page.set_content(
            '<!doctype html><meta charset="utf-8"><title>Nova Web Search</title>'
            '<style>body{font:16px system-ui;background:#0e1829;color:#e8f2ff;margin:28px}'
            'article{padding:14px 20px;margin:12px 0;background:#18273f;border-radius:12px}'
            'h2{font-size:20px;margin:0;color:#b1eafa}small{color:#a9bccf}'
            'p{line-height:1.55}header{color:#96d6e6}</style>'
            '<header>NOVA / WEB SEARCH · TAVILY BASIC</header>'
            f'<h1>{html.escape(query)}</h1>'
            '<p>Use the result buttons next to the preview to open a page.</p>'
            + (cards or '<p>No results found.</p>'),
            wait_until="domcontentloaded",
        )
        return f"Tavily found {len(results)} result{'s' if len(results) != 1 else ''}. Choose one beside the preview."

    async def open_search_result(self, result_id: str):
        item = next((entry for entry in self.web_results if entry["id"] == result_id), None)
        if item is None:
            return None
        await self._ensure_page()
        page = await self._search_view()
        self._search_network.clear()
        self.showing_search = True
        try:
            response = await page.goto(item["url"], wait_until="domcontentloaded", timeout=8500)
        except Exception:
            return "I couldn’t load that page. You can open the link in your browser."
        if response is None or response.status >= 400:
            return "The site didn’t load the requested page. It may require a human check or sign-in."
        if await page.locator('iframe[src*="captcha"],form[action*="challenge"],[id*="captcha"]').count():
            return "The site requires a human check. I haven’t completed it."
        return "Opened the selected result in the agent preview."

    async def screenshot_bytes(self):
        page = self.preview_page()
        if page is None or page.is_closed():
            raise RuntimeError("Start the computer first.")
        return await page.screenshot(type="jpeg", quality=72)

    async def _cleanup(self):
        if self.context is not None:
            try:
                await self.context.close()
            except Exception:
                pass

        self._context_closed()

        if self.playwright is not None:
            try:
                await self.playwright.stop()
            except Exception:
                pass

        self.playwright = None

    async def stop(self):
        await self._cleanup()
        return {"status": "stopped"}


# Legacy instance; ComputerManager creates individual instances.
cambo_computer = AgentComputer()
