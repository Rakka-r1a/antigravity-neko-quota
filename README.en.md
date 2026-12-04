# Antigravity Neko Quota

English | [中文](README.md)

**Author: Rakka-r1a · Source available for noncommercial purposes · Preserve attribution and source in derivatives and redistribution**

A Gemini catgirl quota companion for Antigravity. It appears near the host window's bottom-left corner, reads quota in the background, and shows a thought bubble when you release the character after a click.

![Companion showing explicitly labeled demo data](docs/quota-demo.png)

> The screenshot uses demo data, not a real account. Character art and screenshots have a different license from the code.

## Features

- Transparent mouthless chibi bust with half-lidded eyes, brighter silky hair, luminous skin and gleaming crystal accessories.
- Follows the Antigravity window; drag, dock left/right, and remember position and facing.
- Press to squash and play the first sound. The character stays squashed while dragging, then rebounds with the second sound on release. Releasing a click shows the quota. Sound can be muted or adjusted.
- Separate character and bubble scaling from 60% to 250%, preserving the upstream oval proportions. The complete canvas shrinks uniformly when the host is too small.
- Release the character to show quota. Click the character again or click the bubble body to hide it directly. Quotes have a separate settings action. The bubble expires after about three seconds, even if settings or a held-pointer state remain active.
- Shows Antigravity's five-hour and weekly limits on separate pages for Gemini and Claude / GPT. Labels individual model values as legacy data when the host does not provide a quota summary.
- Refreshes every 60 seconds by default, retrying failed connections every five seconds. Failed reads show a connection error or explicitly marked last-known data, never invented quota.
- Right-click the character or use its settings button. Grouped settings close after the pointer stays outside the panel and trigger for about 450 ms; returning cancels dismissal. Slider drags remain active until release. Keyboard interaction is protected.
- Also exposes an MCP Apps view for supported Antigravity chat/sidebar surfaces.

## Install on Windows

Requirements: Antigravity installed and signed in, Python 3.10+, Node.js 22.12+, and Git. `python`, `npm` and `git` must work in your terminal.

Run in PowerShell. The target directory must not already exist:

```powershell
git clone https://github.com/Rakka-r1a/antigravity-neko-quota.git "$env:USERPROFILE\.gemini\config\plugins\neko-quota"
Set-Location "$env:USERPROFILE\.gemini\config\plugins\neko-quota"
npm ci --omit=dev
npx install-electron --no
```

Reopen Antigravity and ensure the local `neko-quota` plugin is enabled. The native companion starts when its MCP server loads. You can also ask Antigravity to open the catgirl quota widget.

A prebuilt page is committed, so regular installation requires no build. `npx install-electron --no` downloads the Electron runtime so the companion can start directly.

For the MCP view alone, skip Electron installation and set `NEKO_DISABLE_DESKTOP=1` in the MCP server environment. Set `NEKO_PYTHON` to the full Python executable path if needed.

## Install on macOS

Install and sign in to Antigravity 2.0, and have Python 3.10+, Node.js 22.12+, and Git available. Use native Apple Silicon or Intel builds of Python and Node.js.

```sh
plugin_dir="$HOME/.gemini/config/plugins/neko-quota"
mkdir -p "$(dirname "$plugin_dir")"
git clone https://github.com/Rakka-r1a/antigravity-neko-quota.git "$plugin_dir"
cd "$plugin_dir"
python3 -m venv .venv
.venv/bin/python3 -m pip install pyobjc-framework-Quartz pyobjc-framework-Cocoa
npm ci --omit=dev
npx install-electron --no
```

For an existing Git installation, run `git pull --ff-only` in the plugin directory, then run the commands starting at `python3 -m venv .venv`. Reopen Antigravity and make sure the plugin is enabled. The MCP launcher prefers the local `.venv`, and quota comes from Antigravity's local service.

If Antigravity launched from Finder cannot find Node, run `command -v node` in your terminal. Put the resulting absolute path in the `command` field of `mcp_config.json`, keep its `args`, and reopen Antigravity.

The macOS companion uses AppKit and Core Graphics to read the foreground application, window owner and bounds. It does not capture screen pixels or read window titles. For the MCP view alone, skip the virtual environment, PyObjC, and Electron, keep Node.js and Python, and disable the desktop companion.

### Update

The settings “更新” (Update) section shows the current version, checks for updates and offers optional automatic updates (off by default). Regular installations first verify the manifest’s independent RSA-3072 / SHA-256 signature using a pinned public key, then download individual files from a pinned commit, verify their SHA-256 hashes and apply them. No ZIP is used. Local settings remain untouched and previous files are retained under the data directory's `updates` folder. Restart the companion from the panel to load the new UI/native runtime; reopen Antigravity to refresh its MCP server code. Failed checks/downloads show a retry message. Git checkouts only check versions and defer installation to Git to protect development changes.


For a Git installation, run `git pull --ff-only` in the plugin directory, install the dependencies for your platform and run `npx install-electron --no`, then reopen Antigravity. Settings are stored separately and need not be cleared. If an existing installation is not a Git checkout, inspect the new version in a separate directory rather than overwriting local changes.

## Preview and development

```powershell
npm ci
npm run build
python preview.py
```

Open the randomly allocated loopback URL printed in the terminal. The plain URL reads real local quota; add `?demo=1` for explicitly labeled sample data. The bubble starts hidden: click the character to open it. A regular browser preview does not provide native desktop dragging or host tracking. Double-clicking source HTML is not a complete plugin preview.

```powershell
npm test
$env:CHROME_PATH = 'C:\path\to\chrome.exe'
npm run test:ui
```

The Python suite checks quota parsing, loopback restrictions, settings validation and the actual stdio MCP protocol. Headless Chromium checks press/release, timed hiding, scaling, settings gestures, pagination and mirroring. `CHROME_PATH` may also point to Edge. Tests use isolated temporary state instead of your settings.

| Path | Purpose |
| --- | --- |
| `server.py`, `quota_backend.py` | stdio MCP and local quota retrieval |
| `desktop/`, `desktop_start.py` | Transparent window, host tracking, isolated bridge |
| `src/`, `build.cjs` | UI sources and reproducible build |
| `ui/app-v3.html` | Prebuilt page with embedded image, audio and script |
| `assets/` | Character, original audio and attribution |

## Local data and privacy

- Queries Antigravity's local `RetrieveUserQuotaSummary` and `GetUserStatus` endpoints. It does not call a generation model.
- Obtains the loopback port and CSRF token from host-provided environment or current language-server discovery files. Tokens are not sent to the renderer or committed. Responses contain only model quotas, reset times and Credits, excluding account names, emails, plan names and subscription tiers. Local requests carrying CSRF tokens reject all HTTP redirects.
- No telemetry, account uploads or cloud synchronization. UI assets are embedded. Checking/installing updates contacts only this fixed public GitHub repository and does not send local account status.
- Settings and native logs use `PLUGIN_DATA`, falling back to `%USERPROFILE%\.gemini\antigravity\plugin_data\neko-quota`. Browser previews use their own localStorage.
- To reuse Electron, set `NEKO_ELECTRON`, or write `{"electron":"C:/path/to/electron.exe"}` into `runtime.json` in the data directory. Keep this private configuration out of Git.

## Compatibility and limits

Native tracking supports Windows and macOS. On macOS, automatic quota discovery requires the local service discovery file written by Antigravity 2.0. The host may change these interfaces, and the widget shows a disconnected state if it cannot read quota. The page targets modern Chromium.

Bottom-left means the **Antigravity window's client area**, not a permanently topmost desktop pet. With multiple host instances, it prioritizes the visible/active main window; there is no account or window picker. Reopen the plugin/host after changing running native code.

## Credits and licenses

- **Starting with 1.4.2, the project author’s original code, documentation, logo and synthesized audio: PolyForm Noncommercial 1.0.0**. Only noncommercial-purpose permission is granted. Preserve Required Notice lines identifying **Rakka-r1a**, the original repository and upstream authors in derivatives and redistribution. See [LICENSE](LICENSE) and the [official license text](licenses/PolyForm-Noncommercial-1.0.0.txt).
- This is a **noncommercial source-available project**, not an OSI Open Source claim. MIT grants for versions 1.4.1 and earlier remain unchanged; see [legacy MIT license](LICENSE-MIT-legacy.txt). Existing third-party permissions remain unaffected.
- Fixed canvas, bubble geometry, independent scaling and interactions are ported/adapted from [T7moris/GPT-Niang](https://github.com/T7moris/GPT-Niang), commit `6d7dd765ba4703ad5332e252f6420bdf1e88b3be`. Its MIT notices are retained. No dragon character art or upstream audio is shipped. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **Character art and screenshots containing it: CC BY-NC-SA 4.0**. Character design reference: ZipZipPipe; chibi reference: ApprenTice. This is an AI-assisted derivative, not an official Google character. Preserve attribution, use noncommercially, and share adaptations under the same license. See [assets/ATTRIBUTION.md](assets/ATTRIBUTION.md).
- Full licenses for modules embedded in the prebuilt UI: [docs/BUNDLED_LICENSES.txt](docs/BUNDLED_LICENSES.txt).

### Attribution for derivatives

Redistributions must include [NOTICE](NOTICE), applicable licenses and upstream copyright notices. Use a credit such as:

```text
Based on Antigravity Neko Quota by Rakka-r1a.
Original repository: https://github.com/Rakka-r1a/antigravity-neko-quota
Modification author: <your name>
Changes: <describe your modifications>
Original project contributions in this version: PolyForm Noncommercial 1.0.0.
Character art: CC BY-NC-SA 4.0.
Upstream layout/interaction: T7moris/GPT-Niang. Character references: ZipZipPipe / ApprenTice.
```

## Security changes in 1.4.3

- Account identity and subscription names are removed from page and MCP text/structured results, with a second filter at the MCP boundary.
- Local quota requests reject 301/302/303/307/308 redirects so the CSRF header is never forwarded to a redirected origin.
- Update manifests require an independent RSA-3072 / SHA-256 signature verified against a public key pinned in the installed program. Missing or altered signatures are rejected. See [public key](docs/update-signing-public.json). The private key remains on the maintainer’s machine, outside this repository and GitHub.
- Failed updates restore previous files and move newly installed files and remaining temporary files out of the installation into `updates/<commit>/failed-*` under the data directory. User files are not deleted. Receipt-write failures also roll back.
- `package.json` is the single current-version source for the UI and MCP server.

**Trust boundary:** clients through 1.4.2 do not verify signatures. The first upgrade to 1.4.3 must come from a trusted source. After installation and restart, future updates use the pinned verification key. A compromised private key, untrusted initial installer or modified local program is outside what this signature mechanism independently solves. These regression checks are not a complete independent security audit.

### Maintainer releases

Set `NEKO_SIGNING_KEY` to a private PEM outside the checkout, run `npm run build`, and publish both `update-manifest.json` and `update-manifest.sig`. Development builds can run without a private key but unsigned manifests must not be published for automatic installation. Fork maintainers must manage their own signing key and pinned public key.
