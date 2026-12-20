/**
 * Standalone UI workflow & regression checks for AhBi_Share_OneClick (no extra dependencies).
 * Verifies real regex logic, field-tech batch workflows, Point and Print RPC recovery,
 * progressive disclosure toggles, ClientPanel stale-state/filter guards, and Chromium 106 CSS safety.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
let passed = 0;

function runCheck(name, fn) {
  fn();
  passed += 1;
  console.log(`[PASS] ${passed}. ${name}`);
}

function readRel(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

function extractRegexLiteral(source, constName) {
  const startIdx = source.indexOf(`const ${constName} =`);
  assert(startIdx !== -1, `Could not find const ${constName}`);
  const afterEq = source.slice(startIdx + `const ${constName} =`.length);
  const match = afterEq.match(/^\s*\/([\s\S]+?)\/([gimsuy]*)\s*;/m);
  assert(match, `Could not parse regex literal for ${constName}`);
  return new RegExp(match[1], match[2]);
}

function collectSourceFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const fieldToolsSrc = readRel('src/services/fieldToolsBridge.ts');
const batchSrc = readRel('src/components/BatchFieldSetupModal.tsx');
const printerSrc = readRel('src/components/PrinterSharingModal.tsx');
const clientSrc = readRel('src/components/ClientPanel.tsx');
const quickBarSrc = readRel('src/components/FieldTechQuickBar.tsx');
const appSrc = readRel('src/App.tsx');

// 1. POINT_AND_PRINT_ERROR_RE positive & negative matching (parsed from real source)
runCheck('POINT_AND_PRINT_ERROR_RE accurately classifies Windows printer RPC errors', () => {
  const re = extractRegexLiteral(fieldToolsSrc, 'POINT_AND_PRINT_ERROR_RE');
  const positives = [
    'Operation failed with error 0x0000011b',
    'Connect to printer failed: 0x00000709',
    '0x11b RPC privacy mismatch',
    '0x709 default printer error',
    '0000011b',
    '00000709',
    'Set RpcAuthnLevelPrivacyEnabled to 0',
    'RpcUseNamedPipeProtocol is blocked',
    'Point and Print Restrictions policy rejected driver',
    'Point & Print driver installation blocked',
    'Windows 프린터 RPC 연결 실패',
    'RPC server unavailable (error 1722)',
    'Invalid printer name (1801)',
  ];
  for (const sample of positives) {
    assert.strictEqual(re.test(sample), true, `Expected positive match for: ${sample}`);
  }

  const negatives = [
    'Access is denied (error 5)',
    'Network path was not found (53)',
    'Share name already exists',
    'Invalid drive letter Z:',
    'Port 445 closed on 192.168.0.10',
    'Spooler started successfully',
  ];
  for (const sample of negatives) {
    assert.strictEqual(re.test(sample), false, `Expected negative match for: ${sample}`);
  }

  assert(
    fieldToolsSrc.includes('export function isPointAndPrintRpcError(') &&
      fieldToolsSrc.includes('export async function applyPointAndPrintRpcFix(') &&
      fieldToolsSrc.includes("mode === 'compat' ? 'rpc_printer_compat' : 'rpc_printer_default'"),
    'fieldToolsBridge.ts must reuse rpc_printer_compat and rpc_printer_default patch modes'
  );
});

// 2. BatchFieldSetupModal cancel, save-to-profile, progressive disclosure & inline 0x11b recovery
runCheck('BatchFieldSetupModal exposes cancel, save-to-profile, progressive disclosure, and inline RPC fix', () => {
  assert(
    batchSrc.includes("status: 'pending' | 'running' | 'success' | 'error' | 'cancelled'"),
    'BatchStepResult status must include cancelled'
  );
  assert(
    batchSrc.includes('id="btn-batch-cancel"') &&
      batchSrc.includes('cancelRequestedRef') &&
      batchSrc.includes('handleRequestCancelBatch'),
    'BatchFieldSetupModal must expose cancel button and clean cancellation guard'
  );
  assert(
    batchSrc.includes('export interface BatchSaveProfilePayload') &&
      batchSrc.includes('id="btn-batch-save-profile"') &&
      batchSrc.includes('id="batch-save-profile-panel"') &&
      batchSrc.includes('id="btn-batch-confirm-save-profile"') &&
      batchSrc.includes('onSaveQueueToProfile'),
    'BatchFieldSetupModal must support saving the current queue to a .location.json profile'
  );
  assert(
    batchSrc.includes('id="btn-batch-toggle-probe"') &&
      batchSrc.includes('id="btn-batch-toggle-printers"'),
    'BatchFieldSetupModal must keep secondary probe and printer queue behind progressive disclosure toggles'
  );
  assert(
    batchSrc.includes('isPointAndPrintRpcError(row.detail)') &&
      batchSrc.includes('id={`btn-batch-rpc-fix-${row.id}`}') &&
      batchSrc.includes("applyPointAndPrintRpcFix('compat')"),
    'BatchFieldSetupModal must show inline Point and Print fix action on failed RPC printer rows'
  );
  assert(
    batchSrc.includes("cancelled") && batchSrc.includes('bg-amber-400'),
    'BatchFieldSetupModal timeline must render distinct styling for cancelled items'
  );
});

// 3. PrinterSharingModal Point and Print 0x0000011b fix/restore, busy lock, auto-expand, subnet auto-fill & progressive disclosure
runCheck('PrinterSharingModal supports Point and Print fix/restore, subnet auto-fill, busy lock, and progressive disclosure', () => {
  assert(
    printerSrc.includes('id="btn-toggle-printer-manual-unc"') &&
      printerSrc.includes('id="printer-manual-unc-panel"'),
    'PrinterSharingModal must collapse manual UNC input behind progressive disclosure'
  );
  assert(
    printerSrc.includes('id="btn-toggle-printer-rpc-fix"') &&
      printerSrc.includes('id="printer-rpc-fix-panel"') &&
      printerSrc.includes('id="btn-apply-point-and-print-fix"') &&
      printerSrc.includes('id="btn-restore-point-and-print-default"'),
    'PrinterSharingModal must provide collapsible Point and Print fix and default restore actions'
  );
  assert(
    printerSrc.includes('isPointAndPrintRpcError(errText)') &&
      printerSrc.includes('isPointAndPrintRpcError(res.error || res.message)'),
    'PrinterSharingModal must auto-expand RPC recovery panel when scan or connect errors match Point and Print'
  );
  assert(
    printerSrc.includes('rpcFixBusy') && printerSrc.includes('isModalBusy'),
    'PrinterSharingModal must lock modal close/Escape while applying or restoring RPC policy'
  );
  assert(
    printerSrc.includes('subnetPrefix?: string;') &&
      printerSrc.includes('export { extractSubnetPrefix, isIpv4OnSubnet };') &&
      printerSrc.includes('export function resolvePrinterDefaultHost(') &&
      printerSrc.includes('<PeerDeviceFilterBar') &&
      printerSrc.includes('idPrefix="printer"') &&
      printerSrc.includes('PRINTER_PEER_SORT_ORDER') &&
      printerSrc.includes('id="printer-peer-list"') &&
      appSrc.includes('subnetPrefix={'),
    'PrinterSharingModal must resolve remote host defaults to the active PC subnet and mount PeerDeviceFilterBar with printer-first sorting'
  );
});

// 4. App.tsx wiring for batch profile saving & RPC policy refresh
runCheck('App.tsx wires handleSaveBatchQueueToProfile and onPolicyRefresh callbacks', () => {
  assert(
    appSrc.includes('BatchSaveProfilePayload') &&
      appSrc.includes('const handleSaveBatchQueueToProfile = useCallback(') &&
      appSrc.includes('snapshot.clientTargets = clientTargets;') &&
      appSrc.includes('onSaveQueueToProfile={handleSaveBatchQueueToProfile}'),
    'App.tsx must wire handleSaveBatchQueueToProfile into BatchFieldSetupModal and populate snapshot.clientTargets'
  );
  const policyRefreshMatches = appSrc.match(/onPolicyRefresh=\{\(\) => \{/g) || [];
  assert(
    policyRefreshMatches.length >= 2,
    'App.tsx must pass onPolicyRefresh to both PrinterSharingModal and BatchFieldSetupModal'
  );
});

// 5. ClientPanel & LegacySharingPanel PC/NAS/Printer/Other filter & stale-state reset
runCheck('ClientPanel and LegacySharingPanel apply synced PC, NAS, Printer, and Other filters accurately', () => {
  const peerFilterUtilSrc = readRel('src/utils/peerDeviceFilter.ts');
  const peerFilterBarSrc = readRel('src/components/PeerDeviceFilterBar.tsx');
  const legacySrc = readRel('src/components/LegacySharingPanel.tsx');

  assert(
    clientSrc.includes('const hostChanged = cleanHost.toLowerCase() !== previousHostNorm;') &&
      clientSrc.includes('setAutoSwitchedTo(null);') &&
      clientSrc.includes('setAutoSwitchedFrom(null);') &&
      clientSrc.includes('setIsolatedCodeNotice(null);'),
    'ClientPanel must clear autoSwitchedTo, autoSwitchedFrom, and isolatedCodeNotice when target host changes'
  );

  const pcRe = extractRegexLiteral(peerFilterUtilSrc, 'PC_DEVICE_NAME_RE');
  const printerRe = extractRegexLiteral(peerFilterUtilSrc, 'PRINTER_DEVICE_NAME_RE');
  const nasRe = extractRegexLiteral(peerFilterUtilSrc, 'NAS_DEVICE_NAME_RE');
  const otherRe = extractRegexLiteral(peerFilterUtilSrc, 'OTHER_APPLIANCE_NAME_RE');

  const classify = (name) => {
    if (printerRe.test(name)) return 'printer';
    if (nasRe.test(name) && !pcRe.test(name)) return 'nas';
    if (otherRe.test(name) && !pcRe.test(name)) return 'other';
    if (pcRe.test(name)) return 'pc';
    return 'unknown';
  };

  for (const pcName of ['HP-PROBOOK', 'ASUS-PC', 'GalaxyBook-Pro', 'DESKTOP-ABC123', 'OFFICE-LAPTOP-01']) {
    assert.strictEqual(classify(pcName), 'pc', `Expected PC classification for: ${pcName}`);
  }

  for (const nasName of ['Synology-DS920', 'QNAP-TS-464', 'TrueNAS-Main', 'WDMyCloud-Home', 'Office-NAS']) {
    assert.strictEqual(classify(nasName), 'nas', `Expected NAS classification for: ${nasName}`);
  }

  for (const printerName of ['NPI1234AB', 'HP-M404', 'Epson-L3250', 'Canon-MF654', 'Brother-HL-L2375']) {
    assert.strictEqual(classify(printerName), 'printer', `Expected printer classification for: ${printerName}`);
  }

  for (const otherName of ['ipTIME-A8004', 'TP-Link-Archer', 'CCTV-NVR-01']) {
    assert.strictEqual(classify(otherName), 'other', `Expected other appliance classification for: ${otherName}`);
  }

  assert(
    peerFilterBarSrc.includes('id={`peer-filter-${idPrefix}-all`}') &&
      peerFilterBarSrc.includes('id={`peer-filter-${idPrefix}-pc`}') &&
      peerFilterBarSrc.includes('id={`peer-filter-${idPrefix}-nas`}') &&
      peerFilterBarSrc.includes('id={`peer-filter-${idPrefix}-printer`}') &&
      peerFilterBarSrc.includes('id={`peer-filter-${idPrefix}-other`}'),
    'PeerDeviceFilterBar must expose All, PC, NAS, Printer, and Other toggle buttons'
  );

  assert(
    clientSrc.includes('<PeerDeviceFilterBar') &&
      clientSrc.includes('idPrefix="client"') &&
      clientSrc.includes('PEER_FILTER_SYNC_EVENT') &&
      legacySrc.includes('<PeerDeviceFilterBar') &&
      legacySrc.includes('idPrefix="legacy"') &&
      legacySrc.includes('PEER_FILTER_SYNC_EVENT'),
    'Both ClientPanel and LegacySharingPanel must mount PeerDeviceFilterBar with cross-panel sync'
  );
});

// 6. FieldTechQuickBar role-scoped controls
runCheck('FieldTechQuickBar exposes role-scoped printer label and optional batch setup trigger', () => {
  assert(
    quickBarSrc.includes("printerMode?: 'share' | 'connect' | 'both'") &&
      quickBarSrc.includes("printerMode === 'share'") &&
      quickBarSrc.includes("printerMode === 'connect'") &&
      quickBarSrc.includes('{onOpenBatchSetup && ('),
    'FieldTechQuickBar must render role-scoped printer labels and conditionally render Batch Connect'
  );
  assert(
    quickBarSrc.includes('id="btn-quick-start-wizard"') &&
      quickBarSrc.includes('id="btn-open-batch-setup"') &&
      quickBarSrc.includes('id="btn-open-printer-sharing"') &&
      quickBarSrc.includes('id="btn-open-site-report"') &&
      quickBarSrc.includes('id="btn-open-health-check"'),
    'FieldTechQuickBar must expose all core field-technician quick-action IDs'
  );
});

// 7. Chromium 106 CSS compatibility guard (no oklch, color-mix, or @starting-style)
runCheck('Source files stay free of Chromium 106+ incompatible CSS syntax', () => {
  const files = [
    ...collectSourceFiles(path.join(rootDir, 'src'), ['.css', '.ts', '.tsx']),
    path.join(rootDir, 'index.html'),
  ];
  const forbidden = /\b(?:oklch|color-mix)\(|@starting-style/;
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(rootDir, filePath);
    assert(
      !forbidden.test(content),
      `Forbidden Chromium 106-incompatible CSS syntax found in ${rel}`
    );
  }
});

// 8. Unified active-subnet auto-fill across panels/modals + CI & build.bat test:ui wiring
runCheck('Unified active-subnet auto-fill helpers, zero stale 192.168.0.10 UI defaults, and CI test:ui wiring', () => {
  const subnetSrc = readRel('src/utils/networkSubnet.ts');
  const batchSrcFull = readRel('src/components/BatchFieldSetupModal.tsx');
  const diagSrc = readRel('src/components/DiagnosticsModal.tsx');
  const matrixSrc = readRel('src/components/NetworkMatrixPanel.tsx');
  const locEditSrc = readRel('src/components/LocationProfileEditView.tsx');
  const legacySrcFull = readRel('src/components/LegacySharingPanel.tsx');
  const ciSrc = readRel('.github/workflows/release.yml');
  const buildBatSrc = readRel('build.bat');

  const fullRe = extractRegexLiteral(subnetSrc, 'IPV4_FULL_RE');
  const prefixRe = extractRegexLiteral(subnetSrc, 'IPV4_PREFIX_RE');
  const trailingDotRe = extractRegexLiteral(subnetSrc, 'IPV4_TRAILING_DOT_RE');

  assert.strictEqual(fullRe.test('192.168.219.100'), true);
  assert.strictEqual(fullRe.test('192.168.219.'), false);
  assert.strictEqual(prefixRe.exec('10.20.30.45')[1], '10.20.30');
  assert.strictEqual(prefixRe.exec('192.168.219')[1], '192.168.219');
  assert.strictEqual(trailingDotRe.test('192.168.219.'), true);
  assert.strictEqual(trailingDotRe.test('192.168.219.10'), false);

  assert(
    subnetSrc.includes('export function extractSubnetPrefix(') &&
      subnetSrc.includes('export function isIpv4OnSubnet(') &&
      subnetSrc.includes('export function isIncompleteIpv4Prefix(') &&
      subnetSrc.includes('export function formatSubnetExampleIp(') &&
      subnetSrc.includes('export function resolveSubnetDefaultHost('),
    'src/utils/networkSubnet.ts must export all shared subnet helpers'
  );

  const staleIpRe = /(?<!\d)192\.168\.0\.10(?!\d)/;
  for (const [label, src] of [
    ['ClientPanel.tsx', clientSrc],
    ['LegacySharingPanel.tsx', legacySrcFull],
    ['BatchFieldSetupModal.tsx', batchSrcFull],
    ['DiagnosticsModal.tsx', diagSrc],
    ['NetworkMatrixPanel.tsx', matrixSrc],
    ['LocationProfileEditView.tsx', locEditSrc],
    ['App.tsx', appSrc],
  ]) {
    assert(
      !staleIpRe.test(src),
      `${label} must not retain hardcoded 192.168.0.10 defaults or placeholders`
    );
  }

  assert(
    batchSrcFull.includes('subnetPrefix?: string;') &&
      batchSrcFull.includes('isIncompleteIpv4Prefix(') &&
      diagSrc.includes('subnetPrefix?: string;') &&
      clientSrc.includes('subnetPrefix?: string;') &&
      clientSrc.includes('userEditedTargetRef') &&
      legacySrcFull.includes('legacyTargetEditedRef'),
    'Panels and modals must accept subnetPrefix and guard trailing-dot prefixes and manual edits'
  );

  assert(
    ciSrc.includes('npm run test:ui') && buildBatSrc.includes('call npm run test:ui'),
    'Both .github/workflows/release.yml and build.bat must execute npm run test:ui'
  );
});

// 9. Printer port classification (USB/LPT vs WSD vs TCP/IP vs Virtual/Remote) & protected manual share override
runCheck('PrinterSharingModal classifies USB/LPT, WSD, TCP/IP, and virtual ports with protected manual share', () => {
  const portSrc = readRel('src/utils/printerPortClassifier.ts');

  const localRe = extractRegexLiteral(portSrc, 'PRINTER_PORT_LOCAL_RE');
  const wsdRe = extractRegexLiteral(portSrc, 'PRINTER_PORT_WSD_RE');
  const tcpipRe = extractRegexLiteral(portSrc, 'PRINTER_PORT_TCPIP_RE');
  const virtualPortRe = extractRegexLiteral(portSrc, 'PRINTER_PORT_VIRTUAL_RE');
  const virtualNameRe = extractRegexLiteral(portSrc, 'PRINTER_VIRTUAL_NAME_RE');

  const classify = (name, port, driver = '', isNet = false) => {
    if (isNet || name.startsWith('\\\\') || port.startsWith('\\\\')) return 'connection';
    if (port && localRe.test(port)) return 'local';
    if ((port && virtualPortRe.test(port)) || virtualNameRe.test(name) || virtualNameRe.test(driver)) return 'virtual';
    if (port && wsdRe.test(port)) return 'wsd';
    if (port && tcpipRe.test(port)) return 'tcpip';
    return 'other';
  };

  assert.strictEqual(classify('HP LaserJet', 'USB001'), 'local');
  assert.strictEqual(classify('Old DotMatrix', 'LPT1:'), 'local');
  assert.strictEqual(classify('Canon DOT4', 'DOT4_001'), 'local');
  assert.strictEqual(classify('Canon MF654', 'WSD-a4f19c20-8e3b-4c11-9d2a-112233445566'), 'wsd');
  assert.strictEqual(classify('Brother HL', 'IP_192.168.219.170'), 'tcpip');
  assert.strictEqual(classify('HP OfficeJet', '192.168.0.50_1'), 'tcpip');
  assert.strictEqual(classify('Epson L3250', 'TCPIP_10.0.0.20'), 'tcpip');
  assert.strictEqual(classify('IPP Printer', 'ipp://192.168.0.80/ipp/print'), 'tcpip');
  assert.strictEqual(classify('Microsoft Print to PDF', 'PORTPROMPT:'), 'virtual');
  assert.strictEqual(classify('Fax', 'SHRFAX:'), 'virtual');
  assert.strictEqual(classify('Microsoft XPS Document Writer', 'XPSPort:'), 'virtual');
  assert.strictEqual(classify('\\\\OFFICE-PC\\HP_M404', 'USB001', '', true), 'connection');

  assert(
    printerSrc.includes('classifyPrinterPort(') &&
      printerSrc.includes('id="share-local-printers-section"') &&
      printerSrc.includes('id="btn-toggle-share-network-printers"') &&
      printerSrc.includes('id="share-network-printers-panel"') &&
      printerSrc.includes('id="btn-toggle-share-virtual-printers"') &&
      printerSrc.includes('id="share-virtual-printers-panel"') &&
      printerSrc.includes('btn-unlock-network-printer-') &&
      printerSrc.includes('data-printer-port-category={info.category}'),
    'PrinterSharingModal must group local, WSD/IP direct network, and virtual/remote printers with protected manual share unlock'
  );
});

console.log('=======================================================');
console.log(`[SUCCESS] All ${passed} UI workflow checks passed!`);
console.log('=======================================================');
