-- SmartFile AI SQLite Database Schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  folder_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_custom INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scans (
  id TEXT PRIMARY KEY,
  folders_json TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'sandbox', -- 'desktop' | 'sandbox'
  status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'paused' | 'completed' | 'cancelled' | 'error'
  total_files INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  inaccessible_count INTEGER NOT NULL DEFAULT 0,
  current_path TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL,
  name TEXT NOT NULL,
  extension TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  path TEXT NOT NULL UNIQUE,
  parent_dir TEXT NOT NULL,
  created_at TEXT NOT NULL,
  modified_at TEXT NOT NULL,
  sha256_hash TEXT,
  category TEXT NOT NULL DEFAULT 'Others',
  ai_subject TEXT,
  ai_project TEXT,
  ai_suggested_folder TEXT,
  ai_summary TEXT,
  ai_confidence REAL,
  classification_source TEXT NOT NULL DEFAULT 'rule', -- 'rule' | 'gemini' | 'manual'
  status TEXT NOT NULL DEFAULT 'scanned', -- 'scanned' | 'pending_approval' | 'organized' | 'quarantined' | 'skipped'
  organized_path TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS organization_operations (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  file_id TEXT,
  original_path TEXT NOT NULL,
  new_path TEXT NOT NULL,
  operation_type TEXT NOT NULL, -- 'move' | 'rename' | 'quarantine' | 'restore'
  file_size INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed', -- 'completed' | 'undone' | 'failed'
  error_message TEXT,
  created_directories_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  undone_at TEXT
);

CREATE TABLE IF NOT EXISTS duplicate_groups (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  file_count INTEGER NOT NULL,
  recoverable_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS duplicate_items (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'quarantined' | 'kept'
  FOREIGN KEY (group_id) REFERENCES duplicate_groups(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS monitoring_rules (
  id TEXT PRIMARY KEY,
  folder_path TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  auto_organize INTEGER NOT NULL DEFAULT 0,
  ignore_temp_files INTEGER NOT NULL DEFAULT 1,
  stability_delay_ms INTEGER NOT NULL DEFAULT 1500,
  last_event_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS monitor_events (
  id TEXT PRIMARY KEY,
  rule_id TEXT,
  event_type TEXT NOT NULL, -- 'add' | 'change' | 'unlink' | 'auto_organized' | 'skipped'
  file_path TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS empty_folders (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  discovered_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS storage_snapshots (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL,
  total_files INTEGER NOT NULL,
  total_bytes INTEGER NOT NULL,
  duplicate_bytes INTEGER NOT NULL DEFAULT 0,
  category_breakdown_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_files_scan ON files(scan_id);
CREATE INDEX IF NOT EXISTS idx_files_category ON files(category);
CREATE INDEX IF NOT EXISTS idx_files_status ON files(status);
CREATE INDEX IF NOT EXISTS idx_files_size ON files(size_bytes);
CREATE INDEX IF NOT EXISTS idx_files_hash ON files(sha256_hash);
CREATE INDEX IF NOT EXISTS idx_files_modified ON files(modified_at);
CREATE INDEX IF NOT EXISTS idx_ops_batch ON organization_operations(batch_id);
CREATE INDEX IF NOT EXISTS idx_ops_status ON organization_operations(status);
CREATE INDEX IF NOT EXISTS idx_dup_items_group ON duplicate_items(group_id);
CREATE INDEX IF NOT EXISTS idx_monitor_events_created ON monitor_events(created_at);
