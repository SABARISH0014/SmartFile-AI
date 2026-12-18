import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import chokidar, { FSWatcher } from 'chokidar';
import { classifyByRules, runHybridClassification } from './classifier.ts';
import { SmartFileDatabase } from './database.ts';
import { buildOrganizationPlan, executeOrganizationBatch } from './organizer.ts';
import { isPathInside, isTemporaryOrIncompleteFile, validateUserPath } from './pathSecurity.ts';
import { DesktopNotificationPayload } from './types.ts';

export class FileMonitoringService {
  private db: SmartFileDatabase;
  private appInstallDir: string;
  private allowedRoots?: string[];
  private watchers = new Map<string, FSWatcher>();
  private paused = false;
  private processingPaths = new Set<string>();
  private onNotify?: (payload: DesktopNotificationPayload) => void;

  constructor(
    db: SmartFileDatabase,
    appInstallDir: string,
    allowedRoots?: string[],
    options?: { onNotify?: (payload: DesktopNotificationPayload) => void }
  ) {
    this.db = db;
    this.appInstallDir = appInstallDir;
    this.allowedRoots = allowedRoots;
    this.onNotify = options?.onNotify;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public isRunning(): boolean {
    return this.watchers.size > 0 && !this.paused;
  }

  public getStatus(): {
    running: boolean;
    paused: boolean;
    watchedFolders: string[];
  } {
    return {
      running: this.watchers.size > 0 && !this.paused,
      paused: this.paused,
      watchedFolders: Array.from(this.watchers.keys()),
    };
  }

  public async syncWithRules(): Promise<void> {
    const settings = this.db.getSettings();
    const rules = this.db.getMonitoringRules().filter((r) => r.enabled === 1);

    if (!settings.monitoringEnabled || this.paused) {
      await this.stopAll();
      return;
    }

    const desiredFolders = new Set(rules.map((r) => path.resolve(r.folder_path)));

    // Stop watchers no longer enabled
    for (const [folder, watcher] of this.watchers) {
      if (!desiredFolders.has(folder)) {
        await watcher.close().catch(() => {});
        this.watchers.delete(folder);
      }
    }

    // Start watchers for newly enabled rules
    for (const rule of rules) {
      const resolved = path.resolve(rule.folder_path);
      if (this.watchers.has(resolved)) continue;

      const check = validateUserPath(resolved, {
        appInstallDir: this.appInstallDir,
        allowedRoots: this.allowedRoots,
        mustExist: true,
      });
      if (!check.valid) continue;

      const outputDir = path.resolve(settings.defaultDestination);
      const quarantineDir = path.resolve(settings.quarantineFolder);

      const watcher = chokidar.watch(check.resolved, {
        ignoreInitial: true,
        persistent: true,
        depth: 4,
        awaitWriteFinish: {
          stabilityThreshold: Math.max(400, rule.stability_delay_ms || 1500),
          pollInterval: 200,
        },
        ignored: (targetPath: string) => {
          const base = path.basename(targetPath);
          if (isPathInside(targetPath, outputDir) || isPathInside(targetPath, quarantineDir)) {
            return true;
          }
          if (rule.ignore_temp_files && isTemporaryOrIncompleteFile(base)) {
            return true;
          }
          return false;
        },
      });

      watcher.on('add', (filePath) => {
        this.handleFileEvent(rule.id, 'add', filePath).catch(() => {});
      });
      watcher.on('change', (filePath) => {
        this.handleFileEvent(rule.id, 'change', filePath).catch(() => {});
      });
      watcher.on('unlink', (filePath) => {
        this.db.insertMonitorEvent({
          id: crypto.randomUUID(),
          rule_id: rule.id,
          event_type: 'unlink',
          file_path: filePath,
          detail: 'File removed or moved externally',
        });
      });
      watcher.on('error', (err) => {
        const msg = err instanceof Error ? err.message : 'Folder watcher error';
        this.db.insertMonitorEvent({
          id: crypto.randomUUID(),
          rule_id: rule.id,
          event_type: 'error',
          file_path: check.resolved,
          detail: msg,
        });
        this.onNotify?.({
          type: 'error',
          title: 'SmartFile AI Monitoring Error',
          body: `${path.basename(check.resolved)}: ${msg}`,
        });
      });

      this.watchers.set(check.resolved, watcher);
    }
  }

  public async pause(): Promise<void> {
    this.paused = true;
    await this.stopAll();
  }

  public async resume(): Promise<void> {
    this.paused = false;
    this.db.updateSettings({ monitoringEnabled: true });
    await this.syncWithRules();
  }

  public async stopAll(): Promise<void> {
    const entries = Array.from(this.watchers.values());
    this.watchers.clear();
    await Promise.all(entries.map((w) => w.close().catch(() => {})));
  }

  private async handleFileEvent(
    ruleId: string,
    eventType: 'add' | 'change',
    filePath: string
  ): Promise<void> {
    if (this.paused) return;
    const resolved = path.resolve(filePath);
    if (this.processingPaths.has(resolved)) return;

    const base = path.basename(resolved);
    if (isTemporaryOrIncompleteFile(base)) {
      this.db.insertMonitorEvent({
        id: crypto.randomUUID(),
        rule_id: ruleId,
        event_type: 'skipped',
        file_path: resolved,
        detail: 'Ignored temporary or incomplete download',
      });
      return;
    }

    const rules = this.db.getMonitoringRules();
    const rule = rules.find((r) => r.id === ruleId);
    if (!rule || rule.enabled !== 1) return;

    this.processingPaths.add(resolved);
    try {
      if (!fs.existsSync(resolved)) return;
      const stat = fs.statSync(resolved);
      if (!stat.isFile()) return;

      this.db.touchMonitoringRuleEvent(rule.id);

      const existing = this.db.getFileByPath(resolved);
      const ext = path.extname(base).toLowerCase();
      const ruleCls = classifyByRules(base, ext, path.dirname(resolved));
      const scanId = this.db.getLatestScan()?.id || 'monitor';

      // Ensure a parent scan record exists for FK constraint
      if (!this.db.getScanById(scanId)) {
        this.db.createScan({
          id: scanId,
          folders: [rule.folder_path],
          mode: this.allowedRoots ? 'sandbox' : 'desktop',
        });
        this.db.updateScan(scanId, { status: 'completed', completed_at: new Date().toISOString() });
      }

      const fileId = existing?.id || crypto.randomUUID();
      this.db.upsertFiles([
        {
          id: fileId,
          scan_id: scanId,
          name: base,
          extension: ext,
          mime_type: ruleCls.mimeType,
          size_bytes: stat.size,
          path: resolved,
          parent_dir: path.dirname(resolved),
          created_at: (stat.birthtime || stat.ctime).toISOString(),
          modified_at: stat.mtime.toISOString(),
          sha256_hash: existing?.sha256_hash ?? null,
          category: ruleCls.category,
          ai_subject: ruleCls.subject,
          ai_project: ruleCls.project,
          ai_suggested_folder: ruleCls.suggestedSubfolder,
          ai_summary: ruleCls.summary,
          ai_confidence: ruleCls.confidence,
          classification_source: 'rule',
          status: existing?.status === 'organized' ? 'organized' : 'pending_approval',
          organized_path: existing?.organized_path ?? null,
        },
      ]);

      this.db.insertMonitorEvent({
        id: crypto.randomUUID(),
        rule_id: rule.id,
        event_type: eventType,
        file_path: resolved,
        detail: `Detected ${eventType === 'add' ? 'new' : 'modified'} file (${ruleCls.category})`,
      });

      const settings = this.db.getSettings();
      if (settings.autoOrganizeEnabled && rule.auto_organize === 1 && eventType === 'add') {
        if (settings.aiEnabled && !settings.offlineMode) {
          await runHybridClassification(this.db, [fileId]).catch(() => {});
        }
        const plan = buildOrganizationPlan(this.db, {
          fileIds: [fileId],
          appInstallDir: this.appInstallDir,
          allowedDestinationRoots: this.allowedRoots,
        });
        if (plan.items.length > 0) {
          const res = executeOrganizationBatch(this.db, plan.items, plan.destinationRoot, {
            appInstallDir: this.appInstallDir,
            allowedSourceRoots: this.allowedRoots,
            allowedDestinationRoots: this.allowedRoots,
          });
          if (res.movedCount > 0) {
            this.db.insertMonitorEvent({
              id: crypto.randomUUID(),
              rule_id: rule.id,
              event_type: 'auto_organized',
              file_path: plan.items[0].conflictResolvedPath,
              detail: `Automatically organized to ${plan.items[0].relativeFolder}`,
            });
            this.onNotify?.({
              type: 'auto_organized',
              title: 'SmartFile AI Auto-Organized',
              body: `Moved ${base} to ${plan.items[0].relativeFolder}`,
            });
          } else if (res.failedCount > 0) {
            const failMsg = res.failures[0]?.error || 'Auto-organization move failed';
            this.db.insertMonitorEvent({
              id: crypto.randomUUID(),
              rule_id: rule.id,
              event_type: 'error',
              file_path: resolved,
              detail: failMsg,
            });
            this.onNotify?.({
              type: 'error',
              title: 'SmartFile AI Auto-Organize Error',
              body: `${base}: ${failMsg}`,
            });
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Monitoring event processing failed';
      this.db.insertMonitorEvent({
        id: crypto.randomUUID(),
        rule_id: rule.id,
        event_type: 'error',
        file_path: resolved,
        detail: msg,
      });
      this.onNotify?.({
        type: 'error',
        title: 'SmartFile AI Monitoring Error',
        body: `${base}: ${msg}`,
      });
    } finally {
      setTimeout(() => {
        this.processingPaths.delete(resolved);
      }, 2000);
    }
  }
}
