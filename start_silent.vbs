Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

' Set working directory to the folder where this .vbs file is located
WshShell.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)

' Open the URL in your default browser
WshShell.Run "http://127.0.0.1:8080", 1, False

' Run python app.py silently (0 = hidden window, False = don't wait)
WshShell.Run "cmd /c python app.py", 0, False
