; Up to 0.3.0 the publisher was "ci", and setup.exe keeps its install folder under the publisher's name. Without
; that folder it cannot run the uninstaller of 0.3.0: "Unable to uninstall!". So take the folder over first.
!define MUI_CUSTOMFUNCTION_GUIINIT KeepInstallFolder

Function KeepInstallFolder
  ReadRegStr $0 HKCU "Software\Companion Intelligence\Companion Avatar" ""
  ReadRegStr $1 HKCU "Software\ci\Companion Avatar" ""
  ${If} $0 == ""
  ${AndIf} $1 != ""
    WriteRegStr HKCU "Software\Companion Intelligence\Companion Avatar" "" $1
    ; Any other folder than the default one was named with /D=, and stays.
    ${If} $INSTDIR == "$LOCALAPPDATA\Companion Avatar"
      StrCpy $INSTDIR $1
    ${EndIf}
  ${EndIf}
FunctionEnd
