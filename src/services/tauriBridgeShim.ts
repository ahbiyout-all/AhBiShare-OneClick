import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppLocale,
  AppLocaleInfo,
  AppLogStatusInfo,
  BackupStoreStatus,
  BackupTriggerType,
  CreateBackupResult,
  DiscoveredPeer,
  LocationProfileFile,
  LocationProfileSummary,
  PingHostResult,
  PortableLoadResult,
  PortableSaveResult,
  PortableShareDocument,
  PortableStorageStatus,
  RestoreBackupResult,
  WindowsNetworkEra,
} from '@/types/share';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export function initTauriBridgeShim(): boolean {
  if (!isTauriRuntime()) {
    return false;
  }
  if (window.ahbiShareElectron) {
    return true;
  }

  window.ahbiShareElectron = {
    isElectron: true,
    isTauri: true,
    runPowerShell: (script: string) =>
      invoke<{ success: boolean; output: string; error: string }>('run_powershell', { script }),
    selectFolder: () =>
      invoke<{ canceled: boolean; path: string }>('select_folder'),
    openPath: (targetPath: string) =>
      invoke<{ success: boolean; error: string }>('open_path', { targetPath }),
    createNetworkShortcut: (payload: {
      targetHost: string;
      shareName?: string;
      hostName?: string;
    }) =>
      invoke('create_network_shortcut', {
        targetHost: payload.targetHost,
        shareName: payload.shareName,
        hostName: payload.hostName,
      }),
    getLocalNetworkInfo: async () => {
      const info = await invoke<{
        hostname: string;
        primaryIp: string;
        adapterName: string;
        subnetPrefix: string;
        isAdmin?: boolean;
        osProductName?: string;
        osDisplayVersion?: string;
        osBuild?: number;
        osEra?: WindowsNetworkEra;
      }>('get_local_network_info');
      return {
        ...info,
        isElectron: true,
        isTauri: true,
      };
    },
    scanLanPeers: (subnetPrefix?: string) =>
      invoke<{ success: boolean; peers: DiscoveredPeer[]; subnetPrefix: string }>('scan_lan_peers', {
        subnetPrefix,
      }),
    pingHost: (target: string) =>
      invoke<PingHostResult>('ping_host', { target }),
    getPortableStatus: () =>
      invoke<PortableStorageStatus>('get_portable_status'),
    loadPortableData: () =>
      invoke<PortableLoadResult>('load_portable_data'),
    savePortableData: (document: PortableShareDocument) =>
      invoke<PortableSaveResult>('save_portable_data', { document }),
    appendAppLog: (entry: {
      role: string;
      summary: string;
      status: 'success' | 'error' | 'info' | 'warn';
      detail?: string;
      hostName?: string;
    }) =>
      invoke<{ success: boolean; directory: string; fileName?: string; filePath: string; error?: string }>(
        'append_app_log',
        { entry }
      ),
    getAppLogInfo: (options?: { limit?: number }) =>
      invoke<AppLogStatusInfo>('get_app_log_info', { limit: options?.limit }),
    listDataBackups: () =>
      invoke<BackupStoreStatus>('list_data_backups'),
    createDataBackup: (options?: {
      trigger?: BackupTriggerType;
      reason?: string;
      hostName?: string;
      allowDuplicate?: boolean;
    }) =>
      invoke<CreateBackupResult>('create_data_backup', { options: options ?? {} }),
    restoreDataBackup: (payload: {
      backupId: string;
      hostName?: string;
      skipSafetyBackup?: boolean;
    }) =>
      invoke<RestoreBackupResult>('restore_data_backup', { payload }),
    deleteDataBackup: (payload: { backupId: string }) =>
      invoke<{
        success: boolean;
        deletedBackupId?: string;
        writeProtected?: boolean;
        error?: string;
      }>('delete_data_backup', { payload }),
    openBackupFolder: () =>
      invoke<{ success: boolean; directory: string; message: string }>('open_backup_folder'),
    openLicenseFolder: () =>
      invoke<{
        success: boolean;
        directory: string;
        filesFound: string[];
        message: string;
      }>('open_license_folder'),
    triggerSystemReboot: () =>
      invoke<{ success: boolean; message: string }>('trigger_system_reboot'),
    saveLegacyScripts: (payload: {
      folderName: string;
      files: Array<{ name: string; content: string }>;
    }) =>
      invoke<{ success: boolean; directory: string; savedFiles: string[]; message: string }>(
        'save_legacy_scripts',
        {
          folderName: payload.folderName,
          files: payload.files,
        }
      ),
    listLocationProfiles: () =>
      invoke<{
        success: boolean;
        directory: string;
        writable: boolean;
        profiles: LocationProfileSummary[];
      }>('list_location_profiles'),
    saveLocationProfile: (profile: LocationProfileFile) =>
      invoke<{
        success: boolean;
        profile?: LocationProfileFile;
        summary?: LocationProfileSummary;
        filePath?: string;
        error?: string;
      }>('save_location_profile', { profile }),
    loadLocationProfile: (profileId: string) =>
      invoke<{
        success: boolean;
        profile?: LocationProfileFile;
        filePath?: string;
        error?: string;
      }>('load_location_profile', { profileId }),
    deleteLocationProfile: (profileId: string) =>
      invoke<{ success: boolean; error?: string }>('delete_location_profile', { profileId }),
    exportLocationProfileFile: (profile: LocationProfileFile) =>
      invoke<{
        success: boolean;
        canceled?: boolean;
        filePath?: string;
        message: string;
      }>('export_location_profile_file', { profile }),
    importLocationProfileFile: (payload?: { saveToCatalog?: boolean }) =>
      invoke<{
        success: boolean;
        canceled?: boolean;
        profile?: LocationProfileFile;
        filePath?: string;
        savedToCatalog?: boolean;
        message: string;
      }>('import_location_profile_file', { saveToCatalog: payload?.saveToCatalog }),
    checkGitHubUpdates: () =>
      invoke<{
        ok: boolean;
        release?: {
          tagName: string;
          name: string;
          body: string;
          htmlUrl: string;
          publishedAt: string;
          assets?: Array<{ name: string; browserDownloadUrl: string; size: number }>;
        };
        error?: string;
      }>('check_github_updates'),
    openExternalUrl: (url: string) =>
      invoke<{ success: boolean; error?: string }>('open_external_url', { url }),
    getUpdateRuntimeInfo: () =>
      invoke<{
        isPackaged: boolean;
        isPortable: boolean;
        canSelfReplace: boolean;
        edition: 'standard' | 'lite' | 'win7';
        currentVersion: string;
        portableExePath: string;
        portableDir: string;
        currentExeName: string;
        reason?: string;
      }>('get_update_runtime_info'),
    installPortableUpdate: (payload: {
      downloadUrl: string;
      assetName: string;
      expectedSize?: number;
    }) =>
      invoke<{
        success: boolean;
        cancelled?: boolean;
        oldExePath?: string;
        targetExePath?: string;
        error?: string;
      }>('install_portable_update', {
        downloadUrl: payload.downloadUrl,
        assetName: payload.assetName,
        expectedSize: payload.expectedSize,
      }),
    cancelPortableUpdate: () =>
      invoke<{ success: boolean; cancelled: boolean }>('cancel_portable_update'),
    onUpdateProgress: (
      callback: (progress: {
        phase: 'downloading' | 'verifying' | 'replacing' | 'error' | 'cancelled';
        percent: number;
        downloadedBytes: number;
        totalBytes: number;
        message: string;
      }) => void
    ) => {
      if (typeof callback !== 'function') return () => {};
      let active = true;
      let unlistenFn: UnlistenFn | null = null;
      void listen<{
        phase: 'downloading' | 'verifying' | 'replacing' | 'error' | 'cancelled';
        percent: number;
        downloadedBytes: number;
        totalBytes: number;
        message: string;
      }>('github-update-progress', (event) => {
        if (active && event?.payload) {
          callback(event.payload);
        }
      })
        .then((fn) => {
          if (!active) {
            fn();
          } else {
            unlistenFn = fn;
          }
        })
        .catch(() => {});

      return () => {
        active = false;
        if (unlistenFn) {
          unlistenFn();
          unlistenFn = null;
        }
      };
    },
    getAppLocaleInfo: () => invoke<AppLocaleInfo>('get_app_locale_info'),
    setAppLocale: (locale: AppLocale) =>
      invoke<{ success: boolean; currentLocale: AppLocale }>('set_app_locale', { locale }),
  };

  return true;
}
