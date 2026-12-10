# One-click VLC on Windows

The MovieBox Explore page sends a URL of the form `movieboxvlc://open?url=<percent-encoded-http-or-https-stream>`. Windows and Edge/Chrome can open it **only after a desktop protocol handler has been registered**. Installing VLC alone doesn't reliably register this custom scheme.

## One-time setup
1. Install the desktop VLC app from https://www.videolan.org/vlc/.
2. Download `install-windows.ps1` from this folder. Review its code.
3. Open **PowerShell**, change to the downloaded file's folder, and run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install-windows.ps1`.
4. Restart the browser, return to MovieBox Web → Watch Now → Select source → **Open in VLC**. If Edge asks permission to open the external app, approve it.

The installer writes a launcher into `%LOCALAPPDATA%\MovieBoxWebVLC\launch.ps1` and registers the scheme under **HKCU** only; it does not request admin rights. The launcher only passes HTTP/HTTPS URLs to a locally installed VLC executable. This is not a media proxy, transcoder, provider resolver, or guarantee that URLs needing cookies, special headers, DRM, or additional resolution will play.

## Removal
Open PowerShell:
```powershell
Remove-Item 'HKCU:\Software\Classes\movieboxvlc' -Recurse -Force
Remove-Item (Join-Path $env:LOCALAPPDATA 'MovieBoxWebVLC') -Recurse -Force
```

For macOS/Linux, the same one-click behavior needs an OS-specific URL handler registered by the user. Until one is provided, use Copy URL in the web app and open the network URL in VLC.

## VLC behavior compared to MovieBox-TUI

The Windows launcher now supplies the same core VLC options as the upstream MovieBox-TUI player:
`--no-one-instance --network-caching=3000 --file-caching=3000 --http-reconnect --adaptive-logic=predictive`.

**Reinstall this helper to apply the change.** A website refresh does not modify an already-installed Windows protocol handler. Run the installer from the updated version of this repository, then restart the browser.

**This is not full MovieBox-TUI playback parity.** MovieBox-TUI also forwards User-Agent/Referer and, for DASH, cookie-authenticated media, and streams requiring extra headers, starts a local StreamRelay process that prepares and serves the video. A browser-only custom protocol handler passing a URL cannot reproduce that behavior. A working local companion with permission checks would be necessary; do not embed sensitive headers, cookies or signed tokens in a public link or static script.

If a video briefly opens VLC and then closes, try a verified direct file first. If it is a DASH manifest, provider-header-dependent URL, or requires a StreamRelay, the Windows URL-only launcher cannot guarantee playback. This behavior is not necessarily a VLC installation failure.
