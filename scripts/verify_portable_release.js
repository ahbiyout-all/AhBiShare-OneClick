/**
 * AhBi_Share_OneClick - Standalone Portable EXE Packaging & Integrity Verifier
 * Run via: npm run verify
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

let checksPassed = 0;
function pass(msg) {
  checksPassed++;
  console.log(`[PASS] ${msg}`);
}

function readJson(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

console.log('=======================================================');
console.log('[*] AhBi_Share_OneClick Standalone Portable Audit');
console.log('=======================================================');

// 1. Verify root electron-builder packaging configs & version 1.0.0
const rootPkg = readJson(path.join(rootDir, 'package.json'));
const rootConfig = readJson(path.join(rootDir, 'public', 'config.json'));

for (const reqFile of ['dist/**/*', 'main.js', 'preload.js', 'portableStore.js', 'portableUpdater.js', 'package.json']) {
  assert(
    Array.isArray(rootPkg.build?.files) && rootPkg.build.files.includes(reqFile),
    `package.json build.files missing "${reqFile}"`
  );
}
assert.strictEqual(rootPkg.name, 'ahbishare-oneclick');
const rootLock = readJson(path.join(rootDir, 'package-lock.json'));
assert.strictEqual(rootLock.name, rootPkg.name, `package-lock.json name (${rootLock.name}) !== package.json (${rootPkg.name})`);
assert.deepStrictEqual(
  Object.keys(rootLock.packages?.['']?.dependencies || {}).sort(),
  Object.keys(rootPkg.dependencies || {}).sort(),
  'package-lock.json root dependencies must match package.json'
);
assert.deepStrictEqual(
  Object.keys(rootLock.packages?.['']?.devDependencies || {}).sort(),
  Object.keys(rootPkg.devDependencies || {}).sort(),
  'package-lock.json root devDependencies must match package.json'
);
assert(/^\d+\.\d+\.\d+$/.test(rootPkg.version), `package.json version must strictly follow SemVer MAJOR.MINOR.PATCH (got "${rootPkg.version}")`);
assert.strictEqual(rootConfig.version, rootPkg.version, `public/config.json version (${rootConfig.version}) !== package.json (${rootPkg.version})`);
const srcVersionTs = fs.readFileSync(path.join(rootDir, 'src', 'version.ts'), 'utf8');
assert(
  srcVersionTs.includes(`APP_VERSION = '${rootPkg.version}'`),
  `src/version.ts must match package.json version (${rootPkg.version})`
);
const rootSetupIss = fs.readFileSync(path.join(rootDir, 'installer', 'setup.iss'), 'utf8');
assert(
  rootSetupIss.includes(`#define AppVersion "${rootPkg.version}"`),
  `installer/setup.iss AppVersion must match package.json version (${rootPkg.version})`
);
const rootBuildBatVer = fs.readFileSync(path.join(rootDir, 'build.bat'), 'utf8');
assert(
  rootBuildBatVer.includes(`set "APP_VER=${rootPkg.version}"`),
  `build.bat fallback APP_VER must match package.json version (${rootPkg.version})`
);
assert(fs.existsSync(path.join(rootDir, 'scripts', 'bump_version.js')), 'Missing scripts/bump_version.js');
assert.strictEqual(rootPkg.build?.win?.requestedExecutionLevel, 'requireAdministrator');
assert.strictEqual(rootPkg.build?.win?.artifactName, 'AhBi_Share_OneClick_v${version}.${ext}');
assert.strictEqual(rootPkg.build?.nsis?.artifactName, 'AhBi_Share_OneClick-Setup_v${version}.${ext}');
assert.strictEqual(rootPkg.build?.portable?.artifactName, 'AhBi_Share_OneClick_v${version}.${ext}');

const tauriConf = readJson(path.join(rootDir, 'src-tauri', 'tauri.conf.json'));
const cargoTomlSrc = fs.readFileSync(path.join(rootDir, 'src-tauri', 'Cargo.toml'), 'utf8');
assert.strictEqual(tauriConf.productName, 'AhBi_Share_OneClick_Lite', 'tauri.conf.json productName must be AhBi_Share_OneClick_Lite');
assert.strictEqual(tauriConf.mainBinaryName, 'AhBi_Share_OneClick_Lite', 'tauri.conf.json mainBinaryName must be AhBi_Share_OneClick_Lite');
assert.strictEqual(tauriConf.version, rootPkg.version, `tauri.conf.json version (${tauriConf.version}) must match package.json (${rootPkg.version})`);
assert.strictEqual(tauriConf.identifier, 'com.ahbiyout.ahbishare.oneclick.lite', 'tauri.conf.json identifier must match Lite app ID');
assert.strictEqual(tauriConf.bundle?.windows?.webviewInstallMode?.type, 'embedBootstrapper', 'tauri.conf.json must use embedBootstrapper webviewInstallMode');
assert(
  new RegExp(`^\\[package\\][\\s\\S]*?\\bversion\\s*=\\s*"${rootPkg.version.replace(/\./g, '\\.')}"`, 'm').test(cargoTomlSrc),
  `src-tauri/Cargo.toml [package] version must match package.json (${rootPkg.version})`
);

const buildLiteJsSrc = fs.readFileSync(path.join(rootDir, 'scripts', 'build_lite_exe.js'), 'utf8');
assert(
  buildLiteJsSrc.includes("['tauri', 'build', '--no-bundle', '--target', 'x86_64-pc-windows-msvc']") &&
    buildLiteJsSrc.includes('AhBi_Share_OneClick-Lite_v${ver}.exe') &&
    buildLiteJsSrc.includes('AhBi_Share_OneClick_Lite.exe'),
  'scripts/build_lite_exe.js must build Tauri WebView2 Lite binary and emit AhBi_Share_OneClick-Lite_v${ver}.exe'
);
assert(!fs.existsSync(path.join(rootDir, 'build-config-lite.json')), 'Obsolete build-config-lite.json must be removed after Tauri migration');
assert(!fs.existsSync(path.join(rootDir, 'scripts', 'prune_electron_pack.js')), 'Obsolete scripts/prune_electron_pack.js must be removed after Tauri migration');

const win7Cfg = readJson(path.join(rootDir, 'build-config-win7.json'));
assert.strictEqual(win7Cfg.electronVersion, '21.4.4');
assert(Array.isArray(win7Cfg.files) && win7Cfg.files.includes('portableUpdater.js'), 'build-config-win7.json files missing portableUpdater.js');
assert.strictEqual(win7Cfg.portable?.artifactName, 'AhBi_Share_OneClick_Win7_v${version}.${ext}');
for (const [cfgName, c] of [
  ['package.json', rootPkg.build?.copyright],
  ['build-config-win7.json', win7Cfg.copyright],
]) {
  assert.strictEqual(c, 'Copyright © 2026 AhBiYout. All rights reserved.', `${cfgName} copyright must be AhBiYout`);
}

assert(fs.existsSync(path.join(rootDir, 'scripts', 'build_lite_exe.js')), 'Missing scripts/build_lite_exe.js');
assert(fs.existsSync(path.join(rootDir, 'scripts', 'build_win7_exe.js')), 'Missing scripts/build_win7_exe.js');
pass(`Standalone (Electron), Lite (Tauri WebView2) & Win7 EXE version-numbered configs verified (v${rootPkg.version}, requireAdministrator)`);

// 2. Verify Electron main.js & preload.js expose required bridge channels
const modMain = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
const modPreload = fs.readFileSync(path.join(rootDir, 'preload.js'), 'utf8');
for (const ipc of [
  'run-powershell',
  'get-local-network-info',
  'scan-lan-peers',
  'ping-host',
  'get-portable-status',
  'load-portable-data',
  'save-portable-data',
  'trigger-system-reboot',
  'save-legacy-scripts',
  'list-location-profiles',
  'save-location-profile',
  'load-location-profile',
  'delete-location-profile',
  'export-location-profile-file',
  'import-location-profile-file',
  'check-github-updates',
  'open-external-url',
  'get-update-runtime-info',
  'install-portable-update',
  'cancel-portable-update',
  'github-update-progress',
]) {
  assert(modMain.includes(ipc), `main.js missing IPC handler/event: ${ipc}`);
  assert(modPreload.includes(ipc), `preload.js missing IPC channel: ${ipc}`);
}
for (const bridgeMethod of [
  'runPowerShell',
  'getLocalNetworkInfo',
  'getPortableStatus',
  'loadPortableData',
  'savePortableData',
  'triggerSystemReboot',
  'saveLegacyScripts',
  'listLocationProfiles',
  'saveLocationProfile',
  'loadLocationProfile',
  'deleteLocationProfile',
  'exportLocationProfileFile',
  'importLocationProfileFile',
  'checkGitHubUpdates',
  'openExternalUrl',
  'getUpdateRuntimeInfo',
  'installPortableUpdate',
  'cancelPortableUpdate',
  'onUpdateProgress',
]) {
  assert(modPreload.includes(bridgeMethod), `preload.js missing bridge API: ${bridgeMethod}`);
}
assert(modMain.includes('ms-settings:windowsupdate'), 'main.js missing ms-settings:windowsupdate handler');
assert(
  modMain.includes('setWindowOpenHandler') && modMain.includes('shell.openExternal'),
  'main.js missing external HTTPS shell.openExternal handler'
);
assert(
  modMain.includes('fallbackDispVer') && modMain.includes("'8.1'") && modMain.includes("'SP1'"),
  'main.js missing Win 7/8/8.1 fallback display version mapping'
);
const appTsxSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
for (const channelMarker of [
  'https://github.com/ahbiyout-all/AhBiShare-OneClick',
  'https://ahbiyoutvibe.blogspot.com/',
  'https://www.cisnet.co.kr',
  '(주)청운정보시스템',
]) {
  assert(appTsxSrc.includes(channelMarker), `src/App.tsx missing official channel marker: ${channelMarker}`);
}
pass('Electron IPC handlers, external link security, & contextBridge preload APIs verified');

// 3. Functional test of portableStore.js (PORTABLE_EXECUTABLE_DIR, AES-256-GCM, password strip, ttl/hostPolicies, BOM)
const portableStore = require(path.join(rootDir, 'portableStore.js'));
const tempUsbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-verify-'));
try {
  const store = portableStore.createPortableStore({
    env: { PORTABLE_EXECUTABLE_DIR: tempUsbDir },
    app: { isPackaged: true, getPath: () => tempUsbDir },
  });
  const initStatus = store.getStatus();
  assert.strictEqual(initStatus.mode, 'portable-exe');
  assert.strictEqual(path.resolve(initStatus.directory), path.resolve(tempUsbDir));
  assert.strictEqual(initStatus.writable, true);

  const sampleDoc = {
    schemaVersion: 1,
    updatedAt: '2026-11-16T10:00:00.000Z',
    shares: [
      {
        sourceHostName: 'HOST-26H2-PC',
        sourceIp: '192.168.0.105',
        shareName: 'VerifyDocs',
        folderPath: 'D:\\VerifyDocs',
        uncPath: '\\\\192.168.0.105\\VerifyDocs',
        authMode: 'account',
        permission: 'full',
        username: 'AhBiShare',
        password: 'SuperSecret!2026',
        createdAt: '10:00:00',
        updatedAt: '2026-11-16T10:00:00.000Z',
        ttlMinutes: 60,
        expiresAt: '2026-11-16T11:00:00.000Z',
        autoRevokeOnExpiry: true,
        connectionCode: 'ABSHARE://placeholder',
      },
    ],
    hostPolicies: {
      'HOST-26H2-PC': {
        hostName: 'HOST-26H2-PC',
        osProductName: 'Windows 11 Pro',
        osDisplayVersion: '26H2',
        osBuild: 26300,
        osEra: 'win11_25_26h2',
        networkProfile: 'Private',
        smbServerSigningRequired: false,
        allowInsecureGuestAuth: true,
        rpcAuthnLevelPrivacyDisabled: true,
        rpcUseNamedPipeProtocol: true,
        pointAndPrintRelaxed: true,
        guestNetworkLogonDenied: true,
        capturedAt: '2026-11-16T10:00:00.000Z',
      },
    },
  };

  const saveRes = store.savePortableData(sampleDoc);
  assert.strictEqual(saveRes.success, true);

  const rawDisk = fs.readFileSync(path.join(tempUsbDir, portableStore.PORTABLE_FILE_NAME), 'utf8');
  assert(!rawDisk.includes('SuperSecret!2026'), 'Plaintext password leaked into portable JSON on disk!');
  const diskParsed = JSON.parse(rawDisk);
  assert(diskParsed.shares[0].encryptedCredentials?.ciphertext, 'Missing AES-256-GCM encryptedCredentials on disk');
  assert.strictEqual(diskParsed.shares[0].ttlMinutes, 60);
  assert.strictEqual(diskParsed.shares[0].autoRevokeOnExpiry, true);
  assert.strictEqual(diskParsed.hostPolicies['HOST-26H2-PC'].osDisplayVersion, '26H2');
  assert.strictEqual(diskParsed.hostPolicies['HOST-26H2-PC'].guestNetworkLogonDenied, true);

  fs.writeFileSync(path.join(tempUsbDir, portableStore.PORTABLE_FILE_NAME), `\uFEFF${rawDisk}`, 'utf8');
  assert.strictEqual(store.getStatus().lastSyncedAt, '2026-11-16T10:00:00.000Z', 'getStatus must parse lastSyncedAt cleanly when .portable.json has UTF-8 BOM');

  const loadRes = store.loadPortableData();
  assert.strictEqual(loadRes.success, true);
  assert.strictEqual(loadRes.document.shares[0].password, 'SuperSecret!2026');
  assert.strictEqual(loadRes.document.shares[0].ttlMinutes, 60);
  assert.strictEqual(loadRes.document.shares[0].expiresAt, '2026-11-16T11:00:00.000Z');
  assert.strictEqual(loadRes.document.hostPolicies['HOST-26H2-PC'].rpcAuthnLevelPrivacyDisabled, true);
  assert.strictEqual(loadRes.document.hostPolicies['HOST-26H2-PC'].guestNetworkLogonDenied, true);

  const unlimitedDoc = {
    ...sampleDoc,
    shares: [
      {
        sourceHostName: 'HOST-26H2-PC',
        sourceIp: '192.168.0.105',
        shareName: 'VerifyDocs',
        folderPath: 'D:\\VerifyDocs',
        uncPath: '\\\\192.168.0.105\\VerifyDocs',
        authMode: 'account',
        permission: 'full',
        username: 'AhBiShare',
        password: 'SuperSecret!2026',
        createdAt: '10:00:00',
        updatedAt: '2026-11-16T10:05:00.000Z',
        connectionCode: 'ABSHARE://placeholder',
      },
    ],
  };
  store.savePortableData(unlimitedDoc);
  const reloadedUnlimited = store.loadPortableData();
  assert.strictEqual(reloadedUnlimited.document.shares[0].ttlMinutes, undefined);
  assert.strictEqual(reloadedUnlimited.document.shares[0].expiresAt, undefined);
  pass('portableStore.js AES-256-GCM encryption, BOM resilience, TTL clear & hostPolicies roundtrip verified');

  // 3b. Per-location .location.json storage, collision guard, BOM & AES-256-GCM roundtrip
  const locIdOffice1 = portableStore.sanitizeLocationId('사무실 1', '사무실 1');
  const locIdHome1 = portableStore.sanitizeLocationId('집 1', '집 1');
  assert.notStrictEqual(
    locIdOffice1,
    locIdHome1,
    'Mixed non-ASCII + ASCII location IDs must not collide after sanitization'
  );

  const locSaveRes = store.saveLocationProfile({
    locationName: '본사 사무실 1',
    description: '디자인실 공유 + NAS Z드라이브',
    networkHint: { subnetPrefix: '192.168.10', primaryIp: '192.168.10.25', hostname: 'OFFICE-PC' },
    hostPreset: {
      folderPath: 'D:\\OfficeShare',
      shareName: 'OfficeDocs',
      authMode: 'account',
      permission: 'full',
      username: 'OfficeAdmin',
      password: 'LocHostSecret!1',
    },
    savedShares: [
      {
        sourceHostName: 'OFFICE-PC',
        sourceIp: '192.168.10.25',
        shareName: 'OfficeDocs',
        folderPath: 'D:\\OfficeShare',
        uncPath: '\\\\192.168.10.25\\OfficeDocs',
        authMode: 'account',
        permission: 'full',
        username: 'OfficeAdmin',
        password: 'LocShareSecret!2',
        createdAt: '09:00:00',
        updatedAt: '2026-11-17T09:00:00.000Z',
        connectionCode: 'ABSHARE://placeholder',
      },
    ],
    clientTargets: [
      {
        targetHost: '192.168.10.200',
        shareName: 'DesignNAS',
        driveLetter: 'z',
        authMode: 'account',
        username: 'NasUser',
        password: 'LocClientSecret!3',
        persistent: true,
      },
    ],
  });
  assert.strictEqual(locSaveRes.success, true, 'saveLocationProfile failed');
  assert(fs.existsSync(locSaveRes.filePath), 'Location .location.json file missing on disk');

  const rawLocDisk = fs.readFileSync(locSaveRes.filePath, 'utf8');
  assert(!rawLocDisk.includes('LocHostSecret!1'), 'Plaintext hostPreset password leaked in .location.json!');
  assert(!rawLocDisk.includes('LocShareSecret!2'), 'Plaintext savedShare password leaked in .location.json!');
  assert(!rawLocDisk.includes('LocClientSecret!3'), 'Plaintext clientTarget password leaked in .location.json!');

  fs.writeFileSync(locSaveRes.filePath, `\uFEFF${rawLocDisk}`, 'utf8');

  const locList = store.listLocationProfiles();
  assert.strictEqual(locList.success, true);
  assert.strictEqual(locList.profiles.length, 1);
  assert.strictEqual(locList.profiles[0].locationName, '본사 사무실 1');
  assert.strictEqual(locList.profiles[0].shareCount, 1);
  assert.strictEqual(locList.profiles[0].clientTargetCount, 1);

  const locLoaded = store.loadLocationProfile(locSaveRes.profile.profileId);
  assert.strictEqual(locLoaded.success, true);
  assert.strictEqual(locLoaded.profile.hostPreset?.password, 'LocHostSecret!1');
  assert.strictEqual(locLoaded.profile.savedShares[0].password, 'LocShareSecret!2');
  assert.strictEqual(locLoaded.profile.clientTargets[0].password, 'LocClientSecret!3');
  assert.strictEqual(locLoaded.profile.clientTargets[0].driveLetter, 'Z:');

  // Verify edited top-level username overrides stale encryptedCredentials.username when password is not re-entered
  const locEditedUserOnly = {
    ...locLoaded.profile,
    hostPreset: { ...locLoaded.profile.hostPreset, username: 'UpdatedHostUser', password: '' },
    savedShares: [{ ...locLoaded.profile.savedShares[0], username: 'UpdatedShareUser', password: '' }],
    clientTargets: [{ ...locLoaded.profile.clientTargets[0], username: 'UpdatedClientUser', password: '' }],
  };
  assert.strictEqual(store.saveLocationProfile(locEditedUserOnly).success, true);
  const locReloadedUserOnly = store.loadLocationProfile(locSaveRes.profile.profileId);
  assert.strictEqual(locReloadedUserOnly.success, true);
  assert.strictEqual(locReloadedUserOnly.profile.hostPreset?.username, 'UpdatedHostUser');
  assert.strictEqual(locReloadedUserOnly.profile.hostPreset?.password, 'LocHostSecret!1');
  assert.strictEqual(locReloadedUserOnly.profile.savedShares[0].username, 'UpdatedShareUser');
  assert.strictEqual(locReloadedUserOnly.profile.savedShares[0].password, 'LocShareSecret!2');
  assert.strictEqual(locReloadedUserOnly.profile.clientTargets[0].username, 'UpdatedClientUser');
  assert.strictEqual(locReloadedUserOnly.profile.clientTargets[0].password, 'LocClientSecret!3');
  assert.strictEqual(
    portableStore.decryptCredentials(locReloadedUserOnly.profile.hostPreset.encryptedCredentials).username,
    'UpdatedHostUser',
    'Encrypted ciphertext payload must synchronize updated hostPreset username without password re-entry'
  );
  assert.strictEqual(
    portableStore.decryptCredentials(locReloadedUserOnly.profile.clientTargets[0].encryptedCredentials).username,
    'UpdatedClientUser',
    'Encrypted ciphertext payload must synchronize updated clientTarget username without password re-entry'
  );

  const locDel = store.deleteLocationProfile(locSaveRes.profile.profileId);
  assert.strictEqual(locDel.success, true);
  assert.strictEqual(store.listLocationProfiles().profiles.length, 0);

  // Verify copied/renamed .location.json file whose filename differs from internal profileId, and alias deduplication on re-save
  const renamedSaveRes = store.saveLocationProfile({
    profileId: 'loc-renamed-check',
    locationName: '외부 복사 장소',
    networkHint: { subnetPrefix: '10.0.0', primaryIp: '10.0.0.5', hostname: 'COPY-PC' },
    savedShares: [],
    clientTargets: [
      {
        targetHost: '10.0.0.99',
        shareName: 'CopyShare',
        driveLetter: 'y',
        authMode: 'account',
        username: 'CopyUser',
        password: 'CopySecret!9',
        persistent: true,
      },
    ],
  });
  assert.strictEqual(renamedSaveRes.success, true);
  const locDirPath = path.dirname(renamedSaveRes.filePath);
  const aliasedLocPath = path.join(locDirPath, 'Manual_Renamed_Copy.location.json');
  fs.renameSync(renamedSaveRes.filePath, aliasedLocPath);
  const aliasedList = store.listLocationProfiles();
  assert.strictEqual(aliasedList.profiles.length, 1);
  assert.strictEqual(aliasedList.profiles[0].profileId, 'loc-renamed-check');
  const aliasedLoad = store.loadLocationProfile('loc-renamed-check');
  assert.strictEqual(aliasedLoad.success, true, 'loadLocationProfile must resolve renamed .location.json by internal profileId');
  assert.strictEqual(aliasedLoad.profile.clientTargets[0].password, 'CopySecret!9');
  // Re-save decrypted profile loaded from aliased file and confirm stale duplicate removal + zero leftover temp/lock files
  const consolidatedSave = store.saveLocationProfile({
    ...aliasedLoad.profile,
    description: '정규 파일 통합 검증',
  });
  assert.strictEqual(consolidatedSave.success, true);
  assert.strictEqual(consolidatedSave.profile.clientTargets[0].password, 'CopySecret!9');
  assert.strictEqual(fs.existsSync(aliasedLocPath), false, 'Re-saving aliased profile must consolidate stale duplicate .location.json file');
  assert.strictEqual(store.listLocationProfiles().profiles.length, 1, 'Consolidated profile must appear once in listLocationProfiles');
  const dirResidue = fs.readdirSync(locDirPath).filter((f) => f.endsWith('.tmp') || f.endsWith('.lock'));
  assert.strictEqual(dirResidue.length, 0, 'portableStore must leave zero leftover .tmp or .lock files after save');
  const aliasedDel = store.deleteLocationProfile('loc-renamed-check');
  assert.strictEqual(aliasedDel.success, true, 'deleteLocationProfile must delete consolidated .location.json by internal profileId');
  assert.strictEqual(store.listLocationProfiles().profiles.length, 0);

  // USB write-safety probe, OS write-protect error classifier, and atomicWriteBuffer verification
  const writableProbeRes = portableStore.probeDirectoryWriteSafety(tempUsbDir);
  assert.strictEqual(writableProbeRes.writable, true, 'probeDirectoryWriteSafety must pass on writable directory');
  assert.strictEqual(writableProbeRes.writeProtected, false);
  const probeResidue = fs.readdirSync(tempUsbDir).filter((f) => f.includes('ahbishare-write-probe'));
  assert.strictEqual(probeResidue.length, 0, 'probeDirectoryWriteSafety must leave zero probe temp files');

  const missingProbeRes = portableStore.probeDirectoryWriteSafety(path.join(tempUsbDir, 'non-existent-usb-subdir'));
  assert.strictEqual(missingProbeRes.writable, false);
  assert.strictEqual(missingProbeRes.writeProtected, false);

  const erofsErr = Object.assign(new Error('EROFS: read-only file system'), { code: 'EROFS' });
  const epermErr = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
  const enospcErr = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  assert.strictEqual(portableStore.classifyUsbWriteError(erofsErr).writeProtected, true);
  assert.strictEqual(portableStore.classifyUsbWriteError(epermErr).writeProtected, true);
  assert.strictEqual(portableStore.classifyUsbWriteError(enospcErr).writeProtected, false);

  const bufTarget = path.join(tempUsbDir, 'AhBiShare_Legacy_Test.reg');
  const regPayload = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Windows Registry Editor Version 5.00\r\n', 'utf16le')]);
  const bufWriteRes = portableStore.atomicWriteBuffer(bufTarget, regPayload);
  assert.strictEqual(bufWriteRes.success, true, 'atomicWriteBuffer must write UTF-16LE BOM buffer cleanly');
  assert.strictEqual(Buffer.compare(fs.readFileSync(bufTarget), regPayload), 0);

  const isNonRootPosix =
    process.platform !== 'win32' && (typeof process.getuid !== 'function' || process.getuid() !== 0);

  if (isNonRootPosix) {
    const lockedDir = path.join(tempUsbDir, 'locked-usb-sim');
    fs.mkdirSync(lockedDir);
    fs.chmodSync(lockedDir, 0o555);
    try {
      const lockedProbe = portableStore.probeDirectoryWriteSafety(lockedDir);
      assert.strictEqual(lockedProbe.writable, false, 'probeDirectoryWriteSafety must reject read-only USB directory');
      assert.strictEqual(lockedProbe.writeProtected, true, 'probeDirectoryWriteSafety must flag read-only directory as writeProtected');
    } finally {
      fs.chmodSync(lockedDir, 0o755);
    }
  }

  // Cross-platform (including Windows NTFS where chmod 0o555 on dirs is ignored) simulation of hardware/driver WriteProtect rejecting exclusive 'wx' probe
  {
    const wpProbeDir = path.join(tempUsbDir, 'writeprotect-probe-sim');
    fs.mkdirSync(wpProbeDir);
    const origOpenSync = fs.openSync;
    fs.openSync = function wrappedOpenSync(filePath, ...rest) {
      if (
        typeof filePath === 'string' &&
        path.resolve(path.dirname(filePath)) === path.resolve(wpProbeDir) &&
        path.basename(filePath).startsWith('.ahbishare-write-probe-')
      ) {
        throw Object.assign(new Error('EROFS: read-only file system (simulated USB WriteProtect)'), { code: 'EROFS' });
      }
      return origOpenSync.call(this, filePath, ...rest);
    };
    try {
      const wpProbe = portableStore.probeDirectoryWriteSafety(wpProbeDir);
      assert.strictEqual(wpProbe.writable, false, 'probeDirectoryWriteSafety must reject WriteProtect hardware/driver EROFS');
      assert.strictEqual(wpProbe.writeProtected, true, 'probeDirectoryWriteSafety must flag EROFS as writeProtected');
      assert.strictEqual(wpProbe.errorCode, 'EROFS');
    } finally {
      fs.openSync = origOpenSync;
    }
  }

  // 17th Deep Audit: loadPortableData must separate read/permission failures from JSON corruption and never quarantine .portable.json on writeProtected/unreadable errors
  const corruptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-corrupt-test-'));
  try {
    const corruptStore = portableStore.createPortableStore({
      env: { PORTABLE_EXECUTABLE_DIR: corruptDir },
      app: { isPackaged: true, getPath: () => corruptDir },
    });
    const portablePath = path.join(corruptDir, portableStore.PORTABLE_FILE_NAME);

    // Case A: writable dir + genuine malformed JSON -> quarantines to .corrupt-*.json
    fs.writeFileSync(portablePath, '{not-valid-json', 'utf8');
    const corruptRes = corruptStore.loadPortableData();
    assert.strictEqual(corruptRes.success, false, 'Malformed JSON must return success: false');
    assert.strictEqual(fs.existsSync(portablePath), false, 'Genuine corrupt JSON on writable drive should be quarantined');
    const quarantinedFiles = fs.readdirSync(corruptDir).filter((f) => f.includes('.corrupt-'));
    assert.strictEqual(quarantinedFiles.length, 1, 'Genuine corrupt JSON should produce one .corrupt-*.json backup');

    // Case B: writeProtected (read-only dir on POSIX OR simulated WriteProtect EROFS on all OS incl. Windows) + malformed JSON -> must NOT attempt rename/quarantine
    if (isNonRootPosix) {
      const roCorruptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-ro-corrupt-'));
      try {
        const roStore = portableStore.createPortableStore({
          env: { PORTABLE_EXECUTABLE_DIR: roCorruptDir },
          app: { isPackaged: true, getPath: () => roCorruptDir },
        });
        const roPortablePath = path.join(roCorruptDir, portableStore.PORTABLE_FILE_NAME);
        fs.writeFileSync(roPortablePath, '{corrupt-ro', 'utf8');
        fs.chmodSync(roCorruptDir, 0o555);
        try {
          const roLoadRes = roStore.loadPortableData();
          assert.strictEqual(roLoadRes.success, false);
          assert.strictEqual(roLoadRes.status?.writeProtected, true, 'Write-protected corrupt file load must report status.writeProtected: true');
          assert.strictEqual(fs.existsSync(roPortablePath), true, 'Write-protected .portable.json must remain untouched');
          assert.strictEqual(
            fs.readdirSync(roCorruptDir).filter((f) => f.includes('.corrupt-')).length,
            0,
            'Write-protected directory must not accumulate quarantine files'
          );
        } finally {
          fs.chmodSync(roCorruptDir, 0o755);
        }
      } finally {
        fs.rmSync(roCorruptDir, { recursive: true, force: true });
      }
    }

    {
      const wpCorruptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-wp-corrupt-'));
      const origOpenSync = fs.openSync;
      try {
        const wpStore = portableStore.createPortableStore({
          env: { PORTABLE_EXECUTABLE_DIR: wpCorruptDir },
          app: { isPackaged: true, getPath: () => wpCorruptDir },
        });
        const wpPortablePath = path.join(wpCorruptDir, portableStore.PORTABLE_FILE_NAME);
        fs.writeFileSync(wpPortablePath, '{corrupt-wp', 'utf8');
        fs.openSync = function wrappedOpenSync(filePath, ...rest) {
          if (
            typeof filePath === 'string' &&
            path.resolve(path.dirname(filePath)) === path.resolve(wpCorruptDir) &&
            path.basename(filePath).startsWith('.ahbishare-write-probe-')
          ) {
            throw Object.assign(new Error('EROFS: read-only file system (simulated USB WriteProtect)'), { code: 'EROFS' });
          }
          return origOpenSync.call(this, filePath, ...rest);
        };
        const wpLoadRes = wpStore.loadPortableData();
        assert.strictEqual(wpLoadRes.success, false);
        assert.strictEqual(wpLoadRes.status?.writeProtected, true, 'Write-protected corrupt file load must report status.writeProtected: true on all platforms');
        assert.strictEqual(fs.existsSync(wpPortablePath), true, 'Write-protected .portable.json must remain untouched on all platforms');
        assert.strictEqual(
          fs.readdirSync(wpCorruptDir).filter((f) => f.includes('.corrupt-')).length,
          0,
          'Write-protected directory must not accumulate quarantine files on all platforms'
        );
      } finally {
        fs.openSync = origOpenSync;
        fs.rmSync(wpCorruptDir, { recursive: true, force: true });
      }
    }

    // Case C: unreadable/locked entry (directory at .portable.json or read error) -> must NOT quarantine as .corrupt
    const lockSimDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-readerr-test-'));
    try {
      const lockStore = portableStore.createPortableStore({
        env: { PORTABLE_EXECUTABLE_DIR: lockSimDir },
        app: { isPackaged: true, getPath: () => lockSimDir },
      });
      const lockTargetPath = path.join(lockSimDir, portableStore.PORTABLE_FILE_NAME);
      fs.mkdirSync(lockTargetPath); // causes EISDIR read failure
      const readErrRes = lockStore.loadPortableData();
      assert.strictEqual(readErrRes.success, false);
      assert.strictEqual(fs.existsSync(lockTargetPath), true, 'Read/lock failure must NOT rename .portable.json to .corrupt');
      assert.strictEqual(
        fs.readdirSync(lockSimDir).filter((f) => f.includes('.corrupt-')).length,
        0,
        'Read/lock failure must never create .corrupt quarantine files'
      );
    } finally {
      fs.rmSync(lockSimDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(corruptDir, { recursive: true, force: true });
  }

  pass('Per-location .location.json AES-256-GCM encryption, BOM resilience, mixed-script ID & renamed-file CRUD & USB write-safety verified');
} finally {
  fs.rmSync(tempUsbDir, { recursive: true, force: true });
}

// 4. Verify PowerShell network drive mount & host guest / OS feature safeguards
const psEngineSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'powershellEngine.ts'), 'utf8').replace(/\r\n/g, '\n');
for (const marker of [
  'EnableLinkedConnections',
  'RestrictNullSessAccess',
  'Policies\\\\Microsoft\\\\Windows\\\\LanmanWorkstation',
  'New-SmbMapping',
  'Clear-HostAndDriveConflicts',
  'Invoke-NetUseBlankPass',
  'Invoke-WNetMap',
  'WNetAddConnection2',
  '/passwordreq:no',
  '[System.IO.File]::ReadAllLines',
  '[System.Text.Encoding]::Unicode',
  '$rawTok',
  '$canUseCliPass',
  "Invoke-WNetMap $p_drive $p_unc '' '' $p_persistBool",
  'LimitBlankPasswordUse',
  'S-1-5-7',
  'Restart-Service -Name LanmanServer',
  'Restart-Service -Name LanmanWorkstation',
  'LocalAccountTokenFilterPolicy',
  'SMB1Protocol-Client',
  'EditionID',
  'UBR',
  'rollbackSnapshot?: LegacyRollbackSnapshot | null',
  'ConvertTo-AhBiJson',
  'net.exe share',
  'Get-Command New-SmbShare',
]) {
  assert(psEngineSrc.includes(marker), `src/services/powershellEngine.ts missing safeguard: ${marker}`);
}
assert(!psEngineSrc.includes('($p_drive + "\\\\")'), 'powershellEngine.ts contains unterminated PowerShell backslash literal');
assert(
  !psEngineSrc.includes("Invoke-NetUseSafe @('use', $p_drive, $p_unc, '', '/user:Guest'") &&
    !psEngineSrc.includes("Invoke-NetUseSafe @('use', $p_drive, $p_unc, '\"\"', '/user:Guest'"),
  'powershellEngine.ts uses empty/quoted empty string array arg that PowerShell 5.1 strips or passes as literal quotes to native net.exe'
);
assert(
  psEngineSrc.includes('try { Set-SmbServerConfiguration -RejectUnencryptedAccess'),
  'powershellEngine.ts missing isolated ParameterBinding try/catch for -RejectUnencryptedAccess'
);
for (const win25Marker of [
  'Set-AhBiGuestNetworkLogonPolicy',
  'SeDenyNetworkLogonRight',
  'guestNetworkLogonDenied',
  "'Guest'",
  "'Anonymous'",
  'cmdkey.exe "/delete:$p_host"',
]) {
  assert(psEngineSrc.includes(win25Marker), `powershellEngine.ts missing Win 11 24H2/25H2 safeguard: ${win25Marker}`);
}
assert(
  psEngineSrc.includes('1385') && psEngineSrc.includes('1223') && psEngineSrc.includes('0x80070035'),
  'powershellEngine.ts must include Error 1385, 1223 and 0x80070035 diagnostics'
);
pass('Windows 7 SP1 ~ 11 26H2 PowerShell 2.0/5.1 fallbacks, Win32 WNetAddConnection2, Guest blank-password, SeDenyNetworkLogonRight & OS patch safeguards verified');

// 5. Verify NetworkMatrixPanel host-client mismatch detection, 1-click batch auto-align & 10-point rollback audit wiring
const netEvoSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'networkEvolution.ts'), 'utf8');
const bridgeSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'shareBridge.ts'), 'utf8').replace(/\r\n/g, '\n');
const matrixPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'NetworkMatrixPanel.tsx'), 'utf8');
const rollbackReportSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'SecurityRollbackReport.tsx'), 'utf8');
const rollbackPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'RollbackPanel.tsx'), 'utf8');

const typesSrc = fs.readFileSync(path.join(rootDir, 'src', 'types', 'share.ts'), 'utf8');
const expertViewSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ExpertComparisonView.tsx'), 'utf8');
const portableStoreAuditSrc = fs.readFileSync(path.join(rootDir, 'portableStore.js'), 'utf8');
assert(
  typesSrc.includes('HostPolicyComparison') &&
    typesSrc.includes('HostDiscrepancyLevel') &&
    typesSrc.includes('RawSecurityRegistrySnapshot') &&
    typesSrc.includes('ExpertRegistryPolicyRow'),
  'share.ts missing HostPolicyComparison / RawSecurityRegistrySnapshot / ExpertRegistryPolicyRow types'
);
assert(
  portableStoreAuditSrc.includes('rawRegistrySnapshot'),
  'portableStore.js sanitizeHostPolicySnapshot must preserve rawRegistrySnapshot'
);
for (const marker of ['extractAutoAlignModes', 'combineRebootJudgments', 'evaluateSecurityRollbackAudit', 'buildHostItemComparison', 'rawRegistryRecordToSnapshot', 'buildExpertRegistryComparisonRows', 'formatSecurityRollbackReportText', 'HOST_POLICY_REFERENCE_TARGETS', 'diff_ntlm', 'diff_uac_token', 'diff_guest_deny', 'Error 1385', 'Error 1223', 'Error 5 / 86 / 1326', 'Win 7${ver']) {
  assert(netEvoSrc.includes(marker), `networkEvolution.ts missing auto-align / audit / raw registry / diagnostic / OS label symbol: ${marker}`);
}
assert(
  netEvoSrc.indexOf("'Error 1385'") < netEvoSrc.indexOf("'Error 5 / 86 / 1326'") &&
    netEvoSrc.indexOf("'Error 5 / 86 / 1326'") < netEvoSrc.indexOf("'0x80070035 / 1272'") &&
    netEvoSrc.indexOf("'0x80070035 / 1272'") < netEvoSrc.indexOf("'Error 1223'"),
  'networkEvolution.ts classifyFailureDiagnostics must prioritize Error 1385 and Error 5 / 86 / 1326 before Error 1223'
);
assert(
  psEngineSrc.includes('everyoneIncludesAnonymous') &&
    psEngineSrc.includes('ahbiFirewallRulePresent') &&
    psEngineSrc.includes('buildRawSecurityRegistryScript'),
  'powershellEngine.ts must inspect everyoneIncludesAnonymous, ahbiFirewallRulePresent and export buildRawSecurityRegistryScript'
);
assert(
  bridgeSrc.includes('autoAlignHostClientPolicies(') && bridgeSrc.includes('fetchExpertRawRegistryComparison('),
  'shareBridge.ts missing autoAlignHostClientPolicies or fetchExpertRawRegistryComparison method'
);
assert(bridgeSrc.includes('Get-Command Remove-SmbMapping'), 'shareBridge.ts missing Win 7 Remove-SmbMapping guard in unmountDrive');
assert(
  bridgeSrc.includes('normalizeUnc(prev.uncPath) === normalizeUnc(live.uncPath)') &&
    bridgeSrc.includes('prev.folderPath === nextFolderPath'),
  'shareBridge.ts syncLiveState must validate UNC & folderPath changes before reusing stored metadata'
);
for (const uiId of ['matrix-auto-align-banner', 'btn-auto-align-top', 'btn-sync-cross-pc-policy', 'btn-copy-host-guide', 'SecurityRollbackReport', 'targetHostSnapshot={selectedHostSnap}', 'ExpertComparisonView']) {
  assert(matrixPanelSrc.includes(uiId), `NetworkMatrixPanel.tsx missing auto-align / audit / expert view UI element: ${uiId}`);
}
for (const rbId of ['security-rollback-report', 'btn-reverify-security-audit', 'btn-copy-security-audit', 'btn-harden-remaining-policies', 'security-audit-filter-host-diff', 'data-discrepancy={hc.status}']) {
  assert(rollbackReportSrc.includes(rbId), `SecurityRollbackReport.tsx missing audit UI element: ${rbId}`);
}
for (const exId of ['expert-comparison-view', 'btn-fetch-raw-registry', 'btn-copy-expert-registry', 'btn-toggle-expert-comparison', 'data-raw-side="local"', 'data-raw-side="host"']) {
  assert(expertViewSrc.includes(exId), `ExpertComparisonView.tsx missing Expert Comparison UI element: ${exId}`);
}
assert(
  rollbackPanelSrc.includes('SecurityRollbackReport') && rollbackPanelSrc.includes('btn-full-security-rollback'),
  'RollbackPanel.tsx must render SecurityRollbackReport and full rollback button'
);
pass('NetworkMatrixPanel host-client mismatch detection, 10-point rollback audit, Expert Comparison View raw registry, Error 1385/1223 diagnostics, Win 7/8 labels & 1-click auto-align verified');

// 6. Verify Legacy OS (Win 7/8/8.1 <-> Win 10/11) tab, .bat/.reg generator, and 2-step SMB1 guardrails
const topBarSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'TopBar.tsx'), 'utf8');
const legacyEngineSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'legacyScriptEngine.ts'), 'utf8');
const legacyPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LegacySharingPanel.tsx'), 'utf8');

assert(topBarSrc.includes('nav-legacy') && topBarSrc.includes('구형 OS 공유'), 'TopBar missing nav-legacy tab');
for (const marker of [
  'AhBiShare_Legacy_Apply.bat',
  'AhBiShare_Legacy_Apply.reg',
  'AhBiShare_Legacy_Rollback.bat',
  'AhBiShare_Legacy_Rollback.reg',
  'Backup_Before_Apply',
  'RejectUnencryptedAccess',
  '"RejectUnencryptedAccess"=dword:00000000',
  '/v everyoneincludesanonymous /t REG_DWORD /d 1',
  '/v restrictanonymous /t REG_DWORD /d 0',
  'LimitBlankPasswordUse',
  'if not exist "%BACKUP_DIR%\\\\LanmanServer.reg"',
  'dism /online /disable-feature /featurename:SMB1Protocol /norestart',
]) {
  assert(legacyEngineSrc.includes(marker), `legacyScriptEngine.ts missing marker: ${marker}`);
}
assert(
  legacyEngineSrc.includes('UserRights.inf') &&
    legacyEngineSrc.includes('SeDenyNetworkLogonRight') &&
    legacyEngineSrc.includes('[System.IO.File]::ReadAllLines($inf,[System.Text.Encoding]::Unicode)') &&
    legacyEngineSrc.includes('$rawTk') &&
    legacyEngineSrc.includes('[char]34'),
  'legacyScriptEngine.ts must back up/restore UserRights.inf, read UTF-16LE INF via ReadAllLines Unicode encoding, preserve non-guest quotes, and clear SeDenyNetworkLogonRight for Error 1385 parity'
);
assert(!legacyEngineSrc.includes('chcp 65001'), 'legacyScriptEngine.ts must avoid chcp 65001 in Win7 .bat scripts');
assert(
  !/Windows\\{1,2}LanmanWorkstation/.test(legacyEngineSrc.replace(/Policies\\{1,2}Microsoft\\{1,2}Windows\\{1,2}LanmanWorkstation/g, '')),
  'legacyScriptEngine.ts must always include Policies\\Microsoft\\Windows\\LanmanWorkstation'
);
assert(legacyPanelSrc.includes('encodeUtf16LeWithBom'), 'LegacySharingPanel.tsx missing UTF-16LE BOM encoder for .reg downloads');
assert(legacyPanelSrc.includes('legacy-direction-guidance'), 'LegacySharingPanel.tsx missing direction-aware guidance');
assert(legacyPanelSrc.includes('legacy-client-acc-user') && legacyPanelSrc.includes('legacy-client-acc-pass'), 'LegacySharingPanel.tsx missing accessible client account input IDs');
const clientPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ClientPanel.tsx'), 'utf8');
assert(clientPanelSrc.includes('htmlFor="client-acc-user"') && clientPanelSrc.includes('htmlFor="client-acc-pass"'), 'ClientPanel.tsx missing accessible account input labels');

for (const guardId of [
  'btn-legacy-step-host',
  'btn-legacy-step-client',
  'btn-legacy-host-oneclick',
  'btn-legacy-client-oneclick',
  'btn-apply-legacy-bridge',
  'btn-request-legacy-smb1-step1',
  'chk-legacy-smb1-ack',
  'btn-confirm-legacy-smb1',
  'btn-apply-legacy-rollback',
  'btn-export-legacy-usb',
]) {
  assert(legacyPanelSrc.includes(guardId), `LegacySharingPanel.tsx missing guardrail/action control: ${guardId}`);
}
pass('Legacy OS (Win 7/8/8.1 <-> Win 10/11) 2-step Main/Client 1-click, .bat/.reg bundle, rollback & guardrails verified');

// 7. Verify MIT LICENSE, CRLF English batch scripts, Inno Setup, Docs, Update Checker & GitHub Actions versioned-only release
const licenseTxt = fs.readFileSync(path.join(rootDir, 'LICENSE'), 'utf8');
assert(licenseTxt.includes('MIT License') && licenseTxt.includes('2026 AhBiYout'), 'LICENSE missing MIT 2026 AhBiYout');

assert(fs.existsSync(path.join(rootDir, 'build.bat')), 'Missing root build.bat');
assert(fs.existsSync(path.join(rootDir, 'scripts', 'upgradedHostGuestUnblock.bat')), 'Missing scripts/upgradedHostGuestUnblock.bat');
for (const batFile of ['build.bat', 'build_release.bat', 'push_github.bat', path.join('scripts', 'upgradedHostGuestUnblock.bat')]) {
  const batPath = path.join(rootDir, batFile);
  if (!fs.existsSync(batPath)) {
    continue; // .gitignore intentionally excludes build_release.bat and push_github.bat in CI checkouts
  }
  const batContent = fs.readFileSync(batPath, 'utf8');
  assert(
    batContent.includes('\r\n') && !/(?<!\r)\n/.test(batContent),
    `${batFile} must use Windows CRLF line endings on every line`
  );
  assert(!/[^\x00-\x7F]/.test(batContent), `${batFile} must be pure English ASCII`);
}
const upgradedGuestBat = fs.readFileSync(path.join(rootDir, 'scripts', 'upgradedHostGuestUnblock.bat'), 'utf8');
for (const batMarker of [
  '/v LimitBlankPasswordUse /t REG_DWORD /d 0 /f',
  '/active:yes /passwordreq:no',
  'SeDenyNetworkLogonRight',
  'netsh advfirewall firewall add rule name="AhBiShare-SMB-445"',
  'localport=445',
  'profile=private,domain',
  '*S-1-1-0:(OI)(CI)F',
  'AHBI_HAS_WARN',
  'AHBI_NO_PAUSE',
]) {
  assert(upgradedGuestBat.includes(batMarker), `scripts/upgradedHostGuestUnblock.bat missing required marker: ${batMarker}`);
}
assert(
  !/StorageDevicePolicies|diskpart|attrib\s+\+r\b/i.test(upgradedGuestBat),
  'scripts/upgradedHostGuestUnblock.bat must never contain USB write-protection patterns'
);
const rootBuildBat = fs.readFileSync(path.join(rootDir, 'build.bat'), 'utf8');
assert(
  rootBuildBat.includes("require('./package.json').version") &&
    rootBuildBat.includes('_v%APP_VER%') &&
    rootBuildBat.includes('explorer "%~dp0release"'),
  'build.bat must resolve version from metadata, append _v%APP_VER% to EXEs, and open release output folder'
);

const issSrc = fs.readFileSync(path.join(rootDir, 'installer', 'setup.iss'), 'utf8');
for (const marker of [
  'AppId={{C78A43E8-2E11-4B33-91EC-5D9F48C8B101}',
  'C78A43E8-2E11-4B33-91EC-5D9F48C8B101',
  'AhBi_Share_OneClick-Setup_v{#AppVersion}',
  'AhBi_Share_OneClick-Lite-Setup_v{#AppVersion}',
  '#ifdef LiteEdition',
  'AhBi_Share_OneClick_Lite.exe',
  'release-lite\\win-unpacked\\*',
  '#define AppPublisher "AhBiYout"',
  'AppCopyright={#AppCopyright}',
  'WizardSilent()',
  'taskkill.exe',
  'AhBi_Share_OneClick_v{#AppVersion}',
  'AhBi_Share_OneClick_Win7_v{#AppVersion}',
  'win-unpacked\\*',
]) {
  assert(issSrc.includes(marker), `installer/setup.iss missing marker: ${marker}`);
}

for (const docFile of [
  'README.md',
  'PATCH_NOTES.md',
  'VERSIONING.md',
  'google_blogger_post.md',
  'blogger_post.html',
  'github_release_post.md',
  'github_release_guide.md',
]) {
  assert(fs.existsSync(path.join(rootDir, 'docs', docFile)), `Missing docs/${docFile}`);
}
for (const verDoc of ['PATCH_NOTES.md', 'google_blogger_post.md', 'blogger_post.html', 'github_release_post.md']) {
  const docBody = fs.readFileSync(path.join(rootDir, 'docs', verDoc), 'utf8');
  assert(
    docBody.includes(`v${rootPkg.version}`),
    `docs/${verDoc} must record the current release version v${rootPkg.version}`
  );
}
const patchNotesBody = fs.readFileSync(path.join(rootDir, 'docs', 'PATCH_NOTES.md'), 'utf8');
assert(
  patchNotesBody.includes('## 📌 최신 변경 내역') &&
    patchNotesBody.indexOf('## 📌 최신 변경 내역') < patchNotesBody.indexOf(`v${rootPkg.version}`),
  `docs/PATCH_NOTES.md must contain a '최신 변경 내역' section above v${rootPkg.version}`
);
const bloggerDoc = fs.readFileSync(path.join(rootDir, 'docs', 'google_blogger_post.md'), 'utf8');
assert(
  bloggerDoc.includes('[작성 모드 (서식 있는 텍스트)]') && bloggerDoc.includes('[HTML 편집 모드]'),
  'docs/google_blogger_post.md must provide both Compose Mode (Rich Text) and HTML Edit Mode sections'
);
const bloggerHtml = fs.readFileSync(path.join(rootDir, 'docs', 'blogger_post.html'), 'utf8');
for (const marker of [
  '프로그램 소개',
  '이번 업데이트 주요 내용',
  '앱 미리보기',
  '다운로드',
  '버전정보',
  '시스템 요구 사항',
  '제작자 및 공식 채널 안내',
  '전체 업데이트',
  '추천 태그',
  'https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/latest',
  'https://ahbiyoutvibe.blogspot.com/',
  'https://www.cisnet.co.kr',
]) {
  assert(bloggerHtml.includes(marker), `docs/blogger_post.html missing required section/link: ${marker}`);
}
const tagLineMatch = bloggerHtml.match(/<strong>추천 태그<\/strong>:\s*([^<\r\n]+)/);
assert(tagLineMatch, 'docs/blogger_post.html missing recommended tags line');
const tagText = tagLineMatch[1].trim();
const tagList = tagText.split(',').map((t) => t.trim()).filter(Boolean);
assert(tagList.length > 0 && tagList.length <= 20, `docs/blogger_post.html tag count must be <= 20 (got ${tagList.length})`);
assert(tagText.length <= 200, `docs/blogger_post.html tag string length must be <= 200 chars (got ${tagText.length})`);
assert(/[가-힣]/.test(tagText) && /[A-Za-z]/.test(tagText), 'docs/blogger_post.html tags must include both Korean and English');

const workflowSrc = fs.readFileSync(path.join(rootDir, '.github', 'workflows', 'release.yml'), 'utf8');
assert(workflowSrc.includes('release-github/*_v*.exe'), '.github/workflows/release.yml must upload only version-numbered executables');
assert(workflowSrc.includes('npm run electron:build:all'), '.github/workflows/release.yml must build Standard (Electron) and Lite (Tauri WebView2) portable EXEs via electron:build:all');
assert(workflowSrc.includes('dtolnay/rust-toolchain@stable') && workflowSrc.includes('x86_64-pc-windows-msvc'), '.github/workflows/release.yml must set up Rust MSVC toolchain for Tauri WebView2 Lite');
assert(workflowSrc.includes('Swatinem/rust-cache@v2') && workflowSrc.includes('workspaces: src-tauri'), '.github/workflows/release.yml must cache Rust Cargo dependencies for src-tauri');
assert(!workflowSrc.includes('build-config-lite.json'), '.github/workflows/release.yml must not reference removed build-config-lite.json');
assert(workflowSrc.includes('"/DLiteEdition"'), '.github/workflows/release.yml must build Lite Inno Setup installer with /DLiteEdition');
assert(workflowSrc.includes('AhBi_Share_OneClick-Lite_v${ver}.exe') && workflowSrc.includes('AhBi_Share_OneClick-Lite-Setup_v${ver}.exe'), '.github/workflows/release.yml must enforce both Lite Portable and Lite Setup assets before publishing');
assert(workflowSrc.includes('gh release delete-asset'), '.github/workflows/release.yml must prune stale/unversioned assets from existing releases');
assert(!workflowSrc.includes('dist/*.zip') && !workflowSrc.includes('android') && !workflowSrc.includes('.apk'), '.github/workflows/release.yml must exclude zip/mobile artifacts');

const gitignoreSrc = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
for (const ignoredEntry of [
  'push_github.bat',
  'push_github*.bat',
  'build_release.bat',
  '/app/',
  '.aistudio/',
  'metadata.json',
  '/public/assets/aistudio/',
  '*.portable.json',
  '*.location.json',
  '/locations/',
  'AhBiShare_CrossOS_Sync_Bridge*.json',
  'AhBiShare_Legacy_Win7_Win8_Kit/',
  'AhBiShare_*.bat',
  'AhBiShare_*.reg',
  '_ahbishare_update/',
  '*.part',
  '*apply_portable_update.ps1',
  '/release-win7/',
  '/release-github/',
  '/src-tauri/target/',
  '/src-tauri/gen/schemas/',
  'builder-debug.yml',
]) {
  assert(gitignoreSrc.includes(ignoredEntry), `.gitignore must exclude ${ignoredEntry}`);
}
assert(!gitignoreSrc.includes('AhBiYout-Helper'), '.gitignore contains stale repo reference');

const pushBatPath = path.join(rootDir, 'push_github.bat');
if (fs.existsSync(pushBatPath)) {
  const pushBatSrc = fs.readFileSync(pushBatPath, 'utf8');
  assert(
    pushBatSrc.includes('EnableDelayedExpansion') &&
      pushBatSrc.includes('git reset --soft origin/main') &&
      pushBatSrc.includes('core.quotepath=false') &&
      pushBatSrc.includes('public/assets/aistudio') &&
      pushBatSrc.includes('git ls-files --cached --error-unmatch') &&
      pushBatSrc.includes('git push -u origin HEAD:main') &&
      pushBatSrc.includes('--cached --ignore-unmatch app metadata.json push_github.bat'),
    'push_github.bat must enable delayed expansion, link origin/main safely, untrack public/assets/aistudio & non-ASCII ignored paths, guard excluded files, and push to main'
  );
}

const readmeSrc = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
assert(
  readmeSrc.includes('build.bat') &&
    readmeSrc.includes('electron:build:win7') &&
    readmeSrc.includes(`_v${rootPkg.version}.exe`) &&
    readmeSrc.includes('README.en.md'),
  'README.md must document build.bat, electron:build:win7, version-numbered EXEs, and link README.en.md'
);
const readmeEnSrc = fs.readFileSync(path.join(rootDir, 'README.en.md'), 'utf8');
assert(
  readmeEnSrc.includes('build.bat') &&
    readmeEnSrc.includes('electron:build:win7') &&
    readmeEnSrc.includes(`_v${rootPkg.version}.exe`) &&
    readmeEnSrc.includes('README.md') &&
    readmeEnSrc.includes('AhBiYout'),
  'README.en.md must document build.bat, electron:build:win7, version-numbered EXEs, AhBiYout copyright, and link README.md'
);

const win7BuildCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'build-config-win7.json'), 'utf8'));
assert(
  win7BuildCfg.directories?.output === 'release-win7',
  'build-config-win7.json must isolate output to release-win7 so release/win-unpacked is preserved'
);

const mainJsSrc = fs.readFileSync(path.join(rootDir, 'main.js'), 'utf8');
assert(
  mainJsSrc.includes('New-Object PSObject -Property') &&
    mainJsSrc.includes('$ser.Serialize($resHash)') &&
    !mainJsSrc.includes('[PSCustomObject]@{') &&
    !/\s-(?:in|notin)\b/.test(mainJsSrc),
  'main.js must use PowerShell 2.0 compatible syntax (Hashtable for JavaScriptSerializer, no [PSCustomObject]@{} or -in/-notin)'
);
assert(
  mainJsSrc.includes('Get-Variable -Name PSDefaultParameterValues') &&
    mainJsSrc.includes('decodeXmlEntities(contentMatch[1])') &&
    mainJsSrc.includes('return { ok: true, release: null };') &&
    mainJsSrc.includes('resolvedBasePrefix') &&
    mainJsSrc.includes('res.complete') &&
    mainJsSrc.includes('cleanupPromise') &&
    mainJsSrc.includes('hasRealUtf16Interleaving') &&
    mainJsSrc.includes('strictUtf8 === null') &&
    mainJsSrc.includes("stdio: ['ignore', 'pipe', 'pipe']"),
  'main.js must guard PSDefaultParameterValues, decode UTF-8 with stray NULs without CJK mojibake, ignore stdin on PowerShell spawn, handle empty Atom feed, support drive-root save-legacy-scripts, and guard stream completeness/cancel cleanup'
);

assert(
  mainJsSrc.includes("parsedUrl.protocol !== 'https:'") &&
    mainJsSrc.includes('isPortableReplacementQueued') &&
    mainJsSrc.includes('totalBytes > 0 ?') &&
    mainJsSrc.includes('!updaterProc || !updaterProc.pid') &&
    mainJsSrc.includes("updaterProc.once('error'") &&
    mainJsSrc.includes('clearTimeout(exitTimer)') &&
    mainJsSrc.includes(`require('./package.json').version || '${rootPkg.version}'`),
  'main.js must validate HTTPS redirects, guard double replacement & spawn PID/error cancellation, format unknown-total progress, and sync APP_PKG_VERSION fallback'
);

assert(
  !/\s-(?:in|notin)\b/.test(psEngineSrc) &&
    psEngineSrc.includes('-notcontains $_.Name') &&
    psEngineSrc.includes('if ($nbtIfaces)') &&
    (psEngineSrc.match(/RejectUnencryptedAccess/g) || []).length >= 5,
  'powershellEngine.ts must use PowerShell 2.0 compatible -notcontains, guard $nbtIfaces, and clear RejectUnencryptedAccess across guest & legacy compat flows'
);

const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8').replace(/\r\n/g, '\n');
assert(
  appSrc.includes('checkForUpdates(APP_VERSION)') &&
    appSrc.includes('currentVersion={APP_VERSION}') &&
    appSrc.includes('autoRevoked: revoked') &&
    appSrc.includes('updateCheckInFlightRef') &&
    appSrc.includes('z-[60]') &&
    appSrc.includes('if (batchRes.appliedShares > 0 || batchRes.appliedMounts > 0)') &&
    appSrc.includes('const allOk = rollbackRes.success && strictRes.success;') &&
    appSrc.includes('showToast(res.success ? res.rebootJudgment.title : res.summary)'),
  'App.tsx must use centralized APP_VERSION, prevent overlapping checks, render toasts above modals, refresh OS policy after batch apply, check rollbackRes && strictRes success, and report accurate error toasts/autoRevoked state'
);

const updateModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'UpdateModal.tsx'), 'utf8');
assert(
  updateModalSrc.includes('role="dialog"') &&
    updateModalSrc.includes('aria-modal="true"') &&
    updateModalSrc.includes('github-update-modal') &&
    updateModalSrc.includes('btn-update-download') &&
    updateModalSrc.includes('btn-auto-replace-portable') &&
    updateModalSrc.includes('btn-cancel-portable-update') &&
    updateModalSrc.includes('portable-update-progress') &&
    updateModalSrc.includes('hasUserSelectedAssetRef') &&
    updateModalSrc.includes('btn-skip-update-version') &&
    updateModalSrc.includes('formatBytesHuman') &&
    updateModalSrc.includes('수신 중'),
  'UpdateModal.tsx must provide accessible dialog ARIA attributes, update confirmation, sticky selection, clean byte units, and portable auto-replace progress actions'
);

assert(
  bridgeSrc.includes('exportCrossOsBridgeBundle') &&
    bridgeSrc.includes('importCrossOsBridgeData') &&
    bridgeSrc.includes('mergedPolicies') &&
    bridgeSrc.includes('sanitizeLocalShareForStorage(') &&
    bridgeSrc.includes('sanitizeLocalShareForStorage(sanitizedLocal, netInfo)') &&
    bridgeSrc.includes('promotedPortableEntries') &&
    bridgeSrc.includes('guestNetworkLogonDenied: Boolean(parsed.guestNetworkLogonDenied)'),
  'shareBridge.ts missing cross-OS bidirectional bridge sync, hostPolicies merge, localStorage sanitization, or guestNetworkLogonDenied propagation'
);
assert(
  bridgeSrc.includes('Get-Command Get-SmbShare') && bridgeSrc.includes('net.exe share $p_share /delete /y'),
  'shareBridge.ts removeHostShare missing Win 7 PowerShell 2.0 net.exe share delete fallback'
);
const typesShareSrc = fs.readFileSync(path.join(rootDir, 'src', 'types', 'share.ts'), 'utf8');
assert(
  typesShareSrc.includes('username?: string;') &&
    bridgeSrc.includes('cacheLocationProfileCredentials(') &&
    bridgeSrc.includes('setCachedPassword(trimmedHost, trimmedShare, config.password)') &&
    bridgeSrc.includes('...(trimmedUser ? { username: trimmedUser } : {})'),
  'share.ts & shareBridge.ts must preserve MountedDrive.username, cache client passwords on mount, and cache Electron location credentials on load/import'
);
const portableStoreSrc = fs.readFileSync(path.join(rootDir, 'portableStore.js'), 'utf8');
assert(
  portableStoreSrc.includes('lmCompatibilityLevel') &&
    portableStoreSrc.includes('localAccountTokenFilterEnabled') &&
    portableStoreSrc.includes('guestNetworkLogonDenied') &&
    portableStoreSrc.includes('path.basename(filePath)'),
  'portableStore.js must preserve lmCompatibilityLevel, localAccountTokenFilterEnabled, guestNetworkLogonDenied, and use per-target temp filenames in atomicWriteJson'
);
assert(
  rootBuildBat.includes('HAS_EXE'),
  'build.bat must verify versioned executable output exists before reporting success'
);
assert(
  legacyPanelSrc.includes('onBridgeImported') &&
    legacyPanelSrc.includes('importCrossOsBridgeData(content, netInfo)') &&
    (legacyPanelSrc.includes('aria-label={`${share.shareName} 공유 해제`}') ||
      legacyPanelSrc.includes('aria-label={tx(`${share.shareName} 공유 해제`')) &&
    !legacyPanelSrc.includes('window.location.reload()'),
  'LegacySharingPanel.tsx must pass netInfo, provide accessible icon labels, and refresh state cleanly via onBridgeImported'
);
const viteCfgSrc = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
assert(
  viteCfgSrc.includes("target: 'chrome106'") &&
    viteCfgSrc.includes("cssTarget: 'chrome100'") &&
    viteCfgSrc.includes("cssMinify: 'lightningcss'"),
  'vite.config.ts must target chrome106/chrome100 with lightningcss so Electron 21 (Win7/8) lowers oklch() colors cleanly'
);
const distAssetsDir = path.join(rootDir, 'dist', 'assets');
if (fs.existsSync(distAssetsDir)) {
  const cssFiles = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.css'));
  for (const cssFile of cssFiles) {
    const cssText = fs.readFileSync(path.join(distAssetsDir, cssFile), 'utf8');
    assert(!cssText.includes('oklch('), `Built ${cssFile} still contains raw oklch() unsupported in Win7 Electron 21 Chromium 106`);
  }
}
const updateCheckerSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'updateChecker.ts'), 'utf8');
assert(
  updateCheckerSrc.includes('comparePreRelease') && updateCheckerSrc.includes("split('+')[0]"),
  'updateChecker.ts must strip +buildMetadata and compare numeric pre-release identifiers per SemVer 2.0'
);

// 8. Verify per-location UI components, bridge methods, and App.tsx wiring
const locBarSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LocationProfileBar.tsx'), 'utf8');
const locModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LocationManagerModal.tsx'), 'utf8');
const locEditViewSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LocationProfileEditView.tsx'), 'utf8');
for (const uiId of [
  'location-profile-bar',
  'select-location-profile',
  'btn-open-save-location',
  'btn-quick-import-location',
  'btn-open-location-manager',
  'btn-edit-active-location',
  'btn-batch-apply-location',
  'location-batch-result',
]) {
  assert(locBarSrc.includes(uiId), `LocationProfileBar.tsx missing control: ${uiId}`);
}
assert(
  locModalSrc.includes('role="dialog"') &&
    locModalSrc.includes('aria-modal="true"') &&
    locModalSrc.includes("e.key === 'Escape'") &&
    locModalSrc.includes('!loadingEditId') &&
    locModalSrc.includes('btn-save-new-location') &&
    locModalSrc.includes('btn-modal-import-json') &&
    locModalSrc.includes('LocationProfileEditView') &&
    locModalSrc.includes('onUpdateProfile') &&
    locModalSrc.includes('wasOpenRef') &&
    locModalSrc.includes('loadingEditId ?'),
  'LocationManagerModal.tsx missing accessible dialog, Escape/loadingEditId guard, wasOpenRef open-edge init, edit loading state, edit view, or save/import controls'
);
for (const editUiId of [
  'edit-loc-name',
  'edit-loc-desc',
  'edit-loc-patch-mode',
  'btn-edit-add-share',
  'btn-edit-add-client',
  'btn-cancel-location-edit',
  'btn-save-location-edit',
]) {
  assert(locEditViewSrc.includes(editUiId), `LocationProfileEditView.tsx missing edit control: ${editUiId}`);
}
assert(
  locEditViewSrc.includes("k.startsWith('share-')") &&
    locEditViewSrc.includes("k.startsWith('client-')") &&
    locEditViewSrc.includes('nextTtl ? {} : { autoRevokeOnExpiry: false }') &&
    locEditViewSrc.includes("mode === 'guest' ? { password: '', encryptedCredentials: undefined } : {}"),
  'LocationProfileEditView.tsx must re-index visiblePasswords on row deletion, clear autoRevokeOnExpiry when hostPreset TTL is cleared, and clear stale credentials when switching to guest mode'
);
assert(
  psEngineSrc.includes('Wait-Job -Job $job -Timeout 6'),
  'powershellEngine.ts buildRawSecurityRegistryScript must allow at least 6s for remote registry Wait-Job'
);
const hostPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'HostPanel.tsx'), 'utf8');
assert(
  hostPanelSrc.includes("pendingHostPreset.config.shareName !== 'AhBiShared'") &&
    !hostPanelSrc.includes('pendingHostPreset.config.password || prev.password'),
  'HostPanel.tsx must only set shareNameCustomized for non-default share name and must not carry over prev.password across profile presets'
);
assert(
  clientPanelSrc.includes('driveLetterOptions'),
  'ClientPanel.tsx missing dynamic driveLetterOptions for custom loaded location drive letters'
);
for (const fnMarker of [
  'normalizeLocationProfileId',
  'buildLocationProfileSnapshot',
  'listLocationProfiles',
  'saveLocationProfile',
  'saveEditedLocationProfile',
  'loadLocationProfile',
  'deleteLocationProfile',
  'exportLocationProfileFile',
  'importLocationProfileFile',
  'importLocationProfileFromJson',
  'applyLocationProfileBatch',
  '보안 계정 모드의 공유 암호를 복원할 수 없습니다',
  '보안 계정 모드의 접속 암호가 비어 있습니다',
]) {
  assert(bridgeSrc.includes(fnMarker), `shareBridge.ts missing location/credential guard: ${fnMarker}`);
}
assert(
  bridgeSrc.includes('username = username || dec.username;') &&
    !bridgeSrc.includes('username = dec.username || username;') &&
    bridgeSrc.includes('const res = await window.ahbiShareElectron.saveLocationProfile(profile);') &&
    /if \(res\.success && res\.profile\) \{\r?\n\s+this\.cacheLocationProfileCredentials\(res\.profile\);/.test(bridgeSrc),
  'shareBridge.ts must prioritize explicit username in loadWebPreviewPortable and re-cache decrypted res.profile after Electron saveLocationProfile'
);
assert(
  rollbackPanelSrc.includes('const res = await onFullSecurityRollback();') &&
    rollbackPanelSrc.includes("setFeedback({ scope: 'full', ...res });") &&
    appSrc.includes('return { success: allOk, message: msg };') &&
    /if \(!jobKey\) \{\r?\n\s+return \{ success: false, message: (?:tx\()?'다른 작업이 진행 중입니다\.'/.test(appSrc),
  'App.tsx handleFullSecurityRollback & RollbackPanel.tsx must propagate exact full rollback success/failure state instead of hardcoding success: true'
);
assert(
  modMain.includes("let stagingDir = '';") &&
    modMain.includes('if (!stagingDir) return;') &&
    modMain.includes("stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-portable-update-'));"),
  'main.js install-portable-update must create stagingDir inside try/catch with null-guarded cleanupStaging'
);
assert(
  appSrc.includes('LocationProfileBar') &&
    appSrc.includes('LocationManagerModal') &&
    appSrc.includes('WorkProgressModal') &&
    appSrc.includes('startProgressJob') &&
    appSrc.includes('applyLocationProfileToWorkspace') &&
    appSrc.includes('handleLoadLocationProfileForEdit') &&
    appSrc.includes('handleUpdateLocationProfile') &&
    appSrc.includes("firstShare.authMode === 'account' ? firstShare.password || '' : ''") &&
    appSrc.includes("preset.authMode === 'account' ? preset.password || '' : ''") &&
    appSrc.includes('Copyright © 2026 AhBiYout. All rights reserved.'),
  'App.tsx missing LocationProfileBar / LocationManagerModal / WorkProgressModal wiring, profile edit handlers, cross-profile password isolation, or AhBiYout copyright'
);
  const validSharesBridgeCheck =
    bridgeSrc.includes('const validShares = profile.savedShares.filter') &&
    bridgeSrc.includes('호스트 공유폴더(${i + 1}/${validShares.length})');
  assert(
    validSharesBridgeCheck,
    'shareBridge.ts applyLocationProfileBatch must filter validShares identically to App.tsx before emitting progress indices'
  );
  const progressModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'WorkProgressModal.tsx'), 'utf8');
  const indexCssSrc = fs.readFileSync(path.join(rootDir, 'src', 'index.css'), 'utf8');
  assert(
    progressModalSrc.includes('role="dialog"') &&
      progressModalSrc.includes('aria-modal="true"') &&
      progressModalSrc.includes('AUTO_CLOSE_DELAY_MS = 1500') &&
      progressModalSrc.includes('ahbi-motion-ring-cw') &&
      progressModalSrc.includes('ahbi-motion-ring-ccw') &&
      progressModalSrc.includes('if (e.target === e.currentTarget && !isRunning)') &&
      progressModalSrc.includes("document.body.style.overflow = 'hidden'") &&
      progressModalSrc.includes('modalRef') &&
      progressModalSrc.includes('previousFocusRef') &&
      indexCssSrc.includes('@keyframes ahbi-ring-cw') &&
      indexCssSrc.includes('@keyframes ahbi-ring-ccw') &&
      indexCssSrc.includes('animation-iteration-count: 1 !important'),
    'WorkProgressModal.tsx / src/index.css missing dual-ring animation, running lock, focus trap, scroll lock, reduced-motion iteration limit, or 1.5s success auto-close guard'
  );
  const netEvoAuditSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'networkEvolution.ts'), 'utf8');
  const connCodeAuditSrc = fs.readFileSync(path.join(rootDir, 'src', 'utils', 'connectionCode.ts'), 'utf8');
  assert(
    typesShareSrc.includes('guestAccountEnabled?: boolean;') &&
      psEngineSrc.includes('const shouldDisableGuest501 = !rollbackSnapshot?.guestAccountEnabled;') &&
      psEngineSrc.includes('$guestLegacyWmi') &&
      bridgeSrc.includes('guestAccountEnabled: Boolean(current.guestAccountEnabled)') &&
      bridgeSrc.includes('everyoneIncludesAnonymous: restoredGuestAllow') &&
      bridgeSrc.includes('let diskHostPreset: LocationHostPreset | undefined;') &&
      bridgeSrc.includes('encryptWebSimCredentials(hpUser, hpPass)') &&
      bridgeSrc.includes('decryptWebSimCredentials(hp.encryptedCredentials)') &&
      netEvoAuditSrc.includes('cliRequireSig: isPreset ? (snap.smbServerSigningRequired ? 1 : 0) : null') &&
      netEvoAuditSrc.includes('everyAnon: isPreset ? (snap.allowInsecureGuestAuth ? 1 : 0) : null') &&
      locEditViewSrc.includes('validateShareName') &&
      locEditViewSrc.includes('validateFolderPath') &&
      locEditViewSrc.includes('validateTargetHost') &&
      locEditViewSrc.includes('호스트 폼 프리셋의 보안 계정 비밀번호를 입력하세요.') &&
      mainJsSrc.includes("cleanTarget.startsWith('-')") &&
      connCodeAuditSrc.includes('/^-/.test(trimmed)') &&
      updateCheckerSrc.includes('/^https?:\\/\\//i.test(rawTarget)') &&
      !updateCheckerSrc.includes('window.open('),
    '11th audit regressions failed: legacy_bridge_rollback *-501 Guest disable, web sim symmetry, Web Preview location encryption, non-preset snapshot guard, LocationProfileEditView validation, leading-hyphen guard, or openExternalReleaseUrl safety'
  );
  const locPreflightModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LocationPreflightModal.tsx'), 'utf8');
  assert(
    typesShareSrc.includes('LocationPreflightReport') &&
      typesShareSrc.includes('LocationPreflightItemResult') &&
      psEngineSrc.includes('buildLocationPreflightScript') &&
      bridgeSrc.includes('preflightLocationProfileBatch') &&
      bridgeSrc.includes('buildLocationPreflightScript(') &&
      locPreflightModalSrc.includes('role="dialog"') &&
      locPreflightModalSrc.includes('aria-modal="true"') &&
      locPreflightModalSrc.includes('preflight-summary-banner') &&
      locPreflightModalSrc.includes('btn-preflight-rerun') &&
      locPreflightModalSrc.includes('btn-preflight-edit-profile') &&
      locPreflightModalSrc.includes('btn-preflight-confirm-apply') &&
      appSrc.includes('LocationPreflightModal') &&
      appSrc.includes('runPreflightCheckForProfile') &&
      appSrc.includes('executeBatchApplyLocation'),
    'Location batch Pre-flight Check (types, PowerShell engine, shareBridge, LocationPreflightModal UI & App wiring) check failed'
  );
  const clientPanelAuthSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ClientPanel.tsx'), 'utf8');
  const legacyPanelAuthSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LegacySharingPanel.tsx'), 'utf8');
  assert(
    connCodeAuditSrc.includes('resolveClientAccountCredentials') &&
      connCodeAuditSrc.includes('validateAccountUsername') &&
      clientPanelAuthSrc.includes('showClientPass') &&
      clientPanelAuthSrc.includes('EyeOff') &&
      legacyPanelAuthSrc.includes('showLegacyClientPass') &&
      appSrc.includes('inferredTarget'),
    'Client credential resolution helper, validateAccountUsername, password visibility toggles in ClientPanel/LegacySharingPanel, and App.tsx inferred client target fallback must be present'
  );
  const presetGridSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'PresetPasswordGrid.tsx'), 'utf8');
  const matrixRefreshSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'NetworkMatrixPanel.tsx'), 'utf8');
  assert(
    presetGridSrc.includes("username: 'Visitor'") &&
      !presetGridSrc.includes("username: 'Guest'") &&
      hostPanelSrc.includes('PresetPasswordGrid') &&
      hostPanelSrc.includes('validateAccountUsername') &&
      hostPanelSrc.includes('disabled={isExecuting || isRefreshing}') &&
      clientPanelAuthSrc.includes('PresetPasswordGrid') &&
      clientPanelAuthSrc.includes('switchToAccountMode') &&
      clientPanelAuthSrc.includes('getHostCandidates') &&
      clientPanelAuthSrc.includes('disabled={isConnecting || isRefreshing}') &&
      legacyPanelAuthSrc.includes('PresetPasswordGrid') &&
      legacyPanelAuthSrc.includes('validateAccountUsername') &&
      legacyPanelAuthSrc.includes('getHostCandidates') &&
      legacyPanelAuthSrc.includes('disabled={isScanning || isRefreshing}') &&
      rollbackPanelSrc.includes('disabled={busyScope !== null || isInspecting || isRefreshing}') &&
      hostPanelSrc.includes('btn-refresh-host') &&
      clientPanelAuthSrc.includes('btn-refresh-client') &&
      matrixRefreshSrc.includes('btn-refresh-matrix') &&
      legacyPanelAuthSrc.includes('btn-refresh-legacy') &&
      appSrc.includes('btn-refresh-logs') &&
      rollbackPanelSrc.includes('btn-refresh-rollback') &&
      appSrc.includes('activeLocationProfileRef'),
    '12th audit regressions failed: numeric account presets (Visitor avoiding *-501 Guest lock), validateAccountUsername, hostCandidates, switchToAccountMode, 6-tab refresh buttons, or concurrency guards missing'
  );
  assert(
    locEditViewSrc.includes('validateAccountUsername') &&
      locModalSrc.includes('!isSaving && !isBatchApplying && !loadingEditId') &&
      locModalSrc.includes('disabled={isSaving || isBatchApplying || Boolean(loadingEditId)}') &&
      locModalSrc.includes('disabled={isSaving || isBatchApplying}') &&
      bridgeSrc.includes('const resolvedAuthMode: AuthMode =') &&
      bridgeSrc.includes('decodeConnectionCode(s.connectionCode)') &&
      bridgeSrc.includes('this.pingHost(host, [], netInfo)') &&
      (mainJsSrc.match(/if \(downloadState\.cancelled\)/g) || []).length >= 2 &&
      psEngineSrc.includes('[int]$lmKey.LmCompatibilityLevel -lt 3') &&
      bridgeSrc.includes('webSimPolicyBase.lmCompatibilityLevel < 3') &&
      rollbackReportSrc.includes('report!.recommendedModes.length > 0') &&
      !rollbackReportSrc.includes('report!.partialCount > 0'),
    '13th audit regressions failed: LocationProfileEditView validateAccountUsername, LocationManagerModal loadingEditId/isBatchApplying guards, shareBridge client account snapshot & Web Preview hydration & preflight ping netInfo, main.js updater cancel race guard, strict_26h2_default LmCompatibilityLevel < 3 hardening, or SecurityRollbackReport remediation condition'
  );
  assert(
    progressModalSrc.includes('const onCloseRef = useRef(onClose);') &&
      !progressModalSrc.includes('}, [job.isOpen, isSuccess, job.jobKey, onClose]);') &&
      !progressModalSrc.includes('}, [job.isOpen, isRunning, onClose]);') &&
      locPreflightModalSrc.includes('const onCloseRef = useRef(onClose);') &&
      !locPreflightModalSrc.includes('}, [isOpen, isChecking, isExecuting, onClose]);') &&
      legacyPanelAuthSrc.includes('driveLetterOptions') &&
      legacyPanelAuthSrc.includes('switchToAccountMode') &&
      legacyPanelAuthSrc.includes('diag.isHostAuthOrGuestIssue') &&
      legacyPanelAuthSrc.includes('buildHostGuestUnlockPsCommand') &&
      legacyPanelAuthSrc.includes('if (isBusy) return;') &&
      appSrc.includes('onOpenDiagnostics={(errText) => {') &&
      hostPanelSrc.includes('if (isExecuting || isRefreshing) return;') &&
      clientPanelAuthSrc.includes('if (isConnecting || isRefreshing) return;') &&
      mainJsSrc.includes('tagName = decodeURIComponent(tagMatch[1]);') &&
      mainJsSrc.includes('tagName = tagMatch[1];'),
    '14th audit regressions failed: WorkProgressModal/LocationPreflightModal onCloseRef timer/listener stability, LegacySharingPanel failure recovery parity/driveLetterOptions/isBusy submit guard, HostPanel/ClientPanel Enter-key busy guards, or main.js Atom tag decodeURIComponent try/catch guard'
  );
  const legacyScriptEngineSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'legacyScriptEngine.ts'), 'utf8');
  assert(
    legacyPanelAuthSrc.includes("const checkServerHostSide = direction === 'bidirectional' || direction === 'modern_to_legacy';") &&
      legacyPanelAuthSrc.includes("const checkClientSide = direction === 'bidirectional' || direction === 'legacy_to_modern';") &&
      legacyPanelAuthSrc.includes('policyStatus.firewall445Allowed === false') &&
      legacyPanelAuthSrc.includes('policyStatus.guestNetworkLogonDenied') &&
      legacyScriptEngineSrc.includes('[char]34+$gName+[char]34') &&
      legacyScriptEngineSrc.includes('게스트$') &&
      legacyScriptEngineSrc.includes('LanmanWorkstationPolicy.reg') &&
      legacyScriptEngineSrc.includes('Resetting modified security values to hardened baseline first...') &&
      legacyScriptEngineSrc.includes('@FirewallAPI.dll,-28502') &&
      legacyScriptEngineSrc.includes('profile=any') &&
      legacyScriptEngineSrc.includes('/featurename:SMB1Protocol /all /norestart') &&
      psEngineSrc.includes('/v forceguest /t REG_DWORD /d 0') &&
      psEngineSrc.includes('HNetCfg.FwPolicy2') &&
      psEngineSrc.includes('AhBiShare-Legacy-SMB-445') &&
      psEngineSrc.includes('mrxsmb10 start= demand') &&
      psEngineSrc.includes('로컬 공유 계정 생성/갱신 실패 (') &&
      netEvoAuditSrc.includes("code: 'Error 58'") &&
      netEvoAuditSrc.includes('snap.osBuild > 0 && snap.osBuild < 10240 ? 1 : 0') &&
      bridgeSrc.includes('build > 0 && build < 9200') &&
      bridgeSrc.includes('async ensureLegacyRollbackSnapshot(') &&
      appSrc.includes('await shareBridge.ensureLegacyRollbackSnapshot(freshNet)'),
    '15th audit (Legacy OS sharing verification) regressions failed: inverted direction check, [char]34/게스트$ quote & SID handling, baseline-first rollback overlay, forceguest=0 reset, HNetCfg.FwPolicy2 Win 7 profile, AhBiShare-Legacy-SMB-445 detection, Win 7 mrxsmb10 demand rollback, Error 58 diagnostic, Win 7/8.1 osDisplayVersion fallback, or account-mode client guest-unlock skip'
  );
  const typesShareProbeSrc = fs.readFileSync(path.join(rootDir, 'src', 'types', 'share.ts'), 'utf8');
  const probeBarSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ShareAuthProbeBar.tsx'), 'utf8');
  assert(
    typesShareProbeSrc.includes('export interface ShareAuthProbeResult') &&
      typesShareProbeSrc.includes("'client_guest_blocked'") &&
      psEngineSrc.includes('export function buildShareAuthProbeScript(') &&
      psEngineSrc.includes('WNetCancelConnection2') &&
      psEngineSrc.includes('lpLocalName = $null') &&
      psEngineSrc.includes('existing_session_conflict') &&
      psEngineSrc.includes("-ieq 'IPC$'") &&
      psEngineSrc.includes('$hasExplicitCredReject') &&
      mainJsSrc.includes("Arguments = ('view ' + [char]34 + '\\\\\\\\' + $p_ip + [char]34)") &&
      mainJsSrc.includes('$procNv.WaitForExit(4000)') &&
      mainJsSrc.includes('authModeHint = $hint') &&
      bridgeSrc.includes('async probeShareAuthMode(') &&
      clientPanelAuthSrc.includes('<ShareAuthProbeBar') &&
      clientPanelAuthSrc.includes('suppressedAutoSwitchKeysRef') &&
      clientPanelAuthSrc.includes('inFlightProbeRef') &&
      clientPanelAuthSrc.includes('completedProbeRef') &&
      clientPanelAuthSrc.includes('ahbishare:autoswitch-changed') &&
      legacyPanelAuthSrc.includes('<ShareAuthProbeBar') &&
      legacyPanelAuthSrc.includes('runLegacyShareAuthProbe') &&
      legacyPanelAuthSrc.includes('inFlightProbeRef') &&
      legacyPanelAuthSrc.includes('ahbishare:autoswitch-changed') &&
      probeBarSrc.includes('auto-switch-toggle') &&
      probeBarSrc.includes('btn-undo-autoswitch') &&
      !probeBarSrc.includes('border-l-4'),
    'Manual NAS/Share auth probe & 16th audit regressions failed: ShareAuthProbeResult, buildShareAuthProbeScript IPC$/precedence, main.js ProcessStartInfo 4s timeout/authModeHint, probeShareAuthMode, ShareAuthProbeBar Zero-Pill banner, or ClientPanel/LegacySharingPanel inFlightProbeRef race guards missing'
  );
  const connCodeUncSrc = fs.readFileSync(path.join(rootDir, 'src', 'utils', 'connectionCode.ts'), 'utf8');
  const hostActiveSharesSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'HostActiveSharesSection.tsx'), 'utf8');
  const hostPanelCombinedSrc = `${hostPanelSrc}\n${hostActiveSharesSrc}`;
  assert(
    connCodeUncSrc.includes('export function resolveActiveShareUncPath(') &&
      hostPanelCombinedSrc.includes('resolveActiveShareUncPath(share, netInfo.primaryIp)') &&
      hostPanelCombinedSrc.includes('탐색기에서 열기') &&
      hostPanelCombinedSrc.includes('onOpenFolder(uncTarget)') &&
      legacyPanelAuthSrc.includes('resolveActiveShareUncPath(share, netInfo.primaryIp)') &&
      legacyPanelAuthSrc.includes('탐색기에서 열기') &&
      legacyPanelAuthSrc.includes('onOpenPath(uncTarget)') &&
      bridgeSrc.includes('Windows 탐색기에서 열었습니다:') &&
      mainJsSrc.includes("const explorerExe = fs.existsSync(candidateExe) ? candidateExe : 'explorer.exe';") &&
      mainJsSrc.includes('spawn(explorerExe, [normalized], {'),
    'ActiveShare Open-in-Explorer UNC feature assertions failed: resolveActiveShareUncPath, HostPanel/LegacySharingPanel button, or main.js explorer.exe UNC handler missing'
  );
  assert(
    typesShareProbeSrc.includes('export interface SmartAuthDetectionResult') &&
      typesShareProbeSrc.includes('export interface SmartAuthTargetInput') &&
      bridgeSrc.includes('export interface') === false && // sanity: interfaces live in types/share.ts
      bridgeSrc.includes('SMART_AUTH_CACHE_TTL_MS') &&
      bridgeSrc.includes('function parseSmartAuthTarget(') &&
      bridgeSrc.includes('function resolveKnownSmartAuthHint(') &&
      bridgeSrc.includes('clearSmartAuthCache(') &&
      bridgeSrc.includes('evaluateSmartAuthDecision(') &&
      bridgeSrc.includes('async detectSmartShareAuth(') &&
      bridgeSrc.includes('isSmartAuthSuppressed(') &&
      bridgeSrc.includes('setSmartAuthSuppressed(') &&
      probeBarSrc.includes('smartResult?: SmartAuthDetectionResult | null') &&
      probeBarSrc.includes('canAlignSession') &&
      clientPanelAuthSrc.includes('shareBridge.detectSmartShareAuth(') &&
      clientPanelAuthSrc.includes('shareBridge.evaluateSmartAuthDecision(') &&
      legacyPanelAuthSrc.includes('shareBridge.detectSmartShareAuth(') &&
      legacyPanelAuthSrc.includes('shareBridge.evaluateSmartAuthDecision(') &&
      connCodeUncSrc.includes('export function isValidIpv4Address(') &&
      bridgeSrc.includes('async probeSmbTarget(') &&
      appSrc.includes('const probeSmbTarget = useCallback(') &&
      appSrc.includes('[clientDraft.targetHost, probeSmbTarget]'),
    'Smart Auth Detection assertions failed: SmartAuthDetectionResult types, shareBridge.detectSmartShareAuth/probeSmbTarget/suppression/caching, isValidIpv4Address, App.tsx probeSmbTarget useEffect, ShareAuthProbeBar smartResult, or ClientPanel/LegacySharingPanel integration missing'
  );
  assert(
    appSrc.includes("if (finalDecision.action !== 'auto_switch' || !finalDecision.switchToMode) return;") &&
      appSrc.includes('hasValidAbshareTokenRef') &&
      appSrc.includes('skipNextIpProbeHostRef') &&
      appSrc.includes('onAbshareTokenValidityChange') &&
      clientPanelAuthSrc.includes('pendingClientAuthMode.targetHost') &&
      clientPanelAuthSrc.includes('pendingClientAuthMode.switchedFrom ||') &&
      clientPanelAuthSrc.includes("setCodeParseState('empty');") &&
      clientPanelAuthSrc.includes("setRawCodeInput('');") &&
      legacyPanelAuthSrc.includes("setCodeParseState('empty');") &&
      legacyPanelAuthSrc.includes("setRawCodeInput('');") &&
      portableStoreSrc.includes('function readUtf8WithRetrySync(') &&
      portableStoreSrc.includes('if (!loc.writeProtected)') &&
      mainJsSrc.includes('writeProtected: Boolean(writeRes.writeProtected)') &&
      readmeSrc.includes('탐색기에서 열기') &&
      readmeSrc.includes('probeSmbTarget') &&
      readmeEnSrc.includes('Open in Explorer') &&
      readmeEnSrc.includes('probeSmbTarget') &&
      fs.readFileSync(path.join(rootDir, 'docs', 'PATCH_NOTES.md'), 'utf8').includes('제17차 자아성찰 심층 점검') &&
      fs.readFileSync(path.join(rootDir, 'docs', 'github_release_post.md'), 'utf8').includes('17차 자아성찰 심층 점검') &&
      bloggerDoc.includes('17차 자아성찰') &&
      bloggerDoc.includes('탐색기에서 열기') &&
      bloggerDoc.includes('probeSmbTarget'),
    '17th Deep Audit & doc sync assertions failed: App.tsx strict Smart Auth policy/suppression/token guard, ClientPanel pendingClientAuthMode debounce preservation & rawCodeInput reset, LegacySharingPanel suppression & rawCodeInput reset, portableStore readUtf8WithRetrySync, main.js export writeProtected propagation, or updated docs missing'
  );
  pass('LICENSE, CRLF .bat scripts, Inno Setup, Win 7 isolation & Chromium 106 CSS, Cross-OS sync, location profiles & accessibility verified');

// 9. Functional unit test of portableUpdater.js (runtime detection, edition matching, URL allowlist, PE verification, PS 2.0 script)
const portableUpdater = require(path.join(rootDir, 'portableUpdater.js'));
const tmpUpdaterDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-updater-verify-'));
try {
  const fakeOldExe = path.join(tmpUpdaterDir, "AhBi_Share_OneClick-Lite_v1.0.0'test.exe");
  const validPeBuf = Buffer.concat([Buffer.from([0x4d, 0x5a]), Buffer.alloc(2046, 0)]);
  fs.writeFileSync(fakeOldExe, validPeBuf);

  const peCheck = portableUpdater.validateDownloadedExecutable(fakeOldExe, validPeBuf.length);
  assert.strictEqual(peCheck.valid, true, 'Valid MZ PE buffer must pass validateDownloadedExecutable');

  const badPePath = path.join(tmpUpdaterDir, 'bad.exe');
  fs.writeFileSync(badPePath, '<html>404 Not Found</html>'.repeat(100));
  const badCheck = portableUpdater.validateDownloadedExecutable(badPePath);
  assert.strictEqual(badCheck.valid, false, 'HTML response must fail PE validation');

  const liteRuntime = portableUpdater.detectPortableRuntimeInfo({
    env: { PORTABLE_EXECUTABLE_FILE: fakeOldExe },
    app: { isPackaged: true, getName: () => 'AhBi_Share_OneClick_Lite', getVersion: () => '1.0.0' },
    execPath: 'C:\\Temp\\app.exe',
    platform: 'win32',
    osBuild: 26100,
  });
  assert.strictEqual(liteRuntime.isPortable, true);
  assert.strictEqual(liteRuntime.canSelfReplace, true);
  assert.strictEqual(liteRuntime.writeProtected, false);
  assert.strictEqual(liteRuntime.edition, 'lite');

  assert.strictEqual(
    portableUpdater.detectEdition({
      appName: 'AhBi_Share_OneClick',
      portableExePath: 'D:\\Win7_Backup\\Lite_Folder\\AhBi_Share_OneClick_v1.0.0.exe',
      execPath: 'C:\\LiteTemp\\app.exe',
      electronVersion: '41.3.0',
      osBuild: 26100,
    }),
    'standard',
    'detectEdition must ignore win7/lite substrings in parent directory names'
  );

  const sampleAssets = [
    { name: 'AhBi_Share_OneClick-Setup_v1.1.0.exe', browserDownloadUrl: 'https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/download/v1.1.0/AhBi_Share_OneClick-Setup_v1.1.0.exe', size: 100 },
    { name: 'AhBi_Share_OneClick-Lite-Setup_v1.1.0.exe', browserDownloadUrl: 'https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/download/v1.1.0/AhBi_Share_OneClick-Lite-Setup_v1.1.0.exe', size: 100 },
    { name: 'AhBi_Share_OneClick_v1.1.0.exe', browserDownloadUrl: 'https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/download/v1.1.0/AhBi_Share_OneClick_v1.1.0.exe', size: 100 },
    { name: 'AhBi_Share_OneClick-Lite_v1.1.0.exe', browserDownloadUrl: 'https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/download/v1.1.0/AhBi_Share_OneClick-Lite_v1.1.0.exe', size: 100 },
    { name: 'AhBi_Share_OneClick_Win7_v1.1.0.exe', browserDownloadUrl: 'https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/download/v1.1.0/AhBi_Share_OneClick_Win7_v1.1.0.exe', size: 100 },
  ];
  assert.strictEqual(
    portableUpdater.selectMatchingPortableAsset(sampleAssets, { edition: 'standard', osBuild: 26100 }).name,
    'AhBi_Share_OneClick_v1.1.0.exe'
  );
  assert.strictEqual(
    portableUpdater.selectMatchingPortableAsset(sampleAssets, { edition: 'lite', osBuild: 26100 }).name,
    'AhBi_Share_OneClick-Lite_v1.1.0.exe'
  );
  assert.strictEqual(
    portableUpdater.selectMatchingPortableAsset(sampleAssets, { edition: 'win7', osBuild: 7601 }).name,
    'AhBi_Share_OneClick_Win7_v1.1.0.exe'
  );

  assert.strictEqual(
    portableUpdater.isAllowedGitHubDownloadUrl('https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/download/v1.1.0/AhBi_Share_OneClick_v1.1.0.exe'),
    true
  );
  assert.strictEqual(
    portableUpdater.isAllowedGitHubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset-2e65be/test'),
    true
  );
  assert.strictEqual(
    portableUpdater.isAllowedGitHubDownloadUrl('https://evil.example.com/payload.exe'),
    false
  );

  const parsedHtmlAssets = portableUpdater.parseExpandedAssetsHtml(
    '<a href="/ahbiyout-all/AhBiShare-OneClick/releases/download/v1.1.0/AhBi_Share_OneClick_v1.1.0.exe">dl</a>'
  );
  assert.strictEqual(parsedHtmlAssets.length, 1);
  assert.strictEqual(parsedHtmlAssets[0].name, 'AhBi_Share_OneClick_v1.1.0.exe');

  const psSelfScript = portableUpdater.buildPortableSelfUpdatePsScript({
    appPid: 1234,
    parentPid: 1200,
    oldExePath: fakeOldExe,
    stagedExePath: path.join(tmpUpdaterDir, 'new.exe'),
    targetExePath: path.join(tmpUpdaterDir, 'AhBi_Share_OneClick-Lite_v1.1.0.exe'),
    stagingDir: tmpUpdaterDir,
  });
  const probeIdx = psSelfScript.indexOf('.ahbishare_update_probe_');
  const removeOldIdx = psSelfScript.indexOf('Remove-Item -LiteralPath $oldExe -Force');
  assert(
    probeIdx >= 0 &&
      removeOldIdx > probeIdx &&
      psSelfScript.includes('exit 4') &&
      psSelfScript.includes('Remove-Item -LiteralPath $oldExe -Force') &&
      psSelfScript.includes('Copy-Item -LiteralPath $stagedExe -Destination $targetExe -Force') &&
      psSelfScript.includes('old_portable_backup.exe') &&
      psSelfScript.includes('Test-ValidPeExe $targetExe') &&
      psSelfScript.includes('Copy-Item -LiteralPath $backupOldExe -Destination $oldExe -Force') &&
      psSelfScript.includes('Start-Process -FilePath $targetExe') &&
      psSelfScript.includes("''test.exe") &&
      !psSelfScript.includes('[PSCustomObject]@{') &&
      !/\s-(?:in|notin)\b/.test(psSelfScript),
    'buildPortableSelfUpdatePsScript must be PS 2.0 compatible, probe USB writability before modifying oldExe (exit 4), backup old EXE, verify target PE MZ header with rollback, escape single quotes, delete old EXE, copy target EXE, and relaunch'
  );

  // Verify USB write-safety: ZERO write-protection injection patterns anywhere in app runtime/scripts, and atomic USB saves in main.js
  assert(
    mainJsSrc.includes('probeDirectoryWriteSafety(targetDir') &&
      mainJsSrc.includes('atomicWriteBuffer(outPath, fileBuf') &&
      mainJsSrc.includes('probeDirectoryWriteSafety(runtime.portableDir'),
    'main.js must verify target directory write safety and use atomicWriteBuffer in save-legacy-scripts and check portableDir write safety before portable self-update'
  );
  const issSrc = fs.readFileSync(path.join(rootDir, 'installer', 'setup.iss'), 'utf8');
  for (const [label, srcText] of [
    ['main.js', mainJsSrc],
    ['portableStore.js', portableStoreSrc],
    ['portableUpdater.js', fs.readFileSync(path.join(rootDir, 'portableUpdater.js'), 'utf8')],
    ['src/services/powershellEngine.ts', psEngineSrc],
    ['src/services/legacyScriptEngine.ts', legacyScriptEngineSrc],
    ['src/services/shareBridge.ts', bridgeSrc],
    ['src/services/troubleshootPlaybook.ts', fs.readFileSync(path.join(rootDir, 'src', 'services', 'troubleshootPlaybook.ts'), 'utf8')],
    ['installer/setup.iss', issSrc],
  ]) {
    assert(
      !/StorageDevicePolicies|diskpart|attrib\s+\+r\b|IsReadOnly\s*=\s*\$true|Set-Disk|Set-Volume|autorun\.inf|\b0o4[04]0\b/i.test(srcText),
      `${label} must NEVER inject USB write-protection policies, diskpart readonly attributes, attrib +R, IsReadOnly=$true, autorun.inf, or 0o444/0o400 read-only modes`
    );
  }

  pass('portableUpdater.js runtime edition detection, GitHub asset allowlist, PE validation, PS 2.0 pre-delete USB probe & zero write-protect injection verified');
} finally {
  fs.rmSync(tmpUpdaterDir, { recursive: true, force: true });
}

// 10. Functional unit test of Semantic Versioning 3-tier bump & auto patch-note recorder
const bumpTool = require(path.join(rootDir, 'scripts', 'bump_version.js'));
assert.strictEqual(bumpTool.computeNextSemVer('1.1.0', 'major'), '2.0.0');
assert.strictEqual(bumpTool.computeNextSemVer('1.1.0', 'minor'), '1.2.0');
assert.strictEqual(bumpTool.computeNextSemVer('1.1.0', 'patch'), '1.1.1');
const tmpBumpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-semver-verify-'));
try {
  fs.mkdirSync(path.join(tmpBumpRoot, 'public'), { recursive: true });
  fs.mkdirSync(path.join(tmpBumpRoot, 'src'), { recursive: true });
  fs.mkdirSync(path.join(tmpBumpRoot, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(tmpBumpRoot, 'installer'), { recursive: true });
  fs.mkdirSync(path.join(tmpBumpRoot, 'src-tauri'), { recursive: true });
  fs.writeFileSync(path.join(tmpBumpRoot, 'package.json'), JSON.stringify({ name: 'test', version: '1.1.0' }, null, 2));
  fs.writeFileSync(path.join(tmpBumpRoot, 'public', 'config.json'), JSON.stringify({ version: '1.1.0' }, null, 2));
  fs.writeFileSync(path.join(tmpBumpRoot, 'src', 'version.ts'), "export const APP_VERSION = '1.1.0';\n");
  fs.writeFileSync(path.join(tmpBumpRoot, 'installer', 'setup.iss'), '#define AppVersion "1.1.0"\n');
  fs.writeFileSync(path.join(tmpBumpRoot, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ productName: 'AhBi_Share_OneClick_Lite', version: '1.1.0' }, null, 2));
  fs.writeFileSync(
    path.join(tmpBumpRoot, 'src-tauri', 'Cargo.toml'),
    '[package]\nname = "ahbishare-oneclick-lite"\nversion = "1.1.0"\nedition = "2021"\n\n[dependencies]\ntauri = { version = "2", features = [] }\n'
  );
  fs.writeFileSync(path.join(tmpBumpRoot, 'README.md'), '# AhBi_Share_OneClick v1.1.0\nAhBi_Share_OneClick_v1.1.0.exe\n');
  fs.writeFileSync(path.join(tmpBumpRoot, 'docs', 'PATCH_NOTES.md'), '# 🛠 AhBi_Share_OneClick 패치 노트 (Patch Notes)\n\n## 📅 v1.1.0\n');
  fs.writeFileSync(path.join(tmpBumpRoot, 'docs', 'google_blogger_post.md'), 'AhBi_Share_OneClick v1.1.0\nAhBi_Share_OneClick_v1.1.0.exe\n');
  fs.writeFileSync(path.join(tmpBumpRoot, 'docs', 'github_release_post.md'), 'AhBi_Share_OneClick v1.1.0\nAhBi_Share_OneClick-Lite_v1.1.0.exe\n');

  const bumpRes = bumpTool.runBump({
    level: 'patch',
    summary: 'Win7 테스트 패치',
    notes: ['특이점 자동 기록 테스트'],
    targetRoot: tmpBumpRoot,
  });
  assert.strictEqual(bumpRes.nextVersion, '1.1.1');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmpBumpRoot, 'package.json'), 'utf8')).version, '1.1.1');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmpBumpRoot, 'public', 'config.json'), 'utf8')).version, '1.1.1');
  assert(fs.readFileSync(path.join(tmpBumpRoot, 'src', 'version.ts'), 'utf8').includes('1.1.1'));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(tmpBumpRoot, 'src-tauri', 'tauri.conf.json'), 'utf8')).version, '1.1.1');
  const bumpedCargo = fs.readFileSync(path.join(tmpBumpRoot, 'src-tauri', 'Cargo.toml'), 'utf8');
  assert(bumpedCargo.includes('version = "1.1.1"') && bumpedCargo.includes('tauri = { version = "2", features = [] }'), 'Cargo.toml bump must update [package] version without altering [dependencies]');
  const patchText = fs.readFileSync(path.join(tmpBumpRoot, 'docs', 'PATCH_NOTES.md'), 'utf8');
  assert(patchText.includes('v1.1.1') && patchText.includes('[PATCH]') && patchText.includes('특이점 자동 기록 테스트'));
  assert(patchText.indexOf('v1.1.1') < patchText.indexOf('v1.1.0'), 'New patch note must appear above previous version');
  pass('Semantic Versioning 3-tier (MAJOR.MINOR.PATCH) sync & auto PATCH_NOTES.md recorder verified');
} finally {
  fs.rmSync(tmpBumpRoot, { recursive: true, force: true });
}

// 11. Verify USB bidirectional troubleshootTickets persistence, credential stripping, shareBridge preservation & wizard wiring
const tmpTroubleshootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-troubleshoot-'));
try {
  const tsStore = portableStore.createPortableStore({
    env: { PORTABLE_EXECUTABLE_DIR: tmpTroubleshootDir },
    app: { isPackaged: true, getPath: () => tmpTroubleshootDir },
  });

  // Verify credential sanitization helper strips passwords, tokens, and cmdkey /pass
  const redactedSummary = portableStore.stripSensitiveCredentialText(
    'Failed with ABSHARE://abcDEF12345== password=MySuperSecret! cmdkey /add:192.168.0.10 /user:Admin /pass:SecretPass99'
  );
  assert(!redactedSummary.includes('abcDEF12345=='), 'stripSensitiveCredentialText must redact ABSHARE:// tokens');
  assert(!redactedSummary.includes('MySuperSecret!'), 'stripSensitiveCredentialText must redact plaintext password=');
  assert(!redactedSummary.includes('SecretPass99'), 'stripSensitiveCredentialText must redact cmdkey /pass');

  const sampleTicket = {
    ticketId: 'ts-verify-1385',
    schemaVersion: 1,
    originRole: 'client',
    originHostName: 'CLIENT-LAB-01',
    originIp: '192.168.0.55',
    targetHostName: 'MAIN-OFFICE-PC',
    targetIp: '192.168.0.105',
    shareName: 'WorkDocs',
    driveLetter: 'Z:',
    authMode: 'guest',
    errorCode: 'Error 1385',
    errorTitle: '호스트 PC 게스트 네트워크 로그온 차단',
    rawErrorSummary: 'net use Z: \\\\192.168.0.105\\WorkDocs /user:Admin Secret999 failed: error 1385',
    recommendedSide: 'host',
    hostSteps: [
      {
        stepId: 'host-1-unlock',
        side: 'host',
        order: 1,
        title: '호스트 Guest 로그온 거부 해제',
        description: 'SeDenyNetworkLogonRight 제거',
        executor: 'host_guest_unlock_and_reopen',
        status: 'pending',
      },
    ],
    clientSteps: [
      {
        stepId: 'client-1-retry',
        side: 'client',
        order: 1,
        title: '클라이언트 재연결',
        description: '호스트 조치 후 재연결',
        executor: 'retry_mount',
        status: 'pending',
      },
    ],
    status: 'open',
    createdAt: '2026-11-23T01:00:00.000Z',
    updatedAt: '2026-11-23T01:00:00.000Z',
  };

  const tsSave1 = tsStore.savePortableData({
    schemaVersion: 1,
    updatedAt: '2026-11-23T01:00:00.000Z',
    shares: [],
    troubleshootTickets: [sampleTicket],
  });
  assert.strictEqual(tsSave1.success, true, 'Saving troubleshootTickets to .portable.json must succeed');

  const rawDiskJson = JSON.parse(fs.readFileSync(path.join(tmpTroubleshootDir, portableStore.PORTABLE_FILE_NAME), 'utf8'));
  assert.strictEqual(rawDiskJson.troubleshootTickets.length, 1);
  assert(!rawDiskJson.troubleshootTickets[0].rawErrorSummary.includes('Secret999'), 'Disk .portable.json must not retain /user:... password');

  const tsLoad1 = tsStore.loadPortableData();
  assert.strictEqual(tsLoad1.success, true);
  assert.strictEqual(tsLoad1.document.troubleshootTickets.length, 1);
  assert.strictEqual(tsLoad1.document.troubleshootTickets[0].errorCode, 'Error 1385');
  assert.strictEqual(tsLoad1.document.troubleshootTickets[0].hostSteps[0].executor, 'host_guest_unlock_and_reopen');

  // Update ticket status to host_fixed -> resolved -> manual delete empty array
  const tsSave2 = tsStore.savePortableData({
    schemaVersion: 1,
    updatedAt: '2026-11-23T01:05:00.000Z',
    shares: [],
    troubleshootTickets: [{ ...sampleTicket, status: 'host_fixed' }],
  });
  assert.strictEqual(tsSave2.document.troubleshootTickets[0].status, 'host_fixed');

  const tsSaveCleared = tsStore.savePortableData({
    schemaVersion: 1,
    updatedAt: '2026-11-23T01:10:00.000Z',
    shares: [],
    troubleshootTickets: [],
  });
  assert.strictEqual(tsSaveCleared.document.troubleshootTickets, undefined, 'Manual ticket cleanup must omit empty troubleshootTickets on disk');

  const playbookSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'troubleshootPlaybook.ts'), 'utf8');
  const bannerSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'TroubleshootHandoffBanner.tsx'), 'utf8');
  const wizardSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'TroubleshootWizardModal.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  const hostPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'HostPanel.tsx'), 'utf8');
  const clientPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ClientPanel.tsx'), 'utf8');

  for (const sym of ['buildTroubleshootTicketDraft', 'upsertTroubleshootTicketList', 'recomputeTroubleshootTicketStatus', 'evaluateTroubleshootTicketsForPc', 'detectTicketMatchSideForPc', 'sortWizardStepsBySuccessProbability']) {
    assert(playbookSrc.includes(sym), `troubleshootPlaybook.ts missing ${sym}`);
  }
  for (const bridgeSym of ['recordTroubleshootError(', 'updateTroubleshootTicket(', 'deleteTroubleshootTicket(', 'clearResolvedTroubleshootTickets(', 'runHostGuestUnlockDirect(', 'clearConflictingSmbSessions(']) {
    assert(bridgeSrc.includes(bridgeSym), `shareBridge.ts missing ${bridgeSym}`);
  }
  // Ensure every savePortableData call site in shareBridge.ts preserves troubleshootTickets
  const saveCallCount = (bridgeSrc.match(/savePortableData\(/g) || []).length;
  const preserveFieldCount = (bridgeSrc.match(/troubleshootTickets/g) || []).length;
  assert(
    saveCallCount >= 8 && preserveFieldCount >= saveCallCount + 8,
    'shareBridge.ts must preserve troubleshootTickets across all savePortableData call sites'
  );
  assert(
    bannerSrc.includes('troubleshoot-handoff-banner') &&
      bannerSrc.includes('btn-open-troubleshoot-wizard') &&
      bannerSrc.includes('btn-clear-resolved-troubleshoot'),
    'TroubleshootHandoffBanner.tsx missing required IDs/actions'
  );
  assert(
    wizardSrc.includes('troubleshoot-wizard-backdrop') &&
      wizardSrc.includes('btn-wizard-stage-1') &&
      wizardSrc.includes('btn-wizard-stage-2') &&
      wizardSrc.includes('btn-wizard-stage-3') &&
      wizardSrc.includes('btn-wizard-verify-445') &&
      wizardSrc.includes('btn-wizard-mark-resolved') &&
      wizardSrc.includes('btn-wizard-delete-ticket'),
    'TroubleshootWizardModal.tsx missing 3-step wizard controls'
  );
  assert(
    appSrc.includes('TroubleshootHandoffBanner') &&
      appSrc.includes('TroubleshootWizardModal') &&
      appSrc.includes('captureTroubleshootFailure') &&
      appSrc.includes('autoOpenedTroubleshootKeysRef'),
    'App.tsx missing USB error handoff capture, banner, or auto-open wizard wiring'
  );
  assert(hostPanelSrc.includes('btn-host-failure-open-wizard'), 'HostPanel.tsx missing wizard trigger button');
  assert(clientPanelSrc.includes('btn-failure-open-wizard'), 'ClientPanel.tsx missing wizard trigger button');
  assert(
    legacyPanelSrc.includes('btn-legacy-host-failure-open-wizard') && legacyPanelSrc.includes('btn-legacy-failure-open-wizard'),
    'LegacySharingPanel.tsx missing host/client wizard trigger buttons'
  );

  // Verify real-world trace fixes: RawUI BufferSize widening, partial timeout stderr preservation, timed out regex,
  // ProcessStartInfo non-blocking net.exe wrapper, batch folder/NTFS/SMB ACL/Guest/warning/private-domain firewall/verification,
  // Error 86 account-mode branching, guest unlock lock-in on retry_host_share, cached credential recovery, and ticket reclassification
  assert(
    mainJsSrc.includes('RawUI.BufferSize') &&
      mainJsSrc.includes('$bs.Width -lt 512') &&
      mainJsSrc.includes('partialErr ? `${timeoutMsg}'),
    'main.js must widen RawUI.BufferSize to avoid 80-col error wrapping and preserve partialErr on timeout'
  );
  assert(
    netEvoSrc.includes('timed\\s*out') && netEvoSrc.includes('시간\\s*초과'),
    'networkEvolution.ts classifyFailureDiagnostics must classify PowerShell "timed out" messages'
  );
  assert(
    psEngineSrc.includes('$psi.RedirectStandardInput = $true') &&
      psEngineSrc.includes('$proc.WaitForExit(8000)') &&
      /buildHostGuestUnlockBatchScript\(\r?\n\s*shareName = 'AhBiShared',\r?\n\s*folderPath = 'C:\\\\AhBiShared'\r?\n\)/.test(psEngineSrc) &&
      psEngineSrc.includes('profile=private,domain') &&
      psEngineSrc.includes('AHBI_HAS_WARN') &&
      psEngineSrc.includes('*S-1-1-0:(OI)(CI)F') &&
      psEngineSrc.includes('upgradedHostGuestUnblock.bat') &&
      psEngineSrc.includes("$psiBat.RedirectStandardInput = $true") &&
      psEngineSrc.includes('$procBat.StandardInput.Close()') &&
      psEngineSrc.includes("$psiBat.EnvironmentVariables['AHBI_NO_PAUSE'] = '1'") &&
      psEngineSrc.includes('$procBat.WaitForExit(15000)') &&
      psEngineSrc.includes('export function buildHostEmptyPasswordBlockPsScript') &&
      psEngineSrc.includes('/v LimitBlankPasswordUse /t REG_DWORD /d 1 /f') &&
      hostPanelSrc.includes('buildHostGuestUnlockBatchScript(config.shareName, config.folderPath)'),
    'powershellEngine.ts / HostPanel.tsx missing non-blocking ProcessStartInfo wrapper, upgradedHostGuestUnblock.bat invocation, buildHostEmptyPasswordBlockPsScript, or upgraded host guest unblock batch script'
  );
  const emptyPwdToggleSrc = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'EmptyPasswordPolicyToggle.tsx'),
    'utf8'
  );
  assert(
    emptyPwdToggleSrc.includes('role="switch"') &&
      emptyPwdToggleSrc.includes('btn-toggle-block-empty-password') &&
      emptyPwdToggleSrc.includes('Block Empty-Password Accounts') &&
      emptyPwdToggleSrc.includes('upgradedHostGuestUnblock.bat') &&
      emptyPwdToggleSrc.includes('LimitBlankPasswordUse=') &&
      hostPanelSrc.includes('EmptyPasswordPolicyToggle') &&
      hostPanelSrc.includes('onToggleBlockEmptyPasswordAccounts') &&
      bridgeSrc.includes('async toggleBlockEmptyPasswordAccounts(') &&
      appSrc.includes('handleToggleBlockEmptyPasswordAccounts') &&
      appSrc.includes('isTogglingEmptyPasswordPolicy'),
    'EmptyPasswordPolicyToggle / HostPanel / shareBridge / App missing Block Empty-Password Accounts toggle wiring'
  );
  assert(
    playbookSrc.includes('reclassifyTroubleshootTicketOnRetryFailure') &&
      playbookSrc.includes("if (input.authMode === 'account')") &&
      bridgeSrc.includes('getCachedSharePassword(') &&
      appSrc.includes('reclassifyTroubleshootTicketOnRetryFailure') &&
      appSrc.includes('hostUnlockedByWizard') &&
      appSrc.includes('shouldReclassifyOnRetryFailure'),
    'troubleshootPlaybook.ts / shareBridge.ts / App.tsx missing account-mode branching, hostUnlockedByWizard guard, cached password fallback, or retry reclassification'
  );

  pass('USB bidirectional troubleshootTickets persistence, credential stripping, cross-PC matcher, 3-step wizard & real-world trace fixes verified');
} finally {
  fs.rmSync(tmpTroubleshootDir, { recursive: true, force: true });
}

// 12. Verify app-directory <appDir>/log/ file logging, credential scrubbing, IPC & UI wiring
const tmpAppLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-applog-'));
try {
  const logStore = portableStore.createPortableStore({
    env: { PORTABLE_EXECUTABLE_DIR: tmpAppLogDir },
    app: { isPackaged: true, getPath: () => tmpAppLogDir },
  });

  const expectedLogDir = path.join(tmpAppLogDir, 'log');
  const writeOk = logStore.appendAppLog({
    role: '메인 PC',
    hostName: 'HOST-LOG-PC',
    status: 'success',
    summary: '공유폴더(WorkDocs) 개설 완료 password=LeakSecret!2026 ABSHARE://secretTokenPayload123',
  });
  assert.strictEqual(writeOk.success, true, 'appendAppLog must create <appDir>/log and write log file');
  assert.strictEqual(path.resolve(writeOk.directory), path.resolve(expectedLogDir));
  assert(writeOk.filePath.startsWith(expectedLogDir + path.sep) && writeOk.fileName.endsWith('.log'));

  const writeErr = logStore.appendAppLog({
    role: '클라이언트 PC',
    hostName: 'CLIENT-LOG-PC',
    status: 'error',
    summary: '연결 실패 cmdkey /add:192.168.0.10 /user:Admin /pass:HiddenPass99',
  });
  assert.strictEqual(writeErr.success, true);

  const rawLogFile = fs.readFileSync(writeOk.filePath, 'utf8');
  assert(rawLogFile.startsWith('\uFEFF'), 'App log file must start with UTF-8 BOM for clean Windows Notepad Korean display');
  assert(rawLogFile.includes('[HOST-LOG-PC] [SUCCESS] [메인 PC]'));
  assert(rawLogFile.includes('[CLIENT-LOG-PC] [ERROR] [클라이언트 PC]'));
  assert(!rawLogFile.includes('LeakSecret!2026'), 'App log file must strip plaintext password=');
  assert(!rawLogFile.includes('secretTokenPayload123'), 'App log file must strip ABSHARE:// token payload');
  assert(!rawLogFile.includes('HiddenPass99'), 'App log file must strip cmdkey /pass');

  const logInfo = logStore.getAppLogInfo({ limit: 20 });
  assert.strictEqual(logInfo.success, true);
  assert.strictEqual(path.resolve(logInfo.directory), path.resolve(expectedLogDir));
  assert.strictEqual(logInfo.files.length, 1);
  assert.strictEqual(logInfo.recentLines.length, 2);

  assert(
    modMain.includes("'append-app-log'") &&
      modMain.includes("'get-app-log-info'") &&
      modPreload.includes('appendAppLog:') &&
      modPreload.includes('getAppLogInfo:') &&
      bridgeSrc.includes('async appendAppLog(') &&
      bridgeSrc.includes('async getAppLogInfo(') &&
      appTsxSrc.includes('btn-open-log-folder') &&
      appTsxSrc.includes('shareBridge') &&
      appTsxSrc.includes('.appendAppLog('),
    'main.js / preload.js / shareBridge.ts / App.tsx missing <appDir>/log IPC or UI log persistence wiring'
  );

  pass('App-directory <appDir>/log daily UTF-8 BOM logging, credential redaction & open-folder UI wiring verified');
} finally {
  fs.rmSync(tmpAppLogDir, { recursive: true, force: true });
}

// 13. Verify Win 11 24H2-26H2 mixed guest/account coexistence, BlockNTLM/RequireEncryption, minpwlen=0, NullString & KB5065426 KIR 1517186191
{
  const batPath = path.join(rootDir, 'scripts', 'upgradedHostGuestUnblock.bat');
  const batRaw = fs.readFileSync(batPath, 'utf8');
  assert(batRaw.includes('\r\n'), 'upgradedHostGuestUnblock.bat must use Windows CRLF line endings');
  assert(!/[^\x00-\x7F]/.test(batRaw), 'upgradedHostGuestUnblock.bat must remain pure ASCII for Windows cmd.exe ANSI safety');
  assert(batRaw.includes('/v forceguest /t REG_DWORD /d 0 /f'), 'upgradedHostGuestUnblock.bat must enforce Classic forceguest=0');
  assert(batRaw.includes('accounts /minpwlen:0'), 'upgradedHostGuestUnblock.bat must clear minpwlen=0 before blank-password Guest reset');
  assert(batRaw.includes('BlockNTLM') && batRaw.includes('RequireEncryption'), 'upgradedHostGuestUnblock.bat must clear Win11 24H2+ BlockNTLM and RequireEncryption');

  assert(!/\/v\s+forceguest\s+\/t\s+REG_DWORD\s+\/d\s+1/i.test(psEngineSrc), 'powershellEngine.ts must NOT set forceguest=1 (clobbers named-account shares with Error 86)');
  assert(
    psEngineSrc.includes('$hasOtherGuestShare') &&
      psEngineSrc.includes('accounts /minpwlen:0') &&
      psEngineSrc.includes("'System.Management.Automation.Language.NullString' -as [type]") &&
      !psEngineSrc.includes('([NullString]::Value)') &&
      psEngineSrc.includes('-BlockNTLM') &&
      psEngineSrc.includes('1517186191') &&
      psEngineSrc.includes("mode === 'kir_duplicate_sid_compat'"),
    'powershellEngine.ts missing mixed-share coexistence guard, minpwlen=0, PS 2.0-safe NullString, BlockNTLM, or KIR 1517186191 support'
  );
  const playbookSrcCheck = fs.readFileSync(path.join(rootDir, 'src', 'services', 'troubleshootPlaybook.ts'), 'utf8');
  const matrixPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'NetworkMatrixPanel.tsx'), 'utf8');
  assert(
    netEvoSrc.includes('duplicate_machine_sid_24h2') &&
      netEvoSrc.includes('kir_duplicate_sid_compat') &&
      playbookSrcCheck.includes('kir_duplicate_sid_compat') &&
      matrixPanelSrc.includes('btn-apply-kir-dup-sid') &&
      bridgeSrc.includes('targetHostName'),
    'Missing duplicate Machine SID (KB5065426 / KIR 1517186191) diagnostics or targetHostName fallback wiring'
  );
  pass('Mixed guest/account coexistence (forceguest=0), minpwlen=0, BlockNTLM/NullString & KB5065426 duplicate SID KIR (1517186191=0) verified');
}

// 14. Verify bidirectional sync between OS Compatibility Matrix / HostPanel / pendingHostActions & USB Troubleshoot Wizard
{
  const playbookSrcSync = fs.readFileSync(path.join(rootDir, 'src', 'services', 'troubleshootPlaybook.ts'), 'utf8');
  const wizardSrcSync = fs.readFileSync(path.join(rootDir, 'src', 'components', 'TroubleshootWizardModal.tsx'), 'utf8');
  const syncBadgeSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'SyncAwarePolicyBadge.tsx'), 'utf8');
  const bannerSrcSync = fs.readFileSync(path.join(rootDir, 'src', 'components', 'TroubleshootHandoffBanner.tsx'), 'utf8');
  const matrixSrcSync = fs.readFileSync(path.join(rootDir, 'src', 'components', 'NetworkMatrixPanel.tsx'), 'utf8');
  const typesSrcSync = fs.readFileSync(path.join(rootDir, 'src', 'types', 'share.ts'), 'utf8');

  for (const sym of ['TroubleshootStepResolvedSource', 'TroubleshootSyncSummary', 'resolvedSource', 'requiresReboot']) {
    assert(typesSrcSync.includes(sym), `types/share.ts missing bidirectional sync type ${sym}`);
  }
  for (const sym of [
    'reconcileTroubleshootTicketsWithLocalState',
    'getSatisfiedPolicyModesFromStatus',
    'isPolicyStepSatisfiedOnLocalPc',
    'getPolicyStepMatchedExplanation',
    'formatStepResolvedSourceLabel',
  ]) {
    assert(playbookSrcSync.includes(sym), `troubleshootPlaybook.ts missing ${sym}`);
  }
  assert(
    syncBadgeSrc.includes('export function evaluateStepPolicyMatch') &&
      syncBadgeSrc.includes('export const SyncAwarePolicyBadge') &&
      syncBadgeSrc.includes('Policy Matched') &&
      syncBadgeSrc.includes('data-sync-aware="policy-matched"') &&
      syncBadgeSrc.includes('autoCompletedByPolicy') &&
      syncBadgeSrc.includes('autoSkippedByPolicy') &&
      syncBadgeSrc.includes('effectiveStatus') &&
      syncBadgeSrc.includes('effectiveSourceLabel') &&
      syncBadgeSrc.includes('getPolicyStepMatchedExplanation') &&
      syncBadgeSrc.includes('formatStepResolvedSourceLabel'),
    'SyncAwarePolicyBadge.tsx missing evaluateStepPolicyMatch, Policy Matched badge, effectiveStatus, autoSkippedByPolicy, or explanation helper'
  );
  assert(
    bridgeSrc.includes('async syncTroubleshootTicketsWithLocalState(') &&
      bridgeSrc.includes('async reconcilePendingHostActionsWithLocalPolicy('),
    'shareBridge.ts missing syncTroubleshootTicketsWithLocalState or reconcilePendingHostActionsWithLocalPolicy'
  );
  assert(
    appTsxSrc.includes('syncAllMatrixAndWizardState') &&
      appTsxSrc.includes("'host_panel'") &&
      appTsxSrc.includes("source: 'matrix'") &&
      appTsxSrc.includes("source: 'rollback'") &&
      appTsxSrc.includes("source: 'share_retry'") &&
      appTsxSrc.includes("source: 'mount_retry'") &&
      appTsxSrc.includes("resolvedSource: 'wizard'"),
    'App.tsx missing bidirectional syncAllMatrixAndWizardState wiring across HostPanel/Matrix/Rollback/Wizard'
  );
  assert(
    wizardSrcSync.includes('wizard-matrix-sync-summary') &&
      wizardSrcSync.includes('wizard-reboot-judgment-banner') &&
      wizardSrcSync.includes('btn-wizard-open-matrix') &&
      wizardSrcSync.includes('btn-wizard-confirm-reboot') &&
      wizardSrcSync.includes('SyncAwarePolicyBadge') &&
      wizardSrcSync.includes('evaluateStepPolicyMatch') &&
      wizardSrcSync.includes('effectiveHostSteps') &&
      wizardSrcSync.includes('effectiveClientSteps') &&
      wizardSrcSync.includes('effectiveTicketStatus') &&
      wizardSrcSync.includes('autoSkippedByPolicy') &&
      wizardSrcSync.includes('data-step-status={effectiveStatus}') &&
      wizardSrcSync.includes("data-step-skipped={isMarkedSkipped ? 'true' : 'false'}") &&
      wizardSrcSync.includes('<StepStatusIcon status={effectiveStatus} />') &&
      wizardSrcSync.includes('const isExecuteDisabled = isBusy || isPolicyMatched;') &&
      wizardSrcSync.includes('disabled={isExecuteDisabled}'),
    'TroubleshootWizardModal.tsx missing Matrix sync banner, reboot judgment alert, SyncAwarePolicyBadge, or render-time policyStatus auto-completion/skipping'
  );
  assert(
    bannerSrcSync.includes('btn-banner-open-matrix') &&
      bannerSrcSync.includes('lastPatchResult?.rebootJudgment'),
    'TroubleshootHandoffBanner.tsx missing unified Matrix open button or reboot judgment notice'
  );
  assert(
    matrixSrcSync.includes('matrix-wizard-sync-banner') &&
      matrixSrcSync.includes('btn-matrix-open-wizard'),
    'NetworkMatrixPanel.tsx missing Troubleshoot Wizard bidirectional sync banner or trigger button'
  );

  pass('Bidirectional sync & SyncAwarePolicyBadge (Policy Matched + Execute lock) between OS Compatibility Matrix, HostPanel, pendingHostActions & USB Troubleshoot Wizard verified');
}

// 15. Verify <appDir>/backup auto/manual encrypted snapshots, 20-file rotation, pre-modify/pre-delete/pre-restore triggers, path traversal guard & BackupRestoreModal wiring
const tmpBackupAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-backup-verify-'));
try {
  const backupStore = portableStore.createPortableStore({
    env: { PORTABLE_EXECUTABLE_DIR: tmpBackupAppDir },
    app: { isPackaged: true, getPath: () => tmpBackupAppDir },
  });

  // 15a. Listing backups automatically creates <appDir>/backup when writable
  const expectedBackupDir = path.join(tmpBackupAppDir, portableStore.BACKUP_DIR_NAME);
  const initList = backupStore.listBackupSnapshots();
  assert.strictEqual(initList.success, true);
  assert.strictEqual(path.resolve(initList.directory), path.resolve(expectedBackupDir));
  assert.strictEqual(fs.existsSync(expectedBackupDir), true, 'listBackupSnapshots must create <appDir>/backup');
  assert.strictEqual(initList.maxSnapshots, 20);

  // 15b. Path traversal rejection on resolveSafeBackupFilePath
  let traversalBlocked = false;
  try {
    portableStore.resolveSafeBackupFilePath(tmpBackupAppDir, '../outside.backup.json');
  } catch {
    traversalBlocked = true;
  }
  assert.strictEqual(traversalBlocked, true, 'resolveSafeBackupFilePath must reject directory traversal');

  let badExtBlocked = false;
  try {
    portableStore.resolveSafeBackupFilePath(tmpBackupAppDir, 'evil.txt');
  } catch {
    badExtBlocked = true;
  }
  assert.strictEqual(badExtBlocked, true, 'resolveSafeBackupFilePath must reject non-.backup.json files');

  // 15c. Seed portable data (with secret share password, hostPolicies, troubleshootTickets) + location profile (with secret password)
  const secretSharePass = 'TopSecretBackupShare!99';
  const secretLocPass = 'TopSecretLocationPass!88';
  const seedPortableSave = backupStore.savePortableData({
    schemaVersion: 1,
    updatedAt: '2026-11-25T01:00:00.000Z',
    shares: [
      {
        shareName: 'BackupDocs',
        folderPath: 'D:\\BackupDocs',
        uncPath: '\\\\192.168.0.105\\BackupDocs',
        authMode: 'account',
        permission: 'full',
        username: 'ShareAdmin',
        password: secretSharePass,
        connectionCode: 'ABSHARE://dummy',
        sourceHostName: 'HOST-BAK-01',
        sourceIp: '192.168.0.105',
        updatedAt: '2026-11-25T01:00:00.000Z',
      },
    ],
    hostPolicies: {
      'host-bak-01': {
        hostName: 'HOST-BAK-01',
        sourceIp: '192.168.0.105',
        osBuild: 26100,
        osEra: 'win11_25_26h2',
        osDisplayVersion: '25H2',
        allowInsecureGuestAuth: true,
        guestAccountEnabled: true,
        guestNetworkLogonDenied: false,
        smbServerSigningRequired: false,
        firewall445Allowed: true,
        capturedAt: '2026-11-25T01:00:00.000Z',
      },
    },
    troubleshootTickets: [
      {
        ticketId: 'ts-bak-verify-1',
        schemaVersion: 1,
        originRole: 'client',
        originHostName: 'CLIENT-BAK-01',
        targetHostName: 'HOST-BAK-01',
        targetIp: '192.168.0.105',
        shareName: 'BackupDocs',
        driveLetter: 'Z:',
        authMode: 'account',
        errorCode: 'Error 86',
        errorTitle: '비밀번호 불일치',
        rawErrorSummary: 'net use failed: Error 86',
        recommendedSide: 'client',
        hostSteps: [],
        clientSteps: [],
        status: 'open',
        createdAt: '2026-11-25T01:00:00.000Z',
        updatedAt: '2026-11-25T01:00:00.000Z',
      },
    ],
  });
  assert.strictEqual(seedPortableSave.success, true);

  const seedLocSave = backupStore.saveLocationProfile({
    profileId: 'office-hq',
    locationName: '본사 사무실',
    description: '백업 테스트 장소',
    networkHint: { subnetPrefix: '192.168.0', primaryIp: '192.168.0.105', hostname: 'HOST-BAK-01' },
    savedShares: [
      {
        shareName: 'BackupDocs',
        folderPath: 'D:\\BackupDocs',
        uncPath: '\\\\192.168.0.105\\BackupDocs',
        authMode: 'account',
        permission: 'full',
        username: 'ShareAdmin',
        password: secretSharePass,
        connectionCode: 'ABSHARE://dummy',
        sourceHostName: 'HOST-BAK-01',
        sourceIp: '192.168.0.105',
        updatedAt: '2026-11-25T01:00:00.000Z',
      },
    ],
    clientTargets: [
      {
        targetHost: '192.168.0.105',
        shareName: 'BackupDocs',
        driveLetter: 'Z:',
        authMode: 'account',
        username: 'LocUser',
        password: secretLocPass,
        persistent: true,
      },
    ],
  });
  assert.strictEqual(seedLocSave.success, true);

  // 15d. Create manual snapshot & confirm AES-256-GCM ciphertext (ZERO plaintext leak)
  const manualBak = backupStore.createBackupSnapshot({
    trigger: 'manual',
    reason: '초기 정상 상태 수동 백업',
    hostName: 'HOST-BAK-01',
  });
  assert.strictEqual(manualBak.success, true);
  assert.strictEqual(manualBak.snapshot.counts.shareCount, 1);
  assert.strictEqual(manualBak.snapshot.counts.hostPolicyCount, 1);
  assert.strictEqual(manualBak.snapshot.counts.ticketCount, 1);
  assert.strictEqual(manualBak.snapshot.counts.locationCount, 1);

  const rawBackupDisk = fs.readFileSync(manualBak.snapshot.filePath, 'utf8');
  assert(!rawBackupDisk.includes(secretSharePass), 'Backup snapshot file must NEVER leak plaintext share password');
  assert(!rawBackupDisk.includes(secretLocPass), 'Backup snapshot file must NEVER leak plaintext location password');
  assert(rawBackupDisk.includes('encryptedCredentials'), 'Backup snapshot file must preserve AES-256-GCM encryptedCredentials');

  // 15e. Duplicate unchanged auto backup skips; modifying a changed state triggers auto_before_modify; deleting triggers auto_before_delete
  const dupAuto = backupStore.createBackupSnapshot({
    trigger: 'auto_before_modify',
    reason: '중복 테스트',
    hostName: 'HOST-BAK-01',
  });
  assert.strictEqual(dupAuto.success, true);
  assert.strictEqual(dupAuto.skippedDuplicate, true, 'Duplicate auto backup with identical contentHash must skip');

  const branchInitSave = backupStore.saveLocationProfile({
    profileId: 'branch-lab',
    locationName: '지사 연구실',
    description: '신규 장소 생성',
    networkHint: { subnetPrefix: '192.168.10', primaryIp: '192.168.10.20', hostname: 'LAB-PC' },
    savedShares: [],
    clientTargets: [],
  });
  assert.strictEqual(branchInitSave.success, true);

  const modifyLocSave = backupStore.saveLocationProfile({
    profileId: 'branch-lab',
    locationName: '지사 연구실 (수정됨)',
    description: '변경 후 테스트',
    networkHint: { subnetPrefix: '192.168.10', primaryIp: '192.168.10.20', hostname: 'LAB-PC' },
    savedShares: [],
    clientTargets: [],
  });
  assert.strictEqual(modifyLocSave.success, true);

  // Deleting location profile triggers auto_before_delete
  const deleteLocRes = backupStore.deleteLocationProfile('branch-lab');
  assert.strictEqual(deleteLocRes.success, true);

  const afterAutoList = backupStore.listBackupSnapshots();
  assert(
    afterAutoList.snapshots.some((s) => s.trigger === 'auto_before_modify') &&
      afterAutoList.snapshots.some((s) => s.trigger === 'auto_before_delete'),
    'Location modify and delete must automatically generate auto_before_modify and auto_before_delete snapshots'
  );

  // Wipe live portable shares & tickets before testing restore
  backupStore.savePortableData({
    schemaVersion: 1,
    updatedAt: '2026-11-25T02:00:00.000Z',
    shares: [],
    troubleshootTickets: [],
  });

  // 15f. Restore manual snapshot -> verifies auto_before_restore safety backup + full decrypted data restoration
  const restoreRes = backupStore.restoreBackupSnapshot(manualBak.snapshot.backupId, { hostName: 'HOST-BAK-01' });
  assert.strictEqual(restoreRes.success, true, 'restoreBackupSnapshot must succeed');
  assert(restoreRes.safetyBackup && restoreRes.safetyBackup.trigger === 'auto_before_restore', 'Restore must create auto_before_restore safety backup first');
  assert.strictEqual(restoreRes.portableDocument.shares.length, 1);
  assert.strictEqual(restoreRes.portableDocument.shares[0].password, secretSharePass);
  assert.strictEqual(restoreRes.portableDocument.troubleshootTickets.length, 1);
  assert.strictEqual(restoreRes.locationProfiles.length, 1);
  const restoredLoc = backupStore.loadLocationProfile('office-hq');
  assert.strictEqual(restoredLoc.success, true);
  assert.strictEqual(restoredLoc.profile.locationName, '본사 사무실');
  assert.strictEqual(restoredLoc.profile.clientTargets[0].password, secretLocPass);

  // 15g. Create >20 manual backups -> verify rotation strictly enforces max 20 files in <appDir>/backup
  for (let i = 0; i < 22; i += 1) {
    const r = backupStore.createBackupSnapshot({
      trigger: 'manual',
      reason: `회전 테스트 #${i + 1}`,
      hostName: 'HOST-BAK-01',
      allowDuplicate: true,
    });
    assert.strictEqual(r.success, true);
  }
  const rotatedList = backupStore.listBackupSnapshots();
  assert.strictEqual(
    rotatedList.snapshots.length,
    portableStore.BACKUP_MAX_SNAPSHOTS,
    'Backup rotation must strictly retain at most 20 snapshots'
  );
  const actualBakFiles = fs.readdirSync(expectedBackupDir).filter((f) => f.endsWith(portableStore.BACKUP_FILE_EXT));
  assert.strictEqual(actualBakFiles.length, 20, 'Disk <appDir>/backup directory must contain exactly 20 .backup.json files after rotation');
  assert(
    !fs.readdirSync(expectedBackupDir).some((f) => f.endsWith('.tmp') || f.endsWith('.lock')),
    'Disk <appDir>/backup must leave zero .tmp or .lock files after operations'
  );

  // 15h. Verify deleteBackupSnapshot removes individual snapshot
  const delTargetId = rotatedList.snapshots[0].backupId;
  const delBakRes = backupStore.deleteBackupSnapshot(delTargetId);
  assert.strictEqual(delBakRes.success, true);
  assert.strictEqual(backupStore.listBackupSnapshots().snapshots.length, 19);

  // 15i. Verify IPC, preload, shareBridge auto-backup hooks, TopBar, BackupRestoreModal & App wiring
  const backupModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'BackupRestoreModal.tsx'), 'utf8');
  const topBarSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'TopBar.tsx'), 'utf8');
  for (const ipcCh of ['list-data-backups', 'create-data-backup', 'restore-data-backup', 'delete-data-backup', 'open-backup-folder']) {
    assert(modMain.includes(`'${ipcCh}'`), `main.js missing backup IPC channel: ${ipcCh}`);
  }
  for (const preloadApi of ['listDataBackups:', 'createDataBackup:', 'restoreDataBackup:', 'deleteDataBackup:', 'openBackupFolder:']) {
    assert(modPreload.includes(preloadApi), `preload.js missing backup API: ${preloadApi}`);
  }
  for (const bridgeFn of [
    'async listDataBackups(',
    'async createDataBackup(',
    'async restoreDataBackup(',
    'async deleteDataBackup(',
    'async openBackupFolder(',
  ]) {
    assert(bridgeSrc.includes(bridgeFn), `shareBridge.ts missing ${bridgeFn}`);
  }
  assert(
    backupModalSrc.includes('role="dialog"') &&
      backupModalSrc.includes('aria-modal="true"') &&
      backupModalSrc.includes('backup-restore-modal') &&
      backupModalSrc.includes('btn-create-manual-backup') &&
      backupModalSrc.includes('btn-open-backup-folder') &&
      backupModalSrc.includes('btn-restore-backup-') &&
      backupModalSrc.includes('btn-confirm-restore-') &&
      backupModalSrc.includes('btn-delete-backup-') &&
      backupModalSrc.includes('btn-confirm-delete-') &&
      topBarSrc.includes('btn-topbar-backup-restore') &&
      appTsxSrc.includes('BackupRestoreModal') &&
      appTsxSrc.includes('btn-logs-open-backup') &&
      appTsxSrc.includes('handleRestoreBackup'),
    'BackupRestoreModal / TopBar / App.tsx missing required controls or restore wiring'
  );

  pass('App-directory <appDir>/backup encrypted snapshots, 20-file rotation, auto triggers, restore roundtrip & BackupRestoreModal UI verified');
} finally {
  fs.rmSync(tmpBackupAppDir, { recursive: true, force: true });
}

// 16. Verify Korean/English (ko/en) i18n localization, OS locale auto-detection, switcher UI & backend locale propagation
{
  const localeHelper = require(path.join(rootDir, 'localeHelper.js'));
  assert.strictEqual(localeHelper.normalizeAppLocale('ko-KR'), 'ko');
  assert.strictEqual(localeHelper.normalizeAppLocale('ko_KR.UTF-8'), 'ko');
  assert.strictEqual(localeHelper.normalizeAppLocale('en-US'), 'en');
  assert.strictEqual(localeHelper.normalizeAppLocale('ja-JP'), 'en');
  assert.strictEqual(
    localeHelper.detectSystemOsLocale({ getPreferredSystemLanguages: () => ['ko-KR', 'en-US'], getLocale: () => 'en' }).detectedLocale,
    'ko'
  );
  assert.strictEqual(
    localeHelper.detectSystemOsLocale({ getPreferredSystemLanguages: () => ['en-US'], getLocale: () => 'en' }).detectedLocale,
    'en'
  );
  assert.strictEqual(localeHelper.pickLocaleText('ko', '한국어', 'English'), '한국어');
  assert.strictEqual(localeHelper.pickLocaleText('en', '한국어', 'English'), 'English');

  const i18nCtxSrc = fs.readFileSync(path.join(rootDir, 'src', 'i18n', 'I18nContext.tsx'), 'utf8');
  const localeStateSrc = fs.readFileSync(path.join(rootDir, 'src', 'i18n', 'localeState.ts'), 'utf8');
  const topBarLangSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'TopBar.tsx'), 'utf8');
  assert(
    i18nCtxSrc.includes('I18nProvider') &&
      i18nCtxSrc.includes('useI18n') &&
      i18nCtxSrc.includes('getActiveLocale') &&
      localeStateSrc.includes('setActiveLocaleState') &&
      localeStateSrc.includes('tx(') &&
      topBarLangSrc.includes('id="lang-switcher"') &&
      topBarLangSrc.includes('id="btn-lang-ko"') &&
      topBarLangSrc.includes('id="btn-lang-en"') &&
      modPreload.includes('getAppLocaleInfo:') &&
      modPreload.includes('setAppLocale:') &&
      modMain.includes("'get-app-locale-info'") &&
      modMain.includes("'set-app-locale'") &&
      portableStoreSrc.includes('const getLocale = () =>'),
    'i18n architecture missing localeHelper, I18nContext, localeState, TopBar KO/EN switcher, preload/main IPC, or portableStore locale hooks'
  );

  // Verify English localized portableStore messages work end-to-end
  const tmpEnDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-i18n-verify-'));
  try {
    const enStore = portableStore.createPortableStore({
      env: { PORTABLE_EXECUTABLE_DIR: tmpEnDir },
      app: { isPackaged: true, getPath: () => tmpEnDir },
      locale: 'en',
    });
    const enErr = enStore.deleteLocationProfile('');
    assert.strictEqual(enErr.success, false);
    assert(enErr.error && !/[가-힣]/.test(enErr.error), `portableStore English mode emitted Korean message: ${enErr.error}`);
  } finally {
    fs.rmSync(tmpEnDir, { recursive: true, force: true });
  }

  pass('Korean/English (ko/en) i18n, OS locale auto-detection, TopBar switcher & backend locale propagation verified');
}

// 17. Verify MIT License declaration, NOTICE, THIRD-PARTY-NOTICES.md, build/installer bundling & in-app LicenseNoticesModal
{
  const rootNotice = fs.readFileSync(path.join(rootDir, 'NOTICE'), 'utf8');
  const rootThirdParty = fs.readFileSync(path.join(rootDir, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  assert(
    rootNotice.includes('Copyright (c) 2026 AhBiYout. All rights reserved.') &&
      rootNotice.includes('MIT License') &&
      rootNotice.includes('THIRD-PARTY-NOTICES.md'),
    'NOTICE file must declare AhBiYout copyright, MIT License, and reference THIRD-PARTY-NOTICES.md'
  );
  assert(
    rootThirdParty.includes('Copyright (c) 2026 AhBiYout. All rights reserved.') &&
      rootThirdParty.includes('Electron') &&
      rootThirdParty.includes('Chromium') &&
      rootThirdParty.includes('Tauri') &&
      rootThirdParty.includes('WebView2') &&
      rootThirdParty.includes('React') &&
      rootThirdParty.includes('lucide-react') &&
      rootThirdParty.includes('qrcode.react') &&
      rootThirdParty.includes('Tailwind CSS') &&
      rootThirdParty.includes('TypeScript'),
    'THIRD-PARTY-NOTICES.md must cover Electron, Chromium, Tauri, WebView2, React, lucide-react, qrcode.react, Tailwind CSS, and TypeScript'
  );
  assert(
    rootNotice.includes('Tauri') && rootNotice.includes('WebView2'),
    'NOTICE must mention Tauri v2 and Microsoft Edge WebView2 SDK for Lite edition'
  );

  assert.strictEqual(rootPkg.license, 'MIT', 'package.json must declare SPDX license: MIT');
  assert.strictEqual(rootPkg.author?.name, 'AhBiYout', 'package.json author.name must be AhBiYout');

  const noticeFiles = ['LICENSE', 'NOTICE', 'THIRD-PARTY-NOTICES.md'];
  for (const [cfgName, cfg] of [
    ['package.json build', rootPkg.build],
    ['build-config-win7.json', win7Cfg],
  ]) {
    for (const f of noticeFiles) {
      assert(Array.isArray(cfg?.files) && cfg.files.includes(f), `${cfgName} files must include ${f}`);
      const hasExtra =
        Array.isArray(cfg?.extraResources) &&
        cfg.extraResources.some((r) => r && (r.from === f || r.to === f));
      assert(hasExtra, `${cfgName} extraResources must bundle ${f}`);
    }
  }
  const tauriStoreSrcForNotices = fs.readFileSync(path.join(rootDir, 'src-tauri', 'src', 'store.rs'), 'utf8');
  for (const f of noticeFiles) {
    assert(
      tauriStoreSrcForNotices.includes(`include_str!("../../${f}")`) &&
        buildLiteJsSrc.includes(`'${f}'`),
      `Tauri Lite must embed and stage ${f} via src-tauri/src/store.rs and scripts/build_lite_exe.js`
    );
  }
  assert(
    issSrc.includes('LicenseFile=..\\LICENSE') &&
      issSrc.includes('Source: "..\\LICENSE"; DestDir: "{app}"') &&
      issSrc.includes('Source: "..\\NOTICE"; DestDir: "{app}"') &&
      issSrc.includes('Source: "..\\THIRD-PARTY-NOTICES.md"; DestDir: "{app}"'),
    'installer/setup.iss must install LICENSE, NOTICE, and THIRD-PARTY-NOTICES.md alongside LicenseFile'
  );
  assert(
    readmeSrc.includes('NOTICE') &&
      readmeSrc.includes('THIRD-PARTY-NOTICES.md') &&
      readmeEnSrc.includes('NOTICE') &&
      readmeEnSrc.includes('THIRD-PARTY-NOTICES.md'),
    'README.md and README.en.md must link NOTICE and THIRD-PARTY-NOTICES.md'
  );

  const licenseDataSrc = fs.readFileSync(path.join(rootDir, 'src', 'data', 'licenseNotices.ts'), 'utf8');
  const licenseModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LicenseNoticesModal.tsx'), 'utf8');
  assert(
    licenseDataSrc.includes('PROJECT_LICENSE_INFO') &&
      licenseDataSrc.includes('THIRD_PARTY_NOTICES') &&
      licenseDataSrc.includes('formatCombinedNoticesText') &&
      licenseModalSrc.includes('id="license-notices-modal"') &&
      licenseModalSrc.includes('role="dialog"') &&
      licenseModalSrc.includes('aria-modal="true"') &&
      licenseModalSrc.includes('tab-license-mit') &&
      licenseModalSrc.includes('tab-license-third-party') &&
      licenseModalSrc.includes('btn-copy-mit-license') &&
      licenseModalSrc.includes('btn-copy-all-notices') &&
      modMain.includes("'open-license-folder'") &&
      modPreload.includes('openLicenseFolder:') &&
      bridgeSrc.includes('async openLicenseFolder(') &&
      appTsxSrc.includes('LicenseNoticesModal') &&
      appTsxSrc.includes('btn-footer-license-notices'),
    'In-app LicenseNoticesModal, licenseNotices data registry, open-license-folder IPC, or App.tsx footer trigger missing'
  );

  pass('MIT License declaration, NOTICE, THIRD-PARTY-NOTICES.md, build/installer bundling & offline LicenseNoticesModal verified');
}

// 18. Verify Network Change Auto-Detection & Disconnected Network Drive Recovery
{
  assert(
    typesShareSrc.includes("export type DriveRecoveryReadiness = 'ready' | 'needs_password' | 'subnet_mismatch';") &&
      typesShareSrc.includes('export interface OfflineDriveRecoveryPlan') &&
      typesShareSrc.includes('export interface NetworkChangeEvent'),
    'src/types/share.ts missing DriveRecoveryReadiness, OfflineDriveRecoveryPlan, or NetworkChangeEvent'
  );

  assert(
    bridgeSrc.includes('findMatchingLocationProfilesForSubnet(') &&
      bridgeSrc.includes('buildOfflineDriveRecoveryPlans(') &&
      bridgeSrc.includes('async recoverDisconnectedDrive(') &&
      bridgeSrc.includes("liveSubnet !== '127.0.0'") &&
      bridgeSrc.includes("readiness = 'subnet_mismatch'") &&
      bridgeSrc.includes("readiness = 'needs_password'") &&
      bridgeSrc.includes("readiness = 'ready'"),
    'src/services/shareBridge.ts missing subnet profile matcher or offline drive recovery readiness/execution helpers'
  );

  for (const locWatchId of [
    'btn-toggle-network-watch',
    'network-change-banner',
    'select-network-matched-profile',
    'btn-network-match-switch',
    'btn-network-save-site',
    'btn-dismiss-network-change',
  ]) {
    assert(locBarSrc.includes(locWatchId), `LocationProfileBar.tsx missing network watch UI id: ${locWatchId}`);
  }

  for (const driveRecoveryId of [
    'btn-recover-all-offline',
    'btn-clean-offline-drives',
    'btn-reconnect-drive-',
    'btn-fill-drive-pass-',
  ]) {
    assert(clientPanelSrc.includes(driveRecoveryId), `ClientPanel.tsx missing drive recovery UI id: ${driveRecoveryId}`);
  }

  for (const appRecoveryMarker of [
    'NETWORK_WATCH_STORAGE_KEY',
    'evaluateNetworkChangeAndSuggestions',
    'handleToggleNetworkWatch',
    'handleSwitchAndPreflightMatchedProfile',
    'handleDismissNetworkChange',
    'offlineRecoveryPlans',
    'handleRecoverSingleDrive',
    'handleRecoverAllOfflineDrives',
    'handleCleanAllOfflineDrives',
    'handleFillDriveForPassword',
  ]) {
    assert(appSrc.includes(appRecoveryMarker), `App.tsx missing network watchdog or drive recovery handler: ${appRecoveryMarker}`);
  }

  pass('Automatic network change detection & disconnected drive recovery UI/logic verified');
}

// 19. Verify OS Compatibility Matrix 1-line summary + 4-subtab calm layout & Security/Expert collapsible controls
{
  assert(
    rollbackReportSrc.includes('collapsible?: boolean') &&
      rollbackReportSrc.includes('btn-toggle-security-rollback-report') &&
      rollbackReportSrc.includes('aria-expanded={effectiveExpanded}'),
    'SecurityRollbackReport.tsx missing collapsible prop or accessible toggle button'
  );

  assert(
    expertViewSrc.includes('btn-toggle-expert-comparison') &&
      expertViewSrc.includes('aria-expanded={isExpanded}') &&
      expertViewSrc.includes("isExpanded ? 'border-b border-slate-200 dark:border-slate-800' : ''"),
    'ExpertComparisonView.tsx missing accessible toggle or conditional collapsed border'
  );

  for (const subtabMarker of [
    "type MatrixSubTab = 'overview' | 'compare' | 'audit' | 'history'",
    "useState<MatrixSubTab>('overview')",
    'id="matrix-summary-strip"',
    'id="matrix-subtab-bar"',
    'id={`matrix-subtab-${tab.id}`}',
    "activeSubTab === 'overview'",
    "activeSubTab === 'compare'",
    "activeSubTab === 'audit'",
    "activeSubTab === 'history'",
    'handleOpenCompareTab',
    'handleToggleExpertComparison',
    'initializedTargetHostSourceRef',
    'compareScrollTimerRef',
    'activeConflictCount',
    "(judgment || policyStatus?.pendingRebootFlag) && activeSubTab !== 'history'",
  ]) {
    assert(
      matrixPanelSrc.includes(subtabMarker),
      `NetworkMatrixPanel.tsx missing calm 4-subtab / audit marker: ${subtabMarker}`
    );
  }

  pass('OS Compatibility Matrix 1-line summary + 4-subtab calm layout, global reboot notice & deep-audit guards verified');
}

// 20. Verify Self-Reflection Audit fixes (Network Watch offline/replug, Offline drive auth inference, recover-pass Smart Auth suppression, BackupRestoreModal locale dep)
{
  assert(
    appSrc.includes('lastPolledRawSubnetRef') &&
      appSrc.includes('lastPolledRawIpRef') &&
      appSrc.includes('hasMountedNetworkWatchRef') &&
      appSrc.includes('acquiredInitialNetwork') &&
      appSrc.includes('isReEnableTransition'),
    'App.tsx must track raw polled IP/subnet for offline-boot/replug detection and run immediate poll on watch re-enable'
  );

  assert(
    bridgeSrc.includes('knownSharesForMountMatch') &&
      bridgeSrc.includes('inferredAuthMode') &&
      bridgeSrc.includes("resolvedCreds?.authMode === 'account'") &&
      (bridgeSrc.match(/resolvedCreds\?\.authMode === 'account'/g) || []).length >= 2,
    'shareBridge.ts must infer account authMode in syncLiveState for uncached mounts and check resolvedCreds.authMode in buildOfflineDriveRecoveryPlans & recoverDisconnectedDrive'
  );

  assert(
    clientPanelSrc.includes("pendingLocationTarget.key.startsWith('recover-pass-')") &&
      clientPanelSrc.includes('shareBridge.setSmartAuthSuppressed(t.targetHost, t.shareName, true)'),
    'ClientPanel.tsx must suppress Smart Auth auto-switch when user fills credentials via recover-pass-'
  );

  const backupModalAuditSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'BackupRestoreModal.tsx'), 'utf8');
  assert(
    backupModalAuditSrc.includes('const { locale, tx: txLocal } = useI18n();') &&
      backupModalAuditSrc.includes('[snapshots, filterMode, searchQuery, locale]'),
    'BackupRestoreModal.tsx must include locale in filteredSnapshots useMemo dependencies'
  );

  pass('Deep Audit regression fixes (offline-boot network watch, drive auth inference, recover-pass suppression, BackupRestoreModal i18n memo) verified');
}

// 21. Verify Discovered LAN PC IP-based Desktop shortcut (.lnk) creation & root UNC (\\IP) Explorer open
{
  assert(
    modMain.includes("ipcMain.handle('create-network-shortcut'") &&
      modMain.includes('shell.writeShortcutLink') &&
      modMain.includes('New-Object -ComObject WScript.Shell') &&
      modMain.includes('(/^\\\\\\\\[^\\\\/:*?"<>|\\s]+(?:\\\\[^\\\\/:*?"<>|]+)?\\\\+$/.test') === false &&
      modMain.includes('/^\\\\\\\\[^\\\\/:*?"<>|\\s]+(?:\\\\[^\\\\/:*?"<>|]+(?:\\\\.*)?)?$/'),
    'main.js must support root UNC paths (\\\\IP) in open-path and implement create-network-shortcut IPC with Electron + PS 2.0 WScript.Shell fallback'
  );

  assert(
    modPreload.includes("createNetworkShortcut: (payload) => ipcRenderer.invoke('create-network-shortcut', payload)"),
    'preload.js must expose createNetworkShortcut'
  );

  assert(
    bridgeSrc.includes('async createIpNetworkShortcut(') &&
      bridgeSrc.includes('window.ahbiShareElectron?.createNetworkShortcut'),
    'shareBridge.ts must expose createIpNetworkShortcut'
  );

  assert(
    appSrc.includes('handleCreateIpShortcut') &&
      appSrc.includes('onCreateIpShortcut={handleCreateIpShortcut}'),
    'App.tsx must define handleCreateIpShortcut and pass onCreateIpShortcut to ClientPanel and LegacySharingPanel'
  );

  assert(
    clientPanelSrc.includes('btn-peer-ip-shortcut-') &&
      clientPanelSrc.includes('btn-peer-ip-open-') &&
      clientPanelSrc.includes('btn-peer-share-shortcut-') &&
      legacyPanelSrc.includes('btn-legacy-peer-ip-shortcut-') &&
      legacyPanelSrc.includes('btn-legacy-peer-ip-open-') &&
      legacyPanelSrc.includes('btn-legacy-peer-share-shortcut-'),
    'ClientPanel.tsx and LegacySharingPanel.tsx must render IP shortcut, IP Explorer open, and share shortcut buttons in discovered LAN peers table'
  );

  pass('Discovered LAN PC IP-based Desktop shortcut (.lnk) creation & root UNC Explorer open verified');
}

// 22. Verify NAS / unknown-share peer selection avoids fake 'AhBiShared'/'WorkDocs', supports authenticated remote share browsing, and separates Error 67 diagnostics
{
  const netEvoSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'networkEvolution.ts'), 'utf8');
  const playbookErr67Src = fs.readFileSync(path.join(rootDir, 'src', 'services', 'troubleshootPlaybook.ts'), 'utf8');

  assert(
    !clientPanelSrc.includes("handleSelectPeerShare(peer, 'AhBiShared')") &&
      !legacyPanelSrc.includes("handleSelectPeerShare(peer, 'AhBiShared')"),
    'ClientPanel.tsx and LegacySharingPanel.tsx must NOT auto-fill non-existent default AhBiShared when peer.availableShares is empty'
  );

  for (const marker of [
    'handleSelectPeerHostOnly',
    'btn-peer-select-host-',
    'btn-client-browse-shares',
    'client-peer-manual-share-notice',
    'client-remote-share-browse-result',
    'shareInputRef',
  ]) {
    assert(clientPanelSrc.includes(marker), `ClientPanel.tsx missing NAS share browse / manual host-select marker: ${marker}`);
  }

  for (const marker of [
    'handleSelectPeerHostOnly',
    'btn-legacy-peer-select-host-',
    'btn-legacy-client-browse-shares',
    'legacy-client-peer-manual-share-notice',
    'legacy-client-remote-share-browse-result',
    'shareInputRef',
  ]) {
    assert(legacyPanelSrc.includes(marker), `LegacySharingPanel.tsx missing NAS share browse / manual host-select marker: ${marker}`);
  }

  assert(
    psEngineSrc.includes('export function buildListRemoteSharesScript(') &&
      psEngineSrc.includes('NetShareEnum') &&
      psEngineSrc.includes('WNetCancelConnection2') &&
      psEngineSrc.includes('IPC$') &&
      psEngineSrc.includes('ConvertTo-AhBiJson'),
    'powershellEngine.ts must define buildListRemoteSharesScript using Win32 NetShareEnum + temporary IPC$ session cleanup and ConvertTo-AhBiJson'
  );

  assert(
    bridgeSrc.includes('async listRemoteShares(') &&
      bridgeSrc.includes('buildListRemoteSharesScript('),
    'shareBridge.ts must expose listRemoteShares using buildListRemoteSharesScript'
  );

  assert(
    appSrc.includes('if (!targetShare) return;') &&
      appSrc.includes('handleUpdatePeerShares') &&
      appSrc.includes('onPeerSharesDiscovered={handleUpdatePeerShares}'),
    'App.tsx must skip probeSmbTarget when shareName is empty (no WorkDocs fallback) and wire handleUpdatePeerShares'
  );

  assert(
    netEvoSrc.includes("code: 'Error 67'") &&
      playbookErr67Src.includes("errorCode === 'Error 67'"),
    'networkEvolution.ts and troubleshootPlaybook.ts must separate Error 67 (non-existent share name) from Error 53'
  );

  pass('NAS unknown-share safety (no fake AhBiShared/WorkDocs), authenticated remote share listing, and Error 67 diagnostics verified');
}

// 23. Verify Deep Audit regression fixes (PS 2.0 NullString guard, listRemoteShares parseLastJsonObject & Win32 priority, browse ref sync, setup.iss cross-edition kill/cleanup)
{
  assert(
    !psEngineSrc.includes('([NullString]::Value)') &&
      (psEngineSrc.match(/'System\.Management\.Automation\.Language\.NullString' -as \[type\]/g) || []).length >= 3 &&
      psEngineSrc.includes('$attemptCodes += $authRc') &&
      psEngineSrc.includes('($attemptCodes -contains 1272) -or ($attemptCodes -contains 384)'),
    'powershellEngine.ts must guard NullString for Win7 PS 2.0 in all 3 callers and track Win32 attemptCodes priority in buildListRemoteSharesScript'
  );

  assert(
    bridgeSrc.includes('parseLastJsonObject<{') &&
      !bridgeSrc.includes('const parsed = JSON.parse(res.output);') &&
      bridgeSrc.includes('else if (win32Code === 58)'),
    'shareBridge.ts listRemoteShares must use parseLastJsonObject and handle Win32 Error 58 dialect mismatch'
  );

  assert(
    clientPanelSrc.includes('const nextCfg = { ...configRef.current, shareName: singleShare };') &&
      clientPanelSrc.includes('const nextCfg = { ...configRef.current, shareName: sh };') &&
      clientPanelSrc.includes('peerSelectionNotice.host.trim().toLowerCase() === config.targetHost.trim().toLowerCase()') &&
      legacyPanelSrc.includes('const nextCfg = { ...clientConfigRef.current, shareName: singleShare };') &&
      legacyPanelSrc.includes('const nextCfg = { ...clientConfigRef.current, shareName: sh };') &&
      legacyPanelSrc.includes('peerSelectionNotice.host.trim().toLowerCase() === clientConfig.targetHost.trim().toLowerCase()'),
    'ClientPanel.tsx and LegacySharingPanel.tsx must update config ref synchronously before immediate share probe and normalize notice host comparison'
  );

  assert(
    issSrc.includes("Exec('taskkill.exe', '/f /im AhBi_Share_OneClick.exe'") &&
      issSrc.includes("Exec('taskkill.exe', '/f /im AhBi_Share_OneClick_Lite.exe'") &&
      issSrc.includes("Exec('taskkill.exe', '/f /im AhBiShare_OneClick.exe'") &&
      issSrc.includes('if CurStep = ssInstall then') &&
      issSrc.includes('StaleExePath') &&
      issSrc.includes('DeleteFile(StaleExePath)'),
    'installer/setup.iss must terminate both new and legacy Standard/Lite binaries on install/uninstall and remove opposite-edition stale EXEs during cross-edition upgrades'
  );

  pass('Deep Audit regression fixes (PS 2.0 NullString guard, listRemoteShares parseLastJsonObject, browse ref sync, setup.iss cross-edition cleanup) verified');
}

// 24. Verify 2nd Deep Audit regression fixes (HostPolicySnapshot 4-field persistence, main.js parseLastJsonObject/open-backup-folder/locale, targetHostName carryover cleanup)
{
  const tmpHostPolicyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-hostpolicy-audit-'));
  try {
    const hpStore = portableStore.createPortableStore({
      env: { PORTABLE_EXECUTABLE_DIR: tmpHostPolicyDir },
      app: { isPackaged: true, getPath: () => tmpHostPolicyDir },
      locale: 'en',
    });
    const saveHpRes = hpStore.savePortableData({
      schemaVersion: 1,
      updatedAt: '2026-11-30T00:00:00.000Z',
      shares: [],
      hostPolicies: {
        'HOST-SID-A': {
          hostName: 'HOST-SID-A',
          sourceIp: '192.168.0.10',
          osProductName: 'Windows 11 Pro',
          osDisplayVersion: '24H2',
          osBuild: 26100,
          osEra: 'win11_24h2',
          networkProfile: 'Private',
          smbServerSigningRequired: false,
          allowInsecureGuestAuth: true,
          rpcAuthnLevelPrivacyDisabled: false,
          rpcUseNamedPipeProtocol: false,
          pointAndPrintRelaxed: false,
          forceGuest: true,
          minimumPasswordLength: 6,
          machineSidPrefix: 'S-1-5-21-111-222-333',
          kirOverride1517186191: 0,
          capturedAt: '2026-11-30T00:00:00.000Z',
        },
        'HOST-SID-B': {
          hostName: 'HOST-SID-B',
          osProductName: 'Windows 11 Pro',
          osDisplayVersion: '25H2',
          osBuild: 26200,
          osEra: 'win11_25_26h2',
          networkProfile: 'Private',
          smbServerSigningRequired: true,
          allowInsecureGuestAuth: false,
          rpcAuthnLevelPrivacyDisabled: false,
          rpcUseNamedPipeProtocol: false,
          pointAndPrintRelaxed: false,
          forceGuest: false,
          minimumPasswordLength: null,
          machineSidPrefix: 'S-1-5-21-444-555-666',
          kirOverride1517186191: null,
          capturedAt: '2026-11-30T00:00:00.000Z',
        },
      },
    });
    assert.strictEqual(saveHpRes.success, true, 'HostPolicySnapshot roundtrip save must succeed');
    const loadedHpRes = hpStore.loadPortableData();
    assert.strictEqual(loadedHpRes.success, true, 'HostPolicySnapshot roundtrip load must succeed');
    const snapA = loadedHpRes.document.hostPolicies['HOST-SID-A'];
    const snapB = loadedHpRes.document.hostPolicies['HOST-SID-B'];
    assert(snapA && snapB, 'Saved hostPolicies snapshots must reload cleanly');
    assert.strictEqual(snapA.forceGuest, true, 'forceGuest must survive portable save/load');
    assert.strictEqual(snapA.minimumPasswordLength, 6, 'minimumPasswordLength must survive portable save/load');
    assert.strictEqual(snapA.machineSidPrefix, 'S-1-5-21-111-222-333', 'machineSidPrefix must survive portable save/load');
    assert.strictEqual(snapA.kirOverride1517186191, 0, 'kirOverride1517186191 must survive portable save/load');
    assert.strictEqual(snapB.forceGuest, false, 'forceGuest=false must survive portable save/load');
    assert.strictEqual(snapB.minimumPasswordLength, null, 'minimumPasswordLength=null must survive portable save/load');
    assert.strictEqual(snapB.kirOverride1517186191, null, 'kirOverride1517186191=null must survive portable save/load');
  } finally {
    fs.rmSync(tmpHostPolicyDir, { recursive: true, force: true });
  }

  assert(
    modMain.includes('function parseLastJsonObject(raw)') &&
      modMain.includes('const parsed = parseLastJsonObject(res.output);') &&
      !modMain.includes('const parsed = JSON.parse(res.output);') &&
      modMain.includes('if (!fs.existsSync(dirRes.directory))') &&
      modMain.includes('prepareLocationProfileForDisk(profile, currentAppLocale)') &&
      modMain.includes('hydrateLocationProfile(parsed, currentAppLocale)'),
    'main.js must use parseLastJsonObject in inspectPeer, guard fs.existsSync in open-backup-folder, and pass currentAppLocale to location profile helpers'
  );

  assert(
    clientPanelSrc.includes('targetHostName: decoded.hostName ? decoded.hostName.trim() : undefined') &&
      clientPanelSrc.includes('targetHostName: peer.hostName ? peer.hostName.trim() : undefined') &&
      clientPanelSrc.includes('setConfig({ ...config, targetHost: rawVal, targetHostName: undefined })') &&
      legacyPanelSrc.includes('targetHostName: decoded.hostName ? decoded.hostName.trim() : undefined') &&
      legacyPanelSrc.includes('targetHostName: peer.hostName ? peer.hostName.trim() : undefined') &&
      legacyPanelSrc.includes('setClientConfig({ ...clientConfig, targetHost: rawVal, targetHostName: undefined })') &&
      appSrc.includes('enrichedLegacyConfig'),
    'ClientPanel, LegacySharingPanel & App.tsx must clear stale targetHostName on host switches/edits and enrich legacy client targetHostName alias'
  );

  pass('Deep Audit round-2 fixes (HostPolicySnapshot 4-field roundtrip, main.js JSON/folder/locale guards & targetHostName cleanup) verified');
}

// 25. Verify Tauri v2 WebView2 Lite architecture, command parity, crypto parity & Windows installer integration
{
  const requiredTauriFiles = [
    'src-tauri/Cargo.toml',
    'src-tauri/build.rs',
    'src-tauri/tauri.conf.json',
    'src-tauri/capabilities/default.json',
    'src-tauri/icons/icon.ico',
    'src-tauri/src/main.rs',
    'src-tauri/src/lib.rs',
    'src-tauri/src/store.rs',
    'src-tauri/src/ps.rs',
    'src-tauri/src/net.rs',
    'src-tauri/src/updater.rs',
    'src-tauri/src/locale.rs',
    'src/services/tauriBridgeShim.ts',
  ];
  for (const relPath of requiredTauriFiles) {
    assert(fs.existsSync(path.join(rootDir, relPath)), `Missing required Tauri Lite file: ${relPath}`);
  }

  const tauriBuildRs = fs.readFileSync(path.join(rootDir, 'src-tauri', 'build.rs'), 'utf8');
  assert(
    tauriBuildRs.includes('level="requireAdministrator"') &&
      tauriBuildRs.includes('Microsoft.Windows.Common-Controls') &&
      tauriBuildRs.includes('version="6.0.0.0"'),
    'src-tauri/build.rs must embed requireAdministrator UAC level and Common-Controls 6.0.0.0 manifest'
  );

  const tauriLibRs = fs.readFileSync(path.join(rootDir, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  const tauriStoreRs = fs.readFileSync(path.join(rootDir, 'src-tauri', 'src', 'store.rs'), 'utf8');
  const tauriShimTs = fs.readFileSync(path.join(rootDir, 'src', 'services', 'tauriBridgeShim.ts'), 'utf8');
  const mainTsx = fs.readFileSync(path.join(rootDir, 'src', 'main.tsx'), 'utf8');

  assert(
    mainTsx.includes('initTauriBridgeShim();'),
    'src/main.tsx must initialize initTauriBridgeShim() before mounting React app'
  );
  assert(
    tauriShimTs.includes('__TAURI_INTERNALS__') &&
      tauriShimTs.includes('isTauri: true') &&
      tauriShimTs.includes("'github-update-progress'"),
    'src/services/tauriBridgeShim.ts must check __TAURI_INTERNALS__, expose isTauri: true, and listen to github-update-progress'
  );

  // Cryptographic & backup parity between portableStore.js and src-tauri/src/store.rs
  for (const storeMarker of [
    'b"AhBiShare-OneClick-Portable-v1"',
    'b"AhBiYout-AhBiShare-USB-CrossPC-KeyMaterial-2026"',
    'b"ahbishare-portable-salt-v1"',
    '"ABSHARE://"',
    'BACKUP_MAX_SNAPSHOTS: usize = 20',
    'pub fn atomic_write_buffer(',
    '"forceGuest"',
    '"minimumPasswordLength"',
    '"machineSidPrefix"',
    '"kirOverride1517186191"',
  ]) {
    assert(tauriStoreRs.includes(storeMarker), `src-tauri/src/store.rs missing crypto/backup/policy marker: ${storeMarker}`);
  }
  assert(
    !/\(\?!|\\[23]/.test(tauriStoreRs),
    'src-tauri/src/store.rs regex crate patterns must avoid unsupported lookarounds (?!...) or backreferences (\\2, \\3)'
  );

  // Command parity between lib.rs generate_handler! and tauriBridgeShim.ts invoke()
  const handlerMatch = tauriLibRs.match(/generate_handler!\[([\s\S]*?)\]/);
  assert(handlerMatch, 'src-tauri/src/lib.rs must register commands via tauri::generate_handler![...]');
  const registeredCmds = handlerMatch[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  assert.strictEqual(registeredCmds.length, 33, `src-tauri/src/lib.rs must register all 33 Tauri commands (got ${registeredCmds.length})`);

  const shimCmdMatches = Array.from(tauriShimTs.matchAll(/invoke(?:<[\s\S]*?>)?\(\s*'([a-z0-9_]+)'/g)).map((m) => m[1]);
  for (const cmdName of registeredCmds) {
    assert(shimCmdMatches.includes(cmdName), `tauriBridgeShim.ts missing invoke() binding for Tauri command: ${cmdName}`);
  }
  assert(
    tauriLibRs.includes('.on_navigation('),
    'src-tauri/src/lib.rs must guard navigation and open external links safely via .on_navigation()'
  );

  // Inno Setup WebView2 runtime check & build script parity
  assert(
    issSrc.includes('HasWebView2Runtime()') &&
      issSrc.includes('{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}') &&
      issSrc.includes('#ifdef LiteEdition') &&
      issSrc.includes('not WizardSilent()'),
    'installer/setup.iss must check WebView2 runtime under #ifdef LiteEdition for interactive installs'
  );
  assert(!rootBuildBat.includes('build-config-lite.json'), 'build.bat must not reference removed build-config-lite.json');
  assert(rootBuildBat.includes('npx tauri build --bundles nsis --target x86_64-pc-windows-msvc'), 'build.bat must support Tauri NSIS fallback');

  // Verify Tauri & WebView2 notices present in licenseNotices.ts
  const licenseDataTauriSrc = fs.readFileSync(path.join(rootDir, 'src', 'data', 'licenseNotices.ts'), 'utf8');
  assert(
    licenseDataTauriSrc.includes('Tauri') && licenseDataTauriSrc.includes('WebView2'),
    'src/data/licenseNotices.ts must list Tauri v2 and Microsoft Edge WebView2 SDK notices'
  );

  // Confirm Standard Electron & Win7 Electron remain intact
  assert(
    Array.isArray(rootPkg.build?.win?.target) &&
      rootPkg.build.win.target.includes('portable') &&
      rootPkg.build.win.target.includes('nsis') &&
      win7Cfg.electronVersion === '21.4.4' &&
      rootPkg.scripts?.['tauri:build:lite'],
    'Standard Electron, Win7 Electron 21, and Tauri Lite npm script must coexist cleanly'
  );

  pass('Tauri v2 WebView2 Lite architecture, 33-command parity, AES-256-GCM store parity & installer checks verified');
}

// 26. Verify 2-PC 1:1 Peer Isolation (single_peer) & Multi-Peer Office Team Expansion (multi_peer)
{
  const ts = require('typescript');
  const vm = require('vm');
  const i18nMock = {
    getCurrentLocale: () => 'ko',
    tx: (ko) => ko,
  };
  const loadTsModule = (relPath, customMocks = {}) => {
    const absPath = path.join(rootDir, relPath);
    const src = fs.readFileSync(absPath, 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;
    const mod = { exports: {} };
    const localRequire = (spec) => {
      if (
        spec === '@/i18n/I18nContext' ||
        spec === '@/i18n/localeState' ||
        spec.endsWith('I18nContext') ||
        spec.endsWith('localeState')
      ) {
        return i18nMock;
      }
      if (customMocks[spec]) return customMocks[spec];
      return require(spec);
    };
    const fn = new vm.Script(`(function(exports, require, module, __filename, __dirname) {\n${out}\n})`, {
      filename: absPath,
    }).runInThisContext();
    fn(mod.exports, localRequire, mod, absPath, path.dirname(absPath));
    return mod.exports;
  };

  const connMod = loadTsModule('src/utils/connectionCode.ts');
  const psMod = loadTsModule('src/services/powershellEngine.ts', {
    '@/utils/connectionCode': connMod,
    '../utils/connectionCode': connMod,
  });

  // 26a. Peer username generator & isolated path guard
  const generatedIds = new Set();
  for (let i = 0; i < 12; i++) {
    const uid = connMod.generateUniquePeerUsername('OfficePC-LongHostname', Array.from(generatedIds));
    assert(uid.startsWith('ABPeer_'), `Generated peer username must start with ABPeer_: ${uid}`);
    assert(uid.length <= 20, `SAM peer username exceeds 20 chars: ${uid} (${uid.length})`);
    assert(!generatedIds.has(uid), `Duplicate generated peer username: ${uid}`);
    generatedIds.add(uid);
  }
  assert(connMod.validateIsolatedFolderPath('C:\\'), 'C:\\ drive root must be rejected in isolated mode');
  assert(connMod.validateIsolatedFolderPath('D:\\'), 'D:\\ drive root must be rejected in isolated mode');
  assert(connMod.validateIsolatedFolderPath('C:\\Windows'), 'C:\\Windows must be rejected in isolated mode');
  assert(connMod.validateIsolatedFolderPath('C:\\Program Files\\App'), 'Program Files must be rejected');
  assert(connMod.validateIsolatedFolderPath('C:\\Users'), 'Exact C:\\Users root must be rejected');
  assert.strictEqual(
    connMod.validateIsolatedFolderPath('C:\\Users\\Alice\\SharedDocs'),
    null,
    'User subfolder C:\\Users\\Alice\\SharedDocs must be allowed'
  );
  assert.strictEqual(
    connMod.validateIsolatedFolderPath('D:\\TeamWork'),
    null,
    'Non-system folder D:\\TeamWork must be allowed'
  );

  // 26b. ABSHARE:// v1 backward compatibility & accessScope/intendedClientHost preservation + peer matching
  const singleCode = connMod.encodeConnectionCode({
    v: 1,
    hostName: 'PC-A',
    ip: '192.168.0.21',
    shareName: 'PeerBox',
    authMode: 'account',
    username: 'ABPeer_PCB_1234',
    password: 'Secret#Peer!99',
    createdAt: '12:00:00',
    accessScope: 'single_peer',
    strictSingleUser: true,
    intendedClientHost: 'PC-B',
  });
  const decodedSingle = connMod.decodeConnectionCode(singleCode);
  assert(decodedSingle && decodedSingle.accessScope === 'single_peer', 'Must decode accessScope=single_peer');
  assert.strictEqual(decodedSingle.strictSingleUser, true, 'Must preserve strictSingleUser=true');
  assert.strictEqual(decodedSingle.intendedClientHost, 'PC-B', 'Must preserve intendedClientHost');

  const resolvedForB = connMod.resolveClientAccountCredentials({
    targetHost: '192.168.0.21',
    hostCandidates: ['PC-A'],
    shareName: 'OfficeTeam',
    currentHostName: 'PC-B',
    requireAccountOnly: true,
    portableShares: [
      {
        sourceHostName: 'PC-A',
        sourceIp: '192.168.0.21',
        shareName: 'OfficeTeam',
        folderPath: 'D:\\OfficeTeam',
        uncPath: '\\\\192.168.0.21\\OfficeTeam',
        authMode: 'account',
        permission: 'full',
        accessScope: 'multi_peer',
        username: 'ABPeer_T1_0001',
        password: 'FirstPeerPass!1',
        allowedPeers: [
          {
            id: 'p1',
            username: 'ABPeer_T1_0001',
            password: 'FirstPeerPass!1',
            permission: 'read',
            intendedClientHost: 'PC-OTHER',
          },
          {
            id: 'p2',
            username: 'ABPeer_PCB_0002',
            password: 'MatchedPeerPass!2',
            permission: 'full',
            intendedClientHost: 'PC-B',
          },
        ],
        createdAt: '12:00:00',
        updatedAt: '2026-12-01T00:00:00.000Z',
        connectionCode: '',
      },
    ],
  });
  assert(resolvedForB, 'resolveClientAccountCredentials must find multi_peer match');
  assert.strictEqual(resolvedForB.username, 'ABPeer_PCB_0002', 'Must prioritize peer matching currentHostName');
  assert.strictEqual(resolvedForB.password, 'MatchedPeerPass!2', 'Must return matched peer password');

  // 26c. PowerShell host isolation scripts (PS 2.0 compatibility + SID S-1-5-32-544 + icacls /inheritance:r + multi_peer split)
  const multiPeerSteps = psMod.buildHostStepScripts(
    {
      folderPath: 'D:\\TeamSync',
      shareName: 'TeamSync',
      authMode: 'account',
      permission: 'full',
      accessScope: 'multi_peer',
      username: 'ABPeer_A_1001',
      password: 'PeerPassA!123',
      allowedPeers: [
        { id: '1', username: 'ABPeer_A_1001', password: 'PeerPassA!123', permission: 'full', intendedClientHost: 'PC-A' },
        { id: '2', username: 'ABPeer_B_2002', password: 'PeerPassB!456', permission: 'read', intendedClientHost: 'PC-B' },
      ],
    },
    'win11_24h2',
    { revokedPeerUsers: ['ABPeer_OLD_9999'] }
  );
  const findStep = (id) => {
    const step = multiPeerSteps.find((s) => s.id === id);
    assert(step && step.script, `Missing host step ${id}`);
    return step.script;
  };
  const authPs = findStep('h_auth');
  const ntfsPs = findStep('h_ntfs');
  const sharePs = findStep('h_share');

  assert(!authPs.includes('[PSCustomObject]'), 'h_auth must not use [PSCustomObject] (PS 2.0 incompatible)');
  assert(authPs.includes('New-Object PSObject -Property'), 'h_auth must use PS 2.0 PSObject');
  assert(authPs.includes('ABPeer_A_1001') && authPs.includes('ABPeer_B_2002'), 'h_auth must provision all peer users');
  assert(authPs.includes('ABPeer_OLD_9999'), 'h_auth must revoke removed unused ABPeer_* users');
  assert(ntfsPs.includes('/inheritance:r') && ntfsPs.includes('*S-1-5-32-544:(OI)(CI)F') && ntfsPs.includes('*S-1-5-18:(OI)(CI)F'), 'h_ntfs must strip inheritance and preserve Admin+SYSTEM');
  for (const sid of ['*S-1-1-0', '*S-1-5-32-545', '*S-1-5-11', '*S-1-5-32-546', '*S-1-5-7']) {
    assert(ntfsPs.includes(sid), `h_ntfs must remove broad SID ${sid}`);
  }
  assert(
    ntfsPs.includes("Username = 'ABPeer_A_1001'") &&
      ntfsPs.includes("NtfsGrant = '(OI)(CI)F'") &&
      ntfsPs.includes("Username = 'ABPeer_B_2002'") &&
      ntfsPs.includes("NtfsGrant = '(OI)(CI)RX'") &&
      ntfsPs.includes('/grant "$($uName):$uGrant"'),
    'h_ntfs must apply per-peer Full/RX permissions'
  );
  assert(sharePs.includes('S-1-5-32-544') && sharePs.includes('-FullAccess') && sharePs.includes('-ReadAccess'), 'h_share must use SID S-1-5-32-544 and split FullAccess/ReadAccess');
  assert(sharePs.includes('$netArgs') && !sharePs.includes("'$shareName=$folderPath'"), 'h_share legacy net share fallback must pass array args safely');

  const revokePs = psMod.buildRemovePeerUsersScript(['ABPeer_SAFE_1234', 'Administrator']);
  assert(revokePs.includes('ABPeer_SAFE_1234') && !revokePs.includes('Administrator'), 'buildRemovePeerUsersScript must strictly allow only ABPeer_* usernames');

  // 26d. portableStore.js AES-256-GCM encryption & rehydration roundtrip for allowedPeers
  const tmpPeerUsbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-peer-iso-'));
  try {
    const peerStore = portableStore.createPortableStore({
      env: { PORTABLE_EXECUTABLE_DIR: tmpPeerUsbDir },
      app: { isPackaged: true, getPath: () => tmpPeerUsbDir },
      locale: 'ko',
    });
    const peerSave = peerStore.savePortableData({
      schemaVersion: 1,
      updatedAt: '2026-12-01T10:00:00.000Z',
      shares: [
        {
          sourceHostName: 'HOST-OFFICE',
          sourceIp: '192.168.1.50',
          shareName: 'TeamVault',
          folderPath: 'D:\\TeamVault',
          uncPath: '\\\\192.168.1.50\\TeamVault',
          authMode: 'account',
          permission: 'full',
          accessScope: 'multi_peer',
          strictSingleUser: false,
          username: 'ABPeer_P1_1111',
          password: 'PlainPeerPass#1111',
          allowedPeers: [
            {
              id: 'peer-1',
              username: 'ABPeer_P1_1111',
              password: 'PlainPeerPass#1111',
              permission: 'full',
              intendedClientHost: 'CLIENT-01',
              connectionCode: 'ABSHARE://stale',
            },
            {
              id: 'peer-2',
              username: 'ABPeer_P2_2222',
              password: 'PlainPeerPass#2222',
              permission: 'read',
              intendedClientHost: 'CLIENT-02',
              connectionCode: 'ABSHARE://stale2',
            },
          ],
          createdAt: '10:00:00',
          updatedAt: '2026-12-01T10:00:00.000Z',
          connectionCode: 'ABSHARE://stale',
        },
      ],
    });
    assert.strictEqual(peerSave.success, true, 'portableStore save with multi_peer allowedPeers must succeed');

    const rawPeerDisk = fs.readFileSync(path.join(tmpPeerUsbDir, portableStore.PORTABLE_FILE_NAME), 'utf8');
    assert(!rawPeerDisk.includes('PlainPeerPass#1111'), 'Plaintext peer-1 password must NOT appear on disk');
    assert(!rawPeerDisk.includes('PlainPeerPass#2222'), 'Plaintext peer-2 password must NOT appear on disk');
    const parsedDisk = JSON.parse(rawPeerDisk);
    assert.strictEqual(parsedDisk.shares[0].accessScope, 'multi_peer');
    assert.strictEqual(parsedDisk.shares[0].allowedPeers.length, 2);
    assert(parsedDisk.shares[0].allowedPeers[0].encryptedCredentials?.ciphertext, 'Peer 1 must have encryptedCredentials on disk');
    assert(parsedDisk.shares[0].allowedPeers[1].encryptedCredentials?.ciphertext, 'Peer 2 must have encryptedCredentials on disk');

    const peerLoad = peerStore.loadPortableData();
    assert.strictEqual(peerLoad.success, true, 'portableStore load with multi_peer allowedPeers must succeed');
    const rehydratedPeers = peerLoad.document.shares[0].allowedPeers;
    assert.strictEqual(rehydratedPeers[0].password, 'PlainPeerPass#1111', 'Peer 1 password must rehydrate from AES-GCM');
    assert.strictEqual(rehydratedPeers[1].password, 'PlainPeerPass#2222', 'Peer 2 password must rehydrate from AES-GCM');
    const decPeer2 = connMod.decodeConnectionCode(rehydratedPeers[1].connectionCode);
    assert(decPeer2 && decPeer2.username === 'ABPeer_P2_2222' && decPeer2.password === 'PlainPeerPass#2222', 'Rehydrated peer 2 ABSHARE:// code must decode cleanly');
    assert.strictEqual(decPeer2.accessScope, 'multi_peer');
    assert.strictEqual(decPeer2.intendedClientHost, 'CLIENT-02');
  } finally {
    fs.rmSync(tmpPeerUsbDir, { recursive: true, force: true });
  }

  // 26e. src-tauri/src/store.rs parity & UI markers in HostPanel / ClientPanel / App
  const tauriStorePeerSrc = fs.readFileSync(path.join(rootDir, 'src-tauri', 'src', 'store.rs'), 'utf8');
  for (const rsMarker of ['normalize_access_scope_opt', 'prepare_allowed_peers_for_disk', 'hydrate_allowed_peers', 'allowedPeers']) {
    assert(tauriStorePeerSrc.includes(rsMarker), `src-tauri/src/store.rs missing peer isolation marker: ${rsMarker}`);
  }
  assert(!/\(\?!|\\[23]/.test(tauriStorePeerSrc), 'src-tauri/src/store.rs regexes must stay lookaround/backreference-free');

  const latestHostPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'HostPanel.tsx'), 'utf8');
  const latestClientPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ClientPanel.tsx'), 'utf8');
  const latestLocEditSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LocationProfileEditView.tsx'), 'utf8');
  assert(
    latestHostPanelSrc.includes('btn-scope-single-peer') &&
      latestHostPanelSrc.includes('btn-scope-multi-peer') &&
      latestHostPanelSrc.includes('btn-add-peer-grant') &&
      latestHostPanelSrc.includes('validateIsolatedFolderPath'),
    'HostPanel.tsx must render single_peer/multi_peer scope controls and isolated path check'
  );
  assert(
    latestClientPanelSrc.includes("'D:'") &&
      latestClientPanelSrc.includes("'Z:'") &&
      latestClientPanelSrc.includes('client-error-1219-warning') &&
      latestClientPanelSrc.includes('selectablePortableItems'),
    'ClientPanel.tsx must expand drive letters D:-Z:, flatten peer USB choices, and render Error 1219 conflict notice'
  );

  // 26f. Deep Audit regression assertions (ACL-before-account-delete ordering, scope downgrade unlock, guest isolation scrub, UI/hook state hygiene)
  const revokeWithFolderPs = psMod.buildRemovePeerUsersScript(['ABPeer_SAFE_1234'], 'D:\\IsolatedBox', {
    excludeUsers: ['ABPeer_KEEP_0001'],
    restoreInheritance: true,
  });
  assert(
    revokeWithFolderPs.includes('Remove-AhBiPeerAclAndRestoreInheritance') &&
      revokeWithFolderPs.indexOf('Remove-AhBiPeerAclAndRestoreInheritance') <
        revokeWithFolderPs.indexOf('Remove-LocalUser'),
    'buildRemovePeerUsersScript must strip NTFS ACEs / restore inheritance BEFORE deleting ABPeer_* local accounts'
  );

  const guestDowngradeSteps = psMod.buildHostStepScripts(
    {
      folderPath: 'D:\\TeamSync',
      shareName: 'TeamSync',
      authMode: 'guest',
      permission: 'full',
      username: 'AhBiShare',
      password: '',
    },
    'win11_24h2',
    { revokedPeerUsers: ['ABPeer_OLD_9999'] }
  );
  const guestAuthPs = guestDowngradeSteps.find((s) => s.id === 'h_auth').script;
  const guestNtfsPs = guestDowngradeSteps.find((s) => s.id === 'h_ntfs').script;
  assert(
    guestAuthPs.includes('ABPeer_OLD_9999') &&
      guestAuthPs.indexOf('/remove:g') < guestAuthPs.indexOf('Remove-LocalUser'),
    'Guest downgrade h_auth must strip ABPeer_* NTFS ACEs before deleting stale peer accounts'
  );
  assert(
    guestNtfsPs.includes('Remove-AhBiPeerAclAndRestoreInheritance') &&
      guestNtfsPs.indexOf('Remove-AhBiPeerAclAndRestoreInheritance') < guestNtfsPs.indexOf('*S-1-1-0'),
    'Guest downgrade h_ntfs must restore inheritance & clean stale ABPeer_* ACEs before granting Everyone ACL'
  );

  const rollbackHostPs = psMod.buildRollbackScript('host');
  assert(
    rollbackHostPs.includes('rollbackSharePaths') &&
      rollbackHostPs.includes('Remove-AhBiPeerAclAndRestoreInheritance $sp $managedPeerNames @() $true') &&
      rollbackHostPs.indexOf('Remove-AhBiPeerAclAndRestoreInheritance $sp') <
        rollbackHostPs.indexOf('Remove-LocalUser -Name $mp'),
    'buildRollbackScript(host) must capture share folder paths, strip ABPeer_* ACLs and restore inheritance BEFORE deleting ABPeer_* accounts'
  );

  assert(
    bridgeSrc.includes('removedShare.folderPath') &&
      bridgeSrc.includes('hasOtherIsolatedOnSameFolder') &&
      bridgeSrc.includes('restoreInheritance: !hasOtherIsolatedOnSameFolder'),
    'shareBridge.ts removeHostShare must pass removedShare.folderPath and restoreInheritance to buildRemovePeerUsersScript'
  );

  // Guest-mode share in portableStore.js must scrub accessScope / allowedPeers / intendedClientHost on disk & rehydration
  const tmpGuestScrubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-guest-scrub-'));
  try {
    const scrubStore = portableStore.createPortableStore({
      env: { PORTABLE_EXECUTABLE_DIR: tmpGuestScrubDir },
      app: { isPackaged: true, getPath: () => tmpGuestScrubDir },
      locale: 'ko',
    });
    const guestSaveRes = scrubStore.savePortableData({
      schemaVersion: 1,
      updatedAt: '2026-12-01T12:00:00.000Z',
      shares: [
        {
          sourceHostName: 'HOST-SCRUB',
          sourceIp: '192.168.1.77',
          shareName: 'GuestNow',
          folderPath: 'D:\\GuestNow',
          uncPath: '\\\\192.168.1.77\\GuestNow',
          authMode: 'guest',
          permission: 'full',
          accessScope: 'multi_peer',
          strictSingleUser: true,
          intendedClientHost: 'PC-STALE',
          allowedPeers: [
            {
              id: 'stale-1',
              username: 'ABPeer_STALE_1111',
              password: 'StalePassword#111',
              permission: 'full',
            },
          ],
          createdAt: '12:00:00',
          updatedAt: '2026-12-01T12:00:00.000Z',
          connectionCode: 'ABSHARE://stale',
        },
      ],
    });
    assert.strictEqual(guestSaveRes.success, true);
    const rawGuestDisk = JSON.parse(
      fs.readFileSync(path.join(tmpGuestScrubDir, portableStore.PORTABLE_FILE_NAME), 'utf8')
    );
    assert.strictEqual(rawGuestDisk.shares[0].accessScope, undefined, 'Guest share on disk must drop accessScope');
    assert.strictEqual(rawGuestDisk.shares[0].strictSingleUser, undefined, 'Guest share on disk must drop strictSingleUser');
    assert.strictEqual(rawGuestDisk.shares[0].intendedClientHost, undefined, 'Guest share on disk must drop intendedClientHost');
    assert.strictEqual(rawGuestDisk.shares[0].allowedPeers, undefined, 'Guest share on disk must drop allowedPeers');
  } finally {
    fs.rmSync(tmpGuestScrubDir, { recursive: true, force: true });
  }

  assert(
    tauriStorePeerSrc.includes('if ctx.auth_mode != "account"') &&
      tauriStorePeerSrc.includes('if auth_mode != "account"'),
    'src-tauri/src/store.rs must scrub isolation/peer metadata when authMode is guest'
  );

  assert(
    latestHostPanelSrc.includes('const nextScope: ShareAccessScope =') &&
      latestHostPanelSrc.includes('strictSingleUser: nextStrict') &&
      latestHostPanelSrc.includes('allowedPeers: nextPeers'),
    'HostPanel.tsx pendingHostPreset effect must explicitly reset accessScope, strictSingleUser, intendedClientHost, and allowedPeers'
  );
  assert(
    latestLocEditSrc.includes('resolveEditScope') &&
      latestLocEditSrc.includes('validateIsolatedFolderPath') &&
      latestLocEditSrc.includes('handleUpdateShareScope') &&
      latestLocEditSrc.includes('handleUpdatePresetScope'),
    'LocationProfileEditView.tsx must preserve, validate, and edit accessScope / allowedPeers / isolated paths'
  );
  assert(
    latestClientPanelSrc.includes('stripUserDomain') &&
      latestClientPanelSrc.includes('getHostCandidates(config.targetHost') &&
      latestClientPanelSrc.includes('setIsolatedCodeNotice(null)'),
    'ClientPanel.tsx must normalize host aliases and domain-prefixed usernames in sessionConflictMount and clear isolatedCodeNotice'
  );
  assert(
    appSrc.includes('[appendLog, netInfo.hostname, showToast, tx]'),
    'App.tsx applyLocationProfileToWorkspace useCallback must include netInfo.hostname in its dependency array'
  );

  pass('2-PC 1:1 Peer Isolation & Multi-Peer Office Team Expansion (auth/NTFS/SMB, AES-256-GCM store, Rust parity, Deep Audit & UI) verified');
}

// 27. Verify Self-Reflection Deep Audit Fixes (strictSingleUser parity, preferredUsername scoping, cross-peer leak guards, SAM/ACL cleanup & docs sync)
{
  const ts = require('typescript');
  const vm = require('vm');
  const { createPortableStore } = require(path.join(rootDir, 'portableStore.js'));
  const i18nMock = {
    getCurrentLocale: () => 'ko',
    tx: (ko) => ko,
  };
  const loadTsModule = (relPath, customMocks = {}) => {
    const absPath = path.join(rootDir, relPath);
    const src = fs.readFileSync(absPath, 'utf8');
    const out = ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;
    const mod = { exports: {} };
    const localRequire = (spec) => {
      if (
        spec === '@/i18n/I18nContext' ||
        spec === '@/i18n/localeState' ||
        spec.endsWith('I18nContext') ||
        spec.endsWith('localeState')
      ) {
        return i18nMock;
      }
      if (customMocks[spec]) return customMocks[spec];
      return require(spec);
    };
    const fn = new vm.Script(`(function(exports, require, module, __filename, __dirname) {\n${out}\n})`, {
      filename: absPath,
    }).runInThisContext();
    fn(mod.exports, localRequire, mod, absPath, path.dirname(absPath));
    return mod.exports;
  };

  const connMod = loadTsModule('src/utils/connectionCode.ts');
  const psMod = loadTsModule('src/services/powershellEngine.ts', {
    '@/utils/connectionCode': connMod,
    '../utils/connectionCode': connMod,
  });

  // 27a. Canonical strictSingleUser parity across portableStore.js, shareBridge.ts, and src-tauri/src/store.rs
  const tmpStrictDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahbishare-audit-strict-'));
  try {
    const strictStore = createPortableStore({
      env: { PORTABLE_EXECUTABLE_DIR: tmpStrictDir },
      app: { isPackaged: true, getPath: () => tmpStrictDir },
      locale: 'ko',
    });
    const saveMultiRes = strictStore.savePortableData({
      schemaVersion: 1,
      updatedAt: '2026-12-02T00:00:00.000Z',
      shares: [
        {
          sourceHostName: 'HOST-27',
          sourceIp: '192.168.10.27',
          shareName: 'TeamMulti',
          folderPath: 'D:\\TeamMulti',
          uncPath: '\\\\192.168.10.27\\TeamMulti',
          authMode: 'account',
          permission: 'full',
          accessScope: 'multi_peer',
          strictSingleUser: true,
          username: 'ABPeer_A_1111',
          password: 'PassA#1111',
          allowedPeers: [
            { id: 'a1', username: 'ABPeer_A_1111', password: 'PassA#1111', permission: 'full', intendedClientHost: 'PC-A' },
            { id: 'b2', username: 'ABPeer_B_2222', password: 'PassB#2222', permission: 'read', intendedClientHost: 'PC-B' },
          ],
          createdAt: '12:00:00',
          updatedAt: '2026-12-02T00:00:00.000Z',
          connectionCode: '',
        },
        {
          sourceHostName: 'HOST-27',
          sourceIp: '192.168.10.27',
          shareName: 'StandardShare',
          folderPath: 'D:\\StandardShare',
          uncPath: '\\\\192.168.10.27\\StandardShare',
          authMode: 'account',
          permission: 'full',
          accessScope: 'standard',
          strictSingleUser: true,
          username: 'AdminStd',
          password: 'StdPass#1111',
          createdAt: '12:00:00',
          updatedAt: '2026-12-02T00:00:00.000Z',
          connectionCode: '',
        },
        {
          sourceHostName: 'HOST-27',
          sourceIp: '192.168.10.27',
          shareName: 'PairOne',
          folderPath: 'D:\\PairOne',
          uncPath: '\\\\192.168.10.27\\PairOne',
          authMode: 'account',
          permission: 'full',
          accessScope: 'single_peer',
          strictSingleUser: false,
          intendedClientHost: 'PC-SOLO',
          username: 'ABPeer_SOLO_3333',
          password: 'SoloPass#3333',
          allowedPeers: [
            { id: 's1', username: 'ABPeer_SOLO_3333', password: 'SoloPass#3333', permission: 'full', intendedClientHost: 'PC-SOLO' },
          ],
          createdAt: '12:00:00',
          updatedAt: '2026-12-02T00:00:00.000Z',
          connectionCode: '',
        },
      ],
    });
    assert.strictEqual(saveMultiRes.success, true, 'savePortableData must succeed in strictSingleUser audit');
    const loadedStrict = strictStore.loadPortableData();
    const multiLoaded = loadedStrict.document.shares.find((s) => s.shareName === 'TeamMulti');
    const stdLoaded = loadedStrict.document.shares.find((s) => s.shareName === 'StandardShare');
    const singleLoaded = loadedStrict.document.shares.find((s) => s.shareName === 'PairOne');
    assert.strictEqual(multiLoaded.strictSingleUser, false, 'multi_peer share must normalize strictSingleUser=false');
    assert.strictEqual(stdLoaded.strictSingleUser, false, 'standard share must normalize strictSingleUser=false');
    assert.strictEqual(singleLoaded.strictSingleUser, true, 'single_peer share must normalize strictSingleUser=true');

    const locSaveRes = strictStore.saveLocationProfile({
      profileName: 'Audit27Office',
      hostPreset: {
        folderPath: 'D:\\OfficePreset',
        shareName: 'OfficePreset',
        authMode: 'account',
        permission: 'full',
        accessScope: 'multi_peer',
        strictSingleUser: true,
        username: 'ABPeer_A_1111',
        password: 'PassA#1111',
        allowedPeers: [
          { id: 'a1', username: 'ABPeer_A_1111', password: 'PassA#1111', permission: 'full', intendedClientHost: 'PC-A' },
          { id: 'b2', username: 'ABPeer_B_2222', password: 'PassB#2222', permission: 'read', intendedClientHost: 'PC-B' },
        ],
      },
      savedShares: [],
      clientTargets: [],
    });
    assert.strictEqual(locSaveRes.success, true, 'saveLocationProfile must succeed in strictSingleUser audit');
    const locLoaded = strictStore.loadLocationProfile(locSaveRes.profile.profileId);
    assert.strictEqual(
      locLoaded.profile.hostPreset.strictSingleUser,
      false,
      'multi_peer location hostPreset must normalize strictSingleUser=false'
    );
  } finally {
    fs.rmSync(tmpStrictDir, { recursive: true, force: true });
  }

  const tauriStoreSrc = fs.readFileSync(path.join(rootDir, 'src-tauri', 'src', 'store.rs'), 'utf8');
  assert(
    tauriStoreSrc.includes('Some("multi_peer") | Some("standard") => Some(false)') &&
      tauriStoreSrc.includes('Some("single_peer") => Some(true)'),
    'src-tauri/src/store.rs must enforce single_peer=true and multi_peer|standard=false parity'
  );
  assert(
    !/\(\?!|\\2|\\3/.test(tauriStoreSrc),
    'src-tauri/src/store.rs must not use unsupported regex lookarounds or numbered backreferences'
  );

  // 27b. preferredUsername scoping in resolveClientAccountCredentials (prevent cross-peer credential leakage)
  const scopedPortable = [
    {
      sourceHostName: 'PC-HOST',
      sourceIp: '192.168.10.50',
      shareName: 'MultiTeam',
      folderPath: 'D:\\MultiTeam',
      uncPath: '\\\\192.168.10.50\\MultiTeam',
      authMode: 'account',
      permission: 'full',
      accessScope: 'multi_peer',
      username: 'ABPeer_A_1111',
      password: 'WrongBasePwd',
      allowedPeers: [
        { id: 'p1', username: 'ABPeer_A_1111', password: 'PassA#1111', permission: 'full', intendedClientHost: 'PC-A' },
        { id: 'p2', username: 'ABPeer_B_2222', password: 'PassB#2222', permission: 'read', intendedClientHost: 'PC-B' },
      ],
      createdAt: '12:00:00',
      updatedAt: '2026-12-02T00:00:00.000Z',
      connectionCode: '',
    },
  ];
  const matchedPreferred = connMod.resolveClientAccountCredentials({
    targetHost: '192.168.10.50',
    hostCandidates: ['PC-HOST'],
    shareName: 'MultiTeam',
    preferredUsername: 'ABPeer_B_2222',
    requireAccountOnly: true,
    portableShares: scopedPortable,
  });
  assert(matchedPreferred, 'resolveClientAccountCredentials must find explicit preferredUsername peer');
  assert.strictEqual(matchedPreferred.username, 'ABPeer_B_2222');
  assert.strictEqual(matchedPreferred.password, 'PassB#2222');

  const missedPreferred = connMod.resolveClientAccountCredentials({
    targetHost: '192.168.10.50',
    hostCandidates: ['PC-HOST'],
    shareName: 'MultiTeam',
    preferredUsername: 'ABPeer_MISSING',
    requireAccountOnly: true,
    portableShares: scopedPortable,
  });
  assert.strictEqual(
    missedPreferred,
    null,
    'resolveClientAccountCredentials must return null instead of cross-leaking another peer password when preferredUsername does not match'
  );

  // 27c. PowerShell cross-peer password isolation, non-ABPeer ACL restoration, and shareBridge batch/preflight guards
  const missingPeerPwdSteps = psMod.buildHostStepScripts(
    {
      folderPath: 'D:\\IsolatedAudit',
      shareName: 'IsolatedAudit',
      authMode: 'account',
      permission: 'full',
      accessScope: 'multi_peer',
      username: 'ABPeer_A_1111',
      password: 'OwnerOnlyPwd!99',
      allowedPeers: [
        { id: '1', username: 'ABPeer_A_1111', password: 'OwnerOnlyPwd!99', permission: 'full', intendedClientHost: 'PC-A' },
        { id: '2', username: 'ABPeer_B_2222', password: 'PeerPassB!456', permission: 'read', intendedClientHost: 'PC-B' },
      ],
    },
    'win11_24h2'
  );
  const authAuditStep = missingPeerPwdSteps.find((s) => s.id === 'h_auth');
  assert(authAuditStep && authAuditStep.script, 'Missing h_auth in multi_peer audit script');
  const peerBIdx = authAuditStep.script.indexOf('ABPeer_B_2222');
  assert(peerBIdx >= 0, 'ABPeer_B_2222 block must exist in h_auth');
  const peerBSection = authAuditStep.script.slice(peerBIdx);
  assert(
    !peerBSection.includes('OwnerOnlyPwd!99') && !peerBSection.includes('AhBi!2026Share'),
    'multi_peer peer #2 with blank password must never inherit Peer #1 config.password or default AhBi!2026Share'
  );

  const restoreCustomPs = psMod.buildRestoreFolderInheritanceScript('D:\\CustomIso', {
    excludeUsers: ['CustomUser'],
  });
  assert(
    restoreCustomPs.includes('Test-AhBiSafeAclPath') &&
      restoreCustomPs.includes('Remove-AhBiPeerAclAndRestoreInheritance') &&
      restoreCustomPs.includes('AreAccessRulesProtected') &&
      restoreCustomPs.includes('/inheritance:e') &&
      restoreCustomPs.includes('CustomUser'),
    'buildRestoreFolderInheritanceScript must restore protected NTFS inheritance and strip non-ABPeer isolated user ACEs'
  );

  const shareBridgeSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'shareBridge.ts'), 'utf8');
  assert(
    shareBridgeSrc.includes('h_validate_multi_peer') &&
      shareBridgeSrc.includes('allowSinglePeerPwdFallback') &&
      shareBridgeSrc.includes('buildRestoreFolderInheritanceScript') &&
      shareBridgeSrc.includes('seenPeerLower') &&
      shareBridgeSrc.includes('seenApplyPeerLower') &&
      shareBridgeSrc.includes('isMultiPeer ? !hasMultiPeerCreds : !effectiveSharePwd'),
    'shareBridge.ts must enforce multi_peer validation, duplicate/SAM checks, non-ABPeer ACL inheritance restore, and zero cross-peer fallback'
  );

  // 27d. UI & App.tsx Deep Audit fixes
  const hostPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'HostPanel.tsx'), 'utf8');
  const clientPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ClientPanel.tsx'), 'utf8');
  const legacyPanelSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LegacySharingPanel.tsx'), 'utf8');
  const appAuditSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');

  assert(
    hostPanelSrc.includes('permission: cleanedPeers[0].permission') &&
      hostPanelSrc.includes('...(idx === 0 ? { permission: nextPerm } : {})'),
    'HostPanel.tsx must synchronize Peer #0 permission onto root permission'
  );
  assert(
    clientPanelSrc.includes('allowEntryPwdFallback') &&
      clientPanelSrc.includes('preferredUsername'),
    'ClientPanel.tsx must guard multi_peer password fallback and pass preferredUsername'
  );
  assert(
    legacyPanelSrc.includes('allowEntryPwdFallback') &&
      legacyPanelSrc.includes('preferredUsername') &&
      legacyPanelSrc.includes('legacy-portable-share-select') &&
      legacyPanelSrc.includes('legacy-isolated-code-notice'),
    'LegacySharingPanel.tsx must support host-matched USB isolated shares, preferredUsername, and isolatedCodeNotice'
  );
  assert(
    appAuditSrc.includes('allowBaseFallback') &&
      appAuditSrc.includes('allowSourceFallback') &&
      appAuditSrc.includes('existingScope'),
    'App.tsx must block cross-peer fallback credentials and preserve accessScope in retry_host_share'
  );
  assert(
    appAuditSrc.includes("openExternalReleaseUrl('https://www.cisnet.co.kr')") &&
      appAuditSrc.includes("openExternalReleaseUrl('https://github.com/ahbiyout-all/AhBiShare-OneClick')") &&
      appAuditSrc.includes("openExternalReleaseUrl('https://ahbiyoutvibe.blogspot.com/')"),
    'App.tsx footer website links must route through openExternalReleaseUrl in desktop runtimes'
  );
  const tauriLibSrc = fs.readFileSync(path.join(rootDir, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  const tauriUpdaterSrc = fs.readFileSync(path.join(rootDir, 'src-tauri', 'src', 'updater.rs'), 'utf8');
  assert(
    tauriLibSrc.includes('.on_new_window(') &&
      tauriLibSrc.includes('NewWindowResponse::Deny') &&
      tauriUpdaterSrc.includes('open::that_detached'),
    'Tauri Lite must intercept target=_blank via on_new_window and launch URLs via non-blocking open::that_detached'
  );

  // 27e. Documentation synchronization check (28 checks)
  const docSyncTargets = [
    'README.md',
    'README.en.md',
    path.join('docs', 'README.md'),
    path.join('docs', 'VERSIONING.md'),
    path.join('docs', 'github_release_guide.md'),
    path.join('docs', 'github_release_post.md'),
    path.join('docs', 'google_blogger_post.md'),
    path.join('docs', 'blogger_post.html'),
  ];
  for (const relDoc of docSyncTargets) {
    const body = fs.readFileSync(path.join(rootDir, relDoc), 'utf8');
    assert(body.includes('29'), `${relDoc} must mention 29 verification checks`);
    assert(
      !/(?:25개|25대|26개|26대|26-suite|27개|27대|27-suite|28개|28대|28-suite)/.test(body),
      `${relDoc} must not contain stale 25/26/27/28 verification counts`
    );
  }
  const latestPatchBody = fs.readFileSync(path.join(rootDir, 'docs', 'PATCH_NOTES.md'), 'utf8');
  assert(
    latestPatchBody.includes('Check 27') &&
      latestPatchBody.includes('Check 28') &&
      latestPatchBody.includes('Check 29') &&
      latestPatchBody.includes('29대 무결성'),
    'docs/PATCH_NOTES.md must document Check 27 Deep Audit fixes, Check 28 v1.5.0 workflows, Check 29 v1.6.0 subnet/printer UX, and 29 verification checks'
  );

  pass('Self-Reflection Deep Audit (strictSingleUser parity, preferredUsername isolation, ACL cleanup, UI & 29-suite docs sync) verified');
}

// =========================================================================
// 28. Field-Tech Workflows, Point & Print 0x0000011b Fix, Progressive Disclosure & UI Tests (v1.5.0)
// =========================================================================
{
  const fieldToolsSrc = fs.readFileSync(path.join(rootDir, 'src', 'services', 'fieldToolsBridge.ts'), 'utf8');
  const batchModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'BatchFieldSetupModal.tsx'), 'utf8');
  const printerModalSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'PrinterSharingModal.tsx'), 'utf8');
  const appWorkflowSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  const pkgWorkflowJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

  assert(
    fieldToolsSrc.includes('export const POINT_AND_PRINT_ERROR_RE') &&
      fieldToolsSrc.includes('export function isPointAndPrintRpcError(') &&
      fieldToolsSrc.includes('export async function applyPointAndPrintRpcFix(') &&
      fieldToolsSrc.includes("rpc_printer_compat") &&
      fieldToolsSrc.includes("rpc_printer_default"),
    'fieldToolsBridge.ts must export Point and Print error detector and compat/default RPC fix helper'
  );

  assert(
    batchModalSrc.includes('id="btn-batch-cancel"') &&
      batchModalSrc.includes("'cancelled'") &&
      batchModalSrc.includes('id="btn-batch-save-profile"') &&
      batchModalSrc.includes('id="batch-save-profile-panel"') &&
      batchModalSrc.includes('id="btn-batch-toggle-probe"') &&
      batchModalSrc.includes('id="btn-batch-toggle-printers"') &&
      batchModalSrc.includes('id={`btn-batch-rpc-fix-${row.id}`}'),
    'BatchFieldSetupModal.tsx must provide cancel control, save-to-profile panel, progressive disclosure toggles, and inline RPC fix'
  );

  assert(
    printerModalSrc.includes('id="btn-toggle-printer-manual-unc"') &&
      printerModalSrc.includes('id="btn-toggle-printer-rpc-fix"') &&
      printerModalSrc.includes('id="btn-apply-point-and-print-fix"') &&
      printerModalSrc.includes('id="btn-restore-point-and-print-default"') &&
      printerModalSrc.includes('rpcFixBusy'),
    'PrinterSharingModal.tsx must provide collapsible manual UNC & Point and Print RPC fix/restore panels with busy lock'
  );

  assert(
    appWorkflowSrc.includes('BatchSaveProfilePayload') &&
      appWorkflowSrc.includes('handleSaveBatchQueueToProfile') &&
      appWorkflowSrc.includes('onSaveQueueToProfile={handleSaveBatchQueueToProfile}') &&
      appWorkflowSrc.includes('onPolicyRefresh={() => {'),
    'App.tsx must wire handleSaveBatchQueueToProfile and onPolicyRefresh into modals'
  );

  assert(
    fs.existsSync(path.join(rootDir, 'scripts', 'verify_ui_workflows.js')) &&
      pkgWorkflowJson.scripts &&
      pkgWorkflowJson.scripts['test:ui'] === 'node scripts/verify_ui_workflows.js',
    'scripts/verify_ui_workflows.js and package.json test:ui script must exist'
  );

  pass('Field-tech workflows (batch cancel, save-to-profile, Point & Print 0x0000011b fix/restore, progressive disclosure & UI test suite) verified');
}

// =========================================================================
// 29. Unified Active-Subnet Auto-Fill, Printer Filter/Priority & CI test:ui (v1.6.0)
// =========================================================================
{
  const subnetSrc = fs.readFileSync(path.join(rootDir, 'src', 'utils', 'networkSubnet.ts'), 'utf8');
  const printerSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'PrinterSharingModal.tsx'), 'utf8');
  const batchSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'BatchFieldSetupModal.tsx'), 'utf8');
  const clientSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ClientPanel.tsx'), 'utf8');
  const legacySrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LegacySharingPanel.tsx'), 'utf8');
  const diagSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'DiagnosticsModal.tsx'), 'utf8');
  const matrixSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'NetworkMatrixPanel.tsx'), 'utf8');
  const locEditSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LocationProfileEditView.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  const ciSrc = fs.readFileSync(path.join(rootDir, '.github', 'workflows', 'release.yml'), 'utf8');
  const buildBatSrc = fs.readFileSync(path.join(rootDir, 'build.bat'), 'utf8');

  assert(
    subnetSrc.includes('export function extractSubnetPrefix(') &&
      subnetSrc.includes('export function resolveSubnetDefaultHost(') &&
      subnetSrc.includes('export function formatSubnetExampleIp('),
    'src/utils/networkSubnet.ts must export shared subnet utilities'
  );

  assert(
    printerSrc.includes('<PeerDeviceFilterBar') &&
      printerSrc.includes('idPrefix="printer"') &&
      printerSrc.includes('PRINTER_PEER_SORT_ORDER') &&
      printerSrc.includes('id="printer-peer-list"'),
    'PrinterSharingModal.tsx must reuse PeerDeviceFilterBar with printer-first ordering'
  );

  const staleIpRe = /(?<!\d)192\.168\.0\.10(?!\d)/;
  for (const [label, src] of [
    ['ClientPanel.tsx', clientSrc],
    ['LegacySharingPanel.tsx', legacySrc],
    ['BatchFieldSetupModal.tsx', batchSrc],
    ['DiagnosticsModal.tsx', diagSrc],
    ['NetworkMatrixPanel.tsx', matrixSrc],
    ['LocationProfileEditView.tsx', locEditSrc],
    ['App.tsx', appSrc],
  ]) {
    assert(!staleIpRe.test(src), `${label} must not retain hardcoded 192.168.0.10 defaults or placeholders`);
  }

  assert(
    ciSrc.includes('npm run test:ui') && buildBatSrc.includes('call npm run test:ui'),
    'CI workflow and build.bat must execute npm run test:ui'
  );

  pass('Unified active-subnet auto-fill, printer-first filter bar & CI test:ui integration verified');
}

console.log('=======================================================');
console.log(`[SUCCESS] All ${checksPassed} standalone verification checks passed!`);
console.log('=======================================================');
