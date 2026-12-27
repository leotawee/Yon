; Yon NSIS hooks: add "Send to → Yon" to Explorer's context menu, and remove
; the login entry on uninstall.
; Explorer runs `yon.exe <files…>`; the running instance receives them via
; the single-instance plugin and asks which device to send to.

!macro NSIS_HOOK_POSTINSTALL
  CreateShortcut "$APPDATA\Microsoft\Windows\SendTo\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"

  ; IGMPLevel 0/1 (some "network tweak" scripts) stops Windows receiving
  ; multicast, so Yon finds no computers. It is a machine-wide setting: change it
  ; only after a yes, through one UAC prompt (the installer itself is per-user).
  ; Silent and updater (passive) installs never ask; the app warns instead.
  ClearErrors
  ReadRegDWORD $0 HKLM "SYSTEM\CurrentControlSet\Services\Tcpip\Parameters" "IGMPLevel"
  ${IfNot} ${Errors}
  ${AndIf} $0 < 2
  ${AndIf} $PassiveMode <> 1
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "Windows has IP multicast turned off, so ${PRODUCTNAME} can't find other computers on your network.$\r$\n$\r$\nTurn it on now? Windows will ask for administrator permission." /SD IDNO IDNO +2
    ExecShellWait "runas" "powershell.exe" '-NoProfile -Command "Set-NetIPv4Protocol -IGMPLevel 2"' SW_HIDE
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$APPDATA\Microsoft\Windows\SendTo\${PRODUCTNAME}.lnk"
  ; "Open Yon when I log in" (Settings) lives in this value; don't leave it behind.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
!macroend
