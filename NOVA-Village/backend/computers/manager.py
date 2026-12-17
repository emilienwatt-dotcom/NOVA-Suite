
from backend.computers.browser import AgentComputer


class ComputerManager:
    def __init__(self):
        self.computers = {}

    def get_computer(self, agent_id: str):
        if agent_id not in self.computers:
            self.computers[agent_id] = AgentComputer()

        return self.computers[agent_id]

    async def start(self, agent_id: str, home_url: str | None = None):
        computer = self.get_computer(agent_id)
        return await computer.start(agent_id, home_url)

    async def stop(self, agent_id: str):
        computer = self.computers.get(agent_id)

        if not computer:
            return {"status": "not_running"}

        return await computer.stop()

    def status(self, agent_id: str):
        computer = self.computers.get(agent_id)
        running = computer is not None and computer.page is not None and not computer.page.is_closed()

        return {
            "agent_id": agent_id,
            "status": "running" if running else "stopped",
            "running": running,
            "url": computer.page.url if running else None
        }

    async def navigate(self, agent_id: str, url: str):
        computer = self.get_computer(agent_id)
        return await computer.navigate(url)

    async def click(self, agent_id: str, selector: str):
        computer = self.get_computer(agent_id)
        return await computer.click(selector)

    async def type_text(self, agent_id: str, selector: str, text: str):
        computer = self.get_computer(agent_id)
        return await computer.type_text(selector, text)

    async def read_page(self, agent_id: str):
        computer = self.get_computer(agent_id)
        return await computer.read_page()

    async def screenshot(self, agent_id: str, path: str):
        computer = self.get_computer(agent_id)
        return await computer.screenshot(path)

    async def screenshot_bytes(self, agent_id: str):
        computer = self.get_computer(agent_id)
        return await computer.screenshot_bytes()


computer_manager = ComputerManager()