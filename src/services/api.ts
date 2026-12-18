import type {
  AppSettings,
  CategoryItem,
  DashboardMetrics,
  DuplicateGroup,
  EnvironmentHealth,
  MonitorEvent,
  MonitoringRule,
  OperationLog,
  OrganizationPlanItem,
  OrganizeStrategy,
  RuntimeInfo,
  SandboxFolderInfo,
  ScanJob,
  ScannedFile,
  StorageAnalysisData,
  UpdateCheckResult,
} from '../types/smartfile';

interface DesktopBridge {
  isDesktop: true;
  platform: string;
  selectScanFolders: () => Promise<string[]>;
  selectDestinationFolder: (defaultPath?: string) => Promise<string | null>;
  getHealth: () => Promise<EnvironmentHealth>;
  getRuntimeInfo: () => Promise<{ runtime: RuntimeInfo }>;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  getDashboard: () => Promise<DashboardMetrics>;
  startScan: (folders: string[]) => Promise<{ scan: ScanJob }>;
  getScanStatus: () => Promise<{ active: boolean; scan: ScanJob | null }>;
  pauseScan: () => Promise<{ ok: boolean }>;
  resumeScan: () => Promise<{ ok: boolean }>;
  cancelScan: () => Promise<{ ok: boolean }>;
  getFiles: (filters?: {
    category?: string;
    status?: string;
    search?: string;
    limit?: number;
  }) => Promise<{ files: ScannedFile[] }>;
  updateFileClassification: (
    id: string,
    patch: Partial<ScannedFile>
  ) => Promise<{ file: ScannedFile }>;
  runAiClassify: (fileIds?: string[]) => Promise<{
    processedCount: number;
    aiClassifiedCount: number;
    ruleClassifiedCount: number;
    mode: 'hybrid' | 'offline-rules';
    errors: string[];
  }>;
  extractPreview: (
    fileId: string
  ) => Promise<{ text: string; extracted: boolean; reason?: string }>;
  previewOrganization: (payload: {
    destinationRoot?: string;
    strategy?: OrganizeStrategy;
    fileIds?: string[];
    overrides?: Array<{
      fileId: string;
      relativeFolder?: string;
      newFileName?: string;
      skip?: boolean;
    }>;
  }) => Promise<{ destinationRoot: string; items: OrganizationPlanItem[] }>;
  executeOrganization: (payload: {
    destinationRoot: string;
    items: OrganizationPlanItem[];
  }) => Promise<{
    batchId: string;
    movedCount: number;
    skippedCount: number;
    failedCount: number;
    failures: Array<{ fileId: string; fileName: string; error: string }>;
  }>;
  getDuplicates: () => Promise<{ groups: DuplicateGroup[] }>;
  scanDuplicates: () => Promise<{
    groups: DuplicateGroup[];
    candidatesChecked: number;
    recoverableBytes: number;
  }>;
  quarantineDuplicates: (itemIds: string[]) => Promise<{
    batchId: string;
    quarantined: number;
    failures: Array<{ itemId: string; error: string }>;
  }>;
  keepDuplicate: (itemId: string) => Promise<{ ok: boolean }>;
  getStorageAnalysis: () => Promise<StorageAnalysisData>;
  getMonitorStatus: () => Promise<{
    running: boolean;
    paused: boolean;
    watchedFolders: string[];
  }>;
  getMonitorRules: () => Promise<{ rules: MonitoringRule[] }>;
  upsertMonitorRule: (rule: {
    id?: string;
    folderPath: string;
    enabled: boolean;
    autoOrganize: boolean;
    ignoreTempFiles: boolean;
    stabilityDelayMs: number;
  }) => Promise<{ rule: MonitoringRule }>;
  deleteMonitorRule: (id: string) => Promise<{ ok: boolean }>;
  pauseMonitor: () => Promise<{ running: boolean; paused: boolean; watchedFolders: string[] }>;
  resumeMonitor: () => Promise<{ running: boolean; paused: boolean; watchedFolders: string[] }>;
  getMonitorEvents: (limit?: number) => Promise<{ events: MonitorEvent[] }>;
  getOperations: (limit?: number) => Promise<{ operations: OperationLog[] }>;
  undoOperation: (id: string) => Promise<{
    restoredCount: number;
    failedCount: number;
    failures: Array<{ operationId: string; path: string; error: string }>;
  }>;
  undoBatch: (batchId: string) => Promise<{
    restoredCount: number;
    failedCount: number;
    failures: Array<{ operationId: string; path: string; error: string }>;
  }>;
  getCategories: () => Promise<{ categories: CategoryItem[] }>;
  updateCategory: (
    id: number,
    patch: { folder_name: string; enabled?: boolean }
  ) => Promise<{ category: CategoryItem }>;
  addCategory: (payload: {
    name: string;
    folder_name: string;
    description: string;
  }) => Promise<{ category: CategoryItem }>;
  getSettings: () => Promise<{ settings: AppSettings }>;
  updateSettings: (settings: Partial<AppSettings>) => Promise<{ settings: AppSettings }>;
}

declare global {
  interface Window {
    smartfileDesktop?: DesktopBridge;
  }
}

function getBridge(): DesktopBridge | null {
  return typeof window !== 'undefined' && window.smartfileDesktop?.isDesktop
    ? window.smartfileDesktop
    : null;
}

async function httpJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const smartfileApi = {
  isDesktopEnv: () => Boolean(getBridge()),

  selectScanFolders: async (): Promise<string[]> => {
    const bridge = getBridge();
    if (bridge) return bridge.selectScanFolders();
    const res = await httpJson<{ folders: SandboxFolderInfo[] }>('/api/sandbox/folders');
    return res.folders.map((f) => f.path);
  },

  selectDestinationFolder: async (defaultPath?: string): Promise<string | null> => {
    const bridge = getBridge();
    if (bridge) return bridge.selectDestinationFolder(defaultPath);
    return null;
  },

  getHealth: () => {
    const bridge = getBridge();
    return bridge ? bridge.getHealth() : httpJson<EnvironmentHealth>('/api/health');
  },

  getRuntimeInfo: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getRuntimeInfo()
      : httpJson<{ runtime: RuntimeInfo }>('/api/runtime');
  },

  checkForUpdates: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.checkForUpdates()
      : httpJson<UpdateCheckResult>('/api/updates/check', { method: 'POST' });
  },

  getSandboxFolders: () =>
    httpJson<{
      rootDir: string;
      organizedDir: string;
      quarantineDir: string;
      folders: SandboxFolderInfo[];
    }>('/api/sandbox/folders'),

  simulateSandboxFile: (payload: { folderPath: string; fileName?: string; content?: string }) =>
    httpJson<{ ok: boolean; createdPath: string }>('/api/sandbox/simulate-file', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resetSandbox: () =>
    httpJson<{ ok: boolean; sampleFolders: string[] }>('/api/sandbox/reset', { method: 'POST' }),

  getDashboard: () => {
    const bridge = getBridge();
    return bridge ? bridge.getDashboard() : httpJson<DashboardMetrics>('/api/dashboard');
  },

  startScan: (folders: string[]) => {
    const bridge = getBridge();
    return bridge
      ? bridge.startScan(folders)
      : httpJson<{ scan: ScanJob }>('/api/scan/start', {
          method: 'POST',
          body: JSON.stringify({ folders, asyncBackground: true }),
        });
  },

  getScanStatus: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getScanStatus()
      : httpJson<{ active: boolean; scan: ScanJob | null }>('/api/scan/status');
  },

  pauseScan: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.pauseScan()
      : httpJson<{ ok: boolean }>('/api/scan/pause', { method: 'POST' });
  },

  resumeScan: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.resumeScan()
      : httpJson<{ ok: boolean }>('/api/scan/resume', { method: 'POST' });
  },

  cancelScan: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.cancelScan()
      : httpJson<{ ok: boolean }>('/api/scan/cancel', { method: 'POST' });
  },

  getFiles: (filters?: { category?: string; status?: string; search?: string; limit?: number }) => {
    const bridge = getBridge();
    if (bridge) return bridge.getFiles(filters);
    const params = new URLSearchParams();
    if (filters?.category && filters.category !== 'All') params.set('category', filters.category);
    if (filters?.status && filters.status !== 'All') params.set('status', filters.status);
    if (filters?.search) params.set('search', filters.search);
    if (filters?.limit) params.set('limit', String(filters.limit));
    return httpJson<{ files: ScannedFile[] }>(`/api/files?${params.toString()}`);
  },

  updateFileClassification: (id: string, patch: Partial<ScannedFile>) => {
    const bridge = getBridge();
    return bridge
      ? bridge.updateFileClassification(id, patch)
      : httpJson<{ file: ScannedFile }>(`/api/files/${encodeURIComponent(id)}/classification`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
  },

  runAiClassify: (fileIds?: string[]) => {
    const bridge = getBridge();
    return bridge
      ? bridge.runAiClassify(fileIds)
      : httpJson<{
          processedCount: number;
          aiClassifiedCount: number;
          ruleClassifiedCount: number;
          mode: 'hybrid' | 'offline-rules';
          errors: string[];
        }>('/api/ai/classify', {
          method: 'POST',
          body: JSON.stringify({ fileIds }),
        });
  },

  extractPreview: (fileId: string) => {
    const bridge = getBridge();
    return bridge
      ? bridge.extractPreview(fileId)
      : httpJson<{ text: string; extracted: boolean; reason?: string }>('/api/ai/extract-preview', {
          method: 'POST',
          body: JSON.stringify({ fileId }),
        });
  },

  previewOrganization: (payload: {
    destinationRoot?: string;
    strategy?: OrganizeStrategy;
    fileIds?: string[];
    overrides?: Array<{
      fileId: string;
      relativeFolder?: string;
      newFileName?: string;
      skip?: boolean;
    }>;
  }) => {
    const bridge = getBridge();
    return bridge
      ? bridge.previewOrganization(payload)
      : httpJson<{ destinationRoot: string; items: OrganizationPlanItem[] }>('/api/organize/preview', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
  },

  executeOrganization: (payload: { destinationRoot: string; items: OrganizationPlanItem[] }) => {
    const bridge = getBridge();
    return bridge
      ? bridge.executeOrganization(payload)
      : httpJson<{
          batchId: string;
          movedCount: number;
          skippedCount: number;
          failedCount: number;
          failures: Array<{ fileId: string; fileName: string; error: string }>;
        }>('/api/organize/execute', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
  },

  getDuplicates: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getDuplicates()
      : httpJson<{ groups: DuplicateGroup[] }>('/api/duplicates');
  },

  scanDuplicates: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.scanDuplicates()
      : httpJson<{
          groups: DuplicateGroup[];
          candidatesChecked: number;
          recoverableBytes: number;
        }>('/api/duplicates/scan', { method: 'POST' });
  },

  quarantineDuplicates: (itemIds: string[]) => {
    const bridge = getBridge();
    return bridge
      ? bridge.quarantineDuplicates(itemIds)
      : httpJson<{
          batchId: string;
          quarantined: number;
          failures: Array<{ itemId: string; error: string }>;
        }>('/api/duplicates/quarantine', {
          method: 'POST',
          body: JSON.stringify({ itemIds }),
        });
  },

  keepDuplicate: (itemId: string) => {
    const bridge = getBridge();
    return bridge
      ? bridge.keepDuplicate(itemId)
      : httpJson<{ ok: boolean }>('/api/duplicates/keep', {
          method: 'POST',
          body: JSON.stringify({ itemId }),
        });
  },

  getStorageAnalysis: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getStorageAnalysis()
      : httpJson<StorageAnalysisData>('/api/storage/analysis');
  },

  getMonitorStatus: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getMonitorStatus()
      : httpJson<{ running: boolean; paused: boolean; watchedFolders: string[] }>(
          '/api/monitor/status'
        );
  },

  getMonitorRules: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getMonitorRules()
      : httpJson<{ rules: MonitoringRule[] }>('/api/monitor/rules');
  },

  upsertMonitorRule: (rule: {
    id?: string;
    folderPath: string;
    enabled: boolean;
    autoOrganize: boolean;
    ignoreTempFiles: boolean;
    stabilityDelayMs: number;
  }) => {
    const bridge = getBridge();
    return bridge
      ? bridge.upsertMonitorRule(rule)
      : httpJson<{ rule: MonitoringRule }>('/api/monitor/rules', {
          method: 'POST',
          body: JSON.stringify(rule),
        });
  },

  deleteMonitorRule: (id: string) => {
    const bridge = getBridge();
    return bridge
      ? bridge.deleteMonitorRule(id)
      : httpJson<{ ok: boolean }>(`/api/monitor/rules/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
  },

  pauseMonitor: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.pauseMonitor()
      : httpJson<{ running: boolean; paused: boolean; watchedFolders: string[] }>(
          '/api/monitor/pause',
          { method: 'POST' }
        );
  },

  resumeMonitor: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.resumeMonitor()
      : httpJson<{ running: boolean; paused: boolean; watchedFolders: string[] }>(
          '/api/monitor/resume',
          { method: 'POST' }
        );
  },

  getMonitorEvents: (limit = 100) => {
    const bridge = getBridge();
    return bridge
      ? bridge.getMonitorEvents(limit)
      : httpJson<{ events: MonitorEvent[] }>(`/api/monitor/events?limit=${limit}`);
  },

  getOperations: (limit = 300) => {
    const bridge = getBridge();
    return bridge
      ? bridge.getOperations(limit)
      : httpJson<{ operations: OperationLog[] }>(`/api/history/operations?limit=${limit}`);
  },

  undoOperation: (id: string) => {
    const bridge = getBridge();
    return bridge
      ? bridge.undoOperation(id)
      : httpJson<{
          restoredCount: number;
          failedCount: number;
          failures: Array<{ operationId: string; path: string; error: string }>;
        }>(`/api/history/undo/operation/${encodeURIComponent(id)}`, { method: 'POST' });
  },

  undoBatch: (batchId: string) => {
    const bridge = getBridge();
    return bridge
      ? bridge.undoBatch(batchId)
      : httpJson<{
          restoredCount: number;
          failedCount: number;
          failures: Array<{ operationId: string; path: string; error: string }>;
        }>(`/api/history/undo/batch/${encodeURIComponent(batchId)}`, { method: 'POST' });
  },

  getCategories: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getCategories()
      : httpJson<{ categories: CategoryItem[] }>('/api/categories');
  },

  updateCategory: (id: number, patch: { folder_name: string; enabled?: boolean }) => {
    const bridge = getBridge();
    return bridge
      ? bridge.updateCategory(id, patch)
      : httpJson<{ category: CategoryItem }>(`/api/categories/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
  },

  addCategory: (payload: { name: string; folder_name: string; description: string }) => {
    const bridge = getBridge();
    return bridge
      ? bridge.addCategory(payload)
      : httpJson<{ category: CategoryItem }>('/api/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
  },

  getSettings: () => {
    const bridge = getBridge();
    return bridge
      ? bridge.getSettings()
      : httpJson<{ settings: AppSettings }>('/api/settings');
  },

  updateSettings: (settings: Partial<AppSettings>) => {
    const bridge = getBridge();
    return bridge
      ? bridge.updateSettings(settings)
      : httpJson<{ settings: AppSettings }>('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ settings }),
        });
  },
};
