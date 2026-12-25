# The installed version

A small window around the same game that lives in `public/duels/play`.
To build the Windows installer: copy `public/duels/play` here as `game/`, put `build/icon.png` in it, then
`npm install` and `npm run dist`. The finished `Blood of Icetear Setup.exe` lands in `dist/`.
On anything other than Windows, electron-builder needs Wine, or its built-in uninstaller reader switched on.
