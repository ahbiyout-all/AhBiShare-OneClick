# AhBi_Share_OneClick v1.6.0

[![Version](https://img.shields.io/badge/version-v1.6.0-4f46e5?style=flat-square)](https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-7%20SP1%20~%2011%2026H2%20(x64)-0284c7?style=flat-square)](#edition-overview)
[![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-docs%2FREADME.md-0f766e?style=flat-square)](docs/README.md)

[한국어](README.md) | **English** · [Download Latest Release](https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/latest) · [Patch Notes](docs/PATCH_NOTES.md) · [Documentation Hub](docs/README.md)

**AhBi_Share_OneClick** is a standalone web & Electron portable desktop utility that solves Windows LAN folder sharing (Host PC), one-click network drive mounting (Client PC), cross-PC SMB policy auto-alignment (Win 10/11), per-location AES-256-GCM configuration profiles with batch apply, Windows 7/8/8.1 legacy OS compatibility bridges & offline `.bat`/`.reg` kit generation, and `<appDir>/backup` encrypted snapshot backup/restore in a single click.

---

## 📦 Edition Overview (`v1.6.0`)

| Deliverable | Target OS | Description |
| :--- | :--- | :--- |
| **`AhBi_Share_OneClick_v1.6.0.exe`** | Windows 10 / 11 (x64) | Standard standalone portable executable (Electron · zero-install USB use) |
| **`AhBi_Share_OneClick-Lite_v1.6.0.exe`** | Windows 10 / 11 (x64, WebView2) | **Tauri v2 WebView2** ultra-lightweight native portable (~6–8 MB single EXE) |
| **`AhBi_Share_OneClick-Lite-Setup_v1.6.0.exe`** | Windows 10 / 11 (x64, WebView2) | **Tauri v2 WebView2** Lite Inno Setup installer (with WebView2 runtime check) |
| **`AhBi_Share_OneClick_Win7_v1.6.0.exe`** | Windows 7 SP1 / 8 / 8.1 (x64) | Legacy OS Electron 21 compatible portable build |
| **`AhBi_Share_OneClick-Setup_v1.6.0.exe`** | Windows 7 ~ 11 (x64) | Standard Electron Inno Setup installer (shortcuts & Windows Firewall rules) |

---

## ✨ Key Features

- **Host PC (1-Click Share Setup)**:
  - Switches network profile to Private, opens Windows Firewall TCP ports `445` and `139` inbound, and starts `LanmanServer`, `FDResPub`, `fdPHost`, and `SSDPSrv`.
  - Supports both **No-Password Easy Mode** and **Account-Authenticated Security Mode** (with 5 one-click numeric-password office presets safe from built-in `Guest` collisions), **2-PC 1:1 Peer Isolation (`single_peer`) & Multi-Peer Office Team Isolation (`multi_peer`)** (auto-generated `ABPeer_*` SAM-safe accounts & strong passwords, per-member `Full`/`Read` permissions & `intendedClientHost` binding, `icacls /inheritance:r` stripping `Everyone`/`Users`/`Authenticated Users`/`Guests`/`Anonymous` down to designated peers + `Administrators` `S-1-5-32-544` + `SYSTEM`, system-path guards, unused peer cleanup, and per-member `ABSHARE://` codes/QR + USB `.portable.json` auto-matching), Win 11 24H2–26H2 coexistence (`forceguest=0`, `accounts /minpwlen:0`, and `EmptyPasswordPolicyToggle` for `LimitBlankPasswordUse`), expiring share timers (`TTL`), and **Open in Explorer (`탐색기에서 열기`) on ActiveShare items to launch UNC paths (`\\IP\Share`) directly**.
- **Client PC (1-Click & Manual Drive Mount)**:
  - Scans `/24` local subnet SMB `445` / NetBIOS hosts (with non-blocking 4s timeout `net view` auth-mode hint inference), supports **all 23 drive letters (`Z:`–`D:`) for simultaneous multi-colleague mounts** plus inline **`Error 1219` multi-user session conflict warnings**, and performs **Smart Auth Detection (`detectSmartShareAuth` & `probeSmbTarget` & `ShareAuthProbeBar`)**: automatic IPv4 `useEffect` probe, 30s TTL cache, in-flight deduplication, idle `IPC$` filtering, one-click conflicting `1219` session cleanup, cross-panel suppression sync, auto-switch to Account Mode, and 1-click undo.
  - Auto-fills portable credentials stored in `AhBiShare_OneClick.portable.json` (AES-256-GCM encrypted, **prioritizing & auto-matching `single_peer`/`multi_peer` entries targeted at the local hostname**), adds **1-click Desktop IP shortcut (`.lnk`) creation (`\\IP` & `\\IP\Share`) and direct `Open IP` (`\\IP` in Explorer) per discovered LAN peer row**, provides **automatic network subnet-change detection & disconnected drive recovery** (1-click reconnect, subnet-mismatch alert, password fill), **multi-source IP/hostname credential resolution, password visibility toggles**, pre-mount `0x80070035`/`1272`/`5`/`58`/`86`/`1219`/`1385` diagnostics, and a **unified Refresh button across all 6 workspace tabs**.
- **Per-Location Profiles & 1-Click Batch Apply (`locations/*.location.json`)**:
  - Saves separate AES-256-GCM encrypted profiles per site (Office, Home, Field), preserves active account-authenticated client mounts/credentials in snapshots, supports `.json` export/import, **automatic subnet-change profile matching banner (`LocationProfileBar`)**, **in-app profile content editing** (with Windows SAM username validation), and **Pre-flight validated 1-click batch apply**.
- **OS Compatibility Matrix (Win 10 ~ Win 11 26H2)**:
  - Detects host-client policy mismatches in real time with **color-coded discrepancy badges**, provides a **10-point Security Rollback Audit Report** (with `LmCompatibilityLevel < 3` remediation), an **Expert Raw Registry Comparison View**, **KB5065426 duplicate Machine SID mitigation (KIR `1517186191=0`)**, **1-click batch auto-alignment**, reboot evaluation, and a **calm 1-line status summary + 4 purpose-focused sub-tabs (`Quick Fix & Overview`, `Host–Client Diff`, `Security Audit & Specials`, `History & Matrix`)** that prioritize 1-click fixes without visual clutter.
- **Legacy OS Sharing & Bidirectional Bridge (Win 7 · 8 · 8.1 ⇄ Win 10 · 11)**:
  - Guided 2-step flow (**Step 1: Main Host PC** / **Step 2: Client PC**) with 1-click SMB 2.1/3.0 unencrypted compatibility bridging, 2-step acknowledged SMB 1.0 control (with Win 7 `mrxsmb10` symmetric rollback), snapshot + `forceguest=0` rollback, `Error 58` diagnostics, Win 7 `HNetCfg.FwPolicy2` detection, **Open in Explorer (UNC)**, **IP shortcut (`.lnk`) & `Open IP` buttons on discovered peers**, and Step 2 recovery actions.
  - Generates pure Windows 7 `cmd.exe`-compatible `.bat` (`upgradedHostGuestUnblock.bat`, `[char]34`-safe quoting, baseline-first-then-backup overlay, locale-independent firewall rules) + UTF-16LE BOM `.reg` 4-file offline USB kits (with `atomicWriteBuffer`) and **Win 10/11 ⇄ Win 7/8 bidirectional JSON data bridging**.
- **Automated Encrypted Backup & Point-in-Time Restore (`<appDir>/backup`) · Daily Logging (`<appDir>/log`)**:
  - Automatically and manually snapshots `.portable.json`, `locations/*.location.json`, and `troubleshootTickets` into `<appDir>/backup/*.backup.json` preserving AES-256-GCM ciphertexts with a **20-snapshot rotation cap (`BACKUP_MAX_SNAPSHOTS = 20`)**.
  - Creates pre-modify, pre-delete, pre-reset, and pre-restore safety backups (skipping identical content hashes), provides a dedicated **`BackupRestoreModal`** from the Top Bar and Logs tab, and writes daily credential-scrubbed UTF-8 BOM logs to `<appDir>/log/`.
- **USB Bidirectional Error Handoff & 3-Step Troubleshooting Wizard ↔ Matrix Sync**:
  - Saves sanitized error tickets (`troubleshootTickets`, with `ABSHARE://` tokens and `/pass:` credentials masked) inside `AhBiShare_OneClick.portable.json`, surfacing a top handoff banner and **3-step interactive wizard** on the matching PC.
  - Uses **`SyncAwarePolicyBadge` (`Policy Matched`)** to reconcile local `OsNetworkPolicyStatus` in real time, automatically marking satisfied steps completed/skipped and staying in bidirectional sync with the OS Compatibility Matrix, HostPanel, and `pendingHostActions`.
- **Korean/English (`ko`/`en`) i18n · In-App License Notices Modal · GitHub Portable Self-Replace**:
  - Auto-detects Windows OS locale (`localeHelper.js`) with instant Top Bar `KO / EN` switching and synchronized backend localized IPC messages.
  - Bundles `LICENSE`, `NOTICE`, and `THIRD-PARTY-NOTICES.md` (`AhBiYout` exclusive MIT copyright) into portable/installer builds with an offline **`LicenseNoticesModal`** viewer.
  - Checks GitHub Releases (REST API + fault-tolerant Atom/`expanded_assets` fallback), verifies official GitHub URLs and Windows PE (`MZ`) headers with cancel-race protection, enforces **USB write-safety (`wx` probes with `exit 4` guard, AV-lock safe `loadPortableData`)**, and **replaces and relaunches the running portable EXE** while preserving all user data.
- **Field-Technician Workflows (`v1.6.0`)**:
  - **Batch Multi-Share & Printer Setup (`BatchFieldSetupModal`)**: Interactive 3-step sub-pipelines, **clean mid-run Cancel (`#btn-batch-cancel`, `'cancelled'` status)**, **Save Queue to `.location.json` Profile (`#btn-batch-save-profile`)**, and collapsible progressive disclosure for secondary probe/printer sections.
  - **Shared Printer & Point and Print (`0x0000011b` / `0x00000709`) Fix (`PrinterSharingModal`)**: One-click `rpc_printer_compat` / `rpc_printer_default` apply & restore, auto-expand on matching RPC errors, inline recovery inside failed batch printer rows, and busy-lock close/`Escape` guards.

---

## 🛠️ Build, Verification & Semantic Versioning

```bash
npm install
npm run dev                  # Vite web dev server (http://localhost:3000)
npm run lint                 # TypeScript type-check (tsc --noEmit)
npm run test:ui              # UI workflow & Point and Print / regex / CSS safety regression tests
npm run build                # Production bundle (dist/, Chromium 106 compatible)
npm run verify               # 29-suite integrity, security, backup, sync, i18n, license, peer isolation, Tauri Lite, field-workflow, subnet sync & audit verifier
npm run electron:build       # Standard portable & NSIS EXE (AhBi_Share_OneClick_v1.6.0.exe)
npm run tauri:build:lite     # Tauri v2 WebView2 ultra-compact Lite portable EXE (AhBi_Share_OneClick-Lite_v1.6.0.exe, ~6–8 MB)
npm run electron:build:lite  # Alias for tauri:build:lite (builds Tauri WebView2 Lite portable EXE)
npm run electron:build:win7  # Windows 7 SP1~8.1 portable EXE (AhBi_Share_OneClick_Win7_v1.6.0.exe)
npm run electron:build:all   # Build Standard (Electron) + Lite (Tauri WebView2) EXEs and compare file sizes
npm run version:bump -- patch --summary "Summary" --note "Detail"  # SemVer sync + patch notes
```

On Windows, running root `build.bat` verifies dependencies, executes `lint` and `verify`, builds Standard (Electron), Lite (Tauri WebView2), and Win 7 (Electron 21) portable EXEs plus Standard & Lite Inno Setup installers (`AhBi_Share_OneClick-Setup_v1.6.0.exe`, `AhBi_Share_OneClick-Lite-Setup_v1.6.0.exe`) with metadata-synced version suffixes, and opens the `release\` output folder.

### Lite Edition (`AhBi_Share_OneClick-Lite_v1.6.0.exe`) Ultra-Compact Tauri WebView2 Architecture
- **Eliminates Bundled Electron/Chromium**: Powered by **Tauri v2 (Rust)** and the Windows 10/11 system **Microsoft Edge WebView2 Runtime**, shrinking the standalone portable EXE from ~140 MB down to **~6–8 MB**. (Windows 7/8.1 continues to be served by the dedicated Electron 21 `Win7` build.)
- **100% Feature & Data Parity**: `src/services/tauriBridgeShim.ts` transparently bridges all 33 Tauri IPC commands onto `window.ahbiShareElectron`, sharing identical `scrypt` + `AES-256-GCM` portable encryption, `ABSHARE://` tokens, 20-cap `<appDir>/backup` snapshots, daily logs, PowerShell 2.0/5.1 execution, LAN discovery, and GitHub portable self-replacement with Standard Electron builds.
- **Self-Contained Portable Execution**: Manifest-elevated (`requireAdministrator`) with embedded legal notices (`LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`) and `upgradedHostGuestUnblock.bat` fallback so the single EXE runs anywhere out of the box.

---

## 📁 Core Repository Layout

```text
├── .github/workflows/release.yml   # Windows x64 5-edition EXE (Rust+Node) CI build & versioned release publishing
├── docs/                           # Documentation hub, patch notes, SemVer policy, release & Blogger docs
├── installer/setup.iss             # Inno Setup multi-file installer script (with Lite WebView2 runtime check)
├── scripts/
│   ├── bump_version.js             # 3-tier SemVer bump + Tauri/Electron metadata & PATCH_NOTES.md auto-sync
│   ├── verify_portable_release.js  # 29-suite integrity, security, backup, sync, i18n, peer isolation, Tauri Lite, field-workflow, subnet sync & audit verifier
│   ├── verify_ui_workflows.js      # UI workflow regression tests (batch cancel, save-to-profile, 0x0000011b, regex & CSS safety)
│   ├── build_lite_exe.js           # Standard (Electron) / Lite (Tauri WebView2) portable build orchestrator
│   ├── build_win7_exe.js           # Windows 7 SP1~8.1 Electron 21 isolated build
│   └── upgradedHostGuestUnblock.bat# Win 11 24H2–26H2 coexistence & blank-password/guest unblocker
├── src/                            # React 19 + TypeScript UI, Tauri bridge shim (tauriBridgeShim.ts), i18n
├── src-tauri/                      # Tauri v2 + Rust native core for Lite edition (AES-256-GCM, PowerShell, updater)
├── main.js                         # Standard / Win7 Electron main process, PowerShell 2.0/5.1 runner, IPC & updater
├── preload.js                      # Secure Electron contextBridge IPC APIs
├── localeHelper.js                 # OS locale auto-detection & ko/en localization helper
├── portableStore.js                # AES-256-GCM portable, location, backup (20-cap rotation) & log store
├── portableUpdater.js              # Edition detector, PE(MZ) verifier & GitHub self-replace engine
├── LICENSE / NOTICE / THIRD-PARTY-NOTICES.md  # AhBiYout MIT license & third-party open-source notices
└── build.bat                       # Windows 1-click local multi-edition build script
```

> Runtime files (`/backup/`, `/locations/`, `/log/`, `*.portable.json`, `*.location.json`, `*.backup.json`), build outputs (`/dist/`, `/release*/`), and local maintainer scripts (`push_github*.bat`, `build_release.bat`) are strictly excluded via `.gitignore`. See [`docs/github_release_guide.md`](docs/github_release_guide.md) for details.

---

## 📚 Official Documentation (`docs/`)

| Document | Purpose |
| :--- | :--- |
| [**`docs/README.md`**](docs/README.md) | Documentation hub & SemVer / verification quick reference |
| [**`docs/PATCH_NOTES.md`**](docs/PATCH_NOTES.md) | Latest changes & full `v1.0.0`–`v1.6.0` patch notes (CI release notes source) |
| [**`docs/VERSIONING.md`**](docs/VERSIONING.md) | Semantic Versioning (`MAJOR.MINOR.PATCH`) 3-tier policy |
| [**`docs/github_release_post.md`**](docs/github_release_post.md) | GitHub Releases & repository technical overview |
| [**`docs/github_release_guide.md`**](docs/github_release_guide.md) | Core Tree `.gitignore` rules & GitHub Actions CI release guide |
| [**`docs/google_blogger_post.md`**](docs/google_blogger_post.md) | Google Blogger Compose Mode & HTML Edit Mode drafts |
| [**`docs/blogger_post.html`**](docs/blogger_post.html) | Standalone inline-CSS HTML post for Blogger `[<> HTML 보기]` |

---

## 👨‍💻 Author & Official Links
- **Developer & Copyright**: **AhBiYout** (`Copyright © 2026 AhBiYout. All rights reserved.`)
- **Organization**: [Cheongwoon Information System Co., Ltd. / (주)청운정보시스템 (cisnet.co.kr)](https://www.cisnet.co.kr)
- **GitHub Repository**: https://github.com/ahbiyout-all/AhBiShare-OneClick
- **Official Blog**: https://ahbiyoutvibe.blogspot.com/
- **License & Notices**: [MIT License](LICENSE) · [NOTICE](NOTICE) · [Third-Party Notices](THIRD-PARTY-NOTICES.md)
