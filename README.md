# NOVA Suite

A collection of local AI projects and simulations for Windows. GitHub hosts the source, not a live deployment. The apps stay on the computer running them.

| Project | Folder | Local URL |
|---|---|---|
| NOVA AI Village | `NOVA-Village` | http://127.0.0.1:8000/ |
| NOVA From Zero | `NOVA-From-Zero` | http://127.0.0.1:5000/ |
| NOVA Society / AURELIS | `AURELIS-Society` | http://127.0.0.1:8765/ |
| NOVA City | `NOVA-City/NOVA-Society-v4` | http://127.0.0.1:8796/ |
| Little Block Wilderness | `Little-Block-Wilderness-Enhanced/little-block-wilderness-terra-main` | http://127.0.0.1:8782/ |
| NOVA Remote | `NOVA-remote-controller/live` | http://127.0.0.1:8795/ |
| NOVA Hotkeys | `NOVA-Hotkeys` | Windows desktop, AutoHotkey v2 |

## Windows setup

Run from the checkout root in PowerShell with a Python release supported by your PyTorch installation:

```powershell
py -3 -m venv .\NOVA-Village\.venv
& .\NOVA-Village\.venv\Scripts\python.exe -m pip install -r .\NOVA-Village\requirements.txt
py -3 -m venv .\NOVA-From-Zero\.venv
& .\NOVA-From-Zero\.venv\Scripts\python.exe -m pip install -r .\NOVA-From-Zero\requirements.txt
& .\NOVA-Village\.venv\Scripts\python.exe .\NOVA-Village\start_nova_apps.py
```

The launcher starts the four main apps and the bundled Wilderness server. Ctrl+C stops services started by that launcher. Install Ollama and choose your own local model to use model features; the launcher does not download or run models automatically. A fresh From Zero checkout initializes an untrained network. Add your own training and benchmark files locally. Start NOVA Remote separately with `py -3 server.py` in its `live` folder. Its desktop link opens Google Chrome Remote Desktop; the repo does not provide internet access to anyone's PC. The keypad script defaults to the NOVA layout under Documents; adjust its paths if your checkout is elsewhere.

### Wilderness renderer

The game includes the original Three.js renderer locally with its MIT license notice. No npm setup is needed to play.

### Not included

This source snapshot does not contain API keys, agent chats, saves, training material, model weights, binaries, or local VM disks. Tavily uses an optional local `TAVILY_API_KEY`. The separately sourced NovaOS frontend and AICiv engine are not redistributed here. Ubuntu desktop UI and integration code are present, but the Ubuntu installation image and QEMU runtime must be set up separately. Keep NOVA services bound to loopback; do not expose them as internet-facing servers. Third-party license notices are in their respective folders. No suite-wide license is implied.
