import React, { useState, useEffect, useCallback, useRef, useMemo, Suspense } from 'react';
import { Server, Laptop, Sun, Moon, ShieldAlert, Usb, AlertTriangle, Clock, RotateCcw, X, Zap, RefreshCw, FolderOpen, Archive } from 'lucide-react';
import {
  RoleMode,
  AppSection,
  AuthMode,
  HostConfig,
  ActiveShare,
  DiscoveredPeer,
  ClientTargetConfig,
  MountedDrive,
  PipelineStep,
  LocalNetworkInfo,
  DiagnosticCheck,
  PortableHostShareEntry,
  PortableStorageStatus,
  OsNetworkPolicyStatus,
  HostPolicySnapshot,
  PendingHostPolicyTask,
  PolicyApplyResult,
  AutoAlignBatchResult,
  PolicyPatchMode,
  LegacyRollbackSnapshot,
  LegacyScriptBundle,
  LegacyTargetOs,
  LocationClientTargetEntry,
  LocationProfileFile,
  LocationProfileSummary,
  LocationBatchApplyResult,
  LocationPreflightReport,
  SmartAuthDetectionResult,
  TroubleshootTicket,
  TroubleshootWizardStep,
  TroubleshootStepResolvedSource,
  AppLogStatusInfo,
  BackupStoreStatus,
  CreateBackupResult,
  RestoreBackupResult,
  NetworkChangeEvent,
  OfflineDriveRecoveryPlan,
  SharedPrinterInfo,
  HealthCheckActionKey,
} from '@/types/share';
import { isElectronRuntime, shareBridge, sortPortableEntriesForClient } from '@/services/shareBridge';
import { APP_VERSION } from '@/version';
import { generateSecureSharePassword, isValidIpv4Address } from '@/utils/connectionCode';
import { extractSubnetPrefix, resolveSubnetDefaultHost } from '@/utils/networkSubnet';
import {
  evaluateRebootJudgment,
  formatEraShortLabel,
  formatSnapshotTimestamp,
  getPolicyPatchLabel,
} from '@/services/networkEvolution';
import {
  evaluateTroubleshootTicketsForPc,
  reclassifyTroubleshootTicketOnRetryFailure,
  recomputeTroubleshootTicketStatus,
} from '@/services/troubleshootPlaybook';
import { evaluateSiteHealth } from '@/services/healthCheckMonitor';
import { listLocalPrinters, setNetworkProfile } from '@/services/fieldToolsBridge';
import { TopBar } from '@/components/TopBar';
import { HostPanel } from '@/components/HostPanel';
import { ClientPanel } from '@/components/ClientPanel';
import { LocationProfileBar } from '@/components/LocationProfileBar';
import { TroubleshootHandoffBanner } from '@/components/TroubleshootHandoffBanner';
import { FieldTechQuickBar } from '@/components/FieldTechQuickBar';
import { WorkProgressModal, ProgressJobState } from './components/WorkProgressModal';
import type { LicenseModalTab } from '@/components/LicenseNoticesModal';
import type { SuggestedPingTarget } from './components/DiagnosticsModal';
import type { BatchFieldPreset, BatchSaveProfilePayload } from '@/components/BatchFieldSetupModal';
import { useI18n } from '@/i18n/I18nContext';

const RollbackPanel = React.lazy(() => import('@/components/RollbackPanel').then((m) => ({ default: m.RollbackPanel })));
const NetworkMatrixPanel = React.lazy(() => import('@/components/NetworkMatrixPanel').then((m) => ({ default: m.NetworkMatrixPanel })));
const LegacySharingPanel = React.lazy(() => import('@/components/LegacySharingPanel').then((m) => ({ default: m.LegacySharingPanel })));
const LocationManagerModal = React.lazy(() => import('@/components/LocationManagerModal').then((m) => ({ default: m.LocationManagerModal })));
const LocationPreflightModal = React.lazy(() => import('@/components/LocationPreflightModal').then((m) => ({ default: m.LocationPreflightModal })));
const TroubleshootWizardModal = React.lazy(() => import('@/components/TroubleshootWizardModal').then((m) => ({ default: m.TroubleshootWizardModal })));
const BackupRestoreModal = React.lazy(() => import('@/components/BackupRestoreModal').then((m) => ({ default: m.BackupRestoreModal })));
const LicenseNoticesModal = React.lazy(() => import('@/components/LicenseNoticesModal').then((m) => ({ default: m.LicenseNoticesModal })));
const DiagnosticsModal = React.lazy(() => import('./components/DiagnosticsModal').then((m) => ({ default: m.DiagnosticsModal })));
const UpdateModal = React.lazy(() => import('./components/UpdateModal').then((m) => ({ default: m.UpdateModal })));
const QuickStartFieldWizard = React.lazy(() => import('@/components/QuickStartFieldWizard').then((m) => ({ default: m.QuickStartFieldWizard })));
const PrinterSharingModal = React.lazy(() => import('@/components/PrinterSharingModal').then((m) => ({ default: m.PrinterSharingModal })));
const HealthCheckModal = React.lazy(() => import('@/components/HealthCheckModal').then((m) => ({ default: m.HealthCheckModal })));
const SiteReportModal = React.lazy(() => import('@/components/SiteReportModal').then((m) => ({ default: m.SiteReportModal })));
const NetworkProfileSelectModal = React.lazy(() => import('@/components/NetworkProfileSelectModal').then((m) => ({ default: m.NetworkProfileSelectModal })));
const BatchFieldSetupModal = React.lazy(() => import('@/components/BatchFieldSetupModal').then((m) => ({ default: m.BatchFieldSetupModal })));
import {
  checkForUpdates,
  clearSkippedUpdateTag,
  openExternalReleaseUrl,
  ReleaseInfo,
  shouldAutoPromptUpdate,
  skipUpdateTag,
} from './services/updateChecker';

interface ActivityEntry {
  id: string;
  time: string;
  role: string;
  summary: string;
  status: 'success' | 'error';
}

const NETWORK_WATCH_STORAGE_KEY = 'ahbishare_network_watch_enabled';
const NETWORK_PROFILE_PROMPT_DISMISSED_KEY = 'ahbishare_net_profile_prompt_dismissed_v1';

const INITIAL_PROGRESS_JOB: ProgressJobState = {
  isOpen: false,
  jobKey: '',
  title: '',
  subtitle: '',
  status: 'running',
  steps: [],
  startedAtMs: 0,
  finishedAtMs: null,
};

export const App: React.FC = () => {
  const { locale, tx } = useI18n();
  const initialQuery = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialThemeParam = initialQuery?.get('theme');
  const initialRoleParam = initialQuery?.get('role');
  const isEmbedded = initialQuery?.get('embedded') === '1';

  const [isDark, setIsDark] = useState(initialThemeParam !== 'light');
  const [roleMode, setRoleMode] = useState<RoleMode>(initialRoleParam === 'client' ? 'client' : 'host');
  const [activeSection, setActiveSection] = useState<AppSection>('workspace');

  const [netInfo, setNetInfo] = useState<LocalNetworkInfo>({
    hostname: 'MAIN-HOST-PC',
    primaryIp: '192.168.0.105',
    adapterName: 'Ethernet',
    subnetPrefix: '192.168.0',
    isElectron: false,
    isAdmin: true,
  });

  const [shares, setShares] = useState<ActiveShare[]>([]);
  const [hostSteps, setHostSteps] = useState<PipelineStep[]>([]);
  const [isHostExecuting, setIsHostExecuting] = useState(false);

  const [peers, setPeers] = useState<DiscoveredPeer[]>([]);
  const [mounts, setMounts] = useState<MountedDrive[]>([]);
  const [clientSteps, setClientSteps] = useState<PipelineStep[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [isClientConnecting, setIsClientConnecting] = useState(false);

  const [activityLog, setActivityLog] = useState<ActivityEntry[]>([]);
  const [appLogInfo, setAppLogInfo] = useState<AppLogStatusInfo | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStoreStatus | null>(null);
  const [backupLoading, setBackupLoading] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [licenseModalOpen, setLicenseModalOpen] = useState(false);
  const [licenseModalTab, setLicenseModalTab] = useState<LicenseModalTab>('mit');
  const [quickStartOpen, setQuickStartOpen] = useState(false);
  const [printerModalOpen, setPrinterModalOpen] = useState(false);
  const [healthModalOpen, setHealthModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [batchSetupOpen, setBatchSetupOpen] = useState(false);
  const [batchPreset, setBatchPreset] = useState<BatchFieldPreset | null>(null);
  const [localPrinters, setLocalPrinters] = useState<SharedPrinterInfo[]>([]);
  const [spoolerRunning, setSpoolerRunning] = useState<boolean | null>(null);
  const [healthAutoIntervalSec, setHealthAutoIntervalSec] = useState<number>(60);
  const [healthCheckTick, setHealthCheckTick] = useState<number>(0);
  const [isHealthChecking, setIsHealthChecking] = useState(false);
  const [networkProfilePromptOpen, setNetworkProfilePromptOpen] = useState(false);
  const [isApplyingNetworkProfile, setIsApplyingNetworkProfile] = useState(false);
  const profilePromptEvaluatedRef = useRef(false);
  const netInfoRef = useRef(netInfo);
  netInfoRef.current = netInfo;
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [diagOpen, setDiagOpen] = useState(false);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagChecks, setDiagChecks] = useState<DiagnosticCheck[]>([]);
  const [diagErrorText, setDiagErrorText] = useState<string | null>(null);
  const [activeTargetHost, setActiveTargetHost] = useState('');

  const [portableShares, setPortableShares] = useState<PortableHostShareEntry[]>([]);
  const [portableStatus, setPortableStatus] = useState<PortableStorageStatus>(() => shareBridge.getPortableSnapshot().status);
  const [hostPolicySnapshots, setHostPolicySnapshots] = useState<Record<string, HostPolicySnapshot>>({});
  const [pendingHostActions, setPendingHostActions] = useState<Record<string, PendingHostPolicyTask>>({});
  const [isApplyingPendingHostTask, setIsApplyingPendingHostTask] = useState(false);
  const [confirmingDismissPendingTask, setConfirmingDismissPendingTask] = useState(false);
  const [pendingAutoFillEntry, setPendingAutoFillEntry] = useState<PortableHostShareEntry | null>(null);
  const [troubleshootTickets, setTroubleshootTickets] = useState<TroubleshootTicket[]>([]);
  const [troubleshootWizardOpen, setTroubleshootWizardOpen] = useState(false);
  const [selectedTroubleshootTicketId, setSelectedTroubleshootTicketId] = useState<string | null>(null);
  const autoOpenedTroubleshootKeysRef = useRef<Set<string>>(new Set());
  const createdInSessionTicketIdsRef = useRef<Set<string>>(new Set());

  const [nowMs, setNowMs] = useState(() => Date.now());
  const warned5MinRef = useRef<Set<string>>(new Set());
  const expiredHandledRef = useRef<Set<string>>(new Set());
  const [expiryAlerts, setExpiryAlerts] = useState<
    Array<{ shareName: string; uncPath: string; autoRevoked: boolean; expiredAt: string }>
  >([]);

  const [policyStatus, setPolicyStatus] = useState<OsNetworkPolicyStatus | null>(null);
  const [lastPatchResult, setLastPatchResult] = useState<PolicyApplyResult | null>(null);
  const [lastAutoAlignResult, setLastAutoAlignResult] = useState<AutoAlignBatchResult | null>(null);
  const [legacyRollbackSnapshot, setLegacyRollbackSnapshot] = useState<LegacyRollbackSnapshot | null>(() =>
    shareBridge.getLegacyRollbackSnapshot()
  );
  const [isPolicyInspecting, setIsPolicyInspecting] = useState(false);
  const [isRefreshingTab, setIsRefreshingTab] = useState(false);
  const refreshTabInFlightRef = useRef(false);
  const [isAutoAligning, setIsAutoAligning] = useState(false);
  const [isTogglingEmptyPasswordPolicy, setIsTogglingEmptyPasswordPolicy] = useState(false);
  const [applyingPatchMode, setApplyingPatchMode] = useState<PolicyPatchMode | null>(null);
  const [legacyHostSteps, setLegacyHostSteps] = useState<PipelineStep[]>([]);
  const [legacyClientSteps, setLegacyClientSteps] = useState<PipelineStep[]>([]);

  const [locationProfiles, setLocationProfiles] = useState<LocationProfileSummary[]>([]);
  const [locationStorageDir, setLocationStorageDir] = useState<string>('locations');
  const [activeLocationProfile, setActiveLocationProfile] = useState<LocationProfileFile | null>(null);
  const activeLocationProfileRef = useRef<LocationProfileFile | null>(null);
  activeLocationProfileRef.current = activeLocationProfile;
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [locationModalTab, setLocationModalTab] = useState<'save' | 'manage'>('manage');
  const [locationModalEditProfileId, setLocationModalEditProfileId] = useState<string | null>(null);
  const [isLocationBatchApplying, setIsLocationBatchApplying] = useState(false);
  const [locationBatchProgress, setLocationBatchProgress] = useState<string | null>(null);
  const [lastLocationBatchResult, setLastLocationBatchResult] = useState<LocationBatchApplyResult | null>(null);
  const [preflightModalOpen, setPreflightModalOpen] = useState(false);
  const [preflightChecking, setPreflightChecking] = useState(false);
  const [preflightTargetProfile, setPreflightTargetProfile] = useState<LocationProfileFile | null>(null);
  const [preflightReport, setPreflightReport] = useState<LocationPreflightReport | null>(null);
  const preflightSeqRef = useRef(0);
  const locationFileInputRef = useRef<HTMLInputElement | null>(null);

  const [networkWatchEnabled, setNetworkWatchEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(NETWORK_WATCH_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [detectedNetworkChange, setDetectedNetworkChange] = useState<NetworkChangeEvent | null>(null);
  const [isRecoveringDrives, setIsRecoveringDrives] = useState(false);
  const [recoveringDriveLetter, setRecoveringDriveLetter] = useState<string | null>(null);
  const lastObservedSubnetRef = useRef('');
  const lastObservedIpRef = useRef('');
  const lastPolledRawSubnetRef = useRef('');
  const lastPolledRawIpRef = useRef('');
  const hasMountedNetworkWatchRef = useRef(false);
  const dismissedSubnetPromptRef = useRef('');
  const networkWatchPollInFlightRef = useRef(false);
  const lastWatchEventMsRef = useRef(0);
  const busyOpsRef = useRef(false);

  const [hostDraft, setHostDraft] = useState<HostConfig>(() => ({
    folderPath: 'C:\\AhBiShared',
    shareName: 'AhBiShared',
    authMode: 'guest',
    permission: 'full',
    username: 'AhBiShare',
    password: generateSecureSharePassword(10),
    ttlMinutes: 0,
    autoRevokeOnExpiry: true,
  }));
  const [pendingHostPreset, setPendingHostPreset] = useState<{ key: string; config: Partial<HostConfig> } | null>(null);

  const [clientDraft, setClientDraft] = useState<ClientTargetConfig>({
    targetHost: '',
    shareName: 'WorkDocs',
    driveLetter: 'Z:',
    authMode: 'guest',
    username: '',
    password: '',
    persistent: true,
  });
  const [pendingClientAuthMode, setPendingClientAuthMode] = useState<{
    key: string;
    authMode: 'guest' | 'account';
    switchedFrom?: 'guest' | 'account';
    targetHost?: string;
    shareName?: string;
    smartResult?: SmartAuthDetectionResult;
  } | null>(null);
  const [pendingLocationTarget, setPendingLocationTarget] = useState<{
    key: string;
    target: LocationClientTargetEntry;
  } | null>(null);
  const clientDraftRef = useRef(clientDraft);
  clientDraftRef.current = clientDraft;
  const peersRef = useRef(peers);
  peersRef.current = peers;
  const sharesRef = useRef(shares);
  sharesRef.current = shares;
  const portableSharesRef = useRef(portableShares);
  portableSharesRef.current = portableShares;
  const initialClientHostRef = useRef(clientDraft.targetHost);
  const hasUserEditedClientHostRef = useRef(false);
  const hasValidAbshareTokenRef = useRef(false);
  const skipNextIpProbeHostRef = useRef<string | null>(null);
  const smbProbeSeqRef = useRef(0);
  const lastNotifiedSmbSwitchRef = useRef('');

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [latestRelease, setLatestRelease] = useState<ReleaseInfo | null>(null);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const autoPromptedTagRef = useRef<string | null>(null);
  const updateCheckInFlightRef = useRef(false);

  const [progressJob, setProgressJob] = useState<ProgressJobState>(INITIAL_PROGRESS_JOB);
  const progressLockRef = useRef(false);
  const activeJobKeyRef = useRef('');

  busyOpsRef.current =
    isHostExecuting ||
    isClientConnecting ||
    isLocationBatchApplying ||
    isRecoveringDrives ||
    isAutoAligning ||
    Boolean(applyingPatchMode) ||
    isScanning ||
    refreshTabInFlightRef.current;

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin && event.origin !== window.location.origin && event.origin !== 'null') return;
      const payload = event.data;
      if (payload && payload.type === 'AHBI_THEME_SYNC' && (payload.theme === 'light' || payload.theme === 'dark')) {
        setIsDark(payload.theme === 'dark');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const probeSmbTarget = useCallback(
    async (targetIp: string) => {
      const cleanIp = String(targetIp || '').trim();
      if (!isValidIpv4Address(cleanIp)) return;

      const seq = (smbProbeSeqRef.current += 1);
      const latestDraft = clientDraftRef.current;
      const targetShare = latestDraft.shareName.trim();
      if (!targetShare) return;
      const activeLoc = activeLocationProfileRef.current;
      let autoSwitchPref = true;
      try {
        autoSwitchPref = window.localStorage.getItem('ahbishare_auto_probe_switch') !== 'false';
      } catch {}

      try {
        const detection = await shareBridge.probeSmbTarget(
          cleanIp,
          targetShare,
          {
            currentAuthMode: latestDraft.authMode,
            hasTypedPassword: Boolean(latestDraft.password),
            autoSwitchEnabled: autoSwitchPref,
            suppressed: shareBridge.isSmartAuthSuppressed(cleanIp, targetShare),
            hasValidAbshareToken: hasValidAbshareTokenRef.current,
            peers: peersRef.current,
            savedLocationTargets: activeLoc?.clientTargets || [],
            locationSavedShares: activeLoc?.savedShares || [],
            locationHostPreset: activeLoc?.hostPreset || null,
            portableShares: portableSharesRef.current,
            activeShares: sharesRef.current,
          }
        );
        if (seq !== smbProbeSeqRef.current) return;

        const currentAfterProbe = clientDraftRef.current;
        const currentShareAfterProbe = currentAfterProbe.shareName.trim();
        if (currentAfterProbe.targetHost.trim() !== cleanIp || !currentShareAfterProbe) return;

        const finalDecision = shareBridge.evaluateSmartAuthDecision(
          detection.probe,
          {
            currentAuthMode: currentAfterProbe.authMode,
            hasTypedPassword: Boolean(currentAfterProbe.password),
            autoSwitchEnabled: autoSwitchPref,
            suppressed: shareBridge.isSmartAuthSuppressed(cleanIp, currentShareAfterProbe),
            hasValidAbshareToken: hasValidAbshareTokenRef.current,
            peers: peersRef.current,
            savedLocationTargets: activeLoc?.clientTargets || [],
            locationSavedShares: activeLoc?.savedShares || [],
            locationHostPreset: activeLoc?.hostPreset || null,
            portableShares: portableSharesRef.current,
            activeShares: sharesRef.current,
          },
          detection.fromCache
        );

        if (finalDecision.action !== 'auto_switch' || !finalDecision.switchToMode) return;
        const detectedMode = finalDecision.switchToMode;
        if (detectedMode === currentAfterProbe.authMode) return;
        const previousMode = currentAfterProbe.authMode;

        setClientDraft((prev) => {
          if (prev.targetHost.trim() !== cleanIp || prev.authMode === detectedMode) {
            return prev;
          }
          if (detectedMode === 'account') {
            return {
              ...prev,
              authMode: 'account',
              username: prev.username.trim()
                ? prev.username
                : finalDecision.suggestedUsername || 'AhBiShare',
              password: prev.password ? prev.password : finalDecision.suggestedPassword || '',
            };
          }
          return {
            ...prev,
            authMode: 'guest',
          };
        });

        setPendingClientAuthMode({
          key: `probe-smb-${cleanIp}-${detectedMode}-${Date.now()}`,
          authMode: detectedMode,
          switchedFrom: previousMode,
          targetHost: cleanIp,
          shareName: currentShareAfterProbe,
          smartResult: finalDecision,
        });

        const notifyKey = `${cleanIp}:${previousMode}->${detectedMode}`;
        if (lastNotifiedSmbSwitchRef.current !== notifyKey) {
          lastNotifiedSmbSwitchRef.current = notifyKey;
          showToast(
            detectedMode === 'account'
              ? tx(
                  `스마트 인증 감지(${cleanIp}): 보안 계정 인증이 감지되어 '보안 계정' 모드로 자동 전환했습니다.`,
                  `Smart Auth (${cleanIp}): Account authentication detected; switched to 'Secure Account' mode.`
                )
              : tx(
                  `스마트 인증 감지(${cleanIp}): 무비밀번호(Guest) 접근이 허용되어 '무비밀번호' 모드로 자동 전환했습니다.`,
                  `Smart Auth (${cleanIp}): Passwordless (Guest) access allowed; switched to 'Guest' mode.`
                )
          );
        }
      } catch {
        // Silent fallback: manual probe bar remains available in ClientPanel
      }
    },
    [showToast, tx]
  );

  useEffect(() => {
    const cleanTargetIp = clientDraft.targetHost.trim();
    if (skipNextIpProbeHostRef.current && skipNextIpProbeHostRef.current === cleanTargetIp) {
      skipNextIpProbeHostRef.current = null;
      return;
    }
    if (cleanTargetIp !== initialClientHostRef.current) {
      hasUserEditedClientHostRef.current = true;
    }
    if (!hasUserEditedClientHostRef.current || !isValidIpv4Address(cleanTargetIp)) {
      return;
    }

    const timer = window.setTimeout(() => {
      void probeSmbTarget(cleanTargetIp);
    }, 450);

    return () => {
      window.clearTimeout(timer);
    };
  }, [clientDraft.targetHost, probeSmbTarget]);

  const refreshAppLogInfo = useCallback(async () => {
    try {
      const info = await shareBridge.getAppLogInfo();
      if (info.supported) {
        setAppLogInfo(info);
      }
    } catch {}
  }, []);

  const appendLog = useCallback((role: string, summary: string, status: 'success' | 'error') => {
    setActivityLog((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: new Date().toLocaleTimeString(locale === 'en' ? 'en-US' : 'ko-KR', { hour12: false }),
        role,
        summary,
        status,
      },
      ...prev,
    ]);
    void shareBridge
      .appendAppLog({
        role,
        summary,
        status,
        hostName: netInfoRef.current.hostname,
      })
      .then((res) => {
        if (res.success && res.directory) {
          setAppLogInfo((prev) =>
            prev
              ? {
                  ...prev,
                  directory: res.directory,
                  ...(res.fileName ? { currentFileName: res.fileName } : {}),
                  ...(res.filePath ? { currentFilePath: res.filePath } : {}),
                }
              : prev
          );
        }
      })
      .catch(() => {});
  }, [locale]);

  const startProgressJob = useCallback(
    (title: string, subtitle?: string, initialSteps: PipelineStep[] = []): string | null => {
      if (progressLockRef.current) return null;
      const jobKey = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      progressLockRef.current = true;
      activeJobKeyRef.current = jobKey;
      setProgressJob({
        isOpen: true,
        jobKey,
        title,
        subtitle,
        status: 'running',
        steps: initialSteps,
        startedAtMs: Date.now(),
        finishedAtMs: null,
      });
      return jobKey;
    },
    []
  );

  const updateProgressSteps = useCallback((jobKey: string, steps: PipelineStep[]) => {
    if (activeJobKeyRef.current !== jobKey) return;
    setProgressJob((prev) => (prev.jobKey === jobKey ? { ...prev, steps } : prev));
  }, []);

  const completeProgressJob = useCallback((jobKey: string, summary: string, finalSteps?: PipelineStep[]) => {
    if (activeJobKeyRef.current !== jobKey) return;
    progressLockRef.current = false;
    setProgressJob((prev) =>
      prev.jobKey === jobKey
        ? {
            ...prev,
            status: 'success',
            finishedAtMs: Date.now(),
            summary,
            ...(finalSteps ? { steps: finalSteps } : {}),
          }
        : prev
    );
  }, []);

  const failProgressJob = useCallback((jobKey: string, errorDetail: string, finalSteps?: PipelineStep[]) => {
    if (activeJobKeyRef.current !== jobKey) return;
    progressLockRef.current = false;
    setProgressJob((prev) =>
      prev.jobKey === jobKey
        ? {
            ...prev,
            status: 'error',
            finishedAtMs: Date.now(),
            errorDetail,
            ...(finalSteps ? { steps: finalSteps } : {}),
          }
        : prev
    );
  }, []);

  const closeProgressModal = useCallback(() => {
    if (progressLockRef.current) return;
    setProgressJob((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const runUpdateCheck = useCallback(
    async (manual: boolean) => {
      if (updateCheckInFlightRef.current) return;
      updateCheckInFlightRef.current = true;
      setIsCheckingUpdates(true);
      try {
        const res = await checkForUpdates(APP_VERSION);
        if (res.hasUpdate && res.release) {
          setLatestRelease(res.release);
          if (manual) {
            clearSkippedUpdateTag();
            autoPromptedTagRef.current = res.release.tagName;
            setUpdateModalOpen(true);
            appendLog(
              tx('GitHub 업데이트', 'GitHub Updates'),
              tx(`새 릴리즈 ${res.release.tagName} 확인창 열림`, `Opened new release prompt (${res.release.tagName})`),
              'success'
            );
          } else if (
            shouldAutoPromptUpdate(res.release.tagName) &&
            autoPromptedTagRef.current !== res.release.tagName
          ) {
            autoPromptedTagRef.current = res.release.tagName;
            setUpdateModalOpen(true);
            appendLog(
              tx('GitHub 업데이트', 'GitHub Updates'),
              tx(`GitHub 최신 버전(${res.release.tagName}) 자동 감지됨`, `Detected latest GitHub release (${res.release.tagName})`),
              'success'
            );
          }
        } else if (manual) {
          if (res.error) {
            showToast(tx(`업데이트 확인 실패: ${res.error}`, `Update check failed: ${res.error}`));
            appendLog(tx('GitHub 업데이트', 'GitHub Updates'), tx(`확인 실패: ${res.error}`, `Check failed: ${res.error}`), 'error');
          } else {
            showToast(tx(`현재 최신 버전(v${APP_VERSION})을 사용 중입니다.`, `You are already on the latest version (v${APP_VERSION}).`));
            appendLog(tx('GitHub 업데이트', 'GitHub Updates'), tx(`최신 버전(v${APP_VERSION}) 확인 완료`, `Verified latest version (v${APP_VERSION})`), 'success');
          }
        }
      } finally {
        updateCheckInFlightRef.current = false;
        setIsCheckingUpdates(false);
      }
    },
    [appendLog, showToast, tx]
  );

  useEffect(() => {
    void runUpdateCheck(false);
    const intervalId = window.setInterval(() => {
      void runUpdateCheck(false);
    }, 30 * 60_000);
    return () => window.clearInterval(intervalId);
  }, [runUpdateCheck]);

  const refreshPortableSnapshot = useCallback((hostname: string) => {
    const snap = shareBridge.getPortableSnapshot();
    setPortableShares(sortPortableEntriesForClient(snap.document.shares, hostname));
    setPortableStatus(snap.status);
    setHostPolicySnapshots(snap.document.hostPolicies ? { ...snap.document.hostPolicies } : {});
    setPendingHostActions(snap.document.pendingHostActions ? { ...snap.document.pendingHostActions } : {});
    setTroubleshootTickets(snap.document.troubleshootTickets ? [...snap.document.troubleshootTickets] : []);
  }, []);

  const refreshLocationProfiles = useCallback(async (): Promise<LocationProfileSummary[]> => {
    try {
      const listRes = await shareBridge.listLocationProfiles();
      setLocationProfiles(listRes.profiles);
      if (listRes.directory) setLocationStorageDir(listRes.directory);
      return listRes.profiles;
    } catch {
      return [];
    }
  }, []);

  const refreshBackupStatus = useCallback(async () => {
    setBackupLoading(true);
    try {
      const st = await shareBridge.listDataBackups();
      setBackupStatus(st);
    } catch {
    } finally {
      setBackupLoading(false);
    }
  }, []);

  const syncAllMatrixAndWizardState = useCallback(
    async (params: {
      netInfoSnap: LocalNetworkInfo;
      policy: OsNetworkPolicyStatus | null;
      localShares?: ActiveShare[];
      localMounts?: MountedDrive[];
      source: TroubleshootStepResolvedSource;
      justCreatedShareNames?: string[];
      justMountedTargets?: Array<{ targetHost: string; shareName: string }>;
      silent?: boolean;
    }) => {
      try {
        const ticketSyncRes = await shareBridge.syncTroubleshootTicketsWithLocalState({
          netInfo: params.netInfoSnap,
          policyStatus: params.policy,
          localShares: params.localShares ?? shareBridge.getSavedShares(),
          localMounts: params.localMounts ?? shareBridge.getSavedMounts(),
          source: params.source,
          justCreatedShareNames: params.justCreatedShareNames,
          justMountedTargets: params.justMountedTargets,
        });
        const pendingSyncRes = await shareBridge.reconcilePendingHostActionsWithLocalPolicy(
          params.netInfoSnap,
          params.policy
        );

        if (ticketSyncRes.summary.changed) {
          setTroubleshootTickets(ticketSyncRes.tickets);
        }
        setPendingHostActions(pendingSyncRes.pendingHostActions);
        setHostPolicySnapshots(shareBridge.getHostPolicySnapshots());
        refreshPortableSnapshot(params.netInfoSnap.hostname);

        if (!params.silent) {
          const parts: string[] = [];
          if (ticketSyncRes.summary.autoCompletedSteps > 0) {
            parts.push(
              tx(
                `마법사 정책 단계 ${ticketSyncRes.summary.autoCompletedSteps}건 자동 완료`,
                `Auto-completed ${ticketSyncRes.summary.autoCompletedSteps} wizard policy step(s)`
              )
            );
          }
          if (ticketSyncRes.summary.reopenedSteps > 0) {
            parts.push(
              tx(
                `정책 변경으로 ${ticketSyncRes.summary.reopenedSteps}단계 재적용 대기 전환`,
                `Reopened ${ticketSyncRes.summary.reopenedSteps} step(s) due to policy change`
              )
            );
          }
          if (pendingSyncRes.resolvedTaskHosts.length > 0) {
            parts.push(
              tx(
                `호스트 대기 작업(${pendingSyncRes.resolvedTaskHosts.join(', ')}) 충족 정리`,
                `Resolved pending host task(s) for ${pendingSyncRes.resolvedTaskHosts.join(', ')}`
              )
            );
          }
          if (parts.length > 0) {
            appendLog(tx('양방향 동기화', 'Two-Way Sync'), parts.join(' · '), 'success');
          }
        }
      } catch {}
    },
    [appendLog, refreshPortableSnapshot, tx]
  );

  const evaluateNetworkChangeAndSuggestions = useCallback(
    (
      info: LocalNetworkInfo,
      profiles: LocationProfileSummary[],
      activeProfile: LocationProfileFile | null,
      isInitialBootstrap = false
    ) => {
      const subnet = String(info.subnetPrefix || '').trim();
      const ip = String(info.primaryIp || '').trim();
      if (!subnet || subnet === '127.0.0' || subnet === '0.0.0' || !isValidIpv4Address(ip)) {
        return;
      }

      const matchedProfiles = shareBridge.findMatchingLocationProfilesForSubnet(profiles, subnet);
      const prevSubnet = lastObservedSubnetRef.current;

      if (isInitialBootstrap || !prevSubnet) {
        lastObservedSubnetRef.current = subnet;
        lastObservedIpRef.current = ip;
        if (!activeProfile && matchedProfiles.length > 0 && dismissedSubnetPromptRef.current !== subnet) {
          setDetectedNetworkChange({
            kind: 'initial_match',
            fromSubnet: null,
            toSubnet: subnet,
            toIp: ip,
            adapterName: info.adapterName,
            detectedAt: new Date().toISOString(),
            matchedProfiles,
          });
          appendLog(
            tx('네트워크 감지', 'Network Watch'),
            tx(
              `현재 현장 대역(${subnet}.x)과 일치하는 USB 프로필 '${matchedProfiles[0].locationName}' 감지`,
              `Detected matching USB profile '${matchedProfiles[0].locationName}' for subnet ${subnet}.x`
            ),
            'success'
          );
        }
        return;
      }

      if (prevSubnet !== subnet) {
        lastObservedSubnetRef.current = subnet;
        lastObservedIpRef.current = ip;
        dismissedSubnetPromptRef.current = '';
        setDetectedNetworkChange({
          kind: 'subnet_changed',
          fromSubnet: prevSubnet,
          toSubnet: subnet,
          toIp: ip,
          adapterName: info.adapterName,
          detectedAt: new Date().toISOString(),
          matchedProfiles,
        });
        const msg =
          matchedProfiles.length > 0
            ? tx(
                `네트워크 대역 변경(${prevSubnet}.x → ${subnet}.x) 감지 · 일치 프로필 '${matchedProfiles[0].locationName}' 발견`,
                `Subnet changed (${prevSubnet}.x -> ${subnet}.x) · Matched profile '${matchedProfiles[0].locationName}'`
              )
            : tx(
                `네트워크 대역 변경(${prevSubnet}.x → ${subnet}.x) 감지 · 등록된 USB 프로필 없음`,
                `Subnet changed (${prevSubnet}.x -> ${subnet}.x) · No matching USB profile`
              );
        appendLog(tx('네트워크 감지', 'Network Watch'), msg, 'success');
        showToast(
          matchedProfiles.length > 0
            ? tx(
                `네트워크가 ${subnet}.x로 변경되었습니다. '${matchedProfiles[0].locationName}' 전환 후 사전 검증을 실행하세요.`,
                `Network changed to ${subnet}.x. Review switching to '${matchedProfiles[0].locationName}'.`
              )
            : tx(`네트워크가 ${subnet}.x로 변경되었습니다.`, `Network changed to ${subnet}.x.`)
        );
        return;
      }

      lastObservedIpRef.current = ip;
      if (activeProfile?.networkHint?.subnetPrefix === subnet) {
        setDetectedNetworkChange((prev) => (prev && prev.toSubnet === subnet ? null : prev));
      }
    },
    [appendLog, showToast, tx]
  );

  const handleRefreshTab = useCallback(
    async (options?: { scanLan?: boolean; inspectPolicy?: boolean; tabLabel?: string }) => {
      if (refreshTabInFlightRef.current) return;
      refreshTabInFlightRef.current = true;
      setIsRefreshingTab(true);
      const label = options?.tabLabel || tx('화면', 'View');
      try {
        const freshNet = await shareBridge.getLocalNetworkInfo();
        setNetInfo(freshNet);
        const synced = await shareBridge.syncLiveState(freshNet);
        setShares(synced.shares);
        setMounts(synced.mounts);
        const sortedPortable = sortPortableEntriesForClient(synced.portable.document.shares, freshNet.hostname);
        setPortableShares(sortedPortable);
        setPortableStatus(synced.portable.status);
        setHostPolicySnapshots(synced.portable.document.hostPolicies || {});
        setPendingHostActions(synced.portable.document.pendingHostActions || {});
        setTroubleshootTickets(synced.portable.document.troubleshootTickets || []);
        if (options?.scanLan) {
          try {
            const found = await shareBridge.scanLanPeers(freshNet);
            setPeers(found);
          } catch {}
        }
        if (options?.inspectPolicy !== false) {
          try {
            const pol = await shareBridge.inspectOsNetworkPolicy(freshNet);
            setPolicyStatus(pol);
            await syncAllMatrixAndWizardState({
              netInfoSnap: freshNet,
              policy: pol,
              localShares: synced.shares,
              localMounts: synced.mounts,
              source: 'live_inspect',
              silent: true,
            });
          } catch {}
        }
        const listRes = await shareBridge.listLocationProfiles();
        setLocationProfiles(listRes.profiles);
        if (listRes.directory) setLocationStorageDir(listRes.directory);
        let latestActiveProfile = activeLocationProfileRef.current;
        if (latestActiveProfile) {
          const stillExists = listRes.profiles.some((p) => p.profileId === latestActiveProfile?.profileId);
          if (!stillExists) {
            latestActiveProfile = null;
            setActiveLocationProfile(null);
            setLastLocationBatchResult(null);
          } else {
            const reloaded = await shareBridge.loadLocationProfile(latestActiveProfile.profileId);
            if (reloaded.success && reloaded.profile) {
              latestActiveProfile = reloaded.profile;
              setActiveLocationProfile(reloaded.profile);
            }
          }
        }
        evaluateNetworkChangeAndSuggestions(freshNet, listRes.profiles, latestActiveProfile, false);
        await refreshAppLogInfo();
        await refreshBackupStatus();
        appendLog(
          label,
          tx(
            `${label} 상태(네트워크·공유·드라이브·USB 프로필) 새로고침 완료`,
            `Refreshed ${label} state (network, shares, drives, USB profiles)`
          ),
          'success'
        );
        showToast(tx(`${label} 상태를 최신 정보로 새로고침했습니다.`, `Refreshed ${label} with the latest information.`));
      } catch (err) {
        const reason = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        appendLog(label, tx(`새로고침 실패: ${reason}`, `Refresh failed: ${reason}`), 'error');
        showToast(tx('새로고침 중 오류가 발생했습니다.', 'An error occurred while refreshing.'));
      } finally {
        refreshTabInFlightRef.current = false;
        setIsRefreshingTab(false);
      }
    },
    [appendLog, evaluateNetworkChangeAndSuggestions, refreshAppLogInfo, refreshBackupStatus, showToast, syncAllMatrixAndWizardState, tx]
  );

  useEffect(() => {
    const isReEnableTransition = hasMountedNetworkWatchRef.current;
    if (!hasMountedNetworkWatchRef.current) {
      hasMountedNetworkWatchRef.current = true;
    }
    if (!networkWatchEnabled) return;
    let disposed = false;

    const runNetworkWatchPoll = async (forceThrottle = false) => {
      if (disposed || busyOpsRef.current || networkWatchPollInFlightRef.current) return;
      const now = Date.now();
      if (forceThrottle && now - lastWatchEventMsRef.current < 5_000) return;
      lastWatchEventMsRef.current = now;
      networkWatchPollInFlightRef.current = true;
      try {
        const freshNet = await shareBridge.getLocalNetworkInfo();
        if (disposed) return;
        const freshIp = String(freshNet.primaryIp || '').trim();
        const freshSubnet = String(freshNet.subnetPrefix || '').trim();
        const isFreshOnlineValid = Boolean(
          freshSubnet && freshSubnet !== '127.0.0' && freshSubnet !== '0.0.0' && isValidIpv4Address(freshIp)
        );
        const acquiredInitialNetwork = isFreshOnlineValid && !lastObservedSubnetRef.current;
        const rawChanged =
          (Boolean(lastPolledRawSubnetRef.current) && freshSubnet !== lastPolledRawSubnetRef.current) ||
          (Boolean(lastPolledRawIpRef.current) && freshIp !== lastPolledRawIpRef.current);
        lastPolledRawSubnetRef.current = freshSubnet;
        lastPolledRawIpRef.current = freshIp;

        const changed =
          acquiredInitialNetwork ||
          rawChanged ||
          (Boolean(freshSubnet) && Boolean(lastObservedSubnetRef.current) && freshSubnet !== lastObservedSubnetRef.current) ||
          (Boolean(freshIp) && Boolean(lastObservedIpRef.current) && freshIp !== lastObservedIpRef.current);

        setNetInfo(freshNet);
        if (changed) {
          const synced = await shareBridge.syncLiveState(freshNet);
          if (disposed) return;
          setShares(synced.shares);
          setMounts(synced.mounts);
          const listRes = await shareBridge.listLocationProfiles();
          if (disposed) return;
          setLocationProfiles(listRes.profiles);
          evaluateNetworkChangeAndSuggestions(freshNet, listRes.profiles, activeLocationProfileRef.current, false);
        }
      } catch {
      } finally {
        networkWatchPollInFlightRef.current = false;
      }
    };

    if (isReEnableTransition) {
      void runNetworkWatchPoll(false);
    }

    const intervalId = window.setInterval(() => {
      void runNetworkWatchPoll(false);
    }, 15_000);
    const onFocusOrOnline = () => {
      void runNetworkWatchPoll(true);
    };
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
    };
  }, [networkWatchEnabled, evaluateNetworkChangeAndSuggestions]);

  useEffect(() => {
    const bootstrap = async () => {
      let bootNetInfo: LocalNetworkInfo | null = null;
      try {
        const info = await shareBridge.getLocalNetworkInfo();
        bootNetInfo = info;
        setNetInfo(info);
        const synced = await shareBridge.syncLiveState(info);
        setShares(synced.shares);
        setMounts(synced.mounts);
        const sortedPortable = sortPortableEntriesForClient(synced.portable.document.shares, info.hostname);
        setPortableShares(sortedPortable);
        setPortableStatus(synced.portable.status);
        setHostPolicySnapshots(synced.portable.document.hostPolicies || {});
        setPendingHostActions(synced.portable.document.pendingHostActions || {});
        setTroubleshootTickets(synced.portable.document.troubleshootTickets || []);
        if (sortedPortable.length > 0) {
          appendLog(
            tx('USB 포터블', 'USB Portable'),
            tx(
              `${synced.portable.status.fileName}에서 저장된 공유 설정 ${sortedPortable.length}건 자동 로드 완료`,
              `Auto-loaded ${sortedPortable.length} saved share configuration(s) from ${synced.portable.status.fileName}`
            ),
            'success'
          );
        }
        const found = await shareBridge.scanLanPeers(info);
        setPeers(found);
        const bootPrefix = extractSubnetPrefix(info.subnetPrefix, info.primaryIp ? [info.primaryIp] : []);
        const resolvedBootTarget = resolveSubnetDefaultHost('', found, bootPrefix);
        if (resolvedBootTarget) {
          setClientDraft((prev) => {
            if (prev.targetHost.trim()) return prev;
            return { ...prev, targetHost: resolvedBootTarget };
          });
        }
        const pol = await shareBridge.inspectOsNetworkPolicy(info);
        setPolicyStatus(pol);
        if (!profilePromptEvaluatedRef.current) {
          profilePromptEvaluatedRef.current = true;
          let dismissed = false;
          try {
            dismissed = window.sessionStorage.getItem(NETWORK_PROFILE_PROMPT_DISMISSED_KEY) === '1';
          } catch {}
          const normProfile = String(pol?.networkProfile || '').trim().toLowerCase();
          const isUnselectedProfile =
            !normProfile ||
            normProfile === 'unknown' ||
            normProfile === 'undefined' ||
            normProfile === 'none' ||
            normProfile === 'unidentified' ||
            normProfile === '미지정' ||
            normProfile === '알 수 없음';
          if (isUnselectedProfile && !dismissed) {
            setNetworkProfilePromptOpen(true);
          }
        }
        await syncAllMatrixAndWizardState({
          netInfoSnap: info,
          policy: pol,
          localShares: synced.shares,
          localMounts: synced.mounts,
          source: 'live_inspect',
          silent: true,
        });
      } catch {
        setShares(shareBridge.getSavedShares());
        setMounts(shareBridge.getSavedMounts());
      }
      const loadedProfiles = await refreshLocationProfiles();
      if (bootNetInfo) {
        lastPolledRawSubnetRef.current = String(bootNetInfo.subnetPrefix || '').trim();
        lastPolledRawIpRef.current = String(bootNetInfo.primaryIp || '').trim();
        evaluateNetworkChangeAndSuggestions(bootNetInfo, loadedProfiles, activeLocationProfileRef.current, true);
      }
      await refreshAppLogInfo();
      await refreshBackupStatus();
    };
    void bootstrap();
  }, [appendLog, evaluateNetworkChangeAndSuggestions, refreshLocationProfiles, refreshAppLogInfo, refreshBackupStatus, syncAllMatrixAndWizardState, tx]);

  // 1-second timer tick for active timed shares
  useEffect(() => {
    if (!shares.some((s) => Boolean(s.expiresAt))) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [shares]);

  // Monitor share expiry warnings (<= 5 min) & expiry enforcement
  useEffect(() => {
    for (const sh of shares) {
      if (!sh.expiresAt) continue;
      const expMs = Date.parse(sh.expiresAt);
      if (Number.isNaN(expMs)) continue;
      const key = `${sh.shareName}::${sh.expiresAt}`;
      const diffMs = expMs - nowMs;

      if (diffMs > 0 && diffMs <= 5 * 60_000 && !warned5MinRef.current.has(key)) {
        warned5MinRef.current.add(key);
        const msg = tx(
          `공유폴더 '${sh.shareName}'가 5분 이내에 만료됩니다.`,
          `Share '${sh.shareName}' expires within 5 minutes.`
        );
        showToast(msg);
        appendLog(tx('만료 타이머', 'Expiry Timer'), msg, 'success');
      }

      if (diffMs <= 0 && !expiredHandledRef.current.has(key)) {
        expiredHandledRef.current.add(key);
        const expiredTime = new Date(expMs).toLocaleTimeString(locale === 'en' ? 'en-US' : 'ko-KR', { hour12: false });
        if (sh.autoRevokeOnExpiry) {
          void (async () => {
            let revoked = false;
            try {
              const updated = await shareBridge.removeHostShare(sh.shareName, netInfo);
              setShares(updated);
              refreshPortableSnapshot(netInfo.hostname);
              revoked = true;
              appendLog(
                tx('만료 타이머', 'Expiry Timer'),
                tx(
                  `공유폴더 '${sh.shareName}' 자동 만료로 공유 해제 완료`,
                  `Automatically unshared '${sh.shareName}' upon expiry`
                ),
                'success'
              );
              showToast(
                tx(
                  `'${sh.shareName}' 만료 시간이 되어 공유를 자동 해제했습니다.`,
                  `'${sh.shareName}' has expired and been automatically unshared.`
                )
              );
            } catch {
              appendLog(
                tx('만료 타이머', 'Expiry Timer'),
                tx(`공유폴더 '${sh.shareName}' 자동 해제 실패`, `Failed to auto-unshare '${sh.shareName}'`),
                'error'
              );
              showToast(
                tx(
                  `'${sh.shareName}' 자동 해제 실패: 만료 알림에서 직접 해제하세요.`,
                  `Failed to auto-unshare '${sh.shareName}'. Please revoke it manually from the expiry banner.`
                )
              );
            }
            setExpiryAlerts((prev) => [
              { shareName: sh.shareName, uncPath: sh.uncPath, autoRevoked: revoked, expiredAt: expiredTime },
              ...prev.filter((a) => a.shareName !== sh.shareName),
            ]);
          })();
        } else {
          appendLog(
            tx('만료 타이머', 'Expiry Timer'),
            tx(`공유폴더 '${sh.shareName}' 만료 시각(${expiredTime}) 도래`, `Share '${sh.shareName}' reached expiry (${expiredTime})`),
            'success'
          );
          showToast(
            tx(
              `'${sh.shareName}' 공유 만료: 1클릭 보안 원복 알림을 확인하세요.`,
              `Share '${sh.shareName}' expired. Check the 1-Click Security Rollback banner.`
            )
          );
          setExpiryAlerts((prev) => [
            { shareName: sh.shareName, uncPath: sh.uncPath, autoRevoked: false, expiredAt: expiredTime },
            ...prev.filter((a) => a.shareName !== sh.shareName),
          ]);
        }
      }
    }
  }, [shares, nowMs, netInfo, refreshPortableSnapshot, appendLog, showToast, locale, tx]);

  const handleInspectOsPolicy = useCallback(async () => {
    if (refreshTabInFlightRef.current) return;
    setIsPolicyInspecting(true);
    setLastAutoAlignResult(null);
    try {
      const pol = await shareBridge.inspectOsNetworkPolicy(netInfo);
      setPolicyStatus(pol);
      await syncAllMatrixAndWizardState({
        netInfoSnap: netInfo,
        policy: pol,
        source: 'live_inspect',
      });
      appendLog(
        tx('OS 정책 검사', 'OS Policy Check'),
        tx(
          `${formatEraShortLabel(pol.osEra, pol.osBuild, pol.osDisplayVersion)} 진단 완료 (호환 ${pol.compatibilityScore}점 · 감지 ${pol.detectedIssues.length}건)`,
          `${formatEraShortLabel(pol.osEra, pol.osBuild, pol.osDisplayVersion)} inspection complete (Score ${pol.compatibilityScore} · ${pol.detectedIssues.length} issue(s))`
        ),
        'success'
      );
    } catch {
      showToast(tx('OS 네트워크 정책 점검 중 오류가 발생했습니다.', 'An error occurred while inspecting OS network policy.'));
    } finally {
      setIsPolicyInspecting(false);
    }
  }, [netInfo, appendLog, showToast, syncAllMatrixAndWizardState, tx]);

  const handleToggleBlockEmptyPasswordAccounts = useCallback(
    async (block: boolean) => {
      if (isTogglingEmptyPasswordPolicy) return;
      setIsTogglingEmptyPasswordPolicy(true);
      try {
        const res = await shareBridge.toggleBlockEmptyPasswordAccounts(
          block,
          hostDraft.shareName,
          netInfo
        );
        let resolvedPol: OsNetworkPolicyStatus | null = res.updatedPolicy || null;
        if (!resolvedPol) {
          try {
            resolvedPol = await shareBridge.inspectOsNetworkPolicy(netInfo);
          } catch {}
        }
        if (resolvedPol) {
          setPolicyStatus(resolvedPol);
          setLastPatchResult({
            success: res.success,
            mode: 'safe_compat',
            summary: res.message,
            appliedActions: [res.message],
            rebootJudgment: evaluateRebootJudgment({
              mode: 'safe_compat',
              restartedServices: res.success && !block ? ['LanmanServer'] : [],
              priorPendingReboot: resolvedPol.pendingRebootFlag,
            }),
            updatedPolicy: resolvedPol,
          });
        }
        setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
        await syncAllMatrixAndWizardState({
          netInfoSnap: netInfo,
          policy: resolvedPol,
          source: block ? 'rollback' : 'host_panel',
        });
        appendLog(tx('빈 암호 계정 정책', 'Blank Password Policy'), res.message, res.success ? 'success' : 'error');
        showToast(res.message);
      } catch (err) {
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        appendLog(tx('빈 암호 계정 정책', 'Blank Password Policy'), tx(`정책 전환 예외: ${msg}`, `Policy switch exception: ${msg}`), 'error');
        showToast(tx(`빈 암호 계정 정책 전환 실패: ${msg}`, `Failed to switch blank password policy: ${msg}`));
      } finally {
        setIsTogglingEmptyPasswordPolicy(false);
      }
    },
    [
      isTogglingEmptyPasswordPolicy,
      hostDraft.shareName,
      netInfo,
      syncAllMatrixAndWizardState,
      appendLog,
      showToast,
      tx,
    ]
  );

  const handleApplyOsPatch = useCallback(
    async (mode: PolicyPatchMode) => {
      const modeLabel = getPolicyPatchLabel(mode);
      const initialSteps: PipelineStep[] = [
        {
          id: 'patch-prep',
          title: tx('사전 보안 상태 스냅샷 및 호환 환경 확인', 'Pre-patch security snapshot & environment check'),
          detail: tx(
            `${modeLabel} 적용 전 현재 SMB·LSA 상태를 점검합니다.`,
            `Checking current SMB and LSA state before applying ${modeLabel}.`
          ),
          status: 'running',
        },
        {
          id: 'patch-apply',
          title: tx(`${modeLabel} 정책 및 서비스 반영`, `Apply ${modeLabel} policy & services`),
          detail: tx('레지스트리 정책 적용 및 관련 Windows 서비스 새로고침', 'Apply registry policies and refresh related Windows services'),
          status: 'idle',
        },
        {
          id: 'patch-verify',
          title: tx('OS 네트워크 정책 재검사 및 USB 스냅샷 동기화', 'Re-inspect OS network policy & sync USB snapshot'),
          detail: tx('변경된 정책 점수와 재부팅 필요 여부를 최종 검증합니다.', 'Verify updated compatibility score and reboot recommendation.'),
          status: 'idle',
        },
      ];
      const jobKey = startProgressJob(tx('OS 네트워크·호환성 정책 적용', 'Applying OS Network & Compatibility Policy'), modeLabel, initialSteps);
      if (!jobKey) return;

      setApplyingPatchMode(mode);
      setLastAutoAlignResult(null);
      const t0 = performance.now();
      try {
        updateProgressSteps(jobKey, [
          { ...initialSteps[0], status: 'success', durationMs: 40 },
          { ...initialSteps[1], status: 'running' },
          initialSteps[2],
        ]);
        const res = await shareBridge.applyOsCompatibilityPatch(mode, netInfo);
        const applyDuration = Math.round(performance.now() - t0);

        setLastPatchResult(res);
        setPolicyStatus(res.updatedPolicy);
        setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
        const isRollbackMode =
          mode === 'strict_26h2_default' ||
          mode === 'legacy_bridge_rollback' ||
          mode === 'disable_uac_token_filter' ||
          mode === 'rpc_printer_default';
        await syncAllMatrixAndWizardState({
          netInfoSnap: netInfo,
          policy: res.updatedPolicy,
          source: isRollbackMode ? 'rollback' : 'matrix',
        });
        appendLog(
          tx('OS 정책 적용', 'Apply OS Policy'),
          `${res.summary} · ${res.rebootJudgment.title}`,
          res.success ? 'success' : 'error'
        );
        showToast(res.success ? res.rebootJudgment.title : res.summary);

        if (res.success) {
          completeProgressJob(jobKey, `${res.summary} · ${res.rebootJudgment.title}`, [
            { ...initialSteps[0], status: 'success', durationMs: 40 },
            {
              ...initialSteps[1],
              status: 'success',
              durationMs: applyDuration,
              detail: res.appliedActions.slice(0, 2).join(' · ') || res.summary,
            },
            {
              ...initialSteps[2],
              status: 'success',
              durationMs: 30,
              detail: tx(
                `${res.rebootJudgment.title} (호환 점수 ${res.updatedPolicy.compatibilityScore}점)`,
                `${res.rebootJudgment.title} (Score ${res.updatedPolicy.compatibilityScore})`
              ),
            },
          ]);
        } else {
          failProgressJob(jobKey, res.summary, [
            { ...initialSteps[0], status: 'success', durationMs: 40 },
            {
              ...initialSteps[1],
              status: 'error',
              durationMs: applyDuration,
              error: res.summary,
            },
            initialSteps[2],
          ]);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        appendLog(tx('OS 정책 적용', 'Apply OS Policy'), tx(`정책 적용 예외: ${msg}`, `Policy apply exception: ${msg}`), 'error');
        showToast(tx(`정책 적용 실패: ${msg}`, `Failed to apply policy: ${msg}`));
        failProgressJob(jobKey, msg, [
          { ...initialSteps[0], status: 'success' },
          { ...initialSteps[1], status: 'error', error: msg },
          initialSteps[2],
        ]);
      } finally {
        setApplyingPatchMode(null);
      }
    },
    [netInfo, appendLog, showToast, syncAllMatrixAndWizardState, startProgressJob, updateProgressSteps, completeProgressJob, failProgressJob, tx]
  );

  const handleSyncMatchedPolicies = useCallback(
    async (modes: PolicyPatchMode[]) => {
      if (modes.length === 0) return;
      const modeNames = modes.map((m) => getPolicyPatchLabel(m)).join(' · ');
      const jobKey = startProgressJob(
        tx('호스트·클라이언트 정책 일괄 자동 정렬', 'Auto-Align Host & Client Policies'),
        tx(`${modes.length}종 정책 (${modeNames})`, `${modes.length} policies (${modeNames})`),
        modes.map((m, idx) => ({
          id: `align-${idx}-${m}`,
          title: tx(`${getPolicyPatchLabel(m)} 적용`, `Apply ${getPolicyPatchLabel(m)}`),
          detail: tx('호스트·클라이언트 정책 정렬 대기', 'Waiting to align host and client policy'),
          status: 'idle',
        }))
      );
      if (!jobKey) return;

      setIsAutoAligning(true);
      let latestSteps: PipelineStep[] = [];
      try {
        const batch = await shareBridge.autoAlignHostClientPolicies(modes, netInfo, (steps) => {
          latestSteps = steps;
          updateProgressSteps(jobKey, steps);
        });
        setLastAutoAlignResult(batch);
        setLastPatchResult({
          success: batch.success,
          mode: batch.appliedModes[0] || modes[0],
          summary: batch.summary,
          appliedActions: batch.appliedActions,
          rebootJudgment: batch.rebootJudgment,
          updatedPolicy: batch.updatedPolicy,
        });
        setPolicyStatus(batch.updatedPolicy);
        setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
        await syncAllMatrixAndWizardState({
          netInfoSnap: netInfo,
          policy: batch.updatedPolicy,
          source: 'matrix',
        });
        appendLog(
          tx('자동 정렬', 'Auto-Align'),
          `${batch.summary} · ${batch.rebootJudgment.title}`,
          batch.success ? 'success' : 'error'
        );
        showToast(
          batch.success
            ? batch.summary
            : tx(
                '일부 호환성 정책 자동 정렬에 실패했습니다. 아래 상세 내역을 확인하세요.',
                'Some compatibility policies failed to auto-align. Check the details below.'
              )
        );
        if (batch.success) {
          completeProgressJob(jobKey, `${batch.summary} · ${batch.rebootJudgment.title}`, latestSteps);
        } else {
          failProgressJob(jobKey, batch.summary, latestSteps);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        appendLog(tx('자동 정렬', 'Auto-Align'), tx(`정책 자동 정렬 예외: ${msg}`, `Auto-align exception: ${msg}`), 'error');
        showToast(tx(`정책 자동 정렬 실패: ${msg}`, `Auto-align failed: ${msg}`));
        failProgressJob(jobKey, msg, latestSteps);
      } finally {
        setIsAutoAligning(false);
      }
    },
    [netInfo, appendLog, showToast, syncAllMatrixAndWizardState, startProgressJob, updateProgressSteps, completeProgressJob, failProgressJob, tx]
  );

  const handleDeleteHostPolicySnapshot = useCallback(
    async (hostName: string) => {
      try {
        const updatedMap = await shareBridge.deleteHostPolicySnapshot(hostName);
        setHostPolicySnapshots(updatedMap);
        refreshPortableSnapshot(netInfo.hostname);
        void refreshBackupStatus();
        appendLog(
          tx('OS 정책 스냅샷', 'OS Policy Snapshot'),
          tx(`'${hostName}' 호스트 정책 스냅샷을 목록에서 삭제했습니다.`, `Removed host policy snapshot for '${hostName}'.`),
          'success'
        );
        showToast(tx(`'${hostName}' 정책 스냅샷을 삭제했습니다.`, `Deleted policy snapshot for '${hostName}'.`));
      } catch {
        showToast(tx('호스트 정책 스냅샷 삭제 중 오류가 발생했습니다.', 'An error occurred while deleting the host policy snapshot.'));
      }
    },
    [netInfo.hostname, refreshPortableSnapshot, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleClearAllHostPolicySnapshots = useCallback(async () => {
    try {
      const updatedMap = await shareBridge.clearAllHostPolicySnapshots();
      setHostPolicySnapshots(updatedMap);
      refreshPortableSnapshot(netInfo.hostname);
      void refreshBackupStatus();
      appendLog(
        tx('OS 정책 스냅샷', 'OS Policy Snapshot'),
        tx('저장된 모든 호스트 정책 스냅샷 목록을 초기화했습니다.', 'Cleared all saved host policy snapshots.'),
        'success'
      );
      showToast(tx('저장된 호스트 정책 스냅샷 목록을 모두 비웠습니다.', 'Cleared all saved host policy snapshots.'));
    } catch {
      showToast(tx('호스트 정책 스냅샷 목록 초기화 중 오류가 발생했습니다.', 'An error occurred while clearing host policy snapshots.'));
    }
  }, [netInfo.hostname, refreshPortableSnapshot, refreshBackupStatus, appendLog, showToast, tx]);

  const myPendingHostTask = React.useMemo(() => {
    const currentLower = netInfo.hostname.trim().toLowerCase();
    for (const [k, task] of Object.entries(pendingHostActions || {})) {
      if (
        k.trim().toLowerCase() === currentLower ||
        (task.targetHostName || '').trim().toLowerCase() === currentLower
      ) {
        return task;
      }
    }
    return null;
  }, [pendingHostActions, netInfo.hostname]);

  const handleSavePendingHostTask = useCallback(
    async (taskInput: Omit<PendingHostPolicyTask, 'taskId' | 'createdAt'>) => {
      try {
        const res = await shareBridge.savePendingHostPolicyTask(taskInput);
        setPendingHostActions(res.pendingHostActions);
        refreshPortableSnapshot(netInfo.hostname);
        const targetLabel = res.task.targetHostName;
        appendLog(
          tx('호스트 대기 작업', 'Pending Host Task'),
          tx(
            `'${targetLabel}' 호스트용 USB 자동 적용 작업 저장 완료 (${res.task.conflictLabels.join(' · ') || '정책 정렬'})`,
            `Saved USB auto-apply task for '${targetLabel}' (${res.task.conflictLabels.join(' · ') || 'Policy alignment'})`
          ),
          'success'
        );
        showToast(
          tx(
            `'${targetLabel}' 대상 USB 자동 적용 대기 작업을 저장했습니다. 해당 PC에서 앱을 열면 1클릭으로 적용됩니다.`,
            `Saved pending USB task for '${targetLabel}'. Open the app on that PC to apply in one click.`
          )
        );
      } catch {
        showToast(tx('호스트 대기 작업 저장 중 오류가 발생했습니다.', 'An error occurred while saving the pending host task.'));
      }
    },
    [netInfo.hostname, refreshPortableSnapshot, appendLog, showToast, tx]
  );

  const handleDeletePendingHostTask = useCallback(
    async (targetHostName: string) => {
      try {
        const updated = await shareBridge.deletePendingHostPolicyTask(targetHostName);
        setPendingHostActions(updated);
        setConfirmingDismissPendingTask(false);
        refreshPortableSnapshot(netInfo.hostname);
        void refreshBackupStatus();
        appendLog(
          tx('호스트 대기 작업', 'Pending Host Task'),
          tx(`'${targetHostName}' 대상 USB 대기 작업을 삭제했습니다.`, `Deleted pending USB task for '${targetHostName}'.`),
          'success'
        );
        showToast(tx(`'${targetHostName}' 호스트 대기 작업을 삭제했습니다.`, `Deleted pending task for '${targetHostName}'.`));
      } catch {
        showToast(tx('호스트 대기 작업 삭제 중 오류가 발생했습니다.', 'An error occurred while deleting the pending host task.'));
      }
    },
    [netInfo.hostname, refreshPortableSnapshot, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleApplyPendingHostTask = useCallback(
    async (task: PendingHostPolicyTask) => {
      const initialSteps: PipelineStep[] = [
        ...task.modes.map((m, idx) => ({
          id: `pending-mode-${idx}-${m}`,
          title: tx(`[호스트 예약] ${getPolicyPatchLabel(m)} 적용`, `[Host Queued] Apply ${getPolicyPatchLabel(m)}`),
          detail: tx('요청된 정책 패치 반영 및 SMB 서비스 갱신', 'Apply requested policy patch and refresh SMB services'),
          status: 'idle' as const,
        })),
        ...(task.includeGuestUnlock
          ? [
              {
                id: 'pending-guest-unlock',
                title: tx(
                  '[호스트 예약] Guest 무비밀번호 정책 완전 개방 (오류 86·1223·1385)',
                  '[Host Queued] Full Guest Passwordless Unlock (Err 86·1223·1385)'
                ),
                detail: tx(
                  'LimitBlankPasswordUse=0 · Guest 활성화 · SeDenyNetworkLogonRight 정리 · 445 방화벽 개방',
                  'LimitBlankPasswordUse=0 · Enable Guest · Clear SeDenyNetworkLogonRight · Open Port 445'
                ),
                status: 'idle' as const,
              },
            ]
          : []),
        {
          id: 'pending-cleanup',
          title: tx('호스트 OS 정책 재검사 및 USB 대기 작업 완료 처리', 'Re-inspect Host OS Policy & Complete Pending USB Task'),
          detail: tx('USB 포터블 저장소에서 완료된 대기 작업을 정리합니다.', 'Removing completed pending task from USB portable storage.'),
          status: 'idle' as const,
        },
      ];
      const jobKey = startProgressJob(
        tx(`원격 요청 호스트 정책 자동 적용 (${task.targetHostName})`, `Auto-Apply Queued Host Policy (${task.targetHostName})`),
        tx(
          `요청 PC: ${task.requestedByHostName} · ${task.conflictLabels.join(' · ') || '정책 정렬'}`,
          `Requested by: ${task.requestedByHostName} · ${task.conflictLabels.join(' · ') || 'Policy alignment'}`
        ),
        initialSteps
      );
      if (!jobKey) return;

      setIsApplyingPendingHostTask(true);
      let latestSteps: PipelineStep[] = initialSteps;
      try {
        const batch = await shareBridge.applyPendingHostPolicyTask(task, netInfo, (steps) => {
          latestSteps = steps;
          updateProgressSteps(jobKey, steps);
        });
        setLastAutoAlignResult(batch);
        setLastPatchResult({
          success: batch.success,
          mode: batch.appliedModes[0] || task.modes[0] || 'safe_compat',
          summary: batch.summary,
          appliedActions: batch.appliedActions,
          rebootJudgment: batch.rebootJudgment,
          updatedPolicy: batch.updatedPolicy,
        });
        setPolicyStatus(batch.updatedPolicy);
        setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
        setConfirmingDismissPendingTask(false);
        await syncAllMatrixAndWizardState({
          netInfoSnap: netInfo,
          policy: batch.updatedPolicy,
          source: 'matrix',
        });
        appendLog(
          tx('호스트 대기 작업', 'Pending Host Task'),
          `${batch.summary} · ${batch.rebootJudgment.title}`,
          batch.success ? 'success' : 'error'
        );
        showToast(batch.success ? tx(`${batch.summary} 완료`, `${batch.summary} completed`) : batch.summary);
        if (batch.success) {
          completeProgressJob(jobKey, `${batch.summary} · ${batch.rebootJudgment.title}`, latestSteps);
        } else {
          failProgressJob(jobKey, batch.summary, latestSteps);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        appendLog(tx('호스트 대기 작업', 'Pending Host Task'), tx(`대기 작업 적용 예외: ${msg}`, `Pending task exception: ${msg}`), 'error');
        showToast(tx(`대기 작업 적용 실패: ${msg}`, `Failed to apply pending task: ${msg}`));
        failProgressJob(jobKey, msg, latestSteps);
      } finally {
        setIsApplyingPendingHostTask(false);
      }
    },
    [
      netInfo,
      syncAllMatrixAndWizardState,
      appendLog,
      showToast,
      startProgressJob,
      updateProgressSteps,
      completeProgressJob,
      failProgressJob,
      tx,
    ]
  );

  const troubleshootMatch = React.useMemo(
    () => evaluateTroubleshootTicketsForPc(troubleshootTickets, netInfo, shares, mounts, portableShares),
    [troubleshootTickets, netInfo, shares, mounts, portableShares]
  );

  useEffect(() => {
    const primary = troubleshootMatch.primaryTicket;
    if (!primary || troubleshootWizardOpen) return;
    if (
      progressJob.isOpen ||
      diagOpen ||
      updateModalOpen ||
      locationModalOpen ||
      preflightModalOpen ||
      isRefreshingTab ||
      isHostExecuting ||
      isClientConnecting
    ) {
      return;
    }

    const fromOtherPc =
      (primary.originHostName || '').trim().toLowerCase() !== netInfo.hostname.trim().toLowerCase();
    const isResumingAfterOppositeFix =
      primary.status === 'host_fixed' || primary.status === 'client_fixed';
    const createdInsideThisSession = createdInSessionTicketIdsRef.current.has(primary.ticketId);
    if (createdInsideThisSession && !fromOtherPc && !isResumingAfterOppositeFix) {
      return;
    }

    const openKey = `${primary.ticketId}::${primary.status}::${netInfo.hostname}`;
    if (autoOpenedTroubleshootKeysRef.current.has(openKey)) return;
    autoOpenedTroubleshootKeysRef.current.add(openKey);
    setSelectedTroubleshootTicketId(primary.ticketId);
    setTroubleshootWizardOpen(true);
    appendLog(
      tx('USB 오류 마법사', 'USB Troubleshoot Wizard'),
      tx(
        `이 PC(${netInfo.hostname})와 일치하는 미해결 티켓(${primary.errorCode})을 감지해 해결 마법사를 자동 열었습니다.`,
        `Auto-opened Troubleshoot Wizard for unresolved ticket (${primary.errorCode}) matching this PC (${netInfo.hostname}).`
      ),
      'success'
    );
  }, [
    troubleshootMatch.primaryTicket,
    troubleshootWizardOpen,
    progressJob.isOpen,
    diagOpen,
    updateModalOpen,
    locationModalOpen,
    preflightModalOpen,
    isRefreshingTab,
    isHostExecuting,
    isClientConnecting,
    netInfo.hostname,
    appendLog,
    tx,
  ]);

  const captureTroubleshootFailure = useCallback(
    async (params: {
      originRole: RoleMode;
      netInfoSnap: LocalNetworkInfo;
      errorMessage: string;
      targetHost?: string;
      shareName?: string;
      folderPath?: string;
      driveLetter?: string;
      authMode: 'guest' | 'account';
      isLegacyOs?: boolean;
    }) => {
      try {
        const saved = await shareBridge.recordTroubleshootError({
          originRole: params.originRole,
          netInfo: params.netInfoSnap,
          errorMessage: params.errorMessage,
          targetHost: params.targetHost,
          shareName: params.shareName,
          folderPath: params.folderPath,
          driveLetter: params.driveLetter,
          authMode: params.authMode,
          isLegacyOs: params.isLegacyOs,
          portableShares: portableSharesRef.current,
          hostPolicySnapshots,
          peers: peersRef.current,
          activeShares: sharesRef.current,
          localMachineSidPrefix: policyStatus?.machineSidPrefix,
          duplicateSidEvent6167Detected: policyStatus?.duplicateSidEvent6167Detected,
        });
        createdInSessionTicketIdsRef.current.add(saved.ticket.ticketId);
        setTroubleshootTickets(saved.tickets);
        setSelectedTroubleshootTicketId(saved.ticket.ticketId);
        refreshPortableSnapshot(params.netInfoSnap.hostname);
        appendLog(
          tx('USB 오류 티켓', 'USB Error Ticket'),
          saved.portableStatus.writable
            ? tx(
                `오류 티켓(${saved.ticket.errorCode} · ${saved.ticket.shareName})을 USB 포터블 파일에 저장했습니다.`,
                `Saved error ticket (${saved.ticket.errorCode} · ${saved.ticket.shareName}) to USB portable storage.`
              )
            : tx(
                `오류 티켓(${saved.ticket.errorCode})을 세션에 기록했습니다 (USB 읽기 전용).`,
                `Recorded error ticket (${saved.ticket.errorCode}) in session (USB read-only).`
              ),
          'success'
        );
      } catch {}
    },
    [
      hostPolicySnapshots,
      policyStatus?.machineSidPrefix,
      policyStatus?.duplicateSidEvent6167Detected,
      refreshPortableSnapshot,
      appendLog,
      tx,
    ]
  );

  const handleOpenTroubleshootWizard = useCallback(
    (ticketId?: string) => {
      const targetId =
        ticketId ||
        troubleshootMatch.primaryTicket?.ticketId ||
        troubleshootTickets[0]?.ticketId ||
        null;
      setSelectedTroubleshootTicketId(targetId);
      setTroubleshootWizardOpen(true);
    },
    [troubleshootMatch.primaryTicket, troubleshootTickets]
  );

  const handleExecuteTroubleshootStep = useCallback(
    async (
      ticket: TroubleshootTicket,
      step: TroubleshootWizardStep
    ): Promise<{ success: boolean; message: string }> => {
      let ok = false;
      let message = '';
      let resolvedImmediately = false;
      let nextDriveLetter = ticket.driveLetter;
      let nextAuthModeOverride: 'guest' | 'account' | undefined;
      let shouldReclassifyOnRetryFailure = false;
      let stepRequiresReboot = Boolean(step.requiresReboot);
      let latestPolicyForSync: OsNetworkPolicyStatus | null = null;

      try {
        if (
          step.executor === 'apply_safe_compat' ||
          step.executor === 'apply_legacy_bridge' ||
          step.executor === 'enable_smbv1_client'
        ) {
          const mode: PolicyPatchMode =
            step.patchMode ||
            (step.executor === 'apply_legacy_bridge'
              ? 'legacy_bridge_compat'
              : step.executor === 'enable_smbv1_client'
                ? 'enable_smbv1_client'
                : 'safe_compat');
          const res = await shareBridge.applyOsCompatibilityPatch(mode, netInfo);
          setLastPatchResult(res);
          setPolicyStatus(res.updatedPolicy);
          setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
          latestPolicyForSync = res.updatedPolicy;
          stepRequiresReboot = stepRequiresReboot || res.rebootJudgment.rebootRecommended;
          ok = res.success;
          message = `${res.summary} (${res.rebootJudgment.title})`;
        } else if (step.executor === 'host_guest_unlock_and_reopen') {
          const res = await shareBridge.runHostGuestUnlockDirect(ticket.shareName, netInfo);
          if (res.updatedPolicy) {
            latestPolicyForSync = res.updatedPolicy;
            setPolicyStatus(res.updatedPolicy);
            setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
            if (res.success) {
              setLastPatchResult({
                success: true,
                mode: 'safe_compat',
                summary: res.message,
                appliedActions: [res.message],
                rebootJudgment: evaluateRebootJudgment({
                  mode: 'safe_compat',
                  restartedServices: ['LanmanServer'],
                  priorPendingReboot: res.updatedPolicy.pendingRebootFlag,
                }),
                updatedPolicy: res.updatedPolicy,
              });
            }
          }
          ok = res.success;
          message = res.message;
        } else if (step.executor === 'clear_conflicting_sessions') {
          const res = await shareBridge.clearConflictingSmbSessions(ticket.targetIp || ticket.targetHostName);
          ok = res.success;
          message = res.message;
        } else if (step.executor === 'verify_port_445') {
          const pingTarget = ticket.targetIp || ticket.targetHostName || netInfo.primaryIp;
          const pingRes = await shareBridge.pingHost(pingTarget);
          ok = pingRes.reachable && pingRes.smbPortOpen;
          message = pingRes.detail;
        } else if (step.executor === 'switch_to_account_mode') {
          const targetHost = ticket.targetIp || ticket.targetHostName || clientDraftRef.current.targetHost;
          const shareLower = ticket.shareName.trim().toLowerCase();
          const targetLower = targetHost.trim().toLowerCase();
          const matchedPortable = portableSharesRef.current.find(
            (ps) =>
              ps.shareName.trim().toLowerCase() === shareLower &&
              (!targetLower ||
                (ps.sourceIp || '').trim().toLowerCase() === targetLower ||
                (ps.sourceHostName || '').trim().toLowerCase() === targetLower)
          );
          const localHostLower = netInfo.hostname.trim().toLowerCase();
          const matchedPeer =
            matchedPortable?.allowedPeers?.find(
              (p) => localHostLower && (p.intendedClientHost || '').trim().toLowerCase() === localHostLower
            ) ||
            (matchedPortable?.allowedPeers?.length === 1 ? matchedPortable.allowedPeers[0] : undefined);
          const allowBaseFallback =
            !matchedPeer &&
            (matchedPortable?.allowedPeers?.length || 0) <= 1 &&
            matchedPortable?.accessScope !== 'multi_peer';
          const recoveredUser =
            matchedPeer?.username || matchedPortable?.username || clientDraftRef.current.username.trim() || 'AhBiShare';
          const recoveredPass =
            clientDraftRef.current.password ||
            matchedPeer?.password ||
            (allowBaseFallback ? matchedPortable?.password : '') ||
            shareBridge.getCachedSharePassword([targetHost, ticket.targetHostName || ''], ticket.shareName) ||
            '';
          setClientDraft((prev) => ({
            ...prev,
            targetHost,
            shareName: ticket.shareName || prev.shareName,
            authMode: 'account',
            username: recoveredUser,
            ...(recoveredPass ? { password: recoveredPass } : {}),
          }));
          setPendingClientAuthMode({
            key: `wizard-acc-${Date.now()}`,
            authMode: 'account',
            switchedFrom: ticket.authMode,
            targetHost,
            shareName: ticket.shareName,
          });
          nextAuthModeOverride = 'account';
          setRoleMode('client');
          setActiveSection('workspace');
          ok = true;
          message = recoveredPass
            ? tx(
                '클라이언트 인증 모드를 보안 계정 모드로 전환하고 USB 저장 자격 증명을 불러왔습니다.',
                'Switched client authentication to Secure Account mode and loaded USB-saved credentials.'
              )
            : tx(
                '클라이언트 인증 모드를 보안 계정 모드로 전환했습니다. 계정·암호 확인 후 재연결하세요.',
                'Switched client authentication to Secure Account mode. Verify account & password, then reconnect.'
              );
        } else if (step.executor === 'reassign_free_drive') {
          const usedSet = new Set(mounts.map((m) => m.driveLetter.toUpperCase()));
          const currentDl = (ticket.driveLetter || clientDraftRef.current.driveLetter || 'Z:').toUpperCase();
          const candidates = ['Z:', 'Y:', 'X:', 'W:', 'V:', 'S:', 'M:', 'N:', 'P:'];
          const freeDrive = candidates.find((d) => !usedSet.has(d) && d !== currentDl) || candidates.find((d) => !usedSet.has(d)) || 'Y:';
          nextDriveLetter = freeDrive;
          setClientDraft((prev) => ({ ...prev, driveLetter: freeDrive }));
          ok = true;
          message = tx(
            `사용 가능한 빈 드라이브 문자(${freeDrive})로 자동 변경했습니다.`,
            `Auto-changed to available drive letter (${freeDrive}).`
          );
        } else if (step.executor === 'retry_mount') {
          const latestDraft = clientDraftRef.current;
          const targetHost = ticket.targetIp || ticket.targetHostName || latestDraft.targetHost;
          const sameEndpoint =
            latestDraft.targetHost.trim().toLowerCase() === targetHost.trim().toLowerCase() &&
            latestDraft.shareName.trim().toLowerCase() === ticket.shareName.trim().toLowerCase();
          const shareLower = ticket.shareName.trim().toLowerCase();
          const targetLower = targetHost.trim().toLowerCase();
          const hostLower = (ticket.targetHostName || '').trim().toLowerCase();
          const matchedPortable = portableSharesRef.current.find(
            (ps) =>
              ps.shareName.trim().toLowerCase() === shareLower &&
              ((targetLower && (ps.sourceIp || '').trim().toLowerCase() === targetLower) ||
                (hostLower && (ps.sourceHostName || '').trim().toLowerCase() === hostLower) ||
                (!targetLower && !hostLower))
          );

          const localHostLower = netInfo.hostname.trim().toLowerCase();
          const matchedPeer =
            matchedPortable?.allowedPeers?.find(
              (p) => localHostLower && (p.intendedClientHost || '').trim().toLowerCase() === localHostLower
            ) ||
            (matchedPortable?.allowedPeers?.length === 1 ? matchedPortable.allowedPeers[0] : undefined);
          const allowBaseFallback =
            !matchedPeer &&
            (matchedPortable?.allowedPeers?.length || 0) <= 1 &&
            matchedPortable?.accessScope !== 'multi_peer';

          let authModeToUse = sameEndpoint ? latestDraft.authMode : ticket.authMode;
          let passToUse =
            (sameEndpoint ? latestDraft.password : '') ||
            matchedPeer?.password ||
            (allowBaseFallback ? matchedPortable?.password : '') ||
            shareBridge.getCachedSharePassword([targetHost, ticket.targetHostName || ''], ticket.shareName) ||
            latestDraft.password ||
            '';
          let userToUse =
            (sameEndpoint ? latestDraft.username : '') ||
            matchedPeer?.username ||
            matchedPortable?.username ||
            latestDraft.username ||
            'AhBiShare';

          const isHostUnlocked =
            ticket.hostSteps.some((s) => s.executor === 'host_guest_unlock_and_reopen' && s.status === 'completed');

          const peerUnlockPass = matchedPeer?.password || (allowBaseFallback ? matchedPortable?.password : '');
          if (!isHostUnlocked && authModeToUse === 'guest' && matchedPortable?.authMode === 'account' && peerUnlockPass) {
            authModeToUse = 'account';
            passToUse = peerUnlockPass;
            userToUse = matchedPeer?.username || matchedPortable.username || userToUse;
            nextAuthModeOverride = 'account';
          } else if (isHostUnlocked && authModeToUse === 'account' && !passToUse) {
            authModeToUse = 'guest';
          }

          if (authModeToUse === 'account' && !passToUse) {
            ok = false;
            message = tx(
              '보안 계정 모드에서는 비밀번호가 필수입니다. 암호를 입력하거나 Guest 모드로 전환하세요.',
              'Password is required in Secure Account mode. Enter a password or switch to Guest mode.'
            );
          } else {
            const resolvedWizardAlias = (ticket.targetHostName || matchedPortable?.sourceHostName || '').trim();
            const mountCfg: ClientTargetConfig = {
              targetHost,
              ...(resolvedWizardAlias && resolvedWizardAlias.toLowerCase() !== targetHost.trim().toLowerCase()
                ? { targetHostName: resolvedWizardAlias }
                : {}),
              shareName: ticket.shareName,
              driveLetter: nextDriveLetter || (sameEndpoint ? latestDraft.driveLetter : 'Z:'),
              authMode: authModeToUse,
              username: authModeToUse === 'account' ? userToUse : '',
              password: authModeToUse === 'account' ? passToUse : '',
              persistent: latestDraft.persistent,
            };
            const mountRes = await shareBridge.runClientOneClick(
              mountCfg,
              (steps) => setClientSteps(steps),
              netInfo.osEra
            );
            if (mountRes.success && mountRes.mount) {
              setMounts(shareBridge.getSavedMounts());
              try {
                latestPolicyForSync = await shareBridge.inspectOsNetworkPolicy(netInfo);
                setPolicyStatus(latestPolicyForSync);
              } catch {}
              ok = true;
              resolvedImmediately = true;
              message = tx(
                `${mountRes.mount.uncPath} → ${mountRes.mount.driveLetter} 재연결 성공`,
                `Reconnected ${mountRes.mount.uncPath} -> ${mountRes.mount.driveLetter}`
              );
            } else {
              const failedStep = mountRes.steps.find((s) => s.status === 'error');
              ok = false;
              shouldReclassifyOnRetryFailure = true;
              message = failedStep?.error || tx('네트워크 드라이브 재연결에 실패했습니다.', 'Failed to reconnect network drive.');
            }
          }
        } else if (step.executor === 'retry_host_share') {
          const shareLower = ticket.shareName.trim().toLowerCase();
          const matchedExistingShare = sharesRef.current.find((s) => s.shareName.trim().toLowerCase() === shareLower);
          const matchedPortable = portableSharesRef.current.find(
            (ps) =>
              ps.shareName.trim().toLowerCase() === shareLower &&
              ((ps.sourceHostName || '').trim().toLowerCase() === netInfo.hostname.trim().toLowerCase() ||
                (Boolean(netInfo.primaryIp) && (ps.sourceIp || '').trim() === netInfo.primaryIp.trim()))
          );
          const hostUnlockedByWizard = ticket.hostSteps.some(
            (s) => s.executor === 'host_guest_unlock_and_reopen' && s.status === 'completed'
          );
          const sameDraft = hostDraft.shareName.trim().toLowerCase() === shareLower;
          const effectiveAuthMode: 'guest' | 'account' = hostUnlockedByWizard
            ? 'guest'
            : matchedExistingShare?.authMode || ticket.authMode;
          const preservedPassword =
            (sameDraft ? hostDraft.password : '') ||
            matchedPortable?.password ||
            shareBridge.getCachedSharePassword(
              [netInfo.hostname, netInfo.primaryIp, ticket.targetHostName, ticket.targetIp || ''],
              ticket.shareName
            ) ||
            hostDraft.password ||
            generateSecureSharePassword(10);

          if (!hostUnlockedByWizard && effectiveAuthMode === 'account' && ticket.authMode === 'guest') {
            nextAuthModeOverride = 'account';
          }

          const existingScope = matchedExistingShare?.accessScope || matchedPortable?.accessScope;
          const existingStrict =
            matchedExistingShare?.strictSingleUser ?? matchedPortable?.strictSingleUser;
          const existingIntended =
            matchedExistingShare?.intendedClientHost || matchedPortable?.intendedClientHost;
          const existingPeers = matchedExistingShare?.allowedPeers || matchedPortable?.allowedPeers;
          const hostCfg: HostConfig = {
            folderPath: ticket.folderPath || matchedExistingShare?.folderPath || (sameDraft ? hostDraft.folderPath : 'C:\\AhBiShared'),
            shareName: ticket.shareName,
            authMode: effectiveAuthMode,
            permission: matchedExistingShare?.permission || (sameDraft ? hostDraft.permission : 'full'),
            username: matchedExistingShare?.username || matchedPortable?.username || hostDraft.username || 'AhBiShare',
            password: preservedPassword,
            ttlMinutes: sameDraft ? hostDraft.ttlMinutes : 0,
            autoRevokeOnExpiry: sameDraft ? hostDraft.autoRevokeOnExpiry : true,
            ...(effectiveAuthMode === 'account' && existingScope ? { accessScope: existingScope } : {}),
            ...(effectiveAuthMode === 'account' && typeof existingStrict === 'boolean'
              ? { strictSingleUser: existingStrict }
              : {}),
            ...(effectiveAuthMode === 'account' && existingIntended ? { intendedClientHost: existingIntended } : {}),
            ...(effectiveAuthMode === 'account' && existingPeers ? { allowedPeers: existingPeers } : {}),
          };
          const shareRes = await shareBridge.runHostOneClick(
            hostCfg,
            netInfo,
            (steps) => setHostSteps(steps)
          );
          if (shareRes.success && shareRes.share) {
            setShares(shareBridge.getSavedShares());
            try {
              latestPolicyForSync = await shareBridge.inspectOsNetworkPolicy(netInfo);
              setPolicyStatus(latestPolicyForSync);
            } catch {}
            ok = true;
            if (ticket.originRole === 'host') resolvedImmediately = true;
            message =
              effectiveAuthMode === 'account' && ticket.authMode === 'guest'
                ? tx(
                    `'${shareRes.share.shareName}' 보안 계정(${hostCfg.username}) 공유 재확인 및 USB 암호화 자격 증명 동기화 완료`,
                    `Re-verified Secure Account (${hostCfg.username}) share '${shareRes.share.shareName}' and synced encrypted USB credentials`
                  )
                : tx(
                    `'${shareRes.share.shareName}' 공유폴더 재개설(${effectiveAuthMode === 'guest' ? 'Guest' : '보안 계정'}) 및 USB 동기화 완료`,
                    `Recreated share '${shareRes.share.shareName}' (${effectiveAuthMode === 'guest' ? 'Guest' : 'Secure Account'}) and synced USB`
                  );
          } else {
            const failedStep = shareRes.steps.find((s) => s.status === 'error');
            ok = false;
            message = failedStep?.error || tx('호스트 공유폴더 재개설에 실패했습니다.', 'Failed to recreate host share.');
          }
        } else {
          ok = true;
          message = tx('수동 확인 완료로 표시했습니다.', 'Marked as manually verified.');
        }
      } catch (err) {
        ok = false;
        message = err instanceof Error ? err.message : tx('단계 실행 중 예외가 발생했습니다.', 'An exception occurred while running the step.');
      }

      const nowIso = new Date().toISOString();
      const updateStepArr = (arr: TroubleshootWizardStep[]) =>
        arr.map((item) => {
          if (item.stepId === step.stepId) {
            return {
              ...item,
              status: ok ? ('completed' as const) : ('failed' as const),
              ...(ok ? { resolvedSource: 'wizard' as const } : { resolvedSource: undefined }),
              ...(stepRequiresReboot ? { requiresReboot: true } : {}),
              lastAttemptAt: nowIso,
              lastMessage: message,
            };
          }
          if (resolvedImmediately && item.status === 'pending') {
            return {
              ...item,
              status: 'skipped' as const,
              lastAttemptAt: nowIso,
              lastMessage: tx('재연결 성공으로 후속/대체 단계 건너뜀', 'Skipped subsequent/alternative steps after successful reconnection'),
            };
          }
          return item;
        });

      const updatedBase: TroubleshootTicket = {
        ...ticket,
        ...(nextDriveLetter ? { driveLetter: nextDriveLetter } : {}),
        ...(nextAuthModeOverride ? { authMode: nextAuthModeOverride } : {}),
        hostSteps: updateStepArr(ticket.hostSteps),
        clientSteps: updateStepArr(ticket.clientSteps),
      };

      let recomputed = recomputeTroubleshootTicketStatus(updatedBase, netInfo.hostname);
      if (!ok && shouldReclassifyOnRetryFailure) {
        recomputed = reclassifyTroubleshootTicketOnRetryFailure(recomputed, message, {
          netInfo,
          portableShares: portableSharesRef.current,
          hostPolicySnapshots,
          effectiveAuthMode: nextAuthModeOverride,
          localMachineSidPrefix: policyStatus?.machineSidPrefix,
          duplicateSidEvent6167Detected: policyStatus?.duplicateSidEvent6167Detected,
        });
      }
      if (resolvedImmediately) {
        recomputed = {
          ...recomputed,
          status: 'resolved',
          resolvedAt: recomputed.resolvedAt || nowIso,
          resolvedByHostName: netInfo.hostname,
          updatedAt: nowIso,
        };
      }

      const saved = await shareBridge.updateTroubleshootTicket(recomputed);
      setTroubleshootTickets(saved.tickets);
      if (latestPolicyForSync) {
        try {
          const pendingSync = await shareBridge.reconcilePendingHostActionsWithLocalPolicy(
            netInfo,
            latestPolicyForSync
          );
          setPendingHostActions(pendingSync.pendingHostActions);
        } catch {}
      }
      setHostPolicySnapshots(shareBridge.getHostPolicySnapshots());
      refreshPortableSnapshot(netInfo.hostname);
      appendLog(tx('USB 오류 마법사', 'USB Troubleshoot Wizard'), `[${step.title}] ${message}`, ok ? 'success' : 'error');
      showToast(message);
      return { success: ok, message };
    },
    [
      netInfo,
      mounts,
      hostDraft,
      hostPolicySnapshots,
      policyStatus?.machineSidPrefix,
      policyStatus?.duplicateSidEvent6167Detected,
      refreshPortableSnapshot,
      appendLog,
      showToast,
      tx,
    ]
  );

  const handleSkipTroubleshootStep = useCallback(
    async (ticket: TroubleshootTicket, step: TroubleshootWizardStep) => {
      const nowIso = new Date().toISOString();
      const skipArr = (arr: TroubleshootWizardStep[]) =>
        arr.map((item) =>
          item.stepId === step.stepId
            ? {
                ...item,
                status: 'skipped' as const,
                lastAttemptAt: nowIso,
                lastMessage: tx('사용자 건너뛰기 선택', 'Skipped by user'),
              }
            : item
        );
      const updated = recomputeTroubleshootTicketStatus(
        {
          ...ticket,
          hostSteps: skipArr(ticket.hostSteps),
          clientSteps: skipArr(ticket.clientSteps),
        },
        netInfo.hostname
      );
      const saved = await shareBridge.updateTroubleshootTicket(updated);
      setTroubleshootTickets(saved.tickets);
      refreshPortableSnapshot(netInfo.hostname);
    },
    [netInfo.hostname, refreshPortableSnapshot, tx]
  );

  const handleVerifyTroubleshootTarget = useCallback(
    async (ticket: TroubleshootTicket) => {
      const target = ticket.targetIp || ticket.targetHostName || netInfo.primaryIp;
      const res = await shareBridge.pingHost(target);
      appendLog(
        tx('USB 오류 마법사', 'USB Troubleshoot Wizard'),
        tx(`445 도달성 점검 (${target}): ${res.detail}`, `Port 445 reachability (${target}): ${res.detail}`),
        res.reachable && res.smbPortOpen ? 'success' : 'error'
      );
      return {
        reachable: res.reachable,
        smbPortOpen: res.smbPortOpen,
        detail: res.detail,
      };
    },
    [netInfo.primaryIp, appendLog, tx]
  );

  const handleMarkTroubleshootResolved = useCallback(
    async (ticket: TroubleshootTicket) => {
      const nowIso = new Date().toISOString();
      const updated: TroubleshootTicket = {
        ...ticket,
        status: 'resolved',
        resolvedAt: nowIso,
        resolvedByHostName: netInfo.hostname,
        updatedAt: nowIso,
      };
      const saved = await shareBridge.updateTroubleshootTicket(updated);
      setTroubleshootTickets(saved.tickets);
      refreshPortableSnapshot(netInfo.hostname);
      appendLog(
        tx('USB 오류 마법사', 'USB Troubleshoot Wizard'),
        tx(`티켓(${ticket.errorCode})을 해결 완료 상태로 표시했습니다.`, `Marked ticket (${ticket.errorCode}) as resolved.`),
        'success'
      );
      showToast(
        tx(
          '해결 완료로 표시했습니다. 이력 정리 전까지 USB에 안전하게 보존됩니다.',
          'Marked as resolved. Safely preserved on USB until you clear resolved history.'
        )
      );
    },
    [netInfo.hostname, refreshPortableSnapshot, appendLog, showToast, tx]
  );

  const handleDeleteTroubleshootTicket = useCallback(
    async (ticketId: string) => {
      const res = await shareBridge.deleteTroubleshootTicket(ticketId);
      setTroubleshootTickets(res.tickets);
      refreshPortableSnapshot(netInfo.hostname);
      void refreshBackupStatus();
      if (selectedTroubleshootTicketId === ticketId) {
        setSelectedTroubleshootTicketId(res.tickets[0]?.ticketId || null);
      }
      if (res.tickets.length === 0) {
        setTroubleshootWizardOpen(false);
      }
      appendLog(tx('USB 오류 마법사', 'USB Troubleshoot Wizard'), tx('선택한 USB 오류 티켓을 삭제했습니다.', 'Deleted selected USB error ticket.'), 'success');
      showToast(tx('USB 오류 티켓을 삭제했습니다.', 'Deleted USB error ticket.'));
    },
    [netInfo.hostname, selectedTroubleshootTicketId, refreshPortableSnapshot, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleClearResolvedTroubleshootTickets = useCallback(async () => {
    const res = await shareBridge.clearResolvedTroubleshootTickets();
    setTroubleshootTickets(res.tickets);
    refreshPortableSnapshot(netInfo.hostname);
    void refreshBackupStatus();
    if (res.tickets.length === 0) {
      setTroubleshootWizardOpen(false);
      setSelectedTroubleshootTicketId(null);
    } else if (selectedTroubleshootTicketId && !res.tickets.some((t) => t.ticketId === selectedTroubleshootTicketId)) {
      setSelectedTroubleshootTicketId(res.tickets[0].ticketId);
    }
    appendLog(
      tx('USB 오류 마법사', 'USB Troubleshoot Wizard'),
      tx(`해결 완료된 티켓 ${res.removedCount}건을 정리했습니다.`, `Cleared ${res.removedCount} resolved ticket(s).`),
      'success'
    );
    showToast(tx(`해결 완료된 티켓 ${res.removedCount}건을 정리했습니다.`, `Cleared ${res.removedCount} resolved ticket(s).`));
  }, [netInfo.hostname, selectedTroubleshootTicketId, refreshPortableSnapshot, refreshBackupStatus, appendLog, showToast, tx]);

  const handleDeletePortableHostShare = useCallback(
    async (sourceHostName: string, shareName: string) => {
      try {
        await shareBridge.deletePortableHostShare(sourceHostName, shareName);
        refreshPortableSnapshot(netInfo.hostname);
        void refreshBackupStatus();
        appendLog(
          tx('USB 포터블', 'USB Portable'),
          tx(`${sourceHostName} · \\\\...\\${shareName} 항목을 목록에서 삭제했습니다.`, `Removed ${sourceHostName} · \\\\...\\${shareName} from list.`),
          'success'
        );
        showToast(tx(`포터블 공유 항목(${shareName})을 삭제했습니다.`, `Deleted portable share entry (${shareName}).`));
      } catch {
        showToast(tx('포터블 공유 항목 삭제 중 오류가 발생했습니다.', 'An error occurred while deleting the portable share entry.'));
      }
    },
    [netInfo.hostname, refreshPortableSnapshot, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleOpenBackupModal = useCallback(async () => {
    setBackupModalOpen(true);
    await refreshBackupStatus();
  }, [refreshBackupStatus]);

  const handleCreateManualBackup = useCallback(
    async (reason?: string): Promise<CreateBackupResult> => {
      const res = await shareBridge.createDataBackup({
        trigger: 'manual',
        reason: reason || tx('사용자 수동 백업', 'Manual user backup'),
        hostName: netInfo.hostname,
      });
      await refreshBackupStatus();
      if (res.success && res.snapshot) {
        appendLog(
          tx('자료 백업', 'Data Backup'),
          tx(
            `수동 백업 생성 완료: ${res.snapshot.fileName} (${res.snapshot.reason})`,
            `Created manual backup: ${res.snapshot.fileName} (${res.snapshot.reason})`
          ),
          'success'
        );
        showToast(tx(`백업 폴더에 스냅샷을 저장했습니다: ${res.snapshot.fileName}`, `Saved backup snapshot: ${res.snapshot.fileName}`));
      } else {
        appendLog(
          tx('자료 백업', 'Data Backup'),
          tx(`백업 생성 실패: ${res.error || '알 수 없는 오류'}`, `Backup failed: ${res.error || 'Unknown error'}`),
          'error'
        );
        showToast(res.error || tx('백업 생성 중 오류가 발생했습니다.', 'An error occurred while creating backup.'));
      }
      return res;
    },
    [netInfo.hostname, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleRestoreBackup = useCallback(
    async (backupId: string): Promise<RestoreBackupResult> => {
      const res = await shareBridge.restoreDataBackup(backupId, {
        hostName: netInfo.hostname,
      });
      if (res.success) {
        if (res.portableDocument) {
          setPortableShares(sortPortableEntriesForClient(res.portableDocument.shares, netInfo.hostname));
          setHostPolicySnapshots(res.portableDocument.hostPolicies ? { ...res.portableDocument.hostPolicies } : {});
          setPendingHostActions(res.portableDocument.pendingHostActions ? { ...res.portableDocument.pendingHostActions } : {});
          setTroubleshootTickets(res.portableDocument.troubleshootTickets ? [...res.portableDocument.troubleshootTickets] : []);
        } else {
          refreshPortableSnapshot(netInfo.hostname);
        }
        if (res.portableStatus) {
          setPortableStatus(res.portableStatus);
        }

        const nextProfiles = res.locationProfiles || (await shareBridge.listLocationProfiles()).profiles;
        setLocationProfiles(nextProfiles);

        const prevActive = activeLocationProfileRef.current;
        if (prevActive) {
          const stillThere = nextProfiles.some((p) => p.profileId === prevActive.profileId);
          if (stillThere) {
            const reloaded = await shareBridge.loadLocationProfile(prevActive.profileId);
            setActiveLocationProfile(reloaded.success && reloaded.profile ? reloaded.profile : null);
          } else {
            setActiveLocationProfile(null);
            setLastLocationBatchResult(null);
          }
        }

        await syncAllMatrixAndWizardState({
          netInfoSnap: netInfo,
          policy: policyStatus,
          localShares: shares,
          localMounts: mounts,
          source: 'live_inspect',
          silent: true,
        });
        await refreshBackupStatus();

        const snapLabel = res.restoredSnapshot?.fileName || backupId;
        appendLog(tx('자료 복원', 'Data Restore'), tx(`백업 시점 복원 완료: ${snapLabel}`, `Restored backup snapshot: ${snapLabel}`), 'success');
        showToast(
          tx(
            `선택한 백업(${snapLabel}) 시점으로 포터블 설정·사용장소·티켓을 복원했습니다.`,
            `Restored portable settings, location profiles, and tickets from ${snapLabel}.`
          )
        );
      } else {
        await refreshBackupStatus();
        appendLog(
          tx('자료 복원', 'Data Restore'),
          tx(`백업 복원 실패: ${res.error || '알 수 없는 오류'}`, `Restore failed: ${res.error || 'Unknown error'}`),
          'error'
        );
        showToast(res.error || tx('백업 복원 중 오류가 발생했습니다.', 'An error occurred while restoring backup.'));
      }
      return res;
    },
    [
      netInfo,
      policyStatus,
      shares,
      mounts,
      refreshPortableSnapshot,
      syncAllMatrixAndWizardState,
      refreshBackupStatus,
      appendLog,
      showToast,
      tx,
    ]
  );

  const handleDeleteBackup = useCallback(
    async (backupId: string): Promise<boolean> => {
      const res = await shareBridge.deleteDataBackup(backupId);
      await refreshBackupStatus();
      if (res.success) {
        appendLog(tx('자료 백업', 'Data Backup'), tx(`백업 스냅샷(${backupId}) 삭제 완료`, `Deleted backup snapshot (${backupId})`), 'success');
        showToast(tx('선택한 백업 스냅샷을 삭제했습니다.', 'Deleted selected backup snapshot.'));
        return true;
      }
      appendLog(
        tx('자료 백업', 'Data Backup'),
        tx(`백업 삭제 실패: ${res.error || '알 수 없는 오류'}`, `Backup deletion failed: ${res.error || 'Unknown error'}`),
        'error'
      );
      showToast(res.error || tx('백업 스냅샷 삭제에 실패했습니다.', 'Failed to delete backup snapshot.'));
      return false;
    },
    [refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleOpenBackupFolder = useCallback(async () => {
    const res = await shareBridge.openBackupFolder();
    appendLog(tx('자료 백업', 'Data Backup'), res.message, res.success ? 'success' : 'error');
    showToast(res.message);
  }, [appendLog, showToast, tx]);

  const handleTriggerReboot = useCallback(async () => {
    const res = await shareBridge.requestSystemReboot();
    appendLog(tx('시스템 제어', 'System Control'), res.message, res.success ? 'success' : 'error');
    showToast(res.message);
    return res;
  }, [appendLog, showToast, tx]);

  const handleOpenWindowsUpdate = useCallback(async () => {
    const res = await shareBridge.openWindowsUpdateSettings();
    appendLog('Windows Update', res.message, res.success ? 'success' : 'error');
    showToast(res.message);
  }, [appendLog, showToast]);

  const handleExportLegacyBundle = useCallback(
    async (bundle: LegacyScriptBundle) => {
      const res = await shareBridge.exportLegacyScriptBundle(bundle);
      appendLog(tx('구형 OS 스크립트', 'Legacy OS Script'), res.message, res.success ? 'success' : 'error');
      return res;
    },
    [appendLog, tx]
  );

  const handleBridgeImported = useCallback(async () => {
    setShares(shareBridge.getSavedShares());
    setMounts(shareBridge.getSavedMounts());
    refreshPortableSnapshot(netInfo.hostname);
    appendLog(
      tx('교차 OS 브릿지', 'Cross-OS Bridge'),
      tx('Win 10/11 ↔ Win 7/8 양방향 설정 데이터 동기화 완료', 'Synced bidirectional configuration between Win 10/11 and Win 7/8'),
      'success'
    );
  }, [appendLog, netInfo.hostname, refreshPortableSnapshot, tx]);

  const handleNavigate = (section: AppSection, role?: RoleMode) => {
    setActiveSection(section);
    if (role) setRoleMode(role);
  };

  const handleCreateShare = async (config: HostConfig) => {
    const shareLabel = config.shareName.trim() || 'AhBiShared';
    const folderLabel = config.folderPath.trim() || 'C:\\AhBiShared';
    const jobKey = startProgressJob(
      tx('공유폴더 원클릭 개설', '1-Click Host Share Setup'),
      `${folderLabel} → ${shareLabel} (${config.authMode === 'guest' ? tx('무비밀번호 Guest', 'Passwordless Guest') : tx('보안 계정', 'Secure Account')})`,
      [
        {
          id: 'host-prep',
          title: tx('로컬 네트워크·권한 확인 및 파이프라인 준비', 'Verify local network, permissions & prepare pipeline'),
          detail: tx('현재 호스트 IP, 어댑터 및 관리자 권한 상태를 확인합니다.', 'Checking host IP, adapter, and administrator privileges.'),
          status: 'running',
        },
      ]
    );
    if (!jobKey) return;

    setIsHostExecuting(true);
    let latestSteps: PipelineStep[] = [];
    try {
      const freshNet = await shareBridge.getLocalNetworkInfo();
      setNetInfo(freshNet);
      const res = await shareBridge.runHostOneClick(config, freshNet, (steps) => {
        latestSteps = steps;
        setHostSteps(steps);
        updateProgressSteps(jobKey, steps);
      });
      if (res.success && res.share) {
        const createdLower = res.share.shareName.toLowerCase();
        setExpiryAlerts((prev) => prev.filter((a) => a.shareName.toLowerCase() !== createdLower));
        const savedSharesNow = shareBridge.getSavedShares();
        setShares(savedSharesNow);
        let latestPol: OsNetworkPolicyStatus | null = policyStatus;
        try {
          latestPol = await shareBridge.inspectOsNetworkPolicy(freshNet);
          setPolicyStatus(latestPol);
        } catch {}
        await syncAllMatrixAndWizardState({
          netInfoSnap: freshNet,
          policy: latestPol,
          localShares: savedSharesNow,
          source: 'share_retry',
          justCreatedShareNames: [res.share.shareName],
        });
        try {
          const updatedPeers = await shareBridge.scanLanPeers(freshNet);
          setPeers(updatedPeers);
        } catch {}
        const syncNote =
          res.portableStatus && !res.portableStatus.writable
            ? tx(' (주의: USB 폴더가 읽기 전용이라 파일에 저장되지 않았습니다)', ' (Note: USB folder is read-only; not saved to file)')
            : tx(' · USB 포터블 파일 자동 동기화 완료', ' · USB portable file auto-synced');
        appendLog(
          tx('메인 PC', 'Main PC'),
          tx(`공유폴더(${res.share.shareName}) 개설 및 연결 코드 생성 완료${syncNote}`, `Created share (${res.share.shareName}) & connection code${syncNote}`),
          'success'
        );
        showToast(
          res.portableStatus && !res.portableStatus.writable
            ? tx(`'${res.share.shareName}' 개설 완료 (USB 읽기 전용으로 파일 동기화 건너뜀)`, `Created '${res.share.shareName}' (USB read-only; file sync skipped)`)
            : tx(`공유폴더 '${res.share.shareName}' 개설 및 USB 포터블 파일 저장이 완료되었습니다.`, `Created share '${res.share.shareName}' and saved to USB portable file.`)
        );
        completeProgressJob(
          jobKey,
          tx(`공유폴더 '${res.share.shareName}' 개설 완료 (${res.share.uncPath})`, `Share '${res.share.shareName}' created (${res.share.uncPath})`),
          res.steps
        );
      } else {
        const failedStep = res.steps.find((s) => s.status === 'error');
        const errMsg = failedStep?.error || tx('공유폴더 구성 중 일부 단계에서 오류가 발생했습니다.', 'An error occurred in one or more share setup steps.');
        appendLog(tx('메인 PC', 'Main PC'), tx(`공유폴더(${config.shareName}) 구성 중 오류가 발생했습니다.`, `Error configuring share (${config.shareName}).`), 'error');
        showToast(tx('공유폴더 구성 중 일부 단계에서 오류가 발생했습니다.', 'An error occurred while configuring the share folder.'));
        void captureTroubleshootFailure({
          originRole: 'host',
          netInfoSnap: freshNet,
          errorMessage: errMsg,
          shareName: config.shareName,
          folderPath: config.folderPath,
          authMode: config.authMode,
        });
        failProgressJob(jobKey, errMsg, res.steps);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
      appendLog(tx('메인 PC', 'Main PC'), tx(`공유폴더 구성 예외: ${msg}`, `Share setup exception: ${msg}`), 'error');
      showToast(tx('공유폴더 구성 중 예외가 발생했습니다.', 'An exception occurred while configuring the share folder.'));
      void captureTroubleshootFailure({
        originRole: 'host',
        netInfoSnap: netInfo,
        errorMessage: msg,
        shareName: config.shareName,
        folderPath: config.folderPath,
        authMode: config.authMode,
      });
      failProgressJob(jobKey, msg, latestSteps);
    } finally {
      setIsHostExecuting(false);
    }
  };

  const handleRemoveShare = async (shareName: string) => {
    const step1: PipelineStep = {
      id: 'rm-share',
      title: tx(`SMB 공유 '${shareName}' 해제 실행`, `Remove SMB share '${shareName}'`),
      detail: tx('Windows 공유 목록에서 해당 공유 리소스를 제거합니다.', 'Removing this share resource from the Windows share list.'),
      status: 'running',
    };
    const step2: PipelineStep = {
      id: 'rm-sync',
      title: tx('USB 포터블 기록 및 LAN 피어 목록 갱신', 'Update USB portable log & LAN peer list'),
      detail: tx('활성 공유 목록과 포터블 설정 파일을 동기화합니다.', 'Syncing active share list with portable configuration file.'),
      status: 'idle',
    };
    const jobKey = startProgressJob(tx('공유폴더 공유 해제', 'Remove Share Folder'), shareName, [step1, step2]);
    if (!jobKey) return;

    const t0 = performance.now();
    try {
      const updated = await shareBridge.removeHostShare(shareName, netInfo);
      const rmDuration = Math.round(performance.now() - t0);
      updateProgressSteps(jobKey, [
        { ...step1, status: 'success', durationMs: rmDuration },
        { ...step2, status: 'running' },
      ]);

      const t1 = performance.now();
      const removedLower = shareName.toLowerCase();
      setExpiryAlerts((prev) => prev.filter((a) => a.shareName.toLowerCase() !== removedLower));
      setShares(updated);
      refreshPortableSnapshot(netInfo.hostname);
      try {
        const updatedPeers = await shareBridge.scanLanPeers(netInfo);
        setPeers(updatedPeers);
      } catch {}
      appendLog(tx('메인 PC', 'Main PC'), tx(`공유폴더 '${shareName}' 공유 해제 및 USB 포터블 기록 갱신`, `Unshared '${shareName}' and updated USB portable records`), 'success');
      showToast(tx(`'${shareName}' 공유가 해제되었습니다.`, `Unshared '${shareName}'.`));
      completeProgressJob(jobKey, tx(`'${shareName}' 공유폴더가 정상적으로 해제되었습니다.`, `Share '${shareName}' has been removed.`), [
        { ...step1, status: 'success', durationMs: rmDuration },
        { ...step2, status: 'success', durationMs: Math.round(performance.now() - t1) },
      ]);
    } catch (err) {
      const reason = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
      appendLog(tx('메인 PC', 'Main PC'), tx(`공유폴더 '${shareName}' 해제 실패: ${reason}`, `Failed to unshare '${shareName}': ${reason}`), 'error');
      showToast(tx(`'${shareName}' 공유 해제 실패: ${reason}`, `Failed to unshare '${shareName}': ${reason}`));
      failProgressJob(jobKey, reason, [
        { ...step1, status: 'error', durationMs: Math.round(performance.now() - t0), error: reason },
        step2,
      ]);
    }
  };

  const handleScanLan = async () => {
    if (refreshTabInFlightRef.current) return;
    setIsScanning(true);
    try {
      const freshNet = await shareBridge.getLocalNetworkInfo();
      setNetInfo(freshNet);
      const found = await shareBridge.scanLanPeers(freshNet);
      setPeers(found);
      appendLog(tx('클라이언트 PC', 'Client PC'), tx(`LAN 탐색 완료 (${found.length}대 호스트 발견)`, `LAN scan complete (${found.length} host(s) found)`), 'success');
    } catch (err) {
      const reason = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
      appendLog(tx('클라이언트 PC', 'Client PC'), tx(`LAN 탐색 실패: ${reason}`, `LAN scan failed: ${reason}`), 'error');
      showToast(tx('LAN 탐색 중 오류가 발생했습니다.', 'An error occurred during LAN scan.'));
    } finally {
      setIsScanning(false);
    }
  };

  const handleConnectClient = async (config: ClientTargetConfig) => {
    const jobKey = startProgressJob(
      tx('네트워크 드라이브 원클릭 연결', '1-Click Network Drive Mount'),
      `\\\\${config.targetHost.trim()}\\${config.shareName.trim()} → ${config.driveLetter}`,
      [
        {
          id: 'cli-prep',
          title: tx('클라이언트 네트워크·자격 증명 파이프라인 초기화', 'Initialize client network & credential pipeline'),
          detail: tx('대상 호스트 연결 단계 구성을 준비합니다.', 'Preparing connection steps for the target host.'),
          status: 'running',
        },
      ]
    );
    if (!jobKey) return;

    setIsClientConnecting(true);
    let latestSteps: PipelineStep[] = [];
    try {
      const rawTgtLower = config.targetHost.trim().toLowerCase();
      const matchedPeerHost = peersRef.current.find(
        (p) => p.ipAddress.trim().toLowerCase() === rawTgtLower || p.hostName.trim().toLowerCase() === rawTgtLower
      )?.hostName;
      const matchedPortableHost = portableSharesRef.current.find(
        (s) =>
          (s.sourceIp || '').trim().toLowerCase() === rawTgtLower ||
          (s.sourceHostName || '').trim().toLowerCase() === rawTgtLower
      )?.sourceHostName;
      const matchedSnapHost = Object.values(hostPolicySnapshots).find(
        (h) =>
          (h.sourceIp || '').trim().toLowerCase() === rawTgtLower ||
          h.hostName.trim().toLowerCase() === rawTgtLower
      )?.hostName;
      const resolvedHostAlias = (
        config.targetHostName ||
        matchedPeerHost ||
        matchedPortableHost ||
        matchedSnapHost ||
        ''
      ).trim();
      const enrichedConfig: ClientTargetConfig =
        resolvedHostAlias && resolvedHostAlias.toLowerCase() !== rawTgtLower
          ? { ...config, targetHostName: resolvedHostAlias }
          : config;

      const res = await shareBridge.runClientOneClick(
        enrichedConfig,
        (steps) => {
          latestSteps = steps;
          setClientSteps(steps);
          updateProgressSteps(jobKey, steps);
        },
        netInfo.osEra
      );
      if (res.success && res.mount) {
        const savedMountsNow = shareBridge.getSavedMounts();
        setMounts(savedMountsNow);
        let latestPol: OsNetworkPolicyStatus | null = policyStatus;
        try {
          latestPol = await shareBridge.inspectOsNetworkPolicy(netInfo);
          setPolicyStatus(latestPol);
        } catch {}
        await syncAllMatrixAndWizardState({
          netInfoSnap: netInfo,
          policy: latestPol,
          localMounts: savedMountsNow,
          source: 'mount_retry',
          justMountedTargets: [{ targetHost: config.targetHost, shareName: config.shareName }],
        });
        appendLog(tx('클라이언트 PC', 'Client PC'), tx(`${res.mount.uncPath} → ${res.mount.driveLetter} 연결 완료`, `Connected ${res.mount.uncPath} -> ${res.mount.driveLetter}`), 'success');
        showToast(tx(`${res.mount.driveLetter} 드라이브가 성공적으로 연결되었습니다.`, `Drive ${res.mount.driveLetter} connected successfully.`));
        completeProgressJob(
          jobKey,
          tx(`${res.mount.uncPath} → ${res.mount.driveLetter} 드라이브 연결 완료`, `Connected ${res.mount.uncPath} -> ${res.mount.driveLetter}`),
          res.steps
        );
      } else {
        const failedStep = res.steps.find((s) => s.status === 'error');
        const errMsg = failedStep?.error || tx('네트워크 드라이브 연결에 실패했습니다. 원인 안내를 확인하세요.', 'Failed to connect network drive. Check the troubleshooting guide.');
        appendLog(tx('클라이언트 PC', 'Client PC'), tx(`\\\\${config.targetHost}\\${config.shareName} 연결 실패`, `Failed to connect \\\\${config.targetHost}\\${config.shareName}`), 'error');
        showToast(tx('연결에 실패했습니다. 파이프라인 단계 오류를 확인하세요.', 'Connection failed. Check the pipeline step error details.'));
        void captureTroubleshootFailure({
          originRole: 'client',
          netInfoSnap: netInfo,
          errorMessage: errMsg,
          targetHost: config.targetHost,
          shareName: config.shareName,
          driveLetter: config.driveLetter,
          authMode: config.authMode,
        });
        failProgressJob(jobKey, errMsg, res.steps);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
      appendLog(tx('클라이언트 PC', 'Client PC'), tx(`연결 예외: ${msg}`, `Connection exception: ${msg}`), 'error');
      showToast(tx('연결 실행 중 예외가 발생했습니다.', 'An exception occurred while connecting.'));
      void captureTroubleshootFailure({
        originRole: 'client',
        netInfoSnap: netInfo,
        errorMessage: msg,
        targetHost: config.targetHost,
        shareName: config.shareName,
        driveLetter: config.driveLetter,
        authMode: config.authMode,
      });
      failProgressJob(jobKey, msg, latestSteps);
    } finally {
      setIsClientConnecting(false);
    }
  };

  const handleCreateLegacyHostShare = async (config: HostConfig, targetOs: LegacyTargetOs) => {
    const osTag = targetOs === 'win7' ? 'Win 7(SMB 2.1)' : 'Win 8/8.1(SMB 3.0)';
    const bridgeStepId = 'legacy-bridge-host';
    const initialBridgeStep: PipelineStep = {
      id: bridgeStepId,
      title: tx(`${osTag} 호환 브릿지 정책 정렬 및 사전 스냅샷 백업`, `Align ${osTag} compatibility bridge & capture snapshot`),
      detail: tx('SMB 비암호화 접근 허용 · 서명 완화 · NTLMv2 고정 · 스냅샷 저장', 'Allow unencrypted SMB · Relax signing · Pin NTLMv2 · Save snapshot'),
      status: 'running',
    };
    const jobKey = startProgressJob(
      tx(`구형 OS 메인 공유 개설 (${osTag})`, `Legacy OS Host Share Setup (${osTag})`),
      `${config.folderPath || 'C:\\AhBiShared'} → ${config.shareName || 'AhBiShared'}`,
      [initialBridgeStep]
    );
    if (!jobKey) return;

    setIsHostExecuting(true);
    setLegacyHostSteps([initialBridgeStep]);
    let latestSteps: PipelineStep[] = [initialBridgeStep];

    try {
      const freshNet = await shareBridge.getLocalNetworkInfo();
      setNetInfo(freshNet);
      const t0 = performance.now();
      const bridgeRes = await shareBridge.applyOsCompatibilityPatch('legacy_bridge_compat', freshNet);
      const bridgeStep: PipelineStep = {
        id: bridgeStepId,
        title: tx(`${osTag} 호환 브릿지 정책 정렬 및 사전 스냅샷 백업`, `Align ${osTag} compatibility bridge & capture snapshot`),
        detail: bridgeRes.summary,
        status: bridgeRes.success ? 'success' : 'error',
        durationMs: Math.round(performance.now() - t0),
        output: bridgeRes.success ? bridgeRes.rebootJudgment.title : undefined,
        error: bridgeRes.success ? undefined : bridgeRes.summary,
      };
      setLastPatchResult(bridgeRes);
      setPolicyStatus(bridgeRes.updatedPolicy);
      setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
      latestSteps = [bridgeStep];
      setLegacyHostSteps(latestSteps);
      updateProgressSteps(jobKey, latestSteps);

      if (!bridgeRes.success) {
        appendLog(tx('구형 OS 메인', 'Legacy OS Host'), tx(`브릿지 정책 적용 실패: ${bridgeRes.summary}`, `Bridge policy failed: ${bridgeRes.summary}`), 'error');
        showToast(tx('구형 OS 호환 브릿지 적용에 실패했습니다.', 'Failed to apply legacy OS compatibility bridge.'));
        void captureTroubleshootFailure({
          originRole: 'host',
          netInfoSnap: freshNet,
          errorMessage: bridgeRes.summary,
          shareName: config.shareName,
          folderPath: config.folderPath,
          authMode: config.authMode,
          isLegacyOs: true,
        });
        failProgressJob(jobKey, bridgeRes.summary, latestSteps);
        return;
      }

      const shareRes = await shareBridge.runHostOneClick(config, freshNet, (steps) => {
        latestSteps = [bridgeStep, ...steps];
        setHostSteps(steps);
        setLegacyHostSteps(latestSteps);
        updateProgressSteps(jobKey, latestSteps);
      });

      if (shareRes.success && shareRes.share) {
        const createdLower = shareRes.share.shareName.toLowerCase();
        setExpiryAlerts((prev) => prev.filter((a) => a.shareName.toLowerCase() !== createdLower));
        const savedSharesNow = shareBridge.getSavedShares();
        setShares(savedSharesNow);
        let latestPol: OsNetworkPolicyStatus | null = bridgeRes.updatedPolicy;
        try {
          latestPol = await shareBridge.inspectOsNetworkPolicy(freshNet);
          setPolicyStatus(latestPol);
        } catch {}
        await syncAllMatrixAndWizardState({
          netInfoSnap: freshNet,
          policy: latestPol,
          localShares: savedSharesNow,
          source: 'share_retry',
          justCreatedShareNames: [shareRes.share.shareName],
        });
        try {
          const updatedPeers = await shareBridge.scanLanPeers(freshNet);
          setPeers(updatedPeers);
        } catch {}
        const syncNote =
          shareRes.portableStatus && !shareRes.portableStatus.writable
            ? tx(' (주의: USB 폴더가 읽기 전용이라 파일에 저장되지 않았습니다)', ' (Note: USB folder is read-only; not saved to file)')
            : tx(' · USB 포터블 파일 자동 동기화 완료', ' · USB portable file auto-synced');
        appendLog(
          tx('구형 OS 메인', 'Legacy OS Host'),
          tx(`${osTag} 브릿지 + 공유폴더(${shareRes.share.shareName}) 통합 원클릭 개설 완료${syncNote}`, `Completed ${osTag} bridge + share (${shareRes.share.shareName}) setup${syncNote}`),
          'success'
        );
        showToast(
          shareRes.portableStatus && !shareRes.portableStatus.writable
            ? tx(`${osTag} 호환 공유폴더 '${shareRes.share.shareName}' 개설 완료 (USB 읽기 전용으로 파일 동기화 건너뜀)`, `Created ${osTag} share '${shareRes.share.shareName}' (USB read-only; file sync skipped)`)
            : tx(`${osTag} 호환 공유폴더 '${shareRes.share.shareName}' 개설을 완료했습니다.`, `Created ${osTag} compatible share '${shareRes.share.shareName}'.`)
        );
        completeProgressJob(
          jobKey,
          tx(`${osTag} 호환 공유폴더 '${shareRes.share.shareName}' 통합 개설 완료`, `Completed ${osTag} share '${shareRes.share.shareName}' setup`),
          [bridgeStep, ...shareRes.steps]
        );
      } else {
        const failedStep = shareRes.steps.find((s) => s.status === 'error');
        const errMsg = failedStep?.error || tx('공유폴더 개설 단계에서 오류가 발생했습니다.', 'An error occurred while creating the share.');
        appendLog(tx('구형 OS 메인', 'Legacy OS Host'), tx(`공유폴더(${config.shareName}) 개설 중 오류 발생`, `Error creating share (${config.shareName})`), 'error');
        showToast(tx('공유폴더 개설 단계에서 오류가 발생했습니다.', 'An error occurred while creating the share folder.'));
        void captureTroubleshootFailure({
          originRole: 'host',
          netInfoSnap: freshNet,
          errorMessage: errMsg,
          shareName: config.shareName,
          folderPath: config.folderPath,
          authMode: config.authMode,
          isLegacyOs: true,
        });
        failProgressJob(jobKey, errMsg, [bridgeStep, ...shareRes.steps]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
      const errSteps = latestSteps.map((s) => (s.status === 'running' ? { ...s, status: 'error' as const, error: msg } : s));
      setLegacyHostSteps(errSteps);
      appendLog(tx('구형 OS 메인', 'Legacy OS Host'), tx(`통합 개설 예외: ${msg}`, `Setup exception: ${msg}`), 'error');
      showToast(tx(`구형 OS 메인 개설 실패: ${msg}`, `Legacy OS host setup failed: ${msg}`));
      void captureTroubleshootFailure({
        originRole: 'host',
        netInfoSnap: netInfo,
        errorMessage: msg,
        shareName: config.shareName,
        folderPath: config.folderPath,
        authMode: config.authMode,
        isLegacyOs: true,
      });
      failProgressJob(jobKey, msg, errSteps);
    } finally {
      setIsHostExecuting(false);
    }
  };

  const handleConnectLegacyClient = async (config: ClientTargetConfig, targetOs: LegacyTargetOs) => {
    const osTag = targetOs === 'win7' ? 'Win 7(SMB 2.1)' : 'Win 8/8.1(SMB 3.0)';
    const isGuestClientMode = config.authMode === 'guest';
    const bridgeStepId = 'legacy-bridge-client';
    const initialBridgeStep: PipelineStep = {
      id: bridgeStepId,
      title: isGuestClientMode
        ? tx(`${osTag} 호환 브릿지 정렬 및 사전 스냅샷 백업`, `Align ${osTag} compatibility bridge & capture snapshot`)
        : tx(`${osTag} 보안 계정 클라이언트 스냅샷 백업 및 정책 준비`, `${osTag} Secure Account snapshot & policy prep`),
      detail: isGuestClientMode
        ? tx('게스트 로그온 허용 · 서명 완화 · NTLMv2 고정 · 스냅샷 저장', 'Allow guest logon · Relax signing · Pin NTLMv2 · Save snapshot')
        : tx('사전 스냅샷 저장 · 보안 계정 모드(로컬 Guest 계정 개방 생략)', 'Save snapshot · Secure Account mode (skips local Guest unlock)'),
      status: 'running',
    };
    const jobKey = startProgressJob(
      tx(`구형 OS 클라이언트 연결 (${osTag})`, `Legacy OS Client Connect (${osTag})`),
      `\\\\${config.targetHost.trim()}\\${config.shareName.trim()} → ${config.driveLetter}`,
      [initialBridgeStep]
    );
    if (!jobKey) return;

    setIsClientConnecting(true);
    setLegacyClientSteps([initialBridgeStep]);
    let latestSteps: PipelineStep[] = [initialBridgeStep];

    try {
      const freshNet = await shareBridge.getLocalNetworkInfo();
      setNetInfo(freshNet);
      const t0 = performance.now();
      let bridgeStep: PipelineStep;

      if (isGuestClientMode) {
        const bridgeRes = await shareBridge.applyOsCompatibilityPatch('legacy_bridge_compat', freshNet);
        bridgeStep = {
          id: bridgeStepId,
          title: initialBridgeStep.title,
          detail: bridgeRes.summary,
          status: bridgeRes.success ? 'success' : 'error',
          durationMs: Math.round(performance.now() - t0),
          output: bridgeRes.success ? bridgeRes.rebootJudgment.title : undefined,
          error: bridgeRes.success ? undefined : bridgeRes.summary,
        };
        setLastPatchResult(bridgeRes);
        setPolicyStatus(bridgeRes.updatedPolicy);
        setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
        latestSteps = [bridgeStep];
        setLegacyClientSteps(latestSteps);
        updateProgressSteps(jobKey, latestSteps);

        if (!bridgeRes.success) {
          appendLog(tx('구형 OS 클라이언트', 'Legacy OS Client'), tx(`브릿지 정렬 실패: ${bridgeRes.summary}`, `Bridge alignment failed: ${bridgeRes.summary}`), 'error');
          showToast(tx('구형 OS 호환 브릿지 정렬에 실패했습니다.', 'Failed to align legacy OS compatibility bridge.'));
          void captureTroubleshootFailure({
            originRole: 'client',
            netInfoSnap: freshNet,
            errorMessage: bridgeRes.summary,
            targetHost: config.targetHost,
            shareName: config.shareName,
            driveLetter: config.driveLetter,
            authMode: config.authMode,
            isLegacyOs: true,
          });
          failProgressJob(jobKey, bridgeRes.summary, latestSteps);
          return;
        }
      } else {
        const snap = await shareBridge.ensureLegacyRollbackSnapshot(freshNet);
        setLegacyRollbackSnapshot(snap);
        bridgeStep = {
          id: bridgeStepId,
          title: initialBridgeStep.title,
          detail: tx(
            '원복 스냅샷을 저장했으며, 로컬 Guest(*-501) 개방 없이 클라이언트 서명·NTLMv2 정책만 정렬합니다.',
            'Saved rollback snapshot; aligning client signing & NTLMv2 policies without unlocking local Guest (*-501).'
          ),
          status: 'success',
          durationMs: Math.round(performance.now() - t0),
          output: snap ? tx(`스냅샷 저장 완료 (${snap.capturedAt})`, `Snapshot saved (${snap.capturedAt})`) : tx('보안 계정 모드 준비 완료', 'Secure Account mode ready'),
        };
        latestSteps = [bridgeStep];
        setLegacyClientSteps(latestSteps);
        updateProgressSteps(jobKey, latestSteps);
      }

      const rawTgtLower = config.targetHost.trim().toLowerCase();
      const matchedPeerHost = peersRef.current.find(
        (p) => p.ipAddress.trim().toLowerCase() === rawTgtLower || p.hostName.trim().toLowerCase() === rawTgtLower
      )?.hostName;
      const matchedPortableHost = portableSharesRef.current.find(
        (s) =>
          (s.sourceIp || '').trim().toLowerCase() === rawTgtLower ||
          (s.sourceHostName || '').trim().toLowerCase() === rawTgtLower
      )?.sourceHostName;
      const matchedSnapHost = Object.values(hostPolicySnapshots).find(
        (h) =>
          (h.sourceIp || '').trim().toLowerCase() === rawTgtLower ||
          h.hostName.trim().toLowerCase() === rawTgtLower
      )?.hostName;
      const resolvedHostAlias = (
        config.targetHostName ||
        matchedPeerHost ||
        matchedPortableHost ||
        matchedSnapHost ||
        ''
      ).trim();
      const enrichedLegacyConfig: ClientTargetConfig =
        resolvedHostAlias && resolvedHostAlias.toLowerCase() !== rawTgtLower
          ? { ...config, targetHostName: resolvedHostAlias }
          : config;

      const mountRes = await shareBridge.runClientOneClick(
        enrichedLegacyConfig,
        (steps) => {
          latestSteps = [bridgeStep, ...steps];
          setClientSteps(steps);
          setLegacyClientSteps(latestSteps);
          updateProgressSteps(jobKey, latestSteps);
        },
        freshNet.osEra
      );

      if (mountRes.success && mountRes.mount) {
        const savedMountsNow = shareBridge.getSavedMounts();
        setMounts(savedMountsNow);
        let latestPol: OsNetworkPolicyStatus | null = policyStatus;
        try {
          latestPol = await shareBridge.inspectOsNetworkPolicy(freshNet);
          setPolicyStatus(latestPol);
        } catch {}
        await syncAllMatrixAndWizardState({
          netInfoSnap: freshNet,
          policy: latestPol,
          localMounts: savedMountsNow,
          source: 'mount_retry',
          justMountedTargets: [{ targetHost: config.targetHost, shareName: config.shareName }],
        });
        appendLog(
          tx('구형 OS 클라이언트', 'Legacy OS Client'),
          tx(`${osTag} 브릿지 + ${mountRes.mount.uncPath} → ${mountRes.mount.driveLetter} 통합 연결 완료`, `Connected ${osTag} bridge + ${mountRes.mount.uncPath} -> ${mountRes.mount.driveLetter}`),
          'success'
        );
        showToast(tx(`${mountRes.mount.driveLetter} 드라이브가 구형 OS 호환 모드로 연결되었습니다.`, `Drive ${mountRes.mount.driveLetter} mounted in legacy OS compatibility mode.`));
        completeProgressJob(
          jobKey,
          tx(`${osTag} 호환 모드 ${mountRes.mount.uncPath} → ${mountRes.mount.driveLetter} 연결 완료`, `${osTag} mode connected ${mountRes.mount.uncPath} -> ${mountRes.mount.driveLetter}`),
          [bridgeStep, ...mountRes.steps]
        );
      } else {
        const failedStep = mountRes.steps.find((s) => s.status === 'error');
        const errMsg = failedStep?.error || tx('구형 OS 클라이언트 드라이브 연결에 실패했습니다.', 'Failed to mount legacy OS client drive.');
        appendLog(tx('구형 OS 클라이언트', 'Legacy OS Client'), tx(`\\\\${config.targetHost}\\${config.shareName} 연결 실패`, `Failed to connect \\\\${config.targetHost}\\${config.shareName}`), 'error');
        showToast(tx('클라이언트 연결에 실패했습니다. 파이프라인 처방 가이드를 확인하세요.', 'Client connection failed. Check the pipeline troubleshooting guide.'));
        void captureTroubleshootFailure({
          originRole: 'client',
          netInfoSnap: freshNet,
          errorMessage: errMsg,
          targetHost: config.targetHost,
          shareName: config.shareName,
          driveLetter: config.driveLetter,
          authMode: config.authMode,
          isLegacyOs: true,
        });
        failProgressJob(jobKey, errMsg, [bridgeStep, ...mountRes.steps]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
      const errSteps = latestSteps.map((s) => (s.status === 'running' ? { ...s, status: 'error' as const, error: msg } : s));
      setLegacyClientSteps(errSteps);
      appendLog(tx('구형 OS 클라이언트', 'Legacy OS Client'), tx(`통합 연결 예외: ${msg}`, `Connection exception: ${msg}`), 'error');
      showToast(tx(`구형 OS 클라이언트 연결 실패: ${msg}`, `Legacy OS client connection failed: ${msg}`));
      void captureTroubleshootFailure({
        originRole: 'client',
        netInfoSnap: netInfo,
        errorMessage: msg,
        targetHost: config.targetHost,
        shareName: config.shareName,
        driveLetter: config.driveLetter,
        authMode: config.authMode,
        isLegacyOs: true,
      });
      failProgressJob(jobKey, msg, errSteps);
    } finally {
      setIsClientConnecting(false);
    }
  };

  const handleUnmount = async (driveLetter: string) => {
    const step1: PipelineStep = {
      id: 'unmount-drive',
      title: tx(`${driveLetter} 네트워크 드라이브 연결 해제`, `Disconnect ${driveLetter} network drive`),
      detail: tx('SMB 매핑 및 해당 드라이브 세션을 안전하게 종료합니다.', 'Safely terminating SMB mapping and drive session.'),
      status: 'running',
    };
    const step2: PipelineStep = {
      id: 'unmount-sync',
      title: tx('연결 드라이브 목록 동기화', 'Sync mounted drive list'),
      detail: tx('현재 로컬 드라이브 상태와 저장 목록을 갱신합니다.', 'Updating local drive status and saved list.'),
      status: 'idle',
    };
    const jobKey = startProgressJob(tx('네트워크 드라이브 연결 해제', 'Disconnect Network Drive'), driveLetter, [step1, step2]);
    if (!jobKey) return;

    const t0 = performance.now();
    try {
      const updated = await shareBridge.unmountDrive(driveLetter);
      const umDuration = Math.round(performance.now() - t0);
      setMounts(updated);
      appendLog(tx('클라이언트 PC', 'Client PC'), tx(`${driveLetter} 드라이브 연결 해제`, `Disconnected drive ${driveLetter}`), 'success');
      showToast(tx(`${driveLetter} 드라이브 연결이 해제되었습니다.`, `Drive ${driveLetter} disconnected.`));
      completeProgressJob(jobKey, tx(`${driveLetter} 드라이브 연결이 해제되었습니다.`, `Drive ${driveLetter} disconnected.`), [
        { ...step1, status: 'success', durationMs: umDuration },
        { ...step2, status: 'success', durationMs: 20 },
      ]);
    } catch (err) {
      const reason = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
      appendLog(tx('클라이언트 PC', 'Client PC'), tx(`${driveLetter} 드라이브 해제 실패: ${reason}`, `Failed to disconnect drive ${driveLetter}: ${reason}`), 'error');
      showToast(tx(`${driveLetter} 드라이브 해제 실패: ${reason}`, `Failed to disconnect ${driveLetter}: ${reason}`));
      failProgressJob(jobKey, reason, [
        { ...step1, status: 'error', durationMs: Math.round(performance.now() - t0), error: reason },
        step2,
      ]);
    }
  };

  const offlineRecoveryPlans = React.useMemo(
    () =>
      shareBridge.buildOfflineDriveRecoveryPlans(mounts, {
        netInfo,
        activeLocationProfile,
        portableShares,
        activeShares: shares,
        peers,
      }),
    [mounts, netInfo, activeLocationProfile, portableShares, shares, peers]
  );

  const handleRecoverSingleDrive = useCallback(
    async (driveLetter: string) => {
      const targetMount = mounts.find(
        (m) => m.driveLetter.toUpperCase() === driveLetter.toUpperCase() && m.status === 'disconnected'
      );
      if (!targetMount) return;

      const jobKey = startProgressJob(
        tx(`끊긴 드라이브 복구 (${targetMount.driveLetter})`, `Recover Disconnected Drive (${targetMount.driveLetter})`),
        targetMount.uncPath,
        [
          {
            id: 'recover-prep',
            title: tx('저장된 자격 증명 확인 및 재연결 준비', 'Verify cached credentials & prepare reconnect'),
            detail: tx(`${targetMount.driveLetter} (${targetMount.uncPath}) 상태를 점검합니다.`, `Inspecting ${targetMount.driveLetter} (${targetMount.uncPath}).`),
            status: 'running',
          },
        ]
      );
      if (!jobKey) return;

      setIsRecoveringDrives(true);
      setRecoveringDriveLetter(targetMount.driveLetter);
      let latestSteps: PipelineStep[] = [];
      try {
        const res = await shareBridge.recoverDisconnectedDrive(
          targetMount,
          {
            netInfo,
            activeLocationProfile,
            portableShares,
            activeShares: shares,
            peers,
          },
          (steps) => {
            latestSteps = steps;
            setClientSteps(steps);
            updateProgressSteps(jobKey, steps);
          },
          netInfo.osEra
        );

        const savedMountsNow = shareBridge.getSavedMounts();
        setMounts(savedMountsNow);

        if (res.success && res.mount) {
          await syncAllMatrixAndWizardState({
            netInfoSnap: netInfo,
            policy: policyStatus,
            localMounts: savedMountsNow,
            source: 'mount_retry',
            justMountedTargets: [{ targetHost: res.mount.targetHost, shareName: res.mount.shareName }],
          });
          appendLog(
            tx('드라이브 복구', 'Drive Recovery'),
            tx(`${res.mount.driveLetter} (${res.mount.uncPath}) 재연결 완료`, `Reconnected ${res.mount.driveLetter} (${res.mount.uncPath})`),
            'success'
          );
          showToast(tx(`${res.mount.driveLetter} 드라이브를 다시 연결했습니다.`, `Reconnected drive ${res.mount.driveLetter}.`));
          completeProgressJob(
            jobKey,
            tx(`${res.mount.driveLetter} 드라이브 복구 완료`, `Drive ${res.mount.driveLetter} recovered`),
            res.steps
          );
        } else {
          const errMsg =
            res.error ||
            tx(`${targetMount.driveLetter} 드라이브 재연결에 실패했습니다.`, `Failed to reconnect ${targetMount.driveLetter}.`);
          appendLog(tx('드라이브 복구', 'Drive Recovery'), errMsg, 'error');
          showToast(errMsg);
          void captureTroubleshootFailure({
            originRole: 'client',
            netInfoSnap: netInfo,
            errorMessage: errMsg,
            targetHost: targetMount.targetHost,
            shareName: targetMount.shareName,
            driveLetter: targetMount.driveLetter,
            authMode: targetMount.authMode,
          });
          failProgressJob(jobKey, errMsg, res.steps.length > 0 ? res.steps : latestSteps);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        appendLog(tx('드라이브 복구', 'Drive Recovery'), msg, 'error');
        showToast(msg);
        failProgressJob(jobKey, msg, latestSteps);
      } finally {
        setIsRecoveringDrives(false);
        setRecoveringDriveLetter(null);
      }
    },
    [
      mounts,
      netInfo,
      activeLocationProfile,
      portableShares,
      shares,
      peers,
      policyStatus,
      startProgressJob,
      updateProgressSteps,
      completeProgressJob,
      failProgressJob,
      syncAllMatrixAndWizardState,
      appendLog,
      showToast,
      captureTroubleshootFailure,
      tx,
    ]
  );

  const handleRecoverAllOfflineDrives = useCallback(async () => {
    const readyPlans = offlineRecoveryPlans.filter((p) => p.readiness === 'ready');
    if (readyPlans.length === 0) {
      showToast(
        tx(
          '자동 재연결 가능한 오프라인 드라이브가 없습니다. (암호 입력 또는 대역 변경 확인 필요)',
          'No offline drives are ready for automatic reconnection (password entry or subnet check required).'
        )
      );
      return;
    }

    const batchSteps: PipelineStep[] = readyPlans.map((p) => ({
      id: `recover-all-${p.driveLetter.replace(':', '')}`,
      title: tx(`[재연결] ${p.driveLetter} → ${p.uncPath}`, `[Reconnect] ${p.driveLetter} -> ${p.uncPath}`),
      detail: tx('대기 중', 'Waiting'),
      status: 'idle' as const,
    }));

    const jobKey = startProgressJob(
      tx(`끊긴 드라이브 일괄 복구 (${readyPlans.length}건)`, `Batch Recover Offline Drives (${readyPlans.length})`),
      readyPlans.map((p) => p.driveLetter).join(', '),
      batchSteps
    );
    if (!jobKey) return;

    setIsRecoveringDrives(true);
    setRecoveringDriveLetter(null);
    let okCount = 0;
    let failCount = 0;
    const mountedTargets: Array<{ targetHost: string; shareName: string }> = [];

    try {
      for (let i = 0; i < readyPlans.length; i++) {
        const plan = readyPlans[i];
        const driveMount = mounts.find(
          (m) => m.driveLetter.toUpperCase() === plan.driveLetter.toUpperCase() && m.status === 'disconnected'
        );
        if (!driveMount) continue;

        const t0 = performance.now();
        batchSteps[i] = {
          ...batchSteps[i],
          status: 'running',
          detail: tx('SMB 연결 및 드라이브 매핑 재시도 중...', 'Retrying SMB connection & drive mapping...'),
        };
        updateProgressSteps(jobKey, batchSteps.map((s) => ({ ...s })));

        const res = await shareBridge.recoverDisconnectedDrive(
          driveMount,
          {
            netInfo,
            activeLocationProfile,
            portableShares,
            activeShares: shares,
            peers,
          },
          (subSteps) => {
            setClientSteps(subSteps);
            const activeSub = subSteps.find((s) => s.status === 'running') || subSteps[subSteps.length - 1];
            if (activeSub) {
              batchSteps[i] = { ...batchSteps[i], detail: activeSub.title };
              updateProgressSteps(jobKey, batchSteps.map((s) => ({ ...s })));
            }
          },
          netInfo.osEra
        );

        const elapsed = Math.round(performance.now() - t0);
        if (res.success && res.mount) {
          okCount += 1;
          mountedTargets.push({ targetHost: res.mount.targetHost, shareName: res.mount.shareName });
          batchSteps[i] = {
            ...batchSteps[i],
            status: 'success',
            durationMs: elapsed,
            detail: tx(`${res.mount.driveLetter} 재연결 완료`, `Reconnected ${res.mount.driveLetter}`),
          };
        } else {
          failCount += 1;
          const errText = res.error || tx('재연결 실패', 'Reconnection failed');
          batchSteps[i] = {
            ...batchSteps[i],
            status: 'error',
            durationMs: elapsed,
            error: errText,
          };
        }
        updateProgressSteps(jobKey, batchSteps.map((s) => ({ ...s })));
      }

      const savedMountsNow = shareBridge.getSavedMounts();
      setMounts(savedMountsNow);
      if (mountedTargets.length > 0) {
        await syncAllMatrixAndWizardState({
          netInfoSnap: netInfo,
          policy: policyStatus,
          localMounts: savedMountsNow,
          source: 'mount_retry',
          justMountedTargets: mountedTargets,
        });
      }

      const summary = tx(
        `오프라인 드라이브 복구 완료: 성공 ${okCount}건 · 실패 ${failCount}건`,
        `Offline drive recovery finished: ${okCount} succeeded · ${failCount} failed`
      );
      appendLog(tx('드라이브 일괄 복구', 'Batch Drive Recovery'), summary, failCount === 0 ? 'success' : 'error');
      showToast(summary);
      if (failCount === 0) {
        completeProgressJob(jobKey, summary, batchSteps);
      } else {
        failProgressJob(jobKey, summary, batchSteps);
      }
    } finally {
      setIsRecoveringDrives(false);
      setRecoveringDriveLetter(null);
    }
  }, [
    offlineRecoveryPlans,
    mounts,
    netInfo,
    activeLocationProfile,
    portableShares,
    shares,
    peers,
    policyStatus,
    startProgressJob,
    updateProgressSteps,
    completeProgressJob,
    failProgressJob,
    syncAllMatrixAndWizardState,
    appendLog,
    showToast,
    tx,
  ]);

  const handleCleanAllOfflineDrives = useCallback(async () => {
    const offlineMounts = mounts.filter((m) => m.status === 'disconnected');
    if (offlineMounts.length === 0) return;

    const cleanSteps: PipelineStep[] = offlineMounts.map((m) => ({
      id: `clean-offline-${m.driveLetter.replace(':', '')}`,
      title: tx(`[정리] ${m.driveLetter} (${m.uncPath})`, `[Clean] ${m.driveLetter} (${m.uncPath})`),
      detail: tx('대기 중', 'Waiting'),
      status: 'idle' as const,
    }));
    const jobKey = startProgressJob(
      tx(`오프라인 드라이브 일괄 정리 (${offlineMounts.length}건)`, `Clean Offline Drives (${offlineMounts.length})`),
      offlineMounts.map((m) => m.driveLetter).join(', '),
      cleanSteps
    );
    if (!jobKey) return;

    setIsRecoveringDrives(true);
    let cleaned = 0;
    let failed = 0;
    try {
      for (let i = 0; i < offlineMounts.length; i++) {
        const m = offlineMounts[i];
        const t0 = performance.now();
        cleanSteps[i] = { ...cleanSteps[i], status: 'running', detail: tx('연결 해제 중...', 'Disconnecting...') };
        updateProgressSteps(jobKey, cleanSteps.map((s) => ({ ...s })));
        try {
          const updated = await shareBridge.unmountDrive(m.driveLetter);
          setMounts(updated);
          cleaned += 1;
          cleanSteps[i] = {
            ...cleanSteps[i],
            status: 'success',
            durationMs: Math.round(performance.now() - t0),
            detail: tx(`${m.driveLetter} 정리 완료`, `Cleaned ${m.driveLetter}`),
          };
        } catch (err) {
          failed += 1;
          cleanSteps[i] = {
            ...cleanSteps[i],
            status: 'error',
            durationMs: Math.round(performance.now() - t0),
            error: err instanceof Error ? err.message : tx('정리 실패', 'Cleanup failed'),
          };
        }
        updateProgressSteps(jobKey, cleanSteps.map((s) => ({ ...s })));
      }
      const summary = tx(
        `오프라인 드라이브 정리 완료: ${cleaned}건 해제${failed > 0 ? ` · ${failed}건 실패` : ''}`,
        `Cleaned offline drives: ${cleaned} disconnected${failed > 0 ? ` · ${failed} failed` : ''}`
      );
      appendLog(tx('드라이브 정리', 'Drive Cleanup'), summary, failed === 0 ? 'success' : 'error');
      showToast(summary);
      if (failed === 0) completeProgressJob(jobKey, summary, cleanSteps);
      else failProgressJob(jobKey, summary, cleanSteps);
    } finally {
      setIsRecoveringDrives(false);
    }
  }, [mounts, startProgressJob, updateProgressSteps, completeProgressJob, failProgressJob, appendLog, showToast, tx]);

  const handleFillDriveForPassword = useCallback(
    (plan: OfflineDriveRecoveryPlan) => {
      setRoleMode('client');
      setActiveSection('workspace');
      setPendingLocationTarget({
        key: `recover-pass-${plan.driveLetter}-${Date.now()}`,
        target: {
          targetHost: plan.targetHost,
          shareName: plan.shareName,
          driveLetter: plan.driveLetter,
          authMode: 'account',
          username: plan.username || 'AhBiShare',
          password: '',
          persistent: true,
        },
      });
      showToast(
        tx(
          `${plan.driveLetter} 드라이브의 보안 계정 비밀번호를 입력한 뒤 '원클릭 연결'을 실행하세요.`,
          `Enter the account password for ${plan.driveLetter} and click 1-Click Connect.`
        )
      );
      window.setTimeout(() => {
        const passEl = document.getElementById('client-acc-pass') as HTMLInputElement | null;
        if (passEl) {
          passEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          passEl.focus();
        }
      }, 120);
    },
    [showToast, tx]
  );

  const handleOpenPath = async (targetPath: string) => {
    const res = await shareBridge.openLocalOrUncPath(targetPath);
    if (res.message) showToast(res.message);
  };

  const handleCreateIpShortcut = useCallback(
    async (targetIp: string, shareName?: string, hostName?: string) => {
      const res = await shareBridge.createIpNetworkShortcut({
        targetIp,
        shareName,
        hostName,
      });
      appendLog(tx('IP 바로가기', 'IP Shortcut'), res.message, res.success ? 'success' : 'error');
      if (res.message) showToast(res.message);
      return res;
    },
    [appendLog, showToast, tx]
  );

  const handleUpdatePeerShares = useCallback(
    (targetIp: string, discoveredShares: string[], authModeHint?: AuthMode) => {
      const cleanIp = targetIp.trim().toLowerCase();
      if (!cleanIp) return;
      setPeers((prev) =>
        prev.map((p) =>
          p.ipAddress.trim().toLowerCase() === cleanIp
            ? {
                ...p,
                availableShares: discoveredShares.length > 0 ? discoveredShares : p.availableShares,
                ...(authModeHint ? { authModeHint } : {}),
              }
            : p
        )
      );
    },
    []
  );

  const handleRollback = async (scope: 'host' | 'client') => {
    const isHost = scope === 'host';
    const step1: PipelineStep = {
      id: `rb-${scope}-exec`,
      title: isHost
        ? tx('호스트 공유 정리 및 보안 기본값 원복', 'Clean up host shares & restore security defaults')
        : tx('클라이언트 연결 해제 및 보안 기본값 원복', 'Disconnect drives & restore client security defaults'),
      detail: isHost
        ? tx('공유 제거, LSA/Guest 제한 복구, SMB 서명 강제 및 방화벽 규칙 정리', 'Remove shares, restore LSA/Guest limits, enforce SMB signing & clean firewall rules')
        : tx('전체 네트워크 드라이브 해제, 비인증 게스트 차단 및 서명 강제 복원', 'Disconnect all network drives, block insecure guest & restore signing enforcement'),
      status: 'running',
    };
    const step2: PipelineStep = {
      id: `rb-${scope}-sync`,
      title: tx('OS 네트워크 정책 재검사 및 USB 스냅샷 갱신', 'Re-inspect OS network policy & update USB snapshot'),
      detail: tx('원복된 보안 정책 상태와 공유·드라이브 목록을 재확인합니다.', 'Re-verifying restored security policy and share/drive lists.'),
      status: 'idle',
    };
    const jobKey = startProgressJob(
      isHost ? tx('호스트 보안 원복', 'Host Security Rollback') : tx('클라이언트 보안 원복', 'Client Security Rollback'),
      isHost
        ? tx('공유 및 LSA/SMB 호스트 보안 기본값 복원', 'Restore share and LSA/SMB host security defaults')
        : tx('네트워크 연결 및 클라이언트 보안 기본값 복원', 'Restore network drives and client security defaults'),
      [step1, step2]
    );
    if (!jobKey) {
      return { success: false, message: tx('다른 작업이 진행 중입니다.', 'Another operation is in progress.') };
    }

    const t0 = performance.now();
    try {
      const res = await shareBridge.rollbackPolicies(scope, netInfo);
      const rbDuration = Math.round(performance.now() - t0);
      updateProgressSteps(jobKey, [
        {
          ...step1,
          status: res.success ? 'success' : 'error',
          durationMs: rbDuration,
          ...(res.success ? {} : { error: res.message }),
        },
        { ...step2, status: res.success ? 'running' : 'idle' },
      ]);

      const t1 = performance.now();
      setShares(shareBridge.getSavedShares());
      setMounts(shareBridge.getSavedMounts());
      if (scope === 'host') {
        setExpiryAlerts([]);
        try {
          const updatedPeers = await shareBridge.scanLanPeers(netInfo);
          setPeers(updatedPeers);
        } catch {}
      }
      let latestPol: OsNetworkPolicyStatus | null = policyStatus;
      try {
        latestPol = await shareBridge.inspectOsNetworkPolicy(netInfo);
        setPolicyStatus(latestPol);
      } catch {}
      setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
      await syncAllMatrixAndWizardState({
        netInfoSnap: netInfo,
        policy: latestPol,
        localShares: shareBridge.getSavedShares(),
        localMounts: shareBridge.getSavedMounts(),
        source: 'rollback',
      });
      appendLog(isHost ? tx('메인 PC', 'Main PC') : tx('클라이언트 PC', 'Client PC'), res.message, res.success ? 'success' : 'error');

      const syncDuration = Math.round(performance.now() - t1);
      if (res.success) {
        completeProgressJob(jobKey, res.message, [
          { ...step1, status: 'success', durationMs: rbDuration },
          { ...step2, status: 'success', durationMs: syncDuration },
        ]);
      } else {
        failProgressJob(jobKey, res.message, [
          { ...step1, status: 'error', durationMs: rbDuration, error: res.message },
          step2,
        ]);
      }
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx('보안 원복 실행 중 예외가 발생했습니다.', 'An exception occurred while running security rollback.');
      appendLog(isHost ? tx('메인 PC', 'Main PC') : tx('클라이언트 PC', 'Client PC'), msg, 'error');
      failProgressJob(jobKey, msg, [
        { ...step1, status: 'error', durationMs: Math.round(performance.now() - t0), error: msg },
        step2,
      ]);
      return { success: false, message: msg };
    }
  };

  const handleFullSecurityRollback = async () => {
    const s1: PipelineStep = {
      id: 'full-rb-host',
      title: tx('호스트 공유폴더 · 임시 방화벽(445) · Guest/LSA 보안 원복', 'Restore host shares, temp firewall (445) & Guest/LSA security'),
      detail: tx('모든 사용자 공유 해제 및 서버/LSA/Guest 제한 기본값을 복구합니다.', 'Removing custom shares and restoring server/LSA/Guest restrictions.'),
      status: 'running',
    };
    const s2: PipelineStep = {
      id: 'full-rb-client',
      title: tx('클라이언트 네트워크 드라이브 해제 · 게스트 접속 차단', 'Disconnect network drives & block insecure guest logon'),
      detail: tx('열린 드라이브 세션을 끊고 클라이언트 서명·게스트 차단을 복구합니다.', 'Disconnecting drive sessions and restoring client signing/guest blocks.'),
      status: 'idle',
    };
    const s3: PipelineStep = {
      id: 'full-rb-strict',
      title: tx('26H2 표준 보안 · 프린터 RPC · UAC 원격 보호 최종 복원', 'Restore 26H2 Standard Security, Printer RPC & UAC remote protection'),
      detail: tx('10개 핵심 보안 기본값(SMB 서명, 게스트, LSA, NTLM, UAC, RPC)을 정렬합니다.', 'Aligning 10 core security defaults (SMB signing, Guest, LSA, NTLM, UAC, RPC).'),
      status: 'idle',
    };
    const jobKey = startProgressJob(
      tx('전체(호스트+클라이언트+표준보안) 원복', 'Full Security Rollback (Host + Client + Standard)'),
      tx('10개 핵심 보안 기본값 일괄 복원 및 검증', 'Batch restore & verify 10 core security defaults'),
      [s1, s2, s3]
    );
    if (!jobKey) {
      return { success: false, message: tx('다른 작업이 진행 중입니다.', 'Another operation is in progress.') };
    }

    const t0 = performance.now();
    try {
      const hostRes = await shareBridge.rollbackPolicies('host', netInfo);
      const d1 = Math.round(performance.now() - t0);
      updateProgressSteps(jobKey, [
        { ...s1, status: hostRes.success ? 'success' : 'error', durationMs: d1, ...(hostRes.success ? {} : { error: hostRes.message }) },
        { ...s2, status: 'running' },
        s3,
      ]);

      const t1 = performance.now();
      const clientRes = await shareBridge.rollbackPolicies('client', netInfo);
      const d2 = Math.round(performance.now() - t1);
      updateProgressSteps(jobKey, [
        { ...s1, status: hostRes.success ? 'success' : 'error', durationMs: d1 },
        { ...s2, status: clientRes.success ? 'success' : 'error', durationMs: d2, ...(clientRes.success ? {} : { error: clientRes.message }) },
        { ...s3, status: 'running' },
      ]);

      const t2 = performance.now();
      const hardenBatch = await shareBridge.autoAlignHostClientPolicies(
        ['strict_26h2_default', 'rpc_printer_default', 'disable_uac_token_filter'],
        netInfo
      );
      const d3 = Math.round(performance.now() - t2);

      setShares(shareBridge.getSavedShares());
      setMounts(shareBridge.getSavedMounts());
      setExpiryAlerts([]);
      setPolicyStatus(hardenBatch.updatedPolicy);
      setLastPatchResult({
        success: hardenBatch.success,
        mode: 'strict_26h2_default',
        summary: hardenBatch.summary,
        appliedActions: hardenBatch.appliedActions,
        rebootJudgment: hardenBatch.rebootJudgment,
        updatedPolicy: hardenBatch.updatedPolicy,
      });
      setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
      await syncAllMatrixAndWizardState({
        netInfoSnap: netInfo,
        policy: hardenBatch.updatedPolicy,
        localShares: shareBridge.getSavedShares(),
        localMounts: shareBridge.getSavedMounts(),
        source: 'rollback',
      });
      try {
        const updatedPeers = await shareBridge.scanLanPeers(netInfo);
        setPeers(updatedPeers);
      } catch {}

      const allOk = hostRes.success && clientRes.success && hardenBatch.success;
      const msg = allOk
        ? tx('호스트·클라이언트 세션 정리 및 10개 핵심 보안 기본값 일괄 원복을 완료했습니다.', 'Cleaned up host/client sessions and restored all 10 core security defaults.')
        : tx('일부 보안 원복 단계에 확인이 필요합니다. 10개 핵심 항목 검증 보고서를 확인하세요.', 'Some rollback steps need review. Check the 10-item verification report.');
      appendLog(tx('전체 보안 원복', 'Full Security Rollback'), msg, allOk ? 'success' : 'error');
      showToast(msg);
      const finalSteps: PipelineStep[] = [
        { ...s1, status: hostRes.success ? 'success' : 'error', durationMs: d1 },
        { ...s2, status: clientRes.success ? 'success' : 'error', durationMs: d2 },
        { ...s3, status: hardenBatch.success ? 'success' : 'error', durationMs: d3 },
      ];
      if (allOk) {
        completeProgressJob(jobKey, msg, finalSteps);
      } else {
        failProgressJob(jobKey, msg, finalSteps);
      }
      return { success: allOk, message: msg };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : tx('전체 보안 원복 중 오류가 발생했습니다.', 'An error occurred during full security rollback.');
      appendLog(tx('전체 보안 원복', 'Full Security Rollback'), errMsg, 'error');
      showToast(errMsg);
      failProgressJob(jobKey, errMsg, [
        { ...s1, status: 'error', durationMs: Math.round(performance.now() - t0), error: errMsg },
        s2,
        s3,
      ]);
      return { success: false, message: errMsg };
    }
  };

  const handleExpirySecurityRollback = async () => {
    const s1: PipelineStep = {
      id: 'exp-cleanup',
      title: tx('만료된 임시 공유폴더 해제 정리', 'Clean up expired temporary shares'),
      detail: tx('남아 있는 만료 공유 리소스를 제거합니다.', 'Removing remaining expired share resources.'),
      status: 'running',
    };
    const s2: PipelineStep = {
      id: 'exp-rollback',
      title: tx('호스트 보안 원복 및 Win 11 26H2 표준 보안 복구', 'Restore host security & Win 11 26H2 standard defaults'),
      detail: tx('SMB 서명 강제 및 Guest·LSA 제한 기본값으로 복원합니다.', 'Restoring SMB signing enforcement and Guest/LSA restrictions.'),
      status: 'idle',
    };
    const s3: PipelineStep = {
      id: 'exp-sync',
      title: tx('USB 포터블 기록 및 만료 알림 초기화', 'Update USB portable log & clear expiry alerts'),
      detail: tx('갱신된 정책 상태를 저장합니다.', 'Saving updated policy state.'),
      status: 'idle',
    };
    const jobKey = startProgressJob(
      tx('만료 공유 해제 & 보안 원복', 'Revoke Expired Shares & Rollback Security'),
      tx(`${expiryAlerts.length}건 만료 공유 정리`, `Cleaning up ${expiryAlerts.length} expired share(s)`),
      [s1, s2, s3]
    );
    if (!jobKey) return;

    const t0 = performance.now();
    let d1 = 0;
    let d2 = 0;
    let phase: 1 | 2 | 3 = 1;
    try {
      for (const alert of expiryAlerts) {
        if (!alert.autoRevoked) {
          try {
            await shareBridge.removeHostShare(alert.shareName, netInfo);
          } catch {}
        }
      }
      d1 = Math.round(performance.now() - t0);
      phase = 2;
      updateProgressSteps(jobKey, [
        { ...s1, status: 'success', durationMs: d1 },
        { ...s2, status: 'running' },
        s3,
      ]);

      const t1 = performance.now();
      const rollbackRes = await shareBridge.rollbackPolicies('host', netInfo);
      const strictRes = await shareBridge.applyOsCompatibilityPatch('strict_26h2_default', netInfo);
      d2 = Math.round(performance.now() - t1);

      const allOk = rollbackRes.success && strictRes.success;
      const errMsg = [
        !rollbackRes.success ? rollbackRes.message : '',
        !strictRes.success ? strictRes.summary : '',
      ]
        .filter(Boolean)
        .join(' · ');

      phase = 3;
      const t2 = performance.now();
      updateProgressSteps(jobKey, [
        { ...s1, status: 'success', durationMs: d1 },
        {
          ...s2,
          status: allOk ? 'success' : 'error',
          durationMs: d2,
          ...(allOk ? {} : { error: errMsg }),
        },
        { ...s3, status: allOk ? 'running' : 'idle' },
      ]);

      setShares(shareBridge.getSavedShares());
      setPolicyStatus(strictRes.updatedPolicy);
      setLegacyRollbackSnapshot(shareBridge.getLegacyRollbackSnapshot());
      await syncAllMatrixAndWizardState({
        netInfoSnap: netInfo,
        policy: strictRes.updatedPolicy,
        localShares: shareBridge.getSavedShares(),
        source: 'rollback',
      });
      try {
        const updatedPeers = await shareBridge.scanLanPeers(netInfo);
        setPeers(updatedPeers);
      } catch {}

      if (allOk) {
        setExpiryAlerts([]);
        appendLog(tx('만료 보안 원복', 'Expiry Security Rollback'), tx(`${rollbackRes.message} · Win 11 26H2 표준 보안 복원 완료`, `${rollbackRes.message} · Restored Win 11 26H2 standard security`), 'success');
        showToast(tx('만료된 공유를 정리하고 Win 11 26H2 보안 기본값으로 원복했습니다.', 'Cleaned up expired shares and restored Win 11 26H2 security defaults.'));
        completeProgressJob(jobKey, tx('만료된 공유 정리 및 Win 11 26H2 표준 보안 원복 완료', 'Expired share cleanup & Win 11 26H2 security rollback complete'), [
          { ...s1, status: 'success', durationMs: d1 },
          { ...s2, status: 'success', durationMs: d2 },
          { ...s3, status: 'success', durationMs: Math.round(performance.now() - t2) },
        ]);
      } else {
        appendLog(tx('만료 보안 원복', 'Expiry Security Rollback'), errMsg || tx('보안 원복 일부 단계 실패', 'Some rollback steps failed'), 'error');
        showToast(tx(`만료 보안 원복 중 오류가 발생했습니다: ${errMsg}`, `Expiry security rollback error: ${errMsg}`));
        failProgressJob(jobKey, errMsg || tx('호스트 보안 원복 또는 26H2 표준 보안 복원에 실패했습니다.', 'Failed to restore host or 26H2 standard security.'), [
          { ...s1, status: 'success', durationMs: d1 },
          { ...s2, status: 'error', durationMs: d2, error: errMsg },
          s3,
        ]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : tx('만료 보안 원복 중 오류가 발생했습니다.', 'An error occurred during expiry security rollback.');
      appendLog(tx('만료 보안 원복', 'Expiry Security Rollback'), msg, 'error');
      showToast(msg);
      const errSteps: PipelineStep[] =
        phase === 1
          ? [{ ...s1, status: 'error', durationMs: Math.round(performance.now() - t0), error: msg }, s2, s3]
          : [
              { ...s1, status: 'success', durationMs: d1 },
              { ...s2, status: 'error', durationMs: d2 || Math.round(performance.now() - t0), error: msg },
              s3,
            ];
      failProgressJob(jobKey, msg, errSteps);
    }
  };

  const handleOpenDiagnostics = async (errorText?: string) => {
    setDiagErrorText(errorText || null);
    setDiagOpen(true);
    setDiagLoading(true);
    try {
      const [checks, pol] = await Promise.all([
        shareBridge.runDiagnostics(),
        shareBridge.inspectOsNetworkPolicy(netInfo),
      ]);
      setDiagChecks(checks);
      setPolicyStatus(pol);
      appendLog(tx('공통 진단', 'Diagnostics'), tx('SMB 네트워크 스택 및 OS 정책 상태 점검 완료', 'Completed SMB stack and OS policy diagnostics'), 'success');
    } catch {
      setDiagChecks([
        {
          id: 'err',
          label: tx('진단 실행 오류', 'Diagnostics Execution Error'),
          status: 'fail',
          detail: tx('진단 스크립트 실행 중 예외가 발생했습니다.', 'An exception occurred while running the diagnostic script.'),
        },
      ]);
    } finally {
      setDiagLoading(false);
    }
  };

  const handlePingHost = async (target: string) => {
    const result = await shareBridge.pingHost(target, peers, netInfo);
    appendLog(
      tx('Ping 진단', 'Ping Diagnostics'),
      result.reachable
        ? tx(
            `${result.target} 응답 확인 (평균 ${result.avgLatencyMs ?? '-'}ms · Port 445 ${result.smbPortOpen ? 'OPEN' : 'CLOSED'})`,
            `${result.target} reachable (avg ${result.avgLatencyMs ?? '-'}ms · Port 445 ${result.smbPortOpen ? 'OPEN' : 'CLOSED'})`
          )
        : tx(
            `${result.target} 응답 없음 (패킷 손실 ${result.packetLossPct}%)`,
            `${result.target} unreachable (packet loss ${result.packetLossPct}%)`
          ),
      result.reachable ? 'success' : 'error'
    );
    return result;
  };

  const suggestedTargets: SuggestedPingTarget[] = React.useMemo(() => {
    const seen = new Set<string>();
    const list: SuggestedPingTarget[] = [];
    for (const p of peers) {
      if (p.ipAddress && !seen.has(p.ipAddress)) {
        seen.add(p.ipAddress);
        list.push({ label: p.hostName, host: p.ipAddress });
      }
    }
    for (const ps of portableShares) {
      const host = ps.sourceIp || ps.sourceHostName;
      if (host && !seen.has(host)) {
        seen.add(host);
        list.push({ label: `${ps.sourceHostName || tx('USB 호스트', 'USB Host')} (${ps.shareName})`, host });
      }
    }
    for (const m of mounts) {
      if (m.targetHost && !seen.has(m.targetHost)) {
        seen.add(m.targetHost);
        list.push({ label: tx(`${m.driveLetter} 호스트`, `${m.driveLetter} Host`), host: m.targetHost });
      }
    }
    return list;
  }, [peers, portableShares, mounts, tx]);

  const remotePortableShares = React.useMemo(() => {
    const hostLower = netInfo.hostname.trim().toLowerCase();
    return portableShares.filter((s) => (s.sourceHostName || '').trim().toLowerCase() !== hostLower);
  }, [portableShares, netInfo.hostname]);

  const handlePortableAutoFillLog = useCallback(
    (entry: PortableHostShareEntry) => {
      const origin = entry.sourceHostName || entry.sourceIp || 'USB';
      appendLog(
        tx('USB 포터블', 'USB Portable'),
        tx(
          `원본 PC(${origin})의 공유 설정 '${entry.shareName}' 원클릭 자동 채우기 적용`,
          `Auto-filled share '${entry.shareName}' from source PC (${origin})`
        ),
        'success'
      );
      showToast(
        tx(
          `USB에 저장된 '${origin} · ${entry.shareName}' 연결 정보를 불러왔습니다.`,
          `Loaded USB connection details for '${origin} · ${entry.shareName}'.`
        )
      );
    },
    [appendLog, showToast, tx]
  );

  const handleJumpToClientWithAutoFill = useCallback(
    (entry: PortableHostShareEntry) => {
      setPendingAutoFillEntry(entry);
      setActiveSection('workspace');
      setRoleMode('client');
      handlePortableAutoFillLog(entry);
    },
    [handlePortableAutoFillLog]
  );

  const applyLocationProfileToWorkspace = useCallback(
    (profile: LocationProfileFile, notify = true) => {
      setActiveLocationProfile(profile);
      setLastLocationBatchResult(null);
      const stamp = `${profile.profileId}-${Date.now()}`;

      if (profile.hostPreset) {
        const preset = profile.hostPreset;
        setHostDraft({
          folderPath: preset.folderPath,
          shareName: preset.shareName,
          authMode: preset.authMode,
          permission: preset.permission,
          username: preset.username,
          password: preset.authMode === 'account' ? preset.password || '' : '',
          ttlMinutes: preset.ttlMinutes,
          autoRevokeOnExpiry: preset.autoRevokeOnExpiry,
          ...(preset.accessScope ? { accessScope: preset.accessScope } : {}),
          ...(typeof preset.strictSingleUser === 'boolean' ? { strictSingleUser: preset.strictSingleUser } : {}),
          ...(preset.intendedClientHost ? { intendedClientHost: preset.intendedClientHost } : {}),
          ...(preset.allowedPeers ? { allowedPeers: preset.allowedPeers } : {}),
        });
        setPendingHostPreset({
          key: stamp,
          config: {
            folderPath: preset.folderPath,
            shareName: preset.shareName,
            authMode: preset.authMode,
            permission: preset.permission,
            username: preset.username,
            ...(preset.password ? { password: preset.password } : {}),
            ttlMinutes: preset.ttlMinutes,
            autoRevokeOnExpiry: preset.autoRevokeOnExpiry,
            ...(preset.accessScope ? { accessScope: preset.accessScope } : {}),
            ...(typeof preset.strictSingleUser === 'boolean' ? { strictSingleUser: preset.strictSingleUser } : {}),
            ...(preset.intendedClientHost ? { intendedClientHost: preset.intendedClientHost } : {}),
            ...(preset.allowedPeers ? { allowedPeers: preset.allowedPeers } : {}),
          },
        });
      } else if (profile.savedShares.length > 0) {
        const firstShare = profile.savedShares[0];
        setHostDraft({
          folderPath: firstShare.folderPath || 'C:\\AhBiShared',
          shareName: firstShare.shareName,
          authMode: firstShare.authMode,
          permission: firstShare.permission,
          username: firstShare.username || 'AhBiShare',
          password: firstShare.authMode === 'account' ? firstShare.password || '' : '',
          ttlMinutes: firstShare.ttlMinutes,
          autoRevokeOnExpiry: firstShare.autoRevokeOnExpiry,
          ...(firstShare.accessScope ? { accessScope: firstShare.accessScope } : {}),
          ...(typeof firstShare.strictSingleUser === 'boolean' ? { strictSingleUser: firstShare.strictSingleUser } : {}),
          ...(firstShare.intendedClientHost ? { intendedClientHost: firstShare.intendedClientHost } : {}),
          ...(firstShare.allowedPeers ? { allowedPeers: firstShare.allowedPeers } : {}),
        });
        setPendingHostPreset({
          key: stamp,
          config: {
            folderPath: firstShare.folderPath || 'C:\\AhBiShared',
            shareName: firstShare.shareName,
            authMode: firstShare.authMode,
            permission: firstShare.permission,
            username: firstShare.username || 'AhBiShare',
            ...(firstShare.password ? { password: firstShare.password } : {}),
            ttlMinutes: firstShare.ttlMinutes,
            autoRevokeOnExpiry: firstShare.autoRevokeOnExpiry,
            ...(firstShare.accessScope ? { accessScope: firstShare.accessScope } : {}),
            ...(typeof firstShare.strictSingleUser === 'boolean' ? { strictSingleUser: firstShare.strictSingleUser } : {}),
            ...(firstShare.intendedClientHost ? { intendedClientHost: firstShare.intendedClientHost } : {}),
            ...(firstShare.allowedPeers ? { allowedPeers: firstShare.allowedPeers } : {}),
          },
        });
      }

      if (profile.clientTargets.length > 0) {
        const firstTarget = profile.clientTargets[0];
        skipNextIpProbeHostRef.current = firstTarget.targetHost.trim();
        setClientDraft({
          targetHost: firstTarget.targetHost,
          shareName: firstTarget.shareName,
          driveLetter: firstTarget.driveLetter,
          authMode: firstTarget.authMode,
          username: firstTarget.username || '',
          password: firstTarget.password || '',
          persistent: firstTarget.persistent !== false,
        });
        setPendingLocationTarget({ key: stamp, target: firstTarget });
      } else if (profile.savedShares.length > 0 || profile.hostPreset) {
        const sourceShare = profile.savedShares[0] || profile.hostPreset;
        const hostIp =
          profile.networkHint?.primaryIp ||
          profile.networkHint?.hostname ||
          resolveSubnetDefaultHost('', peers, netInfo.subnetPrefix || netInfo.primaryIp);
        const localHostLower = netInfo.hostname.trim().toLowerCase();
        const matchedPeer =
          sourceShare?.allowedPeers?.find(
            (p) => localHostLower && (p.intendedClientHost || '').trim().toLowerCase() === localHostLower
          ) ||
          (sourceShare?.allowedPeers?.length === 1 ? sourceShare.allowedPeers[0] : undefined);
        const allowSourceFallback =
          !matchedPeer &&
          (sourceShare?.allowedPeers?.length || 0) <= 1 &&
          sourceShare?.accessScope !== 'multi_peer';
        const inferredTarget: LocationClientTargetEntry = {
          targetHost: hostIp,
          shareName: sourceShare?.shareName || 'AhBiShared',
          driveLetter: 'Z:',
          authMode: sourceShare?.authMode || 'guest',
          username: matchedPeer ? matchedPeer.username || '' : sourceShare?.username || '',
          password: matchedPeer ? matchedPeer.password || '' : allowSourceFallback ? sourceShare?.password || '' : '',
          persistent: true,
        };
        skipNextIpProbeHostRef.current = inferredTarget.targetHost.trim();
        setClientDraft({
          targetHost: inferredTarget.targetHost,
          shareName: inferredTarget.shareName,
          driveLetter: inferredTarget.driveLetter,
          authMode: inferredTarget.authMode,
          username: inferredTarget.username || '',
          password: inferredTarget.password || '',
          persistent: true,
        });
        setPendingLocationTarget({ key: stamp, target: inferredTarget });
      }

      if (notify) {
        appendLog(
          tx('사용장소', 'Location'),
          tx(
            `'${profile.locationName}' 프로필 불러오기 및 입력 폼 자동 채움 완료 (공유 ${profile.savedShares.length}건 · 드라이브 ${profile.clientTargets.length}건)`,
            `Loaded profile '${profile.locationName}' and auto-filled forms (${profile.savedShares.length} share(s) · ${profile.clientTargets.length} drive(s))`
          ),
          'success'
        );
        showToast(
          tx(
            `'${profile.locationName}' 설정을 불러왔습니다. 필요 시 [이 장소 일괄 적용]을 실행하세요.`,
            `Loaded '${profile.locationName}'. Click [Batch Apply This Location] if needed.`
          )
        );
      }
    },
    [appendLog, netInfo.hostname, showToast, tx]
  );

  const handleSelectLocationProfile = useCallback(
    async (profileId: string) => {
      if (!profileId) {
        setActiveLocationProfile(null);
        setLastLocationBatchResult(null);
        return;
      }
      const res = await shareBridge.loadLocationProfile(profileId);
      if (!res.success || !res.profile) {
        showToast(res.error || tx('사용장소 프로필 파일을 불러오지 못했습니다.', 'Failed to load location profile file.'));
        return;
      }
      applyLocationProfileToWorkspace(res.profile, true);
      if (
        detectedNetworkChange &&
        res.profile.networkHint?.subnetPrefix &&
        res.profile.networkHint.subnetPrefix === detectedNetworkChange.toSubnet
      ) {
        setDetectedNetworkChange(null);
      }
    },
    [applyLocationProfileToWorkspace, detectedNetworkChange, showToast, tx]
  );

  const handleToggleNetworkWatch = useCallback(() => {
    setNetworkWatchEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(NETWORK_WATCH_STORAGE_KEY, String(next));
      } catch {}
      showToast(
        next
          ? tx('네트워크 대역 자동 감지를 켰습니다.', 'Enabled automatic network subnet detection.')
          : tx('네트워크 대역 자동 감지를 일시 중지했습니다.', 'Paused automatic network subnet detection.')
      );
      return next;
    });
  }, [showToast, tx]);

  const handleDismissNetworkChange = useCallback(() => {
    if (detectedNetworkChange?.toSubnet) {
      dismissedSubnetPromptRef.current = detectedNetworkChange.toSubnet;
    }
    setDetectedNetworkChange(null);
  }, [detectedNetworkChange]);

  const handleSaveLocationProfile = useCallback(
    async (options: {
      overwriteProfileId?: string;
      locationName: string;
      description: string;
      includeHost: boolean;
      includeClient: boolean;
      includeNetworkHint: boolean;
    }): Promise<boolean> => {
      const snapshot = shareBridge.buildLocationProfileSnapshot({
        profileId: options.overwriteProfileId,
        locationName: options.locationName,
        description: options.description,
        netInfo,
        includeHost: options.includeHost,
        includeClient: options.includeClient,
        includeNetworkHint: options.includeNetworkHint,
        hostConfig: hostDraft,
        activeShares: shares,
        clientConfig: clientDraft,
        mountedDrives: mounts,
        existingCreatedAt:
          options.overwriteProfileId && activeLocationProfile?.profileId === options.overwriteProfileId
            ? activeLocationProfile.createdAt
            : undefined,
      });

      const res = await shareBridge.saveLocationProfile(snapshot);
      if (!res.success || !res.profile) {
        const msg = res.error || tx('사용장소 파일 저장에 실패했습니다.', 'Failed to save location profile file.');
        appendLog(tx('사용장소', 'Location'), msg, 'error');
        showToast(msg);
        return false;
      }

      setActiveLocationProfile(res.profile);
      await refreshLocationProfiles();
      void refreshBackupStatus();
      appendLog(
        tx('사용장소', 'Location'),
        tx(
          `'${res.profile.locationName}' 프로필 저장 완료 (${res.profile.profileId}.location.json)`,
          `Saved profile '${res.profile.locationName}' (${res.profile.profileId}.location.json)`
        ),
        'success'
      );
      showToast(
        tx(
          `사용장소 '${res.profile.locationName}' 설정을 개별 파일로 저장했습니다.`,
          `Saved location profile '${res.profile.locationName}' to its own file.`
        )
      );
      return true;
    },
    [netInfo, hostDraft, shares, clientDraft, mounts, activeLocationProfile, refreshLocationProfiles, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleSaveBatchQueueToProfile = useCallback(
    async (payload: BatchSaveProfilePayload): Promise<boolean> => {
      const cleanName = payload.locationName.trim();
      const targetHost = payload.targetHost.trim();
      if (!cleanName) {
        showToast(tx('사용장소 이름을 입력해 주세요.', 'Please enter a location profile name.'));
        return false;
      }
      if (!targetHost || payload.shares.length === 0) {
        showToast(tx('저장할 대상 호스트와 공유폴더 항목이 필요합니다.', 'Target host and at least one share item are required.'));
        return false;
      }

      const snapshot = shareBridge.buildLocationProfileSnapshot({
        locationName: cleanName,
        description: payload.description.trim(),
        netInfo,
        includeHost: false,
        includeClient: false,
        includeNetworkHint: true,
        hostConfig: hostDraft,
        activeShares: shares,
        clientConfig: clientDraft,
        mountedDrives: mounts,
      });

      const seenLetters = new Set<string>();
      const clientTargets = payload.shares
        .map((item) => {
          const shareName = item.shareName.trim();
          const dl = (item.driveLetter || '').replace(/:?$/, ':').toUpperCase();
          if (!shareName || !/^[A-Z]:$/.test(dl) || seenLetters.has(dl)) return null;
          seenLetters.add(dl);
          const cleanUser = payload.username.trim();
          return {
            targetHost,
            shareName,
            driveLetter: dl,
            authMode: payload.authMode,
            ...(cleanUser ? { username: cleanUser } : {}),
            ...(payload.authMode === 'account' && payload.password ? { password: payload.password } : {}),
            persistent: item.persistent !== false,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

      if (clientTargets.length === 0) {
        showToast(tx('저장할 유효한 공유폴더 드라이브 항목이 없습니다.', 'No valid share queue items to save.'));
        return false;
      }

      snapshot.clientTargets = clientTargets;

      const res = await shareBridge.saveLocationProfile(snapshot);
      if (!res.success || !res.profile) {
        const msg = res.error || tx('일괄 큐 프로필 저장에 실패했습니다.', 'Failed to save batch queue profile.');
        appendLog(tx('사용장소', 'Location'), msg, 'error');
        showToast(msg);
        return false;
      }

      setActiveLocationProfile(res.profile);
      await refreshLocationProfiles();
      void refreshBackupStatus();
      appendLog(
        tx('사용장소', 'Location'),
        tx(
          `다중 연결 큐 ${clientTargets.length}건을 '${res.profile.locationName}' 프로필(${res.profile.profileId}.location.json)로 저장했습니다.`,
          `Saved ${clientTargets.length} batch share target(s) to profile '${res.profile.locationName}' (${res.profile.profileId}.location.json).`
        ),
        'success'
      );
      showToast(
        tx(
          `'${res.profile.locationName}' 프로필에 공유폴더 ${clientTargets.length}건을 저장했습니다.`,
          `Saved ${clientTargets.length} share(s) to profile '${res.profile.locationName}'.`
        )
      );
      return true;
    },
    [netInfo, hostDraft, shares, clientDraft, mounts, refreshLocationProfiles, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleExportLocationProfile = useCallback(
    async (profileId: string) => {
      const loaded = await shareBridge.loadLocationProfile(profileId);
      if (!loaded.success || !loaded.profile) {
        showToast(loaded.error || tx('내보낼 사용장소 데이터를 찾지 못했습니다.', 'Could not find location profile to export.'));
        return;
      }
      const res = await shareBridge.exportLocationProfileFile(loaded.profile);
      if (res.canceled) return;
      appendLog(tx('사용장소', 'Location'), res.message, res.success ? 'success' : 'error');
      showToast(res.message);
    },
    [appendLog, showToast, tx]
  );

  const handleImportLocationJson = useCallback(async () => {
    if (isElectronRuntime()) {
      const res = await shareBridge.importLocationProfileFile(true);
      if (res.canceled) return;
      if (!res.success || !res.profile) {
        appendLog(tx('사용장소', 'Location'), res.message, 'error');
        showToast(res.message);
        return;
      }
      await refreshLocationProfiles();
      applyLocationProfileToWorkspace(res.profile, false);
      appendLog(tx('사용장소', 'Location'), res.message, 'success');
      showToast(res.message);
      return;
    }
    locationFileInputRef.current?.click();
  }, [refreshLocationProfiles, applyLocationProfileToWorkspace, appendLog, showToast, tx]);

  const handleWebLocationFileSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const res = await shareBridge.importLocationProfileFromJson(text, true);
        if (!res.success || !res.profile) {
          appendLog(tx('사용장소', 'Location'), res.message, 'error');
          showToast(res.message);
          return;
        }
        await refreshLocationProfiles();
        applyLocationProfileToWorkspace(res.profile, false);
        appendLog(tx('사용장소', 'Location'), res.message, 'success');
        showToast(res.message);
      } catch {
        showToast(tx('선택한 JSON 파일을 읽는 중 오류가 발생했습니다.', 'An error occurred while reading the selected JSON file.'));
      }
    },
    [refreshLocationProfiles, applyLocationProfileToWorkspace, appendLog, showToast, tx]
  );

  const handleDeleteLocationProfile = useCallback(
    async (profileId: string, locationName: string) => {
      const res = await shareBridge.deleteLocationProfile(profileId);
      if (!res.success) {
        showToast(res.error || tx('사용장소 파일 삭제에 실패했습니다.', 'Failed to delete location profile file.'));
        return;
      }
      if (activeLocationProfile?.profileId === profileId) {
        setActiveLocationProfile(null);
        setLastLocationBatchResult(null);
      }
      await refreshLocationProfiles();
      void refreshBackupStatus();
      appendLog(tx('사용장소', 'Location'), tx(`'${locationName}' 프로필 파일 삭제 완료`, `Deleted profile '${locationName}'`), 'success');
      showToast(tx(`'${locationName}' 사용장소 프로필을 삭제했습니다.`, `Deleted location profile '${locationName}'.`));
    },
    [activeLocationProfile, refreshLocationProfiles, refreshBackupStatus, appendLog, showToast, tx]
  );

  const handleLoadLocationProfileForEdit = useCallback(
    async (profileId: string): Promise<LocationProfileFile | null> => {
      const res = await shareBridge.loadLocationProfile(profileId);
      if (!res.success || !res.profile) {
        const msg = res.error || tx('수정할 사용장소 프로필 파일을 불러오지 못했습니다.', 'Failed to load location profile for editing.');
        appendLog(tx('사용장소', 'Location'), msg, 'error');
        showToast(msg);
        return null;
      }
      return res.profile;
    },
    [appendLog, showToast, tx]
  );

  const handleUpdateLocationProfile = useCallback(
    async (edited: LocationProfileFile, applyToWorkspace: boolean): Promise<boolean> => {
      const res = await shareBridge.saveEditedLocationProfile(edited);
      if (!res.success || !res.profile) {
        const msg = res.error || tx('사용장소 프로필 파일 수정 저장에 실패했습니다.', 'Failed to save edited location profile.');
        appendLog(tx('사용장소', 'Location'), msg, 'error');
        showToast(msg);
        return false;
      }
      const saved = res.profile;
      await refreshLocationProfiles();
      void refreshBackupStatus();
      if (applyToWorkspace) {
        applyLocationProfileToWorkspace(saved, false);
      } else if (activeLocationProfile?.profileId === saved.profileId) {
        setActiveLocationProfile(saved);
      }
      appendLog(
        tx('사용장소', 'Location'),
        tx(
          `'${saved.locationName}' 프로필 파일 내용 수정 완료 (${saved.profileId}.location.json)`,
          `Updated profile '${saved.locationName}' (${saved.profileId}.location.json)`
        ),
        'success'
      );
      showToast(tx(`사용장소 '${saved.locationName}' 파일 내용을 저장했습니다.`, `Saved updates to '${saved.locationName}'.`));
      return true;
    },
    [
      activeLocationProfile,
      applyLocationProfileToWorkspace,
      refreshLocationProfiles,
      refreshBackupStatus,
      appendLog,
      showToast,
      tx,
    ]
  );

  const executeBatchApplyLocation = useCallback(
    async (targetProfile: LocationProfileFile, report?: LocationPreflightReport | null) => {
      const validShares = targetProfile.savedShares.filter((s) => Boolean(s.folderPath && s.shareName));
      const preflightSummaryStep: PipelineStep | null = report
        ? {
            id: 'loc-preflight-summary',
            title: tx('[사전 검증] 환경·경로·권한·TCP 445 검사 완료', '[Pre-flight] Environment, path, permission & TCP 445 check done'),
            detail: tx(
              `전체 ${report.totalItems}건: 통과 ${report.passCount} · 주의 ${report.warningCount} · 오류 ${report.failCount}`,
              `Total ${report.totalItems}: Pass ${report.passCount} · Warn ${report.warningCount} · Fail ${report.failCount}`
            ),
            status: 'success',
          }
        : null;
      const stepOffset = preflightSummaryStep ? 1 : 0;

      const initialBatchSteps: PipelineStep[] = [
        ...(preflightSummaryStep ? [preflightSummaryStep] : []),
        ...validShares.map((sh, idx) => ({
          id: `loc-sh-${idx}`,
          title: tx(`[호스트 공유] ${sh.shareName} (${sh.folderPath})`, `[Host Share] ${sh.shareName} (${sh.folderPath})`),
          detail: tx('대기 중', 'Waiting'),
          status: 'idle' as const,
        })),
        ...targetProfile.clientTargets.map((ct, idx) => ({
          id: `loc-ct-${idx}`,
          title: tx(`[드라이브 연결] ${ct.driveLetter} → \\\\${ct.targetHost}\\${ct.shareName}`, `[Drive Mount] ${ct.driveLetter} -> \\\\${ct.targetHost}\\${ct.shareName}`),
          detail: tx('대기 중', 'Waiting'),
          status: 'idle' as const,
        })),
        {
          id: 'loc-final-sync',
          title: tx('OS 네트워크 정책 및 USB·LAN 피어 최종 동기화', 'Final sync of OS network policy, USB & LAN peers'),
          detail: tx('일괄 적용 결과를 저장소에 반영합니다.', 'Saving batch apply results to storage.'),
          status: 'idle',
        },
      ];

      const jobKey = startProgressJob(
        tx(`사용장소 '${targetProfile.locationName}' 일괄 적용`, `Batch Apply Location '${targetProfile.locationName}'`),
        tx(
          `호스트 공유 ${validShares.length}건 · 네트워크 드라이브 ${targetProfile.clientTargets.length}건`,
          `${validShares.length} host share(s) · ${targetProfile.clientTargets.length} network drive(s)`
        ),
        initialBatchSteps
      );
      if (!jobKey) return;

      setPreflightModalOpen(false);
      setLocationModalOpen(false);
      setIsLocationBatchApplying(true);
      setLocationBatchProgress(tx(`'${targetProfile.locationName}' 설정 일괄 적용 준비 중...`, `Preparing batch apply for '${targetProfile.locationName}'...`));

      const batchSteps = initialBatchSteps.map((s) => ({ ...s }));
      let currentIdx = -1;
      let currentItemStartMs = performance.now();

      const advanceBatchItem = (nextIdx: number) => {
        if (currentIdx >= stepOffset && currentIdx < batchSteps.length && batchSteps[currentIdx].status === 'running') {
          batchSteps[currentIdx] = {
            ...batchSteps[currentIdx],
            status: 'success',
            durationMs: Math.round(performance.now() - currentItemStartMs),
          };
        }
        currentIdx = nextIdx;
        currentItemStartMs = performance.now();
        if (currentIdx >= stepOffset && currentIdx < batchSteps.length) {
          batchSteps[currentIdx] = {
            ...batchSteps[currentIdx],
            status: 'running',
            detail: tx('실행 준비 중...', 'Preparing execution...'),
          };
        }
        updateProgressSteps(
          jobKey,
          batchSteps.map((s) => ({ ...s }))
        );
      };

      const updateCurrentSubStep = (subSteps: PipelineStep[]) => {
        if (currentIdx < stepOffset || currentIdx >= batchSteps.length) return;
        const activeSub = subSteps.find((s) => s.status === 'running') || subSteps[subSteps.length - 1];
        if (!activeSub) return;
        const doneCount = subSteps.filter((s) => s.status === 'success').length;
        batchSteps[currentIdx] = {
          ...batchSteps[currentIdx],
          detail: `${activeSub.title} (${doneCount}/${subSteps.length})`,
        };
        updateProgressSteps(
          jobKey,
          batchSteps.map((s) => ({ ...s }))
        );
      };

      try {
        const freshNet = await shareBridge.getLocalNetworkInfo();
        setNetInfo(freshNet);
        const batchRes = await shareBridge.applyLocationProfileBatch(targetProfile, freshNet, {
          onHostSteps: (steps) => {
            setHostSteps(steps);
            updateCurrentSubStep(steps);
          },
          onClientSteps: (steps) => {
            setClientSteps(steps);
            updateCurrentSubStep(steps);
          },
          onProgressText: (text) => {
            setLocationBatchProgress(text);
            const hostMatch = text.match(/^(?:호스트 공유폴더|Host share\s*)\((\d+)\//i);
            const clientMatch = text.match(/^(?:네트워크 드라이브|Network drive\s*)\((\d+)\//i);
            if (hostMatch) {
              advanceBatchItem(stepOffset + Math.max(0, parseInt(hostMatch[1], 10) - 1));
            } else if (clientMatch) {
              advanceBatchItem(stepOffset + validShares.length + Math.max(0, parseInt(clientMatch[1], 10) - 1));
            }
          },
        });

        const finalSyncIdx = stepOffset + validShares.length + targetProfile.clientTargets.length;
        advanceBatchItem(finalSyncIdx);

        setShares(shareBridge.getSavedShares());
        setMounts(shareBridge.getSavedMounts());
        if (batchRes.appliedShares > 0 || batchRes.appliedMounts > 0) {
          try {
            const pol = await shareBridge.inspectOsNetworkPolicy(freshNet);
            setPolicyStatus(pol);
          } catch {}
        }
        refreshPortableSnapshot(freshNet.hostname);
        try {
          const updatedPeers = await shareBridge.scanLanPeers(freshNet);
          setPeers(updatedPeers);
        } catch {}
        setLastLocationBatchResult(batchRes);
        appendLog(tx('장소 일괄 적용', 'Location Batch Apply'), batchRes.summary, batchRes.success ? 'success' : 'error');
        showToast(batchRes.summary);

        // Reconcile exact success/error status from batchRes.details
        const shareDetails = batchRes.details.filter((d) => d.kind === 'share');
        const mountDetails = batchRes.details.filter((d) => d.kind === 'mount');
        shareDetails.forEach((d, i) => {
          const targetIdx = stepOffset + i;
          if (batchSteps[targetIdx]) {
            batchSteps[targetIdx] = {
              ...batchSteps[targetIdx],
              status: d.success ? 'success' : 'error',
              detail: d.success ? d.message : batchSteps[targetIdx].detail,
              ...(d.success ? {} : { error: d.message }),
            };
          }
        });
        mountDetails.forEach((d, i) => {
          const targetIdx = stepOffset + validShares.length + i;
          if (batchSteps[targetIdx]) {
            batchSteps[targetIdx] = {
              ...batchSteps[targetIdx],
              status: d.success ? 'success' : 'error',
              detail: d.success ? d.message : batchSteps[targetIdx].detail,
              ...(d.success ? {} : { error: d.message }),
            };
          }
        });
        batchSteps[finalSyncIdx] = {
          ...batchSteps[finalSyncIdx],
          status: 'success',
          durationMs: Math.round(performance.now() - currentItemStartMs),
        };

        if (batchRes.success || (validShares.length === 0 && targetProfile.clientTargets.length === 0)) {
          completeProgressJob(jobKey, batchRes.summary, batchSteps);
        } else {
          const firstErr = batchRes.details.find((d) => !d.success)?.message || batchRes.summary;
          failProgressJob(jobKey, `${batchRes.summary} (${firstErr})`, batchSteps);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        appendLog(tx('장소 일괄 적용', 'Location Batch Apply'), tx(`실행 예외: ${msg}`, `Execution exception: ${msg}`), 'error');
        showToast(tx(`사용장소 일괄 적용 실패: ${msg}`, `Location batch apply failed: ${msg}`));
        failProgressJob(jobKey, msg, batchSteps);
      } finally {
        setIsLocationBatchApplying(false);
        setLocationBatchProgress(null);
      }
    },
    [
      refreshPortableSnapshot,
      appendLog,
      showToast,
      startProgressJob,
      updateProgressSteps,
      completeProgressJob,
      failProgressJob,
      tx,
    ]
  );

  const runPreflightCheckForProfile = useCallback(
    async (targetProfile: LocationProfileFile) => {
      const seq = ++preflightSeqRef.current;
      setPreflightTargetProfile(targetProfile);
      setPreflightReport(null);
      setPreflightChecking(true);
      setPreflightModalOpen(true);
      try {
        const freshNet = await shareBridge.getLocalNetworkInfo();
        if (seq !== preflightSeqRef.current) return;
        setNetInfo(freshNet);
        const report = await shareBridge.preflightLocationProfileBatch(targetProfile, freshNet);
        if (seq !== preflightSeqRef.current) return;
        setPreflightReport(report);
        appendLog(
          tx('사전 검증', 'Pre-flight Check'),
          tx(
            `'${targetProfile.locationName}' Pre-flight Check: 통과 ${report.passCount} · 주의 ${report.warningCount} · 오류 ${report.failCount}`,
            `'${targetProfile.locationName}' Pre-flight: Pass ${report.passCount} · Warn ${report.warningCount} · Fail ${report.failCount}`
          ),
          report.hasBlockingErrors ? 'error' : 'success'
        );
      } catch (err) {
        if (seq !== preflightSeqRef.current) return;
        const msg = err instanceof Error ? err.message : tx('알 수 없는 오류', 'Unknown error');
        showToast(tx(`사전 검증 실행 실패: ${msg}`, `Pre-flight check failed: ${msg}`));
      } finally {
        if (seq === preflightSeqRef.current) {
          setPreflightChecking(false);
        }
      }
    },
    [appendLog, showToast, tx]
  );

  const handleBatchApplyLocation = useCallback(
    async (profileIdOverride?: string) => {
      let targetProfile = activeLocationProfile;
      if (profileIdOverride) {
        const loaded = await shareBridge.loadLocationProfile(profileIdOverride);
        if (!loaded.success || !loaded.profile) {
          showToast(loaded.error || tx('적용할 사용장소 파일을 불러오지 못했습니다.', 'Failed to load location profile to apply.'));
          return;
        }
        targetProfile = loaded.profile;
        applyLocationProfileToWorkspace(loaded.profile, false);
      }
      if (!targetProfile) {
        showToast(tx('먼저 적용할 사용장소 프로필을 선택하세요.', 'Please select a location profile first.'));
        return;
      }

      setLocationModalOpen(false);
      await runPreflightCheckForProfile(targetProfile);
    },
    [activeLocationProfile, applyLocationProfileToWorkspace, runPreflightCheckForProfile, showToast, tx]
  );

  const handleSwitchAndPreflightMatchedProfile = useCallback(
    async (profileId: string) => {
      const loaded = await shareBridge.loadLocationProfile(profileId);
      if (!loaded.success || !loaded.profile) {
        showToast(loaded.error || tx('일치하는 사용장소 프로필을 불러오지 못했습니다.', 'Failed to load matched location profile.'));
        return;
      }
      applyLocationProfileToWorkspace(loaded.profile, true);
      setDetectedNetworkChange(null);
      await runPreflightCheckForProfile(loaded.profile);
    },
    [applyLocationProfileToWorkspace, runPreflightCheckForProfile, showToast, tx]
  );

  const siteHealthReport = useMemo(
    () =>
      evaluateSiteHealth({
        netInfo,
        shares,
        mounts,
        policyStatus,
        printers: localPrinters,
        spoolerRunning,
        nowMs: nowMs + healthCheckTick * 0,
      }),
    [netInfo, shares, mounts, policyStatus, localPrinters, spoolerRunning, nowMs, healthCheckTick]
  );

  const healthCheckInFlightRef = useRef(false);

  const handleRunSiteHealthCheck = useCallback(async () => {
    if (healthCheckInFlightRef.current) return;
    healthCheckInFlightRef.current = true;
    setIsHealthChecking(true);
    try {
      const [printerRes, pol] = await Promise.all([
        listLocalPrinters(),
        shareBridge.inspectOsNetworkPolicy(netInfoRef.current),
      ]);
      if (pol) {
        setPolicyStatus(pol);
      }
      if (printerRes.success) {
        setLocalPrinters(printerRes.printers);
        setSpoolerRunning(printerRes.spoolerRunning);
      }
      setHealthCheckTick((t) => t + 1);
    } catch {
      // Keep previous snapshot on transient polling failures
    } finally {
      healthCheckInFlightRef.current = false;
      setIsHealthChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!healthAutoIntervalSec || healthAutoIntervalSec <= 0) return;
    const timer = window.setInterval(() => {
      if (busyOpsRef.current || refreshTabInFlightRef.current) return;
      void handleRunSiteHealthCheck();
    }, healthAutoIntervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [healthAutoIntervalSec, handleRunSiteHealthCheck]);

  const handleHealthCheckAction = useCallback(
    (action: HealthCheckActionKey) => {
      switch (action) {
        case 'open_diagnostics':
          void handleOpenDiagnostics();
          break;
        case 'open_matrix':
          setActiveSection('matrix');
          break;
        case 'open_printer':
          setPrinterModalOpen(true);
          break;
        case 'open_wizard':
          setQuickStartOpen(true);
          break;
        case 'reconnect_drives':
          void handleRecoverAllOfflineDrives();
          break;
        case 'open_host':
          setActiveSection('workspace');
          setRoleMode('host');
          break;
        case 'open_client':
          setActiveSection('workspace');
          setRoleMode('client');
          break;
      }
    },
    [handleOpenDiagnostics, handleRecoverAllOfflineDrives]
  );

  return (
    <div className={`${isEmbedded ? 'min-h-full' : 'min-h-screen'} flex flex-col bg-slate-50 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100`}>
      <TopBar
        activeSection={activeSection}
        roleMode={roleMode}
        availableUpdateTag={latestRelease?.tagName || null}
        backupCount={backupStatus?.snapshots.length || 0}
        onOpenUpdateModal={() => setUpdateModalOpen(true)}
        onOpenBackupModal={() => void handleOpenBackupModal()}
        onNavigate={handleNavigate}
        onOpenDiagnostics={() => void handleOpenDiagnostics()}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            <button
              id="role-switch-host"
              type="button"
              onClick={() => {
                setActiveSection('workspace');
                setRoleMode('host');
              }}
              className={`px-3 sm:px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-colors sm:whitespace-nowrap cursor-pointer ${
                activeSection === 'workspace' && roleMode === 'host'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Server className="w-3.5 h-3.5 shrink-0" />
              <span>{tx('메인 PC (개설)', 'Main PC (Host)')}</span>
            </button>
            <button
              id="role-switch-client"
              type="button"
              onClick={() => {
                setActiveSection('workspace');
                setRoleMode('client');
              }}
              className={`px-3 sm:px-4 py-2 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-colors sm:whitespace-nowrap cursor-pointer ${
                activeSection === 'workspace' && roleMode === 'client'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Laptop className="w-3.5 h-3.5 shrink-0" />
              <span>{tx('클라이언트 PC (접속)', 'Client PC (Connect)')}</span>
            </button>
          </div>

          <div className="flex items-center gap-4">
            <span className="tabular-data text-xs text-slate-500 dark:text-slate-400">
              {netInfo.isElectron ? tx('Windows 관리자 런타임', 'Windows Admin Runtime') : tx('웹 프리뷰 시뮬레이션 모드', 'Web Preview Simulation Mode')} ·{' '}
              {formatEraShortLabel(policyStatus?.osEra || netInfo.osEra, policyStatus?.osBuild || netInfo.osBuild, policyStatus?.osDisplayVersion || netInfo.osDisplayVersion)} ·{' '}
              {netInfo.primaryIp} · {portableStatus.writable ? tx('USB 자동 동기화 활성', 'USB Auto-Sync Active') : tx('USB 읽기 전용', 'USB Read-Only')}
            </span>
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={tx('테마 전환', 'Toggle Theme')}
              className="p-2 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <FieldTechQuickBar
          healthReport={siteHealthReport}
          sharedPrinterCount={localPrinters.filter((p) => p.isShared || p.isNetworkConnection).length}
          printerMode={activeSection === 'workspace' ? (roleMode === 'host' ? 'share' : 'connect') : 'both'}
          onOpenQuickStart={() => setQuickStartOpen(true)}
          onOpenBatchSetup={
            activeSection === 'workspace' && roleMode === 'client'
              ? () => {
                  setBatchPreset(null);
                  setBatchSetupOpen(true);
                }
              : undefined
          }
          onOpenPrinterSharing={() => setPrinterModalOpen(true)}
          onOpenHealthCheck={() => {
            setHealthModalOpen(true);
            void handleRunSiteHealthCheck();
          }}
          onOpenSiteReport={() => setReportModalOpen(true)}
        />

        {netInfo.isElectron && !netInfo.isAdmin && (
          <div className="px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              {tx(
                '현재 표준 사용자 권한으로 실행되었습니다. 방화벽 개방, 레지스트리 정책 변경 및 SMB 공유 생성을 위해 관리자 권한으로 실행해 주세요.',
                'Running with standard user privileges. Please relaunch as Administrator to open firewall ports, modify registry policies, and create SMB shares.'
              )}
            </span>
          </div>
        )}

        {(!portableStatus.writable || portableStatus.corruptedRecovered) && (
          <div className="px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {!portableStatus.writable
                ? tx(
                    `실행 파일 폴더(${portableStatus.directory})가 ${portableStatus.writeProtected ? '쓰기 금지(읽기 전용)' : '쓰기 불가'} 상태이므로 변경 사항이 USB ${portableStatus.fileName}에 자동 저장되지 않습니다.${portableStatus.writeError ? ` (${portableStatus.writeError})` : ''}`,
                    `Application folder (${portableStatus.directory}) is ${portableStatus.writeProtected ? 'write-protected (read-only)' : 'not writable'}, so changes will not auto-save to USB ${portableStatus.fileName}.${portableStatus.writeError ? ` (${portableStatus.writeError})` : ''}`
                  )
                : tx(
                    '손상된 USB 포터블 데이터 파일이 안전하게 백업 복구되었습니다. 공유를 다시 생성하면 새 설정 파일이 자동 기록됩니다.',
                    'A corrupted USB portable data file was safely backed up and recovered. Recreating a share will record a fresh configuration file.'
                  )}
            </span>
          </div>
        )}

        {expiryAlerts.length > 0 && (
          <div
            id="share-expiry-alert-banner"
            role="alert"
            className="px-5 py-4 rounded-xl border border-amber-500/45 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3 min-w-0">
              <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  {tx(`임시 공유 만료 알림 (${expiryAlerts.length}건)`, `Temporary Share Expiry Alert (${expiryAlerts.length})`)}
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  {expiryAlerts
                    .map(
                      (a) =>
                        `'${a.shareName}' (${tx(`${a.expiredAt} 만료`, `Expired ${a.expiredAt}`)} · ${a.autoRevoked ? tx('공유 자동 해제됨', 'Auto-revoked') : tx('수동 해제 대기', 'Pending manual revoke')})`
                    )
                    .join(', ')}
                  {tx(
                    '. 보안을 위해 완화된 SMB·게스트·LSA 정책을 표준 보안으로 원복할 수 있습니다.',
                    '. For security, you can roll back relaxed SMB/Guest/LSA policies to standard defaults.'
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                id="btn-expiry-security-rollback"
                type="button"
                onClick={() => void handleExpirySecurityRollback()}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {tx('만료 공유 해제 & 보안 원복', 'Revoke Expired & Rollback Security')}
              </button>
              <button
                type="button"
                onClick={() => setExpiryAlerts([])}
                aria-label={tx('만료 알림 닫기', 'Dismiss expiry alert')}
                className="p-1.5 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {myPendingHostTask && (
          <div
            id="my-pending-host-task-banner"
            role="status"
            className="px-5 py-4 rounded-xl border border-indigo-500/40 bg-indigo-500/8 dark:bg-indigo-500/12 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 min-w-0">
              <Zap className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {tx(
                    `USB에 이 PC(${netInfo.hostname})용 호스트 정책 자동 적용 대기 작업이 있습니다`,
                    `Pending Host Policy Task Found on USB for This PC (${netInfo.hostname})`
                  )}
                </div>
                <p className="tabular-data text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {tx('요청 PC:', 'Requested by:')} <span className="font-semibold">{myPendingHostTask.requestedByHostName}</span>
                  {myPendingHostTask.requestedByIp ? ` (${myPendingHostTask.requestedByIp})` : ''} · {tx('저장 일시:', 'Saved:')}{' '}
                  {formatSnapshotTimestamp(myPendingHostTask.createdAt)} · {tx('해결 대상:', 'Targets:')}{' '}
                  <span className="font-semibold">
                    {myPendingHostTask.conflictLabels.join(' · ') || tx('SMB · 게스트 정책 정렬', 'SMB · Guest Policy Alignment')}
                  </span>
                  {myPendingHostTask.includeGuestUnlock ? tx(' · Guest 무비밀번호 완전 개방 포함', ' · Includes Full Guest Passwordless Unlock') : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-end lg:self-center">
              <button
                id="btn-apply-my-pending-task"
                type="button"
                disabled={isApplyingPendingHostTask || isAutoAligning}
                onClick={() => void handleApplyPendingHostTask(myPendingHostTask)}
                className="px-3.5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Zap className="w-3.5 h-3.5" />
                {isApplyingPendingHostTask ? tx('적용 중...', 'Applying...') : tx('대기 작업 지금 적용', 'Apply Queued Task Now')}
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('matrix')}
                className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg whitespace-nowrap cursor-pointer"
              >
                {tx('매트릭스 상세', 'Matrix Details')}
              </button>
              {confirmingDismissPendingTask ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDeletePendingHostTask(myPendingHostTask.targetHostName)}
                    className="px-2.5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer"
                  >
                    {tx('삭제 확정', 'Confirm Delete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDismissPendingTask(false)}
                    className="px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    {tx('취소', 'Cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDismissPendingTask(true)}
                  className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {tx('대기 삭제', 'Dismiss')}
                </button>
              )}
            </div>
          </div>
        )}

        <TroubleshootHandoffBanner
          tickets={troubleshootTickets}
          matchResult={troubleshootMatch}
          currentHostname={netInfo.hostname}
          writeProtected={portableStatus.writeProtected}
          policyStatus={policyStatus}
          lastPatchResult={lastPatchResult}
          pendingHostTask={myPendingHostTask}
          onOpenWizard={handleOpenTroubleshootWizard}
          onOpenMatrix={() => setActiveSection('matrix')}
          onDeleteTicket={handleDeleteTroubleshootTicket}
          onClearResolved={handleClearResolvedTroubleshootTickets}
        />

        {activeSection === 'workspace' && (
          <LocationProfileBar
            profiles={locationProfiles}
            activeProfile={activeLocationProfile}
            isBatchApplying={isLocationBatchApplying}
            batchProgressText={locationBatchProgress}
            lastBatchResult={lastLocationBatchResult}
            currentNetwork={netInfo}
            networkChange={detectedNetworkChange}
            autoWatchEnabled={networkWatchEnabled}
            onToggleAutoWatch={handleToggleNetworkWatch}
            onSwitchAndPreflightMatchedProfile={(id) => void handleSwitchAndPreflightMatchedProfile(id)}
            onDismissNetworkChange={handleDismissNetworkChange}
            onSelectProfile={(id) => void handleSelectLocationProfile(id)}
            onOpenSaveModal={() => {
              setLocationModalEditProfileId(null);
              setLocationModalTab('save');
              setLocationModalOpen(true);
            }}
            onOpenManagerModal={() => {
              setLocationModalEditProfileId(null);
              setLocationModalTab('manage');
              setLocationModalOpen(true);
            }}
            onEditActiveProfile={() => {
              if (!activeLocationProfile) return;
              setLocationModalTab('manage');
              setLocationModalEditProfileId(activeLocationProfile.profileId);
              setLocationModalOpen(true);
            }}
            onQuickImportJson={() => void handleImportLocationJson()}
            onBatchApply={() => void handleBatchApplyLocation()}
            onDismissBatchResult={() => setLastLocationBatchResult(null)}
          />
        )}

        {activeSection === 'workspace' && roleMode === 'host' && remotePortableShares.length > 0 && (() => {
          const localHostLower = netInfo.hostname.trim().toLowerCase();
          const matchedHostShare = localHostLower
            ? remotePortableShares.find(
                (s) =>
                  (s.intendedClientHost || '').trim().toLowerCase() === localHostLower ||
                  s.allowedPeers?.some((p) => (p.intendedClientHost || '').trim().toLowerCase() === localHostLower)
              )
            : undefined;
          const featuredRemoteShare = matchedHostShare || remotePortableShares[0];
          return (
            <div className="px-5 py-4 rounded-xl border border-indigo-500/35 bg-indigo-500/5 dark:bg-indigo-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Usb className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <p className="text-xs text-slate-700 dark:text-slate-200 min-w-0">
                  {locale === 'en' ? (
                    <>
                      Detected {remotePortableShares.length} share configuration(s) from another Main PC (<span className="tabular-data font-semibold">{featuredRemoteShare.sourceHostName} · {featuredRemoteShare.sourceIp}</span>) on USB{matchedHostShare ? ' (designated for this PC)' : ''}. If this is a client PC, you can connect immediately.
                    </>
                  ) : (
                    <>
                      USB에서 다른 메인 PC(<span className="tabular-data font-semibold">{featuredRemoteShare.sourceHostName} · {featuredRemoteShare.sourceIp}</span>)의 공유 설정 {remotePortableShares.length}건을 감지했습니다{matchedHostShare ? ' (이 PC 전용 지정 항목 있음)' : ''}. 현재 클라이언트 PC라면 바로 연결할 수 있습니다.
                    </>
                  )}
                </p>
              </div>
              <button
                id="btn-jump-client-autofill"
                type="button"
                onClick={() => handleJumpToClientWithAutoFill(featuredRemoteShare)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-end sm:self-center"
              >
                {tx('클라이언트 연결로 이동 · 자동 채우기', 'Go to Client Connect · Auto-Fill')}
              </button>
            </div>
          );
        })()}

        {activeSection === 'workspace' && roleMode === 'host' && (
          <div key="tab-host" className="ahbi-tab-enter">
          <HostPanel
            netInfo={netInfo}
            shares={shares}
            steps={hostSteps}
            isExecuting={isHostExecuting || isLocationBatchApplying}
            isRefreshing={isRefreshingTab}
            nowMs={nowMs}
            policyStatus={policyStatus}
            isTogglingEmptyPasswordPolicy={isTogglingEmptyPasswordPolicy}
            initialConfig={hostDraft}
            pendingHostPreset={pendingHostPreset}
            onClearPendingHostPreset={() => setPendingHostPreset(null)}
            onConfigChange={setHostDraft}
            onSelectFolder={shareBridge.selectFolder}
            onCreateShare={handleCreateShare}
            onRemoveShare={handleRemoveShare}
            onOpenFolder={handleOpenPath}
            onRefresh={() => handleRefreshTab({ inspectPolicy: true, tabLabel: tx('공유 개설', 'Share Setup') })}
            onOpenTroubleshootWizard={() => handleOpenTroubleshootWizard()}
            onToggleBlockEmptyPasswordAccounts={handleToggleBlockEmptyPasswordAccounts}
          />
          </div>
        )}

        {activeSection === 'workspace' && roleMode === 'client' && (
          <div key="tab-client" className="ahbi-tab-enter">
          <ClientPanel
            peers={peers}
            mounts={mounts}
            steps={clientSteps}
            isScanning={isScanning}
            isConnecting={isClientConnecting || isLocationBatchApplying}
            isRefreshing={isRefreshingTab}
            portableShares={portableShares}
            locationSavedShares={activeLocationProfile?.savedShares || []}
            locationHostPreset={activeLocationProfile?.hostPreset || null}
            activeShares={shares}
            portableStatus={portableStatus}
            currentHostname={netInfo.hostname}
            subnetPrefix={extractSubnetPrefix(netInfo.subnetPrefix, netInfo.primaryIp ? [netInfo.primaryIp] : [])}
            hostPolicySnapshots={hostPolicySnapshots}
            localPolicyStatus={policyStatus}
            pendingAutoFillEntry={pendingAutoFillEntry}
            onClearPendingAutoFill={() => setPendingAutoFillEntry(null)}
            onPortableAutoFill={handlePortableAutoFillLog}
            initialConfig={clientDraft}
            pendingClientAuthMode={pendingClientAuthMode}
            pendingLocationTarget={pendingLocationTarget}
            savedLocationTargets={activeLocationProfile?.clientTargets || []}
            activeLocationName={activeLocationProfile?.locationName}
            onClearPendingClientAuthMode={() => setPendingClientAuthMode(null)}
            onClearPendingLocationTarget={() => setPendingLocationTarget(null)}
            onConfigChange={setClientDraft}
            onOpenMatrix={() => setActiveSection('matrix')}
            onOpenDiagnostics={(errText) => {
              void handleOpenDiagnostics(errText);
            }}
            onOpenTroubleshootWizard={() => handleOpenTroubleshootWizard()}
            onScanLan={handleScanLan}
            onRefresh={() => handleRefreshTab({ scanLan: true, inspectPolicy: true, tabLabel: tx('클라이언트 연결', 'Client Connect') })}
            onConnect={handleConnectClient}
            onUnmount={handleUnmount}
            onOpenDrive={handleOpenPath}
            onCreateIpShortcut={handleCreateIpShortcut}
            onPeerSharesDiscovered={handleUpdatePeerShares}
            onTargetHostChange={setActiveTargetHost}
            onAbshareTokenValidityChange={(valid) => {
              hasValidAbshareTokenRef.current = valid;
            }}
            onDeleteHostPolicySnapshot={handleDeleteHostPolicySnapshot}
            onDeletePortableShare={handleDeletePortableHostShare}
            offlineRecoveryPlans={offlineRecoveryPlans}
            isRecoveringDrives={isRecoveringDrives}
            recoveringDriveLetter={recoveringDriveLetter}
            onRecoverSingleDrive={handleRecoverSingleDrive}
            onRecoverAllOfflineDrives={handleRecoverAllOfflineDrives}
            onCleanAllOfflineDrives={handleCleanAllOfflineDrives}
            onFillDriveForPassword={handleFillDriveForPassword}
            onOpenBatchMount={(preset) => {
              setBatchPreset(preset);
              setBatchSetupOpen(true);
            }}
          />
          </div>
        )}

        {activeSection === 'matrix' && (
          <div key="tab-matrix" className="ahbi-tab-enter">
          <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">{tx('패널을 불러오는 중...', 'Loading panel...')}</div>}>
          <NetworkMatrixPanel
            netInfo={netInfo}
            policyStatus={policyStatus}
            hostPolicySnapshots={hostPolicySnapshots}
            pendingHostActions={pendingHostActions}
            portableShares={portableShares}
            mountedDrives={mounts}
            activeShareCount={shares.length}
            activeMountCount={mounts.length}
            lastPatchResult={lastPatchResult}
            lastAutoAlignResult={lastAutoAlignResult}
            isInspecting={isPolicyInspecting}
            isRefreshing={isRefreshingTab}
            isAutoAligning={isAutoAligning}
            isApplyingPendingHostTask={isApplyingPendingHostTask}
            isApplyingMode={applyingPatchMode}
            onInspectPolicy={handleInspectOsPolicy}
            onRefresh={() => handleRefreshTab({ inspectPolicy: true, tabLabel: tx('OS 호환성 매트릭스', 'OS Compatibility Matrix') })}
            onApplyPatch={handleApplyOsPatch}
            onSyncMatchedPolicies={handleSyncMatchedPolicies}
            onFullSecurityRollback={handleFullSecurityRollback}
            onProbeRemoteHost={handlePingHost}
            onSavePendingHostTask={handleSavePendingHostTask}
            onDeletePendingHostTask={handleDeletePendingHostTask}
            onApplyPendingHostTask={handleApplyPendingHostTask}
            onTriggerReboot={handleTriggerReboot}
            onOpenWindowsUpdate={handleOpenWindowsUpdate}
            onNotify={showToast}
            onDeleteHostPolicySnapshot={handleDeleteHostPolicySnapshot}
            onClearAllHostPolicySnapshots={handleClearAllHostPolicySnapshots}
            troubleshootTickets={troubleshootTickets}
            troubleshootMatch={troubleshootMatch}
            onOpenTroubleshootWizard={handleOpenTroubleshootWizard}
          />
          </Suspense>
          </div>
        )}

        {activeSection === 'legacy' && (
          <div key="tab-legacy" className="ahbi-tab-enter">
          <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">{tx('패널을 불러오는 중...', 'Loading panel...')}</div>}>
          <LegacySharingPanel
            netInfo={netInfo}
            policyStatus={policyStatus}
            lastPatchResult={lastPatchResult}
            rollbackSnapshot={legacyRollbackSnapshot}
            shares={shares}
            mounts={mounts}
            peers={peers}
            portableShares={portableShares}
            portableStatus={portableStatus}
            hostSteps={legacyHostSteps}
            clientSteps={legacyClientSteps}
            nowMs={nowMs}
            isInspecting={isPolicyInspecting}
            isRefreshing={isRefreshingTab}
            isScanning={isScanning}
            isHostExecuting={isHostExecuting}
            isClientConnecting={isClientConnecting}
            isApplyingMode={applyingPatchMode}
            onInspectPolicy={handleInspectOsPolicy}
            onRefresh={() => handleRefreshTab({ scanLan: true, inspectPolicy: true, tabLabel: tx('구형 OS 공유', 'Legacy OS Sharing') })}
            onApplyPatch={handleApplyOsPatch}
            onSelectFolder={shareBridge.selectFolder}
            onCreateLegacyHostShare={handleCreateLegacyHostShare}
            onRemoveShare={handleRemoveShare}
            onScanLan={handleScanLan}
            onConnectLegacyClient={handleConnectLegacyClient}
            onUnmount={handleUnmount}
            onOpenPath={handleOpenPath}
            onCreateIpShortcut={handleCreateIpShortcut}
            onPeerSharesDiscovered={handleUpdatePeerShares}
            onExportBundle={handleExportLegacyBundle}
            onTriggerReboot={handleTriggerReboot}
            onBridgeImported={handleBridgeImported}
            onOpenMatrix={() => setActiveSection('matrix')}
            onOpenDiagnostics={(errText) => {
              void handleOpenDiagnostics(errText);
            }}
            onOpenTroubleshootWizard={() => handleOpenTroubleshootWizard()}
            onNotify={showToast}
          />
          </Suspense>
          </div>
        )}

        {activeSection === 'logs' && (
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/60 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {tx(`작업 실행 이력 (${activityLog.length})`, `Action Execution Logs (${activityLog.length})`)}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono break-all">
                  {appLogInfo?.supported && appLogInfo.directory
                    ? tx(
                        `로그 파일 자동 저장: ${appLogInfo.currentFilePath || appLogInfo.directory}${appLogInfo.writeProtected ? ' (쓰기 금지 감지됨)' : ''}`,
                        `Auto-saved log file: ${appLogInfo.currentFilePath || appLogInfo.directory}${appLogInfo.writeProtected ? ' (Write-protected)' : ''}`
                      )
                    : tx(
                        '앱 실행 폴더 하위 log\\AhBiShare_YYYY-MM-DD.log 파일에 자동 기록됩니다.',
                        'Automatically saved to log\\AhBiShare_YYYY-MM-DD.log under the application folder.'
                      )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  id="btn-logs-open-backup"
                  type="button"
                  onClick={() => void handleOpenBackupModal()}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer tabular-data"
                >
                  <Archive className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  {tx(`백업·복원 관리 (${backupStatus?.snapshots.length || 0})`, `Backup & Restore (${backupStatus?.snapshots.length || 0})`)}
                </button>
                {appLogInfo?.supported && appLogInfo.directory && (
                  <button
                    id="btn-open-log-folder"
                    type="button"
                    onClick={() => void handleOpenPath(appLogInfo.directory)}
                    className="px-3.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    {tx('로그 폴더 열기', 'Open Log Folder')}
                  </button>
                )}
                <button
                  id="btn-refresh-logs"
                  type="button"
                  disabled={isRefreshingTab}
                  onClick={() => void handleRefreshTab({ inspectPolicy: true, tabLabel: tx('실행 이력', 'Activity Logs') })}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingTab ? 'animate-spin text-indigo-500' : ''}`} />
                  {isRefreshingTab ? tx('새로고침 중...', 'Refreshing...') : tx('새로고침', 'Refresh')}
                </button>
                {activityLog.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActivityLog([])}
                    className="px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    {tx('이력 비우기', 'Clear Logs')}
                  </button>
                )}
              </div>
            </div>
            {activityLog.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                {tx('실행된 공유 개설 또는 클라이언트 연결 이력이 아직 없습니다.', 'No share creation or client connection actions have been logged yet.')}
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {activityLog.map((entry) => (
                  <li key={entry.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="tabular-data text-xs text-slate-400 shrink-0">{entry.time}</span>
                      <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                        {entry.role}
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 truncate">{entry.summary}</span>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        entry.status === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {entry.status === 'success' ? tx('성공', 'Success') : tx('실패', 'Failed')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {activeSection === 'rollback' && (
          <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">{tx('패널을 불러오는 중...', 'Loading panel...')}</div>}>
          <RollbackPanel
            netInfo={netInfo}
            policyStatus={policyStatus}
            activeShareCount={shares.length}
            activeMountCount={mounts.length}
            isInspecting={isPolicyInspecting}
            isRefreshing={isRefreshingTab}
            onRollback={handleRollback}
            onFullSecurityRollback={handleFullSecurityRollback}
            onInspectPolicy={handleInspectOsPolicy}
            onRefresh={() => handleRefreshTab({ inspectPolicy: true, tabLabel: tx('보안 원복', 'Security Rollback') })}
            onRestoreDefaults={handleSyncMatchedPolicies}
            onNotify={showToast}
          />
          </Suspense>
        )}
      </main>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-[60] max-w-md px-4 py-3 text-xs font-medium text-white bg-slate-900 dark:bg-slate-800 border border-slate-700 rounded-lg shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      <footer className="border-t border-slate-200 dark:border-slate-800 py-6 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-6xl mx-auto flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="tabular-data font-medium text-slate-700 dark:text-slate-300">
              AhBi_Share_OneClick v{APP_VERSION} · Copyright © 2026 AhBiYout. All rights reserved.
            </span>
            <div className="flex flex-wrap items-center gap-4">
              <button
                id="btn-footer-check-updates"
                type="button"
                disabled={isCheckingUpdates}
                onClick={() => void runUpdateCheck(true)}
                className="hover:text-slate-900 dark:hover:text-slate-200 underline underline-offset-4 cursor-pointer disabled:opacity-50"
              >
                {isCheckingUpdates ? tx('업데이트 확인 중...', 'Checking updates...') : tx('GitHub 업데이트 확인', 'Check GitHub Updates')}
              </button>
              <button
                type="button"
                onClick={() => void handleOpenDiagnostics()}
                className="hover:text-slate-900 dark:hover:text-slate-200 underline underline-offset-4 cursor-pointer"
              >
                {tx('SMB 서비스 및 포트 445 점검', 'Inspect SMB Service & Port 445')}
              </button>
              <button
                id="btn-footer-license-notices"
                type="button"
                onClick={() => {
                  setLicenseModalTab('mit');
                  setLicenseModalOpen(true);
                }}
                className="hover:text-slate-900 dark:hover:text-slate-200 underline underline-offset-4 cursor-pointer"
              >
                {tx('라이선스 및 오픈소스 고지', 'License & Open-Source Notices')}
              </button>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
            <span className="font-semibold text-slate-600 dark:text-slate-300">{tx('제작자 및 공식 채널 안내', 'Author & Official Channels')}</span>
            <span>{tx('개발자 · 저작권:', 'Developer · Copyright:')} <strong className="text-slate-800 dark:text-slate-200">AhBiYout</strong></span>
            <span>
              {tx('소속회사:', 'Affiliation:')}{' '}
              <a
                href="https://www.cisnet.co.kr"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (window.ahbiShareElectron?.openExternalUrl) {
                    e.preventDefault();
                    void openExternalReleaseUrl('https://www.cisnet.co.kr');
                  }
                }}
                className="text-indigo-600 dark:text-indigo-400 hover:underline underline-offset-2 font-medium"
              >
                {tx('(주)청운정보시스템 (cisnet.co.kr)', 'Cheongwoon Information Systems (cisnet.co.kr)')}
              </a>
            </span>
            <span>
              {tx('GitHub 저장소:', 'GitHub Repository:')}{' '}
              <a
                href="https://github.com/ahbiyout-all/AhBiShare-OneClick"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (window.ahbiShareElectron?.openExternalUrl) {
                    e.preventDefault();
                    void openExternalReleaseUrl('https://github.com/ahbiyout-all/AhBiShare-OneClick');
                  }
                }}
                className="text-indigo-600 dark:text-indigo-400 hover:underline underline-offset-2"
              >
                github.com/ahbiyout-all/AhBiShare-OneClick
              </a>
            </span>
            <span>
              {tx('공식 구글 블로그:', 'Official Blog:')}{' '}
              <a
                href="https://ahbiyoutvibe.blogspot.com/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (window.ahbiShareElectron?.openExternalUrl) {
                    e.preventDefault();
                    void openExternalReleaseUrl('https://ahbiyoutvibe.blogspot.com/');
                  }
                }}
                className="text-indigo-600 dark:text-indigo-400 hover:underline underline-offset-2"
              >
                ahbiyoutvibe.blogspot.com
              </a>
            </span>
          </div>
        </div>
      </footer>

      <Suspense fallback={null}>
        {diagOpen && (
          <DiagnosticsModal
            isOpen={diagOpen}
            isLoading={diagLoading}
            checks={diagChecks}
            defaultTargetHost={activeTargetHost || clientDraft.targetHost || peers[0]?.ipAddress || ''}
            subnetPrefix={extractSubnetPrefix(netInfo.subnetPrefix, netInfo.primaryIp ? [netInfo.primaryIp] : [])}
            defaultShareName={clientDraft.shareName || 'AhBiShared'}
            activeErrorCode={diagErrorText}
            failedErrorText={diagErrorText}
            suggestedTargets={suggestedTargets}
            policyStatus={policyStatus}
            onOpenMatrix={() => setActiveSection('matrix')}
            onSwitchToAccountMode={() => {
              setClientDraft((prev) => ({ ...prev, authMode: 'account' }));
              setPendingClientAuthMode({ key: String(Date.now()), authMode: 'account' });
              setRoleMode('client');
              setActiveSection('workspace');
              showToast(tx('보안 계정 모드로 전환되었습니다. 계정 정보를 확인하고 연결을 실행하세요.', 'Switched to Secure Account mode. Verify your credentials and connect.'));
            }}
            onPingHost={handlePingHost}
            onClose={() => {
              setDiagOpen(false);
              setDiagErrorText(null);
            }}
            onRerun={() => void handleOpenDiagnostics(diagErrorText || undefined)}
          />
        )}

        {updateModalOpen && (
          <UpdateModal
            isOpen={updateModalOpen}
            currentVersion={APP_VERSION}
            release={latestRelease}
            osBuild={policyStatus?.osBuild || netInfo.osBuild}
            isRechecking={isCheckingUpdates}
            onRecheck={() => void runUpdateCheck(true)}
            onSkipVersion={(tag) => {
              skipUpdateTag(tag);
              showToast(
                tx(
                  `${tag} 버전 자동 알림을 건너뜁니다. 상단/하단 버튼에서 언제든 다시 확인할 수 있습니다.`,
                  `Skipped auto-notifications for ${tag}. You can re-check anytime from the header or footer.`
                )
              );
            }}
            onClose={() => setUpdateModalOpen(false)}
          />
        )}

        {locationModalOpen && (
          <LocationManagerModal
            isOpen={locationModalOpen}
            initialTab={locationModalTab}
            initialEditProfileId={locationModalEditProfileId}
            netInfo={netInfo}
            profiles={locationProfiles}
            storageDirectory={locationStorageDir}
            activeProfile={activeLocationProfile}
            hostDraft={hostDraft}
            activeShares={shares}
            clientDraft={clientDraft}
            mountedDrives={mounts}
            isBatchApplying={isLocationBatchApplying}
            onClose={() => {
              setLocationModalOpen(false);
              setLocationModalEditProfileId(null);
            }}
            onSelectFolder={shareBridge.selectFolder}
            onSaveProfile={handleSaveLocationProfile}
            onLoadProfileForEdit={handleLoadLocationProfileForEdit}
            onUpdateProfile={handleUpdateLocationProfile}
            onSelectProfile={async (id) => {
              await handleSelectLocationProfile(id);
              setLocationModalOpen(false);
              setLocationModalEditProfileId(null);
            }}
            onBatchApplyProfile={handleBatchApplyLocation}
            onExportProfile={handleExportLocationProfile}
            onImportJsonFile={handleImportLocationJson}
            onDeleteProfile={handleDeleteLocationProfile}
          />
        )}

        {preflightModalOpen && (
          <LocationPreflightModal
            isOpen={preflightModalOpen}
            isChecking={preflightChecking}
            isExecuting={isLocationBatchApplying}
            profile={preflightTargetProfile}
            report={preflightReport}
            onClose={() => {
              preflightSeqRef.current += 1;
              setPreflightChecking(false);
              setPreflightModalOpen(false);
            }}
            onRerun={() => {
              if (!preflightTargetProfile) return;
              void (async () => {
                const fresh = await shareBridge.loadLocationProfile(preflightTargetProfile.profileId);
                const target = fresh.success && fresh.profile ? fresh.profile : preflightTargetProfile;
                await runPreflightCheckForProfile(target);
              })();
            }}
            onEditProfile={(profileId) => {
              preflightSeqRef.current += 1;
              setPreflightChecking(false);
              setPreflightModalOpen(false);
              setLocationModalTab('manage');
              setLocationModalEditProfileId(profileId);
              setLocationModalOpen(true);
            }}
            onConfirmExecute={() => {
              if (!preflightTargetProfile) return;
              void executeBatchApplyLocation(preflightTargetProfile, preflightReport);
            }}
          />
        )}

        {troubleshootWizardOpen && (
          <TroubleshootWizardModal
            isOpen={troubleshootWizardOpen}
            tickets={troubleshootTickets}
            selectedTicketId={selectedTroubleshootTicketId}
            matchResult={troubleshootMatch}
            netInfo={netInfo}
            writeProtected={portableStatus.writeProtected}
            policyStatus={policyStatus}
            lastPatchResult={lastPatchResult}
            pendingHostTask={myPendingHostTask}
            onOpenMatrix={() => {
              setTroubleshootWizardOpen(false);
              setActiveSection('matrix');
            }}
            onTriggerReboot={handleTriggerReboot}
            onSelectTicket={setSelectedTroubleshootTicketId}
            onClose={() => setTroubleshootWizardOpen(false)}
            onExecuteStep={handleExecuteTroubleshootStep}
            onSkipStep={handleSkipTroubleshootStep}
            onVerifyTargetReachability={handleVerifyTroubleshootTarget}
            onMarkResolved={handleMarkTroubleshootResolved}
            onDeleteTicket={handleDeleteTroubleshootTicket}
            onClearResolved={handleClearResolvedTroubleshootTickets}
          />
        )}

        {backupModalOpen && (
          <BackupRestoreModal
            isOpen={backupModalOpen}
            status={backupStatus}
            isLoading={backupLoading}
            currentHostname={netInfo.hostname}
            onClose={() => setBackupModalOpen(false)}
            onRefresh={refreshBackupStatus}
            onCreateManualBackup={handleCreateManualBackup}
            onRestoreBackup={handleRestoreBackup}
            onDeleteBackup={handleDeleteBackup}
            onOpenBackupFolder={handleOpenBackupFolder}
          />
        )}

        {licenseModalOpen && (
          <LicenseNoticesModal
            isOpen={licenseModalOpen}
            initialTab={licenseModalTab}
            onClose={() => setLicenseModalOpen(false)}
            onOpenPackagedFolder={
              netInfo.isElectron ? () => shareBridge.openLicenseFolder() : undefined
            }
            onNotify={showToast}
          />
        )}

        {quickStartOpen && (
          <QuickStartFieldWizard
            isOpen={quickStartOpen}
            netInfo={netInfo}
            activeShareCount={shares.length}
            mountedDriveCount={mounts.length}
            healthReport={siteHealthReport}
            onClose={() => setQuickStartOpen(false)}
            onGoHost={() => {
              setActiveSection('workspace');
              setRoleMode('host');
            }}
            onGoClient={() => {
              setActiveSection('workspace');
              setRoleMode('client');
            }}
            onOpenPrinterSharing={() => setPrinterModalOpen(true)}
            onOpenMatrix={() => setActiveSection('matrix')}
            onOpenHealthCheck={() => {
              setHealthModalOpen(true);
              void handleRunSiteHealthCheck();
            }}
            onOpenSiteReport={() => setReportModalOpen(true)}
          />
        )}

        {printerModalOpen && (
          <PrinterSharingModal
            isOpen={printerModalOpen}
            peers={peers}
            defaultHost={clientDraft.targetHost || peers[0]?.ipAddress || ''}
            subnetPrefix={extractSubnetPrefix(netInfo.subnetPrefix, netInfo.primaryIp ? [netInfo.primaryIp] : [])}
            initialTab={activeSection === 'workspace' && roleMode === 'host' ? 'share' : 'connect'}
            viewMode={activeSection === 'workspace' ? (roleMode === 'host' ? 'share' : 'connect') : 'both'}
            onClose={() => setPrinterModalOpen(false)}
            onPrintersChanged={(list, spRunning) => {
              setLocalPrinters(list);
              setSpoolerRunning(spRunning);
            }}
            onPolicyRefresh={() => {
              void handleRefreshTab({
                scanLan: false,
                inspectPolicy: true,
                tabLabel: tx('프린터 RPC 정책', 'Printer RPC Policy'),
              });
            }}
            onNotify={showToast}
          />
        )}

        {batchSetupOpen && (
          <BatchFieldSetupModal
            isOpen={batchSetupOpen}
            peers={peers}
            existingMounts={mounts}
            portableShares={portableShares}
            defaultHost={clientDraft.targetHost || peers[0]?.ipAddress || ''}
            subnetPrefix={extractSubnetPrefix(netInfo.subnetPrefix, netInfo.primaryIp ? [netInfo.primaryIp] : [])}
            initialBatchPreset={batchPreset}
            onClose={() => {
              setBatchSetupOpen(false);
              setBatchPreset(null);
            }}
            onOpenDrive={handleOpenPath}
            onSaveQueueToProfile={handleSaveBatchQueueToProfile}
            onPolicyRefresh={() => {
              void handleRefreshTab({
                scanLan: false,
                inspectPolicy: true,
                tabLabel: tx('프린터 RPC 정책', 'Printer RPC Policy'),
              });
            }}
            onCompleted={() => {
              void handleRefreshTab({ scanLan: false, inspectPolicy: false, tabLabel: tx('다중 일괄 연결', 'Batch Connect') });
            }}
            onNotify={showToast}
          />
        )}

        {healthModalOpen && (
          <HealthCheckModal
            isOpen={healthModalOpen}
            report={siteHealthReport}
            isChecking={isHealthChecking}
            autoIntervalSec={healthAutoIntervalSec}
            onChangeAutoInterval={setHealthAutoIntervalSec}
            onRunNow={() => void handleRunSiteHealthCheck()}
            onAction={handleHealthCheckAction}
            onClose={() => setHealthModalOpen(false)}
          />
        )}

        {reportModalOpen && (
          <SiteReportModal
            isOpen={reportModalOpen}
            netInfo={netInfo}
            shares={shares}
            mounts={mounts}
            policyStatus={policyStatus}
            healthReport={siteHealthReport}
            printers={localPrinters}
            onClose={() => setReportModalOpen(false)}
            onNotify={showToast}
          />
        )}

        {networkProfilePromptOpen && (
          <NetworkProfileSelectModal
            isOpen={networkProfilePromptOpen}
            currentProfile={String(policyStatus?.networkProfile || '')}
            isApplying={isApplyingNetworkProfile}
            onSelect={(category) => {
              void (async () => {
                setIsApplyingNetworkProfile(true);
                try {
                  const res = await setNetworkProfile(category);
                  showToast(res.message);
                  if (res.success) {
                    try {
                      window.sessionStorage.setItem(NETWORK_PROFILE_PROMPT_DISMISSED_KEY, '1');
                    } catch {}
                    setNetworkProfilePromptOpen(false);
                    try {
                      const refreshedPol = await shareBridge.inspectOsNetworkPolicy(netInfoRef.current);
                      setPolicyStatus(refreshedPol);
                    } catch {}
                  }
                } finally {
                  setIsApplyingNetworkProfile(false);
                }
              })();
            }}
            onSkip={() => {
              try {
                window.sessionStorage.setItem(NETWORK_PROFILE_PROMPT_DISMISSED_KEY, '1');
              } catch {}
              setNetworkProfilePromptOpen(false);
            }}
          />
        )}
      </Suspense>

      <WorkProgressModal
        job={progressJob}
        onClose={closeProgressModal}
        onOpenDiagnostics={(errText) => {
          void handleOpenDiagnostics(errText);
        }}
      />

      <input
        ref={locationFileInputRef}
        type="file"
        accept=".json,application/json"
        aria-label={tx('사용장소 프로필 JSON 파일 선택', 'Select location profile JSON file')}
        onChange={(e) => void handleWebLocationFileSelected(e)}
        className="hidden"
      />
    </div>
  );
};

export default App;
