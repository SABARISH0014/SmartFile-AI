export type CategoryName =
  | 'Documents'
  | 'Images'
  | 'Videos'
  | 'Audio'
  | 'Programming'
  | 'Archives'
  | 'Applications'
  | 'Spreadsheets'
  | 'Presentations'
  | 'Database Files'
  | 'Design Files'
  | 'Others';

export const CORE_CATEGORIES: CategoryName[] = [
  'Documents',
  'Images',
  'Videos',
  'Audio',
  'Programming',
  'Archives',
  'Applications',
  'Spreadsheets',
  'Presentations',
  'Database Files',
  'Design Files',
  'Others',
];

export type FileStatus = 'scanned' | 'pending_approval' | 'organized' | 'quarantined' | 'skipped';
export type ClassificationSource = 'rule' | 'gemini' | 'manual';
export type OrganizeStrategy = 'ai_subject' | 'category' | 'project' | 'date' | 'extension';

export interface CategoryRecord {
  id: number;
  name: string;
  folder_name: string;
  description: string;
  is_custom: number;
  enabled: number;
  sort_order: number;
}

export interface FileRecord {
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
  classification_source: ClassificationSource;
  status: FileStatus;
  organized_path: string | null;
  updated_at: string;
}

export interface ScanRecord {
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

export interface OperationRecord {
  id: string;
  batch_id: string;
  file_id: string | null;
  original_path: string;
  new_path: string;
  operation_type: 'move' | 'rename' | 'quarantine' | 'restore';
  file_size: number;
  status: 'completed' | 'undone' | 'failed';
  error_message: string | null;
  created_directories_json?: string;
  created_at: string;
  undone_at: string | null;
}

export interface DuplicateItemRecord {
  id: string;
  group_id: string;
  file_id: string;
  file_path: string;
  is_primary: number;
  status: 'active' | 'quarantined' | 'kept';
}

export interface DuplicateGroupRecord {
  id: string;
  scan_id: string;
  sha256_hash: string;
  file_size: number;
  file_count: number;
  recoverable_bytes: number;
  created_at: string;
  items: DuplicateItemRecord[];
}

export interface MonitoringRuleRecord {
  id: string;
  folder_path: string;
  enabled: number;
  auto_organize: number;
  ignore_temp_files: number;
  stability_delay_ms: number;
  last_event_at: string | null;
  created_at: string;
}

export interface MonitorEventRecord {
  id: string;
  rule_id: string | null;
  event_type: 'add' | 'change' | 'unlink' | 'auto_organized' | 'skipped' | 'error';
  file_path: string;
  detail: string;
  created_at: string;
}

export interface DesktopNotificationPayload {
  type: 'scan_complete' | 'auto_organized' | 'error';
  title: string;
  body: string;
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

export interface OrganizationPlanItem {
  fileId: string;
  fileName: string;
  sourcePath: string;
  destinationPath: string;
  relativeFolder: string;
  category: string;
  sizeBytes: number;
  classificationSource: ClassificationSource;
  aiSubject: string | null;
  aiConfidence: number | null;
  hasConflict: boolean;
  conflictResolvedPath: string;
  skip: boolean;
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
  recentlyOrganized: FileRecord[];
  recentActivity: OperationRecord[];
  latestScan: ScanRecord | null;
}

export interface StorageAnalysis {
  totalScannedBytes: number;
  totalFiles: number;
  byCategory: Array<{ category: string; count: number; bytes: number; percentage: number }>;
  largestFiles: FileRecord[];
  unmodifiedFiles: FileRecord[];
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
