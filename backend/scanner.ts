import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { classifyByRules } from './classifier.ts';
import { SmartFileDatabase } from './database.ts';
import { isPathInside, isTemporaryOrIncompleteFile, validateUserPath } from './pathSecurity.ts';
import { DesktopNotificationPayload, FileRecord, ScanRecord } from './types.ts';

export interface ActiveScanControl {
  scanId: string;
  paused: boolean;
  cancelled: boolean;
  pauseWaiters: Array<() => void>;
}

export class FolderScanner {
  private db: SmartFileDatabase;
  private appInstallDir: string;
  private activeControl: ActiveScanControl | null = null;
  private onNotify?: (payload: DesktopNotificationPayload) => void;

  constructor(
    db: SmartFileDatabase,
    appInstallDir: string,
    options?: { onNotify?: (payload: DesktopNotificationPayload) => void }
  ) {
    this.db = db;
    this.appInstallDir = appInstallDir;
    this.onNotify = options?.onNotify;
  }

  public getStatus(): { active: boolean; scan: ScanRecord | null } {
    if (this.activeControl) {
      return {
        active: true,
        scan: this.db.getScanById(this.activeControl.scanId),
      };
    }
    return { active: false, scan: this.db.getLatestScan() };
  }

  public pause(): boolean {
    if (!this.activeControl || this.activeControl.cancelled) return false;
    this.activeControl.paused = true;
    this.db.updateScan(this.activeControl.scanId, { status: 'paused' });
    return true;
  }

  public resume(): boolean {
    if (!this.activeControl || this.activeControl.cancelled) return false;
    this.activeControl.paused = false;
    this.db.updateScan(this.activeControl.scanId, { status: 'running' });
    const waiters = this.activeControl.pauseWaiters.splice(0);
    waiters.forEach((resolve) => resolve());
    return true;
  }

  public cancel(): boolean {
    if (!this.activeControl) return false;
    this.activeControl.cancelled = true;
    this.activeControl.paused = false;
    const waiters = this.activeControl.pauseWaiters.splice(0);
    waiters.forEach((resolve) => resolve());
    this.db.updateScan(this.activeControl.scanId, {
      status: 'cancelled',
      completed_at: new Date().toISOString(),
    });
    return true;
  }

  private async waitIfPaused(control: ActiveScanControl): Promise<void> {
    while (control.paused && !control.cancelled) {
      await new Promise<void>((resolve) => {
        control.pauseWaiters.push(resolve);
      });
    }
  }

  public async startScan(
    folders: string[],
    options: { mode: 'desktop' | 'sandbox'; allowedRoots?: string[]; asyncBackground?: boolean }
  ): Promise<ScanRecord> {
    if (this.activeControl) {
      throw new Error('A scan is already running. Pause or cancel it before starting another.');
    }

    if (!folders || folders.length === 0) {
      throw new Error('Select at least one folder to scan.');
    }

    const validatedFolders: string[] = [];
    for (const folder of folders) {
      const check = validateUserPath(folder, {
        allowedRoots: options.allowedRoots,
        appInstallDir: this.appInstallDir,
        mustExist: true,
      });
      if (!check.valid) {
        throw new Error(check.reason || `Invalid folder: ${folder}`);
      }
      const stat = fs.lstatSync(check.resolved);
      if (!stat.isDirectory()) {
        throw new Error(`"${check.resolved}" is not a directory.`);
      }
      validatedFolders.push(check.resolved);
    }

    const scanId = crypto.randomUUID();
    const scanRecord = this.db.createScan({
      id: scanId,
      folders: validatedFolders,
      mode: options.mode,
    });

    const control: ActiveScanControl = {
      scanId,
      paused: false,
      cancelled: false,
      pauseWaiters: [],
    };
    this.activeControl = control;

    const runPromise = this.executeScan(control, validatedFolders);
    if (options.asyncBackground) {
      runPromise.catch(() => {});
      return scanRecord;
    }

    await runPromise;
    return this.db.getScanById(scanId)!;
  }

  private async executeScan(control: ActiveScanControl, rootFolders: string[]): Promise<void> {
    const settings = this.db.getSettings();
    const outputDir = path.resolve(settings.defaultDestination);
    const quarantineDir = path.resolve(settings.quarantineFolder);
    const excludedFoldersLower = new Set(settings.excludedFolders.map((f) => f.toLowerCase()));
    const excludedExtsLower = new Set(settings.excludedExtensions.map((e) => e.toLowerCase()));

    let totalFiles = 0;
    let totalBytes = 0;
    let inaccessibleCount = 0;
    const discoveredFiles: Array<Omit<FileRecord, 'updated_at'>> = [];
    const emptyFolders: Array<{ id: string; path: string }> = [];
    const visitedRealDirs = new Set<string>();
    const seenPaths = new Set<string>();

    const flushBatch = () => {
      if (discoveredFiles.length > 0) {
        const batch = discoveredFiles.splice(0, discoveredFiles.length);
        this.db.upsertFiles(batch);
      }
    };

    const walk = async (dirPath: string, currentRoot: string): Promise<void> => {
      if (control.cancelled) return;
      await this.waitIfPaused(control);
      if (control.cancelled) return;

      // Never recursively scan app output or quarantine folders
      if (isPathInside(dirPath, outputDir) || isPathInside(dirPath, quarantineDir)) {
        return;
      }

      let dirReal: string;
      try {
        const lstat = fs.lstatSync(dirPath);
        if (lstat.isSymbolicLink()) {
          const target = fs.realpathSync(dirPath);
          if (!isPathInside(target, currentRoot)) {
            return; // Avoid symlink/junction escaping selected folder
          }
          dirReal = target;
        } else {
          dirReal = fs.realpathSync(dirPath);
        }
      } catch {
        inaccessibleCount += 1;
        return;
      }

      if (visitedRealDirs.has(dirReal)) return;
      visitedRealDirs.add(dirReal);

      this.db.updateScan(control.scanId, {
        current_path: dirPath,
        total_files: totalFiles,
        total_bytes: totalBytes,
        inaccessible_count: inaccessibleCount,
      });

      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
      } catch {
        inaccessibleCount += 1;
        return;
      }

      if (entries.length === 0 && dirPath !== currentRoot) {
        emptyFolders.push({ id: crypto.randomUUID(), path: dirPath });
        return;
      }

      for (const entry of entries) {
        if (control.cancelled) break;
        await this.waitIfPaused(control);
        if (control.cancelled) break;

        const fullPath = path.join(dirPath, entry.name);

        if (entry.isSymbolicLink()) {
          // Do not follow symlinks or directory junctions pointing outside root
          try {
            const target = fs.realpathSync(fullPath);
            if (!isPathInside(target, currentRoot)) {
              continue;
            }
          } catch {
            inaccessibleCount += 1;
            continue;
          }
        }

        if (entry.isDirectory()) {
          if (excludedFoldersLower.has(entry.name.toLowerCase())) {
            continue;
          }
          await walk(fullPath, currentRoot);
          continue;
        }

        if (!entry.isFile()) continue;
        if (isTemporaryOrIncompleteFile(entry.name)) continue;

        const ext = path.extname(entry.name).toLowerCase();
        if (ext && excludedExtsLower.has(ext)) continue;

        try {
          const stat = fs.statSync(fullPath);
          const rule = classifyByRules(entry.name, ext, dirPath);
          discoveredFiles.push({
            id: crypto.randomUUID(),
            scan_id: control.scanId,
            name: entry.name,
            extension: ext,
            mime_type: rule.mimeType,
            size_bytes: stat.size,
            path: fullPath,
            parent_dir: dirPath,
            created_at: (stat.birthtime || stat.ctime).toISOString(),
            modified_at: stat.mtime.toISOString(),
            sha256_hash: null,
            category: rule.category,
            ai_subject: rule.subject,
            ai_project: rule.project,
            ai_suggested_folder: rule.suggestedSubfolder,
            ai_summary: rule.summary,
            ai_confidence: rule.confidence,
            classification_source: 'rule',
            status: 'scanned',
            organized_path: null,
          });
          seenPaths.add(fullPath);
          totalFiles += 1;
          totalBytes += stat.size;

          if (discoveredFiles.length >= 100) {
            flushBatch();
            this.db.updateScan(control.scanId, {
              total_files: totalFiles,
              total_bytes: totalBytes,
              inaccessible_count: inaccessibleCount,
            });
            // Yield event loop so pause/cancel HTTP requests are processed promptly
            await new Promise((r) => setTimeout(r, 0));
          }
        } catch {
          inaccessibleCount += 1;
        }
      }
    };

    try {
      for (const root of rootFolders) {
        if (control.cancelled) break;
        await walk(root, root);
      }
      flushBatch();

      this.db.replaceEmptyFolders(control.scanId, emptyFolders);

      if (control.cancelled) {
        this.db.updateScan(control.scanId, {
          status: 'cancelled',
          total_files: totalFiles,
          total_bytes: totalBytes,
          inaccessible_count: inaccessibleCount,
          completed_at: new Date().toISOString(),
        });
      } else {
        this.db.pruneMissingFilesUnderRoots(rootFolders, seenPaths);
        this.db.updateScan(control.scanId, {
          status: 'completed',
          total_files: totalFiles,
          total_bytes: totalBytes,
          inaccessible_count: inaccessibleCount,
          current_path: '',
          completed_at: new Date().toISOString(),
        });

        // Save storage trend snapshot
        const allFiles = this.db.getFiles({ scanId: control.scanId, limit: 2000 });
        const catBreakdown: Record<string, number> = {};
        for (const f of allFiles) {
          catBreakdown[f.category] = (catBreakdown[f.category] || 0) + f.size_bytes;
        }
        this.db.insertStorageSnapshot({
          id: crypto.randomUUID(),
          scan_id: control.scanId,
          total_files: totalFiles,
          total_bytes: totalBytes,
          duplicate_bytes: 0,
          category_breakdown_json: JSON.stringify(catBreakdown),
        });

        this.onNotify?.({
          type: 'scan_complete',
          title: 'SmartFile AI Scan Complete',
          body: `Indexed ${totalFiles} file${totalFiles === 1 ? '' : 's'} across ${rootFolders.length} folder${rootFolders.length === 1 ? '' : 's'}.`,
        });
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Scan failed';
      this.db.updateScan(control.scanId, {
        status: 'error',
        error_message: errorMsg,
        completed_at: new Date().toISOString(),
      });
      this.onNotify?.({
        type: 'error',
        title: 'SmartFile AI Scan Error',
        body: errorMsg,
      });
    } finally {
      this.activeControl = null;
    }
  }
}
