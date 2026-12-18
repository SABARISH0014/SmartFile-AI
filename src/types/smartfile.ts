export type NavSection =
  | 'dashboard'
  | 'scanner'
  | 'organizer'
  | 'classification'
  | 'duplicates'
  | 'storage'
  | 'recent'
  | 'automation'
  | 'history'
  | 'settings';

export type OrganizeStrategy = 'ai_subject' | 'category' | 'project' | 'date' | 'extension';

export interface EnvironmentHealth {
  ok: boolean;
  mode: 'sandbox' | 'desktop';
  geminiConfigured: boolean;
  sandboxRoot: string | null;
  sampleFolders: string[];
  platform: string;
}

export interface NativeDependencyCheck {
  name: string;
  mechanism: string;
  arm64Status: 'native' | 'pure-js';
  x64Status: 'native' | 'pure-js';
}

export interface RuntimeInfo {
  appName: string;
  appVersion: string;
  platform: string;
  windowsVersion: string;
  osRelease: string;
  hostArchitecture: string;
  buildArchitecture: string;
  isEmulated: boolean;
  cpuModel: string;
  cpuCores: number;
  totalMemoryGb: number;
  nodeVersion: string;
  electronVersion: string | null;
  updateChannel: string;
  nativeDependencies: NativeDependencyCheck[];
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'dev-mode' | 'store-managed' | 'unavailable' | 'error';
  currentVersion: string;
  latestVersion?: string;
  channel: string;
  architecture: string;
  message: string;
}

export interface SandboxFolderInfo {
  path: string;
  name: string;
  itemCount: number;
}

export interface CategoryItem {
  id: number;
  name: string;
  folder_name: string;
  description: string;
  is_custom: number;
  enabled: number;
  sort_order: number;
}

export interface ScannedFile {
  id: string;
  scan_id: string;
  name: string;
  extension: string;
  mime_type: string;
  size_bytes: number;
  path: string;
  parent_dir: string;
  created_at: string;
  modified_at: string;
  sha256_hash: string | null;
  category: string;
  ai_subject: string | null;
  ai_project: string | null;
  ai_suggested_folder: string | null;
  ai_summary: string | null;
  ai_confidence: number | null;
  classification_source: 'rule' | 'gemini' | 'manual';
  status: 'scanned' | 'pending_approval' | 'organized' | 'quarantined' | 'skipped';
  organized_path: string | null;
  updated_at: string;
}

export interface ScanJob {
  id: string;
  folders_json: string;
  mode: 'desktop' | 'sandbox';
  status: 'running' | 'paused' | 'completed' | 'cancelled' | 'error';
  total_files: number;
  total_bytes: number;
  inaccessible_count: number;
  current_path: string;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface OrganizationPlanItem {
  fileId: string;
  fileName: string;
  sourcePath: string;
  destinationPath: string;
  relativeFolder: string;
  category: string;
  sizeBytes: number;
  classificationSource: 'rule' | 'gemini' | 'manual';
  aiSubject: string | null;
  aiConfidence: number | null;
  hasConflict: boolean;
  conflictResolvedPath: string;
  skip: boolean;
}

export interface DuplicateItem {
  id: string;
  group_id: string;
  file_id: string;
  file_path: string;
  is_primary: number;
  status: 'active' | 'quarantined' | 'kept';
}

export interface DuplicateGroup {
  id: string;
  scan_id: string;
  sha256_hash: string;
  file_size: number;
  file_count: number;
  recoverable_bytes: number;
  created_at: string;
  items: DuplicateItem[];
}

export interface MonitoringRule {
  id: string;
  folder_path: string;
  enabled: number;
  auto_organize: number;
  ignore_temp_files: number;
  stability_delay_ms: number;
  last_event_at: string | null;
  created_at: string;
}

export interface MonitorEvent {
  id: string;
  rule_id: string | null;
  event_type: 'add' | 'change' | 'unlink' | 'auto_organized' | 'skipped' | 'error';
  file_path: string;
  detail: string;
  created_at: string;
}

export interface OperationLog {
  id: string;
  batch_id: string;
  file_id: string | null;
  original_path: string;
  new_path: string;
  operation_type: 'move' | 'rename' | 'quarantine' | 'restore';
  file_size: number;
  status: 'completed' | 'undone' | 'failed';
  error_message: string | null;
  created_at: string;
  undone_at: string | null;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  defaultDestination: string;
  quarantineFolder: string;
  aiEnabled: boolean;
  offlineMode: boolean;
  maxAiFileSizeMb: number;
  aiBatchSize: number;
  autoOrganizeEnabled: boolean;
  monitoringEnabled: boolean;
  monitoringPauseOnConflict: boolean;
  organizeStrategy: OrganizeStrategy;
  excludedFolders: string[];
  excludedExtensions: string[];
  staleThresholdDays: number;
  historyRetentionDays: number;
}

export interface DashboardMetrics {
  totalFilesScanned: number;
  totalStorageBytes: number;
  filesOrganized: number;
  duplicateFilesDetected: number;
  duplicateGroupsCount: number;
  filesWaitingApproval: number;
  recoverableBytes: number;
  categoryDistribution: Array<{ category: string; count: number; bytes: number }>;
  progressDistribution: Array<{ status: string; count: number }>;
  recentlyOrganized: ScannedFile[];
  recentActivity: OperationLog[];
  latestScan: ScanJob | null;
}

export interface StorageAnalysisData {
  totalScannedBytes: number;
  totalFiles: number;
  byCategory: Array<{ category: string; count: number; bytes: number; percentage: number }>;
  largestFiles: ScannedFile[];
  unmodifiedFiles: ScannedFile[];
  emptyFolders: Array<{ id: string; path: string; discovered_at: string }>;
  potentialDuplicateBytes: number;
  trends: Array<{
    id: string;
    date: string;
    total_files: number;
    total_bytes: number;
    duplicate_bytes: number;
  }>;
}
