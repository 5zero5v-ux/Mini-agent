; Instalator Mini-Marka (NSIS). Budowany przez build/zbuduj-instalator.sh – działa na Linuksie bez Wine.
; Wymaga: -DSRC=<win-unpacked> -DOUTFILE=<plik.exe> -DICON=<ikona.ico> -DVERSION=<x.y.z>
Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!include "MUI2.nsh"

!define APPNAME "Mini-Marek"
!define EXE "Mini-Marek.exe"
!define UNINST "Odinstaluj Mini-Marka.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}"

Name "${APPNAME}"
OutFile "${OUTFILE}"
; Stały katalog w profilu użytkownika: bez uprawnień administratora, bezpieczna deinstalacja.
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
RequestExecutionLevel user
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1045 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1045 "FileDescription" "Instalator Mini-Marka – awatara na pulpit"
VIAddVersionKey /LANG=1045 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1045 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1045 "LegalCopyright" ""

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Mini-Marek chodzi po pulpicie, tańczy do techno i rozmawia po kliknięciu.$\r$\n$\r$\nInstalacja trafi do:$\r$\n$INSTDIR$\r$\n$\r$\nUstawienia i muzyka będą w %APPDATA%\Mini-Marek."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Uruchom Mini-Marka"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Polish"

Section "Instalacja"
  ; zamknij działającą kopię, żeby pliki nie były zablokowane
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Sleep 600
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
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Mini-Marek"
  DeleteRegKey HKCU "${UNKEY}"
  ; $INSTDIR to zawsze %LOCALAPPDATA%\Programs\Mini-Marek (brak wyboru katalogu)
  RMDir /r "$INSTDIR"
  ; Ustawienia w %APPDATA%\Mini-Marek zostają – można je usunąć ręcznie.
SectionEnd
