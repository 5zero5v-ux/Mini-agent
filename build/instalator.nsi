; Instalator Mini-Agenta (NSIS). Budowany przez build/zbuduj-instalator.sh – działa na Linuksie bez Wine.
; Wymaga: -DSRC=<win-unpacked> -DOUTFILE=<plik.exe> -DICON=<ikona.ico> -DVERSION=<x.y.z>
Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!include "MUI2.nsh"

!define APPNAME "Mini-Agent"
!define EXE "Mini-Agent.exe"
!define UNINST "Odinstaluj Mini-Agenta.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}"

Name "${APPNAME}"
OutFile "${OUTFILE}"
; Stały katalog w profilu użytkownika: bez uprawnień administratora, bezpieczna deinstalacja.
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
RequestExecutionLevel user
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1045 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1045 "FileDescription" "Instalator Mini-Agenta – awatara na pulpit"
VIAddVersionKey /LANG=1045 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1045 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1045 "LegalCopyright" ""

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Mini-Agent chodzi po pulpicie, tańczy do techno i rozmawia po kliknięciu.$\r$\n$\r$\nInstalacja trafi do:$\r$\n$INSTDIR$\r$\n$\r$\nUstawienia i muzyka będą w %APPDATA%\Mini-Agent."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Uruchom Mini-Agenta"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Polish"

Section "Instalacja"
  ; zamknij działającą kopię, żeby pliki nie były zablokowane
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  ; poprzednia nazwa: Mini-Marek – zamknij i usuń starą instalację (ustawienia przenosi aplikacja)
  nsExec::Exec 'taskkill /F /IM "Mini-Marek.exe"'
  Sleep 600
  RMDir /r "$LOCALAPPDATA\Programs\Mini-Marek"
  Delete "$DESKTOP\Mini-Marek.lnk"
  Delete "$SMPROGRAMS\Mini-Marek.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Mini-Marek"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Mini-Marek"
  SetOutPath "$INSTDIR"
  File /r "${SRC}/*.*"
  WriteUninstaller "$INSTDIR\${UNINST}"

  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\${UNINST}"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" 320000
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Sleep 600
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  ; autostart ustawiany z menu w zasobniku
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "local.minimarek.awatar"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Mini-Agent"
  DeleteRegKey HKCU "${UNKEY}"
  ; $INSTDIR to zawsze %LOCALAPPDATA%\Programs\Mini-Agent (brak wyboru katalogu)
  RMDir /r "$INSTDIR"
  ; Ustawienia w %APPDATA%\Mini-Agent zostają – można je usunąć ręcznie.
SectionEnd
