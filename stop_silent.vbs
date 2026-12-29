Set objWMIService = GetObject("winmgmts:\\.\root\cimv2")
Set colProcesses = objWMIService.ExecQuery("SELECT * FROM Win32_Process WHERE Name = 'python.exe' OR Name = 'pythonw.exe'")

stopped = False
For Each objProcess In colProcesses
    If Not IsNull(objProcess.CommandLine) Then
        If InStr(1, objProcess.CommandLine, "app.py", vbTextCompare) > 0 Then
            objProcess.Terminate()
            stopped = True
        End If
    End If
Next

If stopped Then
    MsgBox "Feather Fighter stopped.", vbInformation, "Server Stopped"
Else
    MsgBox "Feather Fighter server NOT running.", vbExclamation, "Not Running"
End If
