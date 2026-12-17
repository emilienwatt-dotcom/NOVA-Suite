#Requires AutoHotkey v2.0
#SingleInstance Force

home := EnvGet("USERPROFILE")
nova := home "\Documents\NOVA-Village"
python := nova "\.venv\Scripts\python.exe"
launcher := nova "\start_nova_apps.py"
terminal := EnvGet("LOCALAPPDATA") "\Microsoft\WindowsApps\wt.exe"
code := EnvGet("LOCALAPPDATA") "\Programs\Microsoft VS Code\Code.exe"
ollama := EnvGet("LOCALAPPDATA") "\Programs\Ollama\ollama.exe"

if A_Args.Length && A_Args[1] = "--check" {
    for targetPath in [python, launcher, terminal, code, ollama] {
        if !FileExist(targetPath) {
            FileAppend("Missing: " targetPath "`n", "*")
            ExitApp(1)
        }
    }
    FileAppend("NOVA, Terminal, VS Code and Ollama paths verified.`n", "*")
    ExitApp(0)
}

#HotIf !WinActive("NOVA Keypad Tester")

NumpadIns::
Numpad0:: {
    global home
    Launch("https://chatgpt.com/", home)
    KeyWait(A_ThisHotkey)
}

NumpadLeft::
Numpad4:: {
    global nova, python, launcher
    if MsgBox("Stop Ollama? Any model replies in progress will be interrupted.", "NOVA Hotkeys", "YesNo Default2") = "Yes" {
        try {
            exitCode := RunWait(Quote(python) " " Quote(launcher) " --stop-ollama", nova, "Hide")
            if exitCode = 0
                TrayTip("Ollama is shutting down.", "NOVA Hotkeys")
            else if exitCode = 3
                MsgBox("No Ollama instance started by keypad 5 is running. Quit the Ollama tray app or stop it from its own terminal.", "NOVA Hotkeys")
            else
                MsgBox("Ollama could not be stopped.", "NOVA Hotkeys")
        } catch as err {
            MsgBox("Ollama could not be stopped. " err.Message, "NOVA Hotkeys")
        }
    }
    KeyWait(A_ThisHotkey)
}

NumpadClear::
Numpad5:: {
    global terminal, ollama, nova, python, launcher
    if OllamaReady() {
        TrayTip("Ollama is already running.", "NOVA Hotkeys")
    } else if FileExist(ollama) {
        Launch(Quote(terminal) " -d " Quote(nova) " " Quote(python) " " Quote(launcher) " --ollama-only", nova)
    } else {
        MsgBox("The Ollama app could not be found.", "NOVA Hotkeys")
    }
    KeyWait(A_ThisHotkey)
}

NumpadRight::
Numpad6:: {
    global home
    Launch("explorer.exe shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", home)
    KeyWait(A_ThisHotkey)
}

NumpadHome::
Numpad7:: {
    global nova, python, launcher
    if MsgBox("Stop the NOVA apps? Save any open Ubuntu work first. Ollama will stay on.", "NOVA Hotkeys", "YesNo Default2") = "Yes" {
        try {
            exitCode := RunWait(Quote(python) " " Quote(launcher) " --stop", nova, "Hide")
            if exitCode = 0
                TrayTip("NOVA is shutting down.", "NOVA Hotkeys")
            else if exitCode = 3
                MsgBox("No stoppable NOVA launcher was found. An older NOVA session must be stopped from the terminal that started it.", "NOVA Hotkeys")
            else
                MsgBox("NOVA could not be stopped.", "NOVA Hotkeys")
        } catch as err {
            MsgBox("NOVA could not be stopped.\`n" err.Message, "NOVA Hotkeys")
        }
    }
    KeyWait(A_ThisHotkey)
}

NumpadUp::
Numpad8:: {
    global nova, python, launcher, terminal, code
    if FileExist(python) && FileExist(launcher) {
        Launch(Quote(terminal) " -d " Quote(nova) " " Quote(python) " " Quote(launcher), nova)
        Launch(Quote(code) " " Quote(nova), nova)
    } else {
        MsgBox("NOVA Village's launcher or Python is missing.", "NOVA Hotkeys")
    }
    KeyWait(A_ThisHotkey)
}

NumpadPgUp::
Numpad9:: {
    global code, home
    Launch(Quote(code), home)
    KeyWait(A_ThisHotkey)
}

#HotIf

OllamaReady() {
    try {
        request := ComObject("WinHttp.WinHttpRequest.5.1")
        request.SetProxy(1)
        request.SetTimeouts(500, 500, 500, 500)
        request.Open("GET", "http://127.0.0.1:11434/api/version", false)
        request.Send()
        return request.Status = 200
    } catch {
        return false
    }
}

Quote(s) => Chr(34) s Chr(34)

Launch(command, cwd) {
    try Run(command, cwd)
    catch as err
        MsgBox("Could not open that shortcut.`n" err.Message, "NOVA Hotkeys")
}
