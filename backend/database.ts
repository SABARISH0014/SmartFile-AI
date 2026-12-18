import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { isPathInside } from './pathSecurity.ts';
import {
  AppSettings,
  CategoryRecord,
  CORE_CATEGORIES,
  DuplicateGroupRecord,
  DuplicateItemRecord,
  FileRecord,
  MonitorEventRecord,
  MonitoringRuleRecord,
  OperationRecord,
  ScanRecord,
} from './types.ts';

const DEFAULT_CATEGORIES: Array<{ name: string; folder_name: string; description: string }> = [
  { name: 'Documents', folder_name: 'Documents', description: 'PDFs, Word documents, notes, and ebooks' },
  { name: 'Images', folder_name: 'Images', description: 'Photos, screenshots, and raster graphics' },
  { name: 'Videos', folder_name: 'Videos', description: 'Recordings, clips, and video media' },
  { name: 'Audio', folder_name: 'Audio', description: 'Music, voice memos, and audio tracks' },
  { name: 'Programming', folder_name: 'Programming', description: 'Source code, scripts, and configs' },
  { name: 'Archives', folder_name: 'Archives', description: 'ZIP, RAR, 7Z, and compressed bundles' },
  { name: 'Applications', folder_name: 'Applications', description: 'Installers, executables, and packages' },
  { name: 'Spreadsheets', folder_name: 'Spreadsheets', description: 'Excel workbooks, CSVs, and financial sheets' },
  { name: 'Presentations', folder_name: 'Presentations', description: 'PowerPoint decks and slide files' },
  { name: 'Database Files', folder_name: 'Database Files', description: 'SQLite databases, SQL dumps, and schemas' },
  { name: 'Design Files', folder_name: 'Design Files', description: 'PSD, Figma exports, SVG, and CAD assets' },
  { name: 'Others', folder_name: 'Others', description: 'Unclassified or miscellaneous files' },
];

export function getDefaultSettings(baseWorkspaceDir: string): AppSettings {
  return {
    theme: 'dark',
    defaultDestination: path.join(baseWorkspaceDir, 'SmartFileAI_Organized'),
    quarantineFolder: path.join(baseWorkspaceDir, 'SmartFileAI_Quarantine'),
    aiEnabled: true,
    offlineMode: false,
    maxAiFileSizeMb: 25,
    aiBatchSize: 8,
    autoOrganizeEnabled: false,
    monitoringEnabled: false,
    monitoringPauseOnConflict: true,
    organizeStrategy: 'ai_subject',
    excludedFolders: ['node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information'],
    excludedExtensions: ['.sys', '.dll', '.ini', '.lnk'],
    staleThresholdDays: 90,
    historyRetentionDays: 365,
  };
}

export class SmartFileDatabase {
  public db: DatabaseSync;
  private baseWorkspaceDir: string;

  constructor(dbPath: string, schemaSqlPath: string, baseWorkspaceDir: string) {
    this.baseWorkspaceDir = baseWorkspaceDir;
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');

    const schemaSql = fs.readFileSync(schemaSqlPath, 'utf-8');
    this.db.exec(schemaSql);
    const operationColumns = this.db
      .prepare('PRAGMA table_info(organization_operations)')
      .all() as Array<{ name: string }>;
    if (!operationColumns.some((column) => column.name === 'created_directories_json')) {
      this.db.exec(
        "ALTER TABLE organization_operations ADD COLUMN created_directories_json TEXT NOT NULL DEFAULT '[]'"
      );
    }
    this.seedDefaults();
  }

  private seedDefaults(): void {
    const existingCatCount = this.db.prepare('SELECT COUNT(*) AS cnt FROM categories').get() as { cnt: number };
    if (existingCatCount.cnt === 0) {
      const insertCat = this.db.prepare(
        'INSERT INTO categories (name, folder_name, description, is_custom, enabled, sort_order) VALUES (?, ?, ?, 0, 1, ?)'
      );
      this.transaction(() => {
        DEFAULT_CATEGORIES.forEach((cat, idx) => {
          insertCat.run(cat.name, cat.folder_name, cat.description, idx);
        });
      });
    } else {
      // Ensure any missing core categories exist
      const insertMissing = this.db.prepare(
        'INSERT OR IGNORE INTO categories (name, folder_name, description, is_custom, enabled, sort_order) VALUES (?, ?, ?, 0, 1, ?)'
      );
      CORE_CATEGORIES.forEach((name, idx) => {
        const def = DEFAULT_CATEGORIES.find((c) => c.name === name);
        insertMissing.run(name, def?.folder_name ?? name, def?.description ?? '', idx);
      });
    }

    const defaults = getDefaultSettings(this.baseWorkspaceDir);
    const insertSetting = this.db.prepare(
      'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)'
    );
    this.transaction(() => {
      (Object.entries(defaults) as Array<[string, unknown]>).forEach(([key, value]) => {
        insertSetting.run(key, JSON.stringify(value));
      });
    });
  }

  public transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public close(): void {
    this.db.close();
  }

  // Settings
  public getSettings(): AppSettings {
    const defaults = getDefaultSettings(this.baseWorkspaceDir);
    const rows = this.db.prepare('SELECT key, value FROM app_settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const merged: Record<string, unknown> = { ...defaults };
    for (const row of rows) {
      try {
        merged[row.key] = JSON.parse(row.value);
      } catch {
        // ignore malformed setting
      }
    }
    return merged as unknown as AppSettings;
  }

  public updateSettings(partial: Partial<AppSettings>): AppSettings {
    const upsert = this.db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );
    this.transaction(() => {
      for (const [key, val] of Object.entries(partial)) {
        if (val !== undefined) {
          upsert.run(key, JSON.stringify(val));
        }
      }
    });
    return this.getSettings();
  }

  // Categories
  public getCategories(): CategoryRecord[] {
    return this.db
      .prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC')
      .all() as unknown as CategoryRecord[];
  }

  public updateCategory(id: number, folderName: string, enabled?: boolean): CategoryRecord | null {
    const current = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as
      | CategoryRecord
      | undefined;
    if (!current) return null;
    this.db
      .prepare('UPDATE categories SET folder_name = ?, enabled = ? WHERE id = ?')
      .run(folderName.trim() || current.name, enabled === undefined ? current.enabled : enabled ? 1 : 0, id);
    return this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as unknown as CategoryRecord;
  }

  public addCustomCategory(name: string, folderName: string, description: string): CategoryRecord {
    const maxOrder = this.db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories').get() as {
      m: number;
    };
    const info = this.db
      .prepare(
        'INSERT INTO categories (name, folder_name, description, is_custom, enabled, sort_order) VALUES (?, ?, ?, 1, 1, ?)'
      )
      .run(name.trim(), folderName.trim() || name.trim(), description.trim(), maxOrder.m + 1);
    return this.db
      .prepare('SELECT * FROM categories WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as unknown as CategoryRecord;
  }

  // Scans
  public createScan(scan: { id: string; folders: string[]; mode: 'desktop' | 'sandbox' }): ScanRecord {
    this.db
      .prepare('INSERT INTO scans (id, folders_json, mode, status) VALUES (?, ?, ?, ?)')
      .run(scan.id, JSON.stringify(scan.folders), scan.mode, 'running');
    return this.getScanById(scan.id)!;
  }

  public updateScan(
    id: string,
    patch: Partial<{
      status: ScanRecord['status'];
      total_files: number;
      total_bytes: number;
      inaccessible_count: number;
      current_path: string;
      error_message: string | null;
      completed_at: string | null;
    }>
  ): void {
    const fields: string[] = [];
    const values: Array<string | number | null> = [];
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        fields.push(`${k} = ?`);
        values.push(v);
      }
    }
    if (fields.length === 0) return;
    values.push(id);
    this.db.prepare(`UPDATE scans SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  }

  public getScanById(id: string): ScanRecord | null {
    const row = this.db.prepare('SELECT * FROM scans WHERE id = ?').get(id);
    return (row as unknown as ScanRecord) ?? null;
  }

  public getLatestScan(): ScanRecord | null {
    const row = this.db.prepare('SELECT * FROM scans ORDER BY started_at DESC LIMIT 1').get();
    return (row as unknown as ScanRecord) ?? null;
  }

  public getAllScans(limit = 20): ScanRecord[] {
    return this.db
      .prepare('SELECT * FROM scans ORDER BY started_at DESC LIMIT ?')
      .all(limit) as unknown as ScanRecord[];
  }

  // Files
  public upsertFiles(files: Array<Omit<FileRecord, 'updated_at'>>): void {
    const stmt = this.db.prepare(
      `INSERT INTO files (
        id, scan_id, name, extension, mime_type, size_bytes, path, parent_dir,
        created_at, modified_at, sha256_hash, category, ai_subject, ai_project,
        ai_suggested_folder, ai_summary, ai_confidence, classification_source,
        status, organized_path, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(path) DO UPDATE SET
        scan_id = excluded.scan_id,
        name = excluded.name,
        extension = excluded.extension,
        mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes,
        parent_dir = excluded.parent_dir,
        modified_at = excluded.modified_at,
        sha256_hash = COALESCE(excluded.sha256_hash, files.sha256_hash),
        category = CASE WHEN files.classification_source = 'manual' THEN files.category ELSE excluded.category END,
        ai_subject = COALESCE(files.ai_subject, excluded.ai_subject),
        ai_project = COALESCE(files.ai_project, excluded.ai_project),
        ai_suggested_folder = COALESCE(files.ai_suggested_folder, excluded.ai_suggested_folder),
        ai_summary = COALESCE(files.ai_summary, excluded.ai_summary),
        ai_confidence = COALESCE(files.ai_confidence, excluded.ai_confidence),
        updated_at = datetime('now')`
    );

    this.transaction(() => {
      for (const f of files) {
        stmt.run(
          f.id,
          f.scan_id,
          f.name,
          f.extension,
          f.mime_type,
          f.size_bytes,
          f.path,
          f.parent_dir,
          f.created_at,
          f.modified_at,
          f.sha256_hash,
          f.category,
          f.ai_subject,
          f.ai_project,
          f.ai_suggested_folder,
          f.ai_summary,
          f.ai_confidence,
          f.classification_source,
          f.status,
          f.organized_path
        );
      }
    });
  }

  public getFiles(filters?: {
    scanId?: string;
    category?: string;
    status?: string;
    search?: string;
    limit?: number;
  }): FileRecord[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.scanId) {
      clauses.push('scan_id = ?');
      params.push(filters.scanId);
    }
    if (filters?.category && filters.category !== 'All') {
      clauses.push('category = ?');
      params.push(filters.category);
    }
    if (filters?.status && filters.status !== 'All') {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters?.search && filters.search.trim().length > 0) {
      clauses.push('(name LIKE ? OR path LIKE ? OR COALESCE(ai_subject, \'\') LIKE ? OR COALESCE(ai_project, \'\') LIKE ?)');
      const q = `%${filters.search.trim()}%`;
      params.push(q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = filters?.limit ? `LIMIT ${Math.max(1, Math.min(filters.limit, 2000))}` : 'LIMIT 1000';
    return this.db
      .prepare(`SELECT * FROM files ${where} ORDER BY modified_at DESC ${limitSql}`)
      .all(...params) as unknown as FileRecord[];
  }

  public getFileById(id: string): FileRecord | null {
    const row = this.db.prepare('SELECT * FROM files WHERE id = ?').get(id);
    return (row as unknown as FileRecord) ?? null;
  }

  public getFileByPath(filePath: string): FileRecord | null {
    const row = this.db.prepare('SELECT * FROM files WHERE path = ?').get(filePath);
    return (row as unknown as FileRecord) ?? null;
  }

  public updateFileClassification(
    id: string,
    patch: {
      category: string;
      ai_subject?: string | null;
      ai_project?: string | null;
      ai_suggested_folder?: string | null;
      ai_summary?: string | null;
      ai_confidence?: number | null;
      classification_source: FileRecord['classification_source'];
      status?: FileRecord['status'];
    }
  ): void {
    this.db
      .prepare(
        `UPDATE files SET
          category = ?,
          ai_subject = COALESCE(?, ai_subject),
          ai_project = COALESCE(?, ai_project),
          ai_suggested_folder = COALESCE(?, ai_suggested_folder),
          ai_summary = COALESCE(?, ai_summary),
          ai_confidence = COALESCE(?, ai_confidence),
          classification_source = ?,
          status = COALESCE(?, status),
          updated_at = datetime('now')
        WHERE id = ?`
      )
      .run(
        patch.category,
        patch.ai_subject ?? null,
        patch.ai_project ?? null,
        patch.ai_suggested_folder ?? null,
        patch.ai_summary ?? null,
        patch.ai_confidence ?? null,
        patch.classification_source,
        patch.status ?? null,
        id
      );
  }

  public updateFileHash(id: string, sha256Hash: string): void {
    this.db
      .prepare(`UPDATE files SET sha256_hash = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(sha256Hash, id);
  }

  public updateFileLocation(
    id: string,
    newPath: string,
    newStatus: FileRecord['status'],
    organizedPath: string | null
  ): void {
    const newName = path.basename(newPath);
    const newParent = path.dirname(newPath);
    this.db
      .prepare(
        `UPDATE files SET
          path = ?,
          name = ?,
          parent_dir = ?,
          status = ?,
          organized_path = ?,
          updated_at = datetime('now')
        WHERE id = ?`
      )
      .run(newPath, newName, newParent, newStatus, organizedPath, id);
  }

  public updateFileStatus(id: string, status: FileRecord['status']): void {
    this.db
      .prepare(`UPDATE files SET status = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(status, id);
  }

  public removeFilesFromScan(scanId: string): void {
    this.db.prepare('DELETE FROM files WHERE scan_id = ?').run(scanId);
  }

  public pruneMissingFilesUnderRoots(rootFolders: string[], seenPaths: Set<string>): number {
    if (rootFolders.length === 0) return 0;
    const rows = this.db
      .prepare(`SELECT id, path FROM files WHERE status != 'quarantined'`)
      .all() as Array<{ id: string; path: string }>;

    const staleIds: string[] = [];
    for (const row of rows) {
      const underRoot = rootFolders.some((root) => isPathInside(row.path, root));
      if (!underRoot) continue;
      if (!seenPaths.has(row.path) && !fs.existsSync(row.path)) {
        staleIds.push(row.id);
      }
    }

    if (staleIds.length === 0) return 0;

    const delFileStmt = this.db.prepare('DELETE FROM files WHERE id = ?');
    const delDupItemStmt = this.db.prepare('DELETE FROM duplicate_items WHERE file_id = ?');

    this.transaction(() => {
      for (const id of staleIds) {
        delDupItemStmt.run(id);
        delFileStmt.run(id);
      }
      this.db
        .prepare(
          `DELETE FROM duplicate_groups
           WHERE id IN (
             SELECT g.id FROM duplicate_groups g
             LEFT JOIN duplicate_items i ON i.group_id = g.id
             GROUP BY g.id
             HAVING COUNT(i.id) < 2
           )`
        )
        .run();
    });

    return staleIds.length;
  }

  // Empty Folders
  public replaceEmptyFolders(scanId: string, folders: Array<{ id: string; path: string }>): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM empty_folders WHERE scan_id = ?').run(scanId);
      const stmt = this.db.prepare(
        'INSERT OR REPLACE INTO empty_folders (id, scan_id, path) VALUES (?, ?, ?)'
      );
      for (const f of folders) {
        stmt.run(f.id, scanId, f.path);
      }
    });
  }

  public getEmptyFolders(): Array<{ id: string; path: string; discovered_at: string }> {
    return this.db
      .prepare('SELECT id, path, discovered_at FROM empty_folders ORDER BY path ASC')
      .all() as unknown as Array<{ id: string; path: string; discovered_at: string }>;
  }

  // Operations & History
  public insertOperation(op: Omit<OperationRecord, 'created_at' | 'undone_at'>): void {
    this.db
      .prepare(
        `INSERT INTO organization_operations (
          id, batch_id, file_id, original_path, new_path, operation_type, file_size, status, error_message,
          created_directories_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        op.id,
        op.batch_id,
        op.file_id,
        op.original_path,
        op.new_path,
        op.operation_type,
        op.file_size,
        op.status,
        op.error_message,
        op.created_directories_json ?? '[]'
      );
  }

  public getOperations(limit = 300): OperationRecord[] {
    return this.db
      .prepare('SELECT * FROM organization_operations ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(limit) as unknown as OperationRecord[];
  }

  public getOperationById(id: string): OperationRecord | null {
    const row = this.db.prepare('SELECT * FROM organization_operations WHERE id = ?').get(id);
    return (row as unknown as OperationRecord) ?? null;
  }

  public getOperationsByBatch(batchId: string): OperationRecord[] {
    return this.db
      .prepare('SELECT * FROM organization_operations WHERE batch_id = ? ORDER BY rowid DESC')
      .all(batchId) as unknown as OperationRecord[];
  }

  public markOperationUndone(id: string): void {
    this.db
      .prepare(
        `UPDATE organization_operations SET status = 'undone', undone_at = datetime('now') WHERE id = ?`
      )
      .run(id);
  }

  // Duplicates
  public replaceDuplicateGroups(
    scanId: string,
    groups: Array<{
      id: string;
      sha256_hash: string;
      file_size: number;
      file_count: number;
      recoverable_bytes: number;
      items: Array<{ id: string; file_id: string; file_path: string; is_primary: number }>;
    }>
  ): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM duplicate_groups').run();
      const insGroup = this.db.prepare(
        'INSERT INTO duplicate_groups (id, scan_id, sha256_hash, file_size, file_count, recoverable_bytes) VALUES (?, ?, ?, ?, ?, ?)'
      );
      const insItem = this.db.prepare(
        'INSERT INTO duplicate_items (id, group_id, file_id, file_path, is_primary, status) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const g of groups) {
        insGroup.run(g.id, scanId, g.sha256_hash, g.file_size, g.file_count, g.recoverable_bytes);
        for (const item of g.items) {
          insItem.run(item.id, g.id, item.file_id, item.file_path, item.is_primary, 'active');
        }
      }
    });
  }

  public getDuplicateGroups(): DuplicateGroupRecord[] {
    const groups = this.db
      .prepare('SELECT * FROM duplicate_groups ORDER BY recoverable_bytes DESC')
      .all() as unknown as Array<Omit<DuplicateGroupRecord, 'items'>>;
    const items = this.db
      .prepare('SELECT * FROM duplicate_items ORDER BY is_primary DESC, file_path ASC')
      .all() as unknown as DuplicateItemRecord[];

    const byGroup = new Map<string, DuplicateItemRecord[]>();
    for (const item of items) {
      const list = byGroup.get(item.group_id) ?? [];
      list.push(item);
      byGroup.set(item.group_id, list);
    }

    return groups.map((g) => ({
      ...g,
      items: byGroup.get(g.id) ?? [],
    }));
  }

  public updateDuplicateItemStatus(itemId: string, status: DuplicateItemRecord['status']): void {
    this.db.prepare('UPDATE duplicate_items SET status = ? WHERE id = ?').run(status, itemId);
  }

  public restoreDuplicateItemStatusByFileId(fileId: string): void {
    this.db
      .prepare(`UPDATE duplicate_items SET status = 'active' WHERE file_id = ? AND status = 'quarantined'`)
      .run(fileId);
  }

  public pruneExpiredHistory(retentionDays?: number): {
    deletedOperations: number;
    deletedMonitorEvents: number;
  } {
    const configuredDays = retentionDays ?? this.getSettings().historyRetentionDays;
    const days = Math.max(1, Math.min(3650, Math.floor(Number(configuredDays) || 365)));
    const modifier = `-${days} days`;
    let deletedOperations = 0;
    let deletedMonitorEvents = 0;

    this.transaction(() => {
      const opRes = this.db
        .prepare(`DELETE FROM organization_operations WHERE created_at < datetime('now', ?)`)
        .run(modifier);
      const evtRes = this.db
        .prepare(`DELETE FROM monitor_events WHERE created_at < datetime('now', ?)`)
        .run(modifier);
      deletedOperations = Number(opRes.changes || 0);
      deletedMonitorEvents = Number(evtRes.changes || 0);
    });

    return { deletedOperations, deletedMonitorEvents };
  }

  // Monitoring
  public getMonitoringRules(): MonitoringRuleRecord[] {
    return this.db
      .prepare('SELECT * FROM monitoring_rules ORDER BY created_at DESC')
      .all() as unknown as MonitoringRuleRecord[];
  }

  public upsertMonitoringRule(rule: {
    id: string;
    folder_path: string;
    enabled: boolean;
    auto_organize: boolean;
    ignore_temp_files: boolean;
    stability_delay_ms: number;
  }): MonitoringRuleRecord {
    this.db
      .prepare(
        `INSERT INTO monitoring_rules (id, folder_path, enabled, auto_organize, ignore_temp_files, stability_delay_ms)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(folder_path) DO UPDATE SET
           enabled = excluded.enabled,
           auto_organize = excluded.auto_organize,
           ignore_temp_files = excluded.ignore_temp_files,
           stability_delay_ms = excluded.stability_delay_ms`
      )
      .run(
        rule.id,
        rule.folder_path,
        rule.enabled ? 1 : 0,
        rule.auto_organize ? 1 : 0,
        rule.ignore_temp_files ? 1 : 0,
        rule.stability_delay_ms
      );
    return this.db
      .prepare('SELECT * FROM monitoring_rules WHERE folder_path = ?')
      .get(rule.folder_path) as unknown as MonitoringRuleRecord;
  }

  public deleteMonitoringRule(id: string): void {
    this.db.prepare('DELETE FROM monitoring_rules WHERE id = ?').run(id);
  }

  public touchMonitoringRuleEvent(id: string): void {
    this.db
      .prepare(`UPDATE monitoring_rules SET last_event_at = datetime('now') WHERE id = ?`)
      .run(id);
  }

  public insertMonitorEvent(evt: Omit<MonitorEventRecord, 'created_at'>): void {
    this.db
      .prepare(
        'INSERT INTO monitor_events (id, rule_id, event_type, file_path, detail) VALUES (?, ?, ?, ?, ?)'
      )
      .run(evt.id, evt.rule_id, evt.event_type, evt.file_path, evt.detail);
  }

  public getMonitorEvents(limit = 100): MonitorEventRecord[] {
    return this.db
      .prepare('SELECT * FROM monitor_events ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(limit) as unknown as MonitorEventRecord[];
  }

  // Storage snapshots
  public insertStorageSnapshot(snapshot: {
    id: string;
    scan_id: string;
    total_files: number;
    total_bytes: number;
    duplicate_bytes: number;
    category_breakdown_json: string;
  }): void {
    this.db
      .prepare(
        'INSERT INTO storage_snapshots (id, scan_id, total_files, total_bytes, duplicate_bytes, category_breakdown_json) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        snapshot.id,
        snapshot.scan_id,
        snapshot.total_files,
        snapshot.total_bytes,
        snapshot.duplicate_bytes,
        snapshot.category_breakdown_json
      );
  }

  public updateLatestStorageSnapshotDuplicates(duplicateBytes: number, scanId?: string): void {
    const target = scanId
      ? (this.db
          .prepare('SELECT id FROM storage_snapshots WHERE scan_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
          .get(scanId) as { id: string } | undefined)
      : (this.db
          .prepare('SELECT id FROM storage_snapshots ORDER BY created_at DESC, rowid DESC LIMIT 1')
          .get() as { id: string } | undefined);

    if (!target) return;
    this.db
      .prepare('UPDATE storage_snapshots SET duplicate_bytes = ? WHERE id = ?')
      .run(Math.max(0, duplicateBytes), target.id);
  }

  public getStorageSnapshots(limit = 30): Array<{
    id: string;
    scan_id: string;
    total_files: number;
    total_bytes: number;
    duplicate_bytes: number;
    category_breakdown_json: string;
    created_at: string;
  }> {
    return this.db
      .prepare('SELECT * FROM storage_snapshots ORDER BY created_at ASC LIMIT ?')
      .all(limit) as unknown as Array<{
      id: string;
      scan_id: string;
      total_files: number;
      total_bytes: number;
      duplicate_bytes: number;
      category_breakdown_json: string;
      created_at: string;
    }>;
  }

  public clearAllScannedData(): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM duplicate_items').run();
      this.db.prepare('DELETE FROM duplicate_groups').run();
      this.db.prepare('DELETE FROM empty_folders').run();
      this.db.prepare('DELETE FROM files').run();
      this.db.prepare('DELETE FROM scans').run();
    });
  }
}
