/**
 * AhBi_Share_OneClick - Standard (Electron) & Lite (Tauri WebView2) Portable EXE Builder
 * Usage:
 *   node scripts/build_lite_exe.js --lite-only   (default)
 *   node scripts/build_lite_exe.js --all
 */
const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const buildAll = args.includes('--all');
const isWin = process.platform === 'win32';

function readAppVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  return pkg.version || '1.0.0';
}

function runStep(cmd, cmdArgs, label) {
  console.log(`\n[*] ${label}...`);
  execFileSync(cmd, cmdArgs, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
  });
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function cleanStaleTempArchives(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath)) {
    if (entry.toLowerCase().endsWith('.nsis.7z')) {
      const target = path.join(dirPath, entry);
      try {
        fs.unlinkSync(target);
        console.log(`[*] Cleaned stale temp archive: ${path.relative(rootDir, target)}`);
      } catch {}
    }
  }
}

function findTauriLiteBinary() {
  const candidates = [
    path.join(rootDir, 'src-tauri', 'target', 'x86_64-pc-windows-msvc', 'release', 'AhBi_Share_OneClick_Lite.exe'),
    path.join(rootDir, 'src-tauri', 'target', 'release', 'AhBi_Share_OneClick_Lite.exe'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function stageLiteUnpackedDir(builtExePath, unpackedDir) {
  fs.rmSync(unpackedDir, { recursive: true, force: true });
  fs.mkdirSync(unpackedDir, { recursive: true });
  fs.mkdirSync(path.join(unpackedDir, 'scripts'), { recursive: true });

  fs.copyFileSync(builtExePath, path.join(unpackedDir, 'AhBi_Share_OneClick_Lite.exe'));
  for (const noticeFile of ['LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES.md']) {
    const src = path.join(rootDir, noticeFile);
    assert(fs.existsSync(src), `Missing root legal notice file: ${noticeFile}`);
    fs.copyFileSync(src, path.join(unpackedDir, noticeFile));
  }

  const batSrc = path.join(rootDir, 'scripts', 'upgradedHostGuestUnblock.bat');
  assert(fs.existsSync(batSrc), 'Missing scripts/upgradedHostGuestUnblock.bat');
  fs.copyFileSync(batSrc, path.join(unpackedDir, 'scripts', 'upgradedHostGuestUnblock.bat'));
}

function verifyTauriLiteBuild(builtExePath, unpackedDir) {
  assert(builtExePath && fs.existsSync(builtExePath), 'Missing compiled Tauri Lite executable.');
  const stat = fs.statSync(builtExePath);
  assert(stat.size > 1024 * 1024, `Tauri Lite EXE is unexpectedly small (${stat.size} bytes).`);

  const header = Buffer.alloc(2);
  const fd = fs.openSync(builtExePath, 'r');
  try {
    fs.readSync(fd, header, 0, 2, 0);
  } finally {
    fs.closeSync(fd);
  }
  assert.strictEqual(header.toString('ascii'), 'MZ', 'Compiled Tauri Lite binary does not have a valid PE MZ header.');

  for (const requiredFile of [
    'AhBi_Share_OneClick_Lite.exe',
    'LICENSE',
    'NOTICE',
    'THIRD-PARTY-NOTICES.md',
    path.join('scripts', 'upgradedHostGuestUnblock.bat'),
  ]) {
    assert(
      fs.existsSync(path.join(unpackedDir, requiredFile)),
      `Staged Tauri Lite file missing in release-lite/win-unpacked/: ${requiredFile}`
    );
  }

  console.log(
    `[PASS] Tauri WebView2 Lite verified: ${path.basename(builtExePath)} (${formatMb(stat.size)}), PE MZ valid, legal notices & legacy unblock script staged.`
  );
}

function main() {
  const ver = readAppVersion();
  const npmCmd = isWin ? 'npm.cmd' : 'npm';
  const npxCmd = isWin ? 'npx.cmd' : 'npx';
  const extraWinArgs = isWin ? [] : ['--config.win.signAndEditExecutable=false'];

  const releaseDir = path.join(rootDir, 'release');
  const liteDir = path.join(rootDir, 'release-lite');
  const liteUnpackedDir = path.join(liteDir, 'win-unpacked');
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.mkdirSync(liteDir, { recursive: true });
  cleanStaleTempArchives(releaseDir);
  cleanStaleTempArchives(liteDir);

  runStep(npmCmd, ['run', 'build'], 'Building production frontend assets (dist/)');

  if (buildAll) {
    runStep(
      npxCmd,
      ['electron-builder', '--win', 'portable', '--x64', '--publish', 'never', ...extraWinArgs],
      `Packaging Standard Electron AhBi_Share_OneClick_v${ver}.exe`
    );
  }

  if (!isWin) {
    throw new Error(
      'Tauri WebView2 Lite binary (x86_64-pc-windows-msvc) must be built on Windows with Rust MSVC toolchain + WebView2 SDK.'
    );
  }

  runStep(
    npxCmd,
    ['tauri', 'build', '--no-bundle', '--target', 'x86_64-pc-windows-msvc'],
    `Building Tauri WebView2 Lite native binary AhBi_Share_OneClick-Lite_v${ver}.exe`
  );

  const builtExePath = findTauriLiteBinary();
  assert(
    builtExePath,
    'Could not find AhBi_Share_OneClick_Lite.exe under src-tauri/target/(x86_64-pc-windows-msvc/)release/'
  );

  stageLiteUnpackedDir(builtExePath, liteUnpackedDir);
  verifyTauriLiteBuild(builtExePath, liteUnpackedDir);

  cleanStaleTempArchives(releaseDir);
  cleanStaleTempArchives(liteDir);

  const liteFileName = `AhBi_Share_OneClick-Lite_v${ver}.exe`;
  const liteOutPath = path.join(liteDir, liteFileName);
  const sharedLiteDest = path.join(releaseDir, liteFileName);
  fs.copyFileSync(builtExePath, liteOutPath);
  fs.copyFileSync(builtExePath, sharedLiteDest);

  // Remove any unversioned EXE leftovers so only version-numbered executables remain in release/ & release-lite/
  for (const baseDir of [releaseDir, liteDir]) {
    for (const unversioned of [
      'AhBi_Share_OneClick.exe',
      'AhBi_Share_OneClick-Lite.exe',
      'AhBi_Share_OneClick_Lite.exe',
      'AhBi_Share_OneClick_Win7.exe',
      'AhBi_Share_OneClick-Setup.exe',
      'AhBi_Share_OneClick-Lite-Setup.exe',
    ]) {
      const p = path.join(baseDir, unversioned);
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {}
      }
    }
  }

  const stdExe = path.join(releaseDir, `AhBi_Share_OneClick_v${ver}.exe`);
  console.log('\n=======================================================');
  console.log(`[*] Portable EXE Build Summary (v${ver} · Electron Standard & Tauri WebView2 Lite)`);
  console.log('=======================================================');
  if (fs.existsSync(stdExe)) {
    const stdBytes = fs.statSync(stdExe).size;
    console.log(`  Standard EXE (Electron)      : release/AhBi_Share_OneClick_v${ver}.exe (${formatMb(stdBytes)})`);
    if (fs.existsSync(sharedLiteDest)) {
      const liteBytes = fs.statSync(sharedLiteDest).size;
      const savedBytes = stdBytes - liteBytes;
      const savedPct = stdBytes > 0 ? ((savedBytes / stdBytes) * 100).toFixed(1) : '0.0';
      console.log(`  Lite EXE (Tauri WebView2)    : release/${liteFileName} (${formatMb(liteBytes)})`);
      console.log(`  Size Reduced                 : -${formatMb(savedBytes)} (-${savedPct}%)`);
    }
  } else if (fs.existsSync(sharedLiteDest)) {
    const liteBytes = fs.statSync(sharedLiteDest).size;
    console.log(`  Lite EXE (Tauri WebView2)    : release/${liteFileName} (${formatMb(liteBytes)})`);
  }
  console.log('=======================================================\n');
}

main();
