# NOVA Society / AURELIS

A small local society simulation, separate from NOVA Village and NOVA From Zero.
It uses the Python standard library and models already installed in Ollama.
No new packages, paid API, or account required.

## Start on Windows

From this folder in PowerShell:

    & ..\NOVA-Village\.venv\Scripts\python.exe .\server.py

Open http://127.0.0.1:8765/ in Edge. Leave the terminal open. Ctrl+C stops the server.
Ollama is needed only for Live mode. Select Demo for scripted offline turns.
No models are downloaded automatically.

## Play

* Trigger **Broken door**, **Storm**, **Flooded crossing**, or **Shop shortage**.
* **Run World** advances residents in turn; **One Turn** advances a single resident.
* **Pause** stops future turns and discards a pending choice. If a walk has already started,
  the walk can finish. **Reset** restores the initial world.
* Mira uses qwen3:4b, Rowan uses llama3.2:3b, and Sol uses gemma3:1b.
  They take turns, and each has separate needs, money, inventory, and short memory.
* The game rules, not the language model, changes currencies, supplies and shelter.
  The world is session-only and resets when the page reloads.
* Walking uses a simple path graph. A flood closes the east crossing; residents can
  still use the west crossing. Storms and water are simplified game states, not a
  fluid simulation. Cars and the river are scenery. There is no real shopping.

Add up to six total villagers. While paused, click a villager then **Edit villager** to change their name, model, home base, or personality and goals. The default roster can be edited too. Profile changes are saved in this browser and do not reset live inventory. Home changes affect future destinations and the next reset, not current position. Qwen3 8B can be selected if already installed in Ollama. Click a villager to follow their map marker and read their recent moves; reset keeps the roster but clears the simulation.

Use **3D view** to see blocky villager bodies, orbit the neighbourhood, or follow a selected villager. Switch back to **2D map** anytime. **Give a task** sets an optional live-model goal for one villager or everyone; game actions stay limited to what the prototype supports. Villagers can earn game money through daily shifts or repairs.

South Commons adds the Lumber Yard, orchard, and two buildable lots. Plan a house under **South Commons construction**, then give a live villager a task or run Demo mode. No model purchase or download is needed. The yard sells wood at $2 or pays in wood for one shift per day. Construction consumes three wood in two stages. Finished homes appear in both views and act as shelter.

Use **Aurelis City** / **AICiv Survival** at the top to switch worlds without refreshing. Switching away pauses the city without clearing its state. AICiv needs its own local services and receives only the visible roster names, model tags, and traits, not city progress.

### Restart AICiv after reboot

In PowerShell, from the AURELIS-Society folder:

    & ..\NOVA-Village\.venv\Scripts\python.exe ..\AICiv-NOVA\start-aiciv.py

The launcher only starts the two local AICiv services and does not start Ollama.
Open the Society page, select **AICiv Survival**, then use **Start villagers**.
Use **Stop villagers** to stop decisions, or switch back to **Aurelis City**.
AICiv's world clock may continue without villagers. Ollama stays off until you start it separately.
