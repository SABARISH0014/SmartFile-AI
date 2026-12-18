import { contextBridge, ipcRenderer } from 'electron';

export interface SmartFileDesktopBridge {
  isDesktop: true;
  platform: NodeJS.Platform;
  selectScanFolders: () => Promise<string[]>;
  selectDestinationFolder: (defaultPath?: string) => Promise<string | null>;
  getHealth: () => Promise<Record<string, unknown>>;
  getRuntimeInfo: () => Promise<{ runtime: Record<string, unknown> }>;
  checkForUpdates: () => Promise<Record<string, unknown>>;
  getDashboard: () => Promise<Record<string, unknown>>;
  startScan: (folders: string[]) => Promise<Record<string, unknown>>;
  getScanStatus: () => Promise<Record<string, unknown>>;
  pauseScan: () => Promise<{ ok: boolean }>;
  resumeScan: () => Promise<{ ok: boolean }>;
  cancelScan: () => Promise<{ ok: boolean }>;
  getFiles: (filters?: Record<string, unknown>) => Promise<{ files: unknown[] }>;
  updateFileClassification: (id: string, patch: Record<string, unknown>) => Promise<Record<string, unknown>>;
  runAiClassify: (fileIds?: string[]) => Promise<Record<string, unknown>>;
  extractPreview: (fileId: string) => Promise<Record<string, unknown>>;
  previewOrganization: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  executeOrganization: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  getDuplicates: () => Promise<{ groups: unknown[] }>;
  scanDuplicates: () => Promise<Record<string, unknown>>;
  quarantineDuplicates: (itemIds: string[]) => Promise<Record<string, unknown>>;
  keepDuplicate: (itemId: string) => Promise<{ ok: boolean }>;
  getStorageAnalysis: () => Promise<Record<string, unknown>>;
  getMonitorStatus: () => Promise<Record<string, unknown>>;
  getMonitorRules: () => Promise<{ rules: unknown[] }>;
  upsertMonitorRule: (rule: Record<string, unknown>) => Promise<Record<string, unknown>>;
  deleteMonitorRule: (id: string) => Promise<Record<string, unknown>>;
  pauseMonitor: () => Promise<Record<string, unknown>>;
  resumeMonitor: () => Promise<Record<string, unknown>>;
  getMonitorEvents: (limit?: number) => Promise<{ events: unknown[] }>;
  getOperations: (limit?: number) => Promise<{ operations: unknown[] }>;
  undoOperation: (id: string) => Promise<Record<string, unknown>>;
  undoBatch: (batchId: string) => Promise<Record<string, unknown>>;
  getCategories: () => Promise<{ categories: unknown[] }>;
  updateCategory: (id: number, patch: Record<string, unknown>) => Promise<Record<string, unknown>>;
  addCategory: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  getSettings: () => Promise<{ settings: Record<string, unknown> }>;
  updateSettings: (settings: Record<string, unknown>) => Promise<{ settings: Record<string, unknown> }>;
}

const desktopApi: SmartFileDesktopBridge = {
  isDesktop: true,
  platform: process.platform,
  selectScanFolders: () => ipcRenderer.invoke('scanner:selectFolders'),
  selectDestinationFolder: (defaultPath?: string) =>
    ipcRenderer.invoke('organizer:selectDestination', defaultPath),
  getHealth: () => ipcRenderer.invoke('db:getHealth'),
  getRuntimeInfo: () => ipcRenderer.invoke('db:getRuntimeInfo'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  getDashboard: () => ipcRenderer.invoke('db:getDashboard'),
  startScan: (folders: string[]) => ipcRenderer.invoke('scanner:start', folders),
  getScanStatus: () => ipcRenderer.invoke('scanner:status'),
  pauseScan: () => ipcRenderer.invoke('scanner:pause'),
  resumeScan: () => ipcRenderer.invoke('scanner:resume'),
  cancelScan: () => ipcRenderer.invoke('scanner:cancel'),
  getFiles: (filters) => ipcRenderer.invoke('db:getFiles', filters),
  updateFileClassification: (id, patch) =>
    ipcRenderer.invoke('db:updateFileClassification', id, patch),
  runAiClassify: (fileIds) => ipcRenderer.invoke('db:runAiClassify', fileIds),
  extractPreview: (fileId) => ipcRenderer.invoke('db:extractPreview', fileId),
  previewOrganization: (payload) => ipcRenderer.invoke('organizer:preview', payload),
  executeOrganization: (payload) => ipcRenderer.invoke('organizer:execute', payload),
  getDuplicates: () => ipcRenderer.invoke('organizer:getDuplicates'),
  scanDuplicates: () => ipcRenderer.invoke('organizer:scanDuplicates'),
  quarantineDuplicates: (itemIds) => ipcRenderer.invoke('organizer:quarantineDuplicates', itemIds),
  keepDuplicate: (itemId) => ipcRenderer.invoke('organizer:keepDuplicate', itemId),
  getStorageAnalysis: () => ipcRenderer.invoke('db:getStorageAnalysis'),
  getMonitorStatus: () => ipcRenderer.invoke('db:getMonitorStatus'),
  getMonitorRules: () => ipcRenderer.invoke('db:getMonitorRules'),
  upsertMonitorRule: (rule) => ipcRenderer.invoke('db:upsertMonitorRule', rule),
  deleteMonitorRule: (id) => ipcRenderer.invoke('db:deleteMonitorRule', id),
  pauseMonitor: () => ipcRenderer.invoke('db:pauseMonitor'),
  resumeMonitor: () => ipcRenderer.invoke('db:resumeMonitor'),
  getMonitorEvents: (limit) => ipcRenderer.invoke('db:getMonitorEvents', limit),
  getOperations: (limit) => ipcRenderer.invoke('db:getOperations', limit),
  undoOperation: (id) => ipcRenderer.invoke('organizer:undoOperation', id),
  undoBatch: (batchId) => ipcRenderer.invoke('organizer:undoBatch', batchId),
  getCategories: () => ipcRenderer.invoke('db:getCategories'),
  updateCategory: (id, patch) => ipcRenderer.invoke('db:updateCategory', id, patch),
  addCategory: (payload) => ipcRenderer.invoke('db:addCategory', payload),
  getSettings: () => ipcRenderer.invoke('db:getSettings'),
  updateSettings: (settings) => ipcRenderer.invoke('db:updateSettings', settings),
};

contextBridge.exposeInMainWorld('smartfileDesktop', desktopApi);
