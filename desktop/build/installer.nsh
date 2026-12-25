; Laptops with two graphics chips: this asks Windows to run this one game on the strong chip. It is the same setting as
; Settings > System > Display > Graphics, for this program only, and uninstalling takes it away again.
!macro customInstall
  WriteRegStr HKCU "Software\Microsoft\DirectX\UserGpuPreferences" "$INSTDIR\Blood of Icetear.exe" "GpuPreference=2;"
!macroend
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\DirectX\UserGpuPreferences" "$INSTDIR\Blood of Icetear.exe"
!macroend
