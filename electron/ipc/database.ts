import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { app, ipcMain } from 'electron';
import pkg from 'electron-updater';
import { runHybridClassification } from '../../backend/classifier.ts';
import { SmartFileDatabase } from '../../backend/database.ts';
import { FileMonitoringService } from '../../backend/fileMonitor.ts';
import { isGeminiConfigured } from '../../backend/geminiService.ts';
import { validateUserPath } from '../../backend/pathSecurity.ts';
import { getRuntimeInfo } from '../../backend/runtimeInfo.ts';
import { computeDashboardMetrics, computeStorageAnalysis } from '../../backend/storageAnalyzer.ts';
import { extractMinimalFileText } from '../../backend/textExtractor.ts';
import { AppSettings, FileRecord } from '../../backend/types.ts';
import { assertValidSender } from './security.ts';

const { autoUpdater } = pkg;

export function registerDatabaseIpc(
  db: SmartFileDatabase,
  monitor: FileMonitoringService,
  appInstallDir: string,
  appRoot?: string
): void {
  ipcMain.handle('db:getHealth', (event) => {
    assertValidSender(event);
    return {
      ok: true,
      mode: 'desktop',
      geminiConfigured: isGeminiConfigured(),
      sandboxRoot: null,
      sampleFolders: [],
      platform: process.platform,
    };
  });

  ipcMain.handle('db:getRuntimeInfo', (event) => {
    assertValidSender(event);
    return { runtime: getRuntimeInfo(appRoot, app.getVersion()) };
  });

  ipcMain.handle('updater:check', async (event) => {
    assertValidSender(event);
    const info = getRuntimeInfo(appRoot, app.getVersion());

    if (process.windowsStore) {
      return {
        status: 'store-managed',
        currentVersion: info.appVersion,
        channel: info.updateChannel,
        architecture: info.buildArchitecture,
        message:
          'Installed as a Microsoft Store (MSIX) package. Automatic updates are managed exclusively by Microsoft Store.',
      };
    }

    if (!app.isPackaged) {
      return {
        status: 'dev-mode',
        currentVersion: info.appVersion,
        channel: info.updateChannel,
        architecture: info.buildArchitecture,
        message: `Running unpacked dev build v${info.appVersion} (${info.updateChannel}). Update checks run against GitHub Releases (SABARISH0014/SmartFile-AI) in packaged NSIS builds.`,
      };
    }

    const updateConfigPath = path.join(process.resourcesPath, 'app-update.yml');
    if (!fs.existsSync(updateConfigPath)) {
      return {
        status: 'unavailable',
        currentVersion: info.appVersion,
        channel: info.updateChannel,
        architecture: info.buildArchitecture,
        message:
          'Automatic updates are unavailable in portable builds (no app-update.yml metadata). Download new releases from GitHub Releases.',
      };
    }

    try {
      autoUpdater.autoDownload = false;
      autoUpdater.channel = `latest-${info.buildArchitecture}`;
      const result = await autoUpdater.checkForUpdates();
      const latest = result?.updateInfo?.version;
      if (!latest) {
        return {
          status: 'unavailable',
          currentVersion: info.appVersion,
          channel: `latest-${info.buildArchitecture}`,
          architecture: info.buildArchitecture,
          message: 'GitHub Releases did not return update metadata for this architecture.',
        };
      }
      const hasUpdate = latest !== info.appVersion;
      return {
        status: hasUpdate ? 'update-available' : 'up-to-date',
        currentVersion: info.appVersion,
        latestVersion: latest,
        channel: `latest-${info.buildArchitecture}`,
        architecture: info.buildArchitecture,
        message: hasUpdate
          ? `Update v${latest} is available for ${info.buildArchitecture} (channel latest-${info.buildArchitecture}).`
          : `SmartFile AI v${info.appVersion} (${info.buildArchitecture}) is up to date.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub Releases feed unreachable.';
      const isMissingRelease =
        msg.includes('No published versions') ||
        msg.includes('ERR_UPDATER_NO_PUBLISHED_VERSIONS') ||
        msg.includes('ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') ||
        msg.includes('404');
      return {
        status: isMissingRelease ? 'unavailable' : 'error',
        currentVersion: info.appVersion,
        channel: `latest-${info.buildArchitecture}`,
        architecture: info.buildArchitecture,
        message: isMissingRelease
          ? `Updates unavailable: no published release manifest found on GitHub (SABARISH0014/SmartFile-AI) for channel latest-${info.buildArchitecture}.`
          : `Update check failed: ${msg}`,
      };
    }
  });

  ipcMain.handle('db:getDashboard', (event) => {
    assertValidSender(event);
    return computeDashboardMetrics(db);
  });

  ipcMain.handle('db:getFiles', (event, filters?: Record<string, unknown>) => {
    assertValidSender(event);
    return {
      files: db.getFiles({
        category: typeof filters?.category === 'string' ? filters.category : undefined,
        status: typeof filters?.status === 'string' ? filters.status : undefined,
        search: typeof filters?.search === 'string' ? filters.search : undefined,
        limit: typeof filters?.limit === 'number' ? filters.limit : 1000,
      }),
    };
  });

  ipcMain.handle(
    'db:updateFileClassification',
    (event, id: unknown, patch: Record<string, unknown>) => {
      assertValidSender(event);
      const file = db.getFileById(String(id));
      if (!file) throw new Error('File not found');
      db.updateFileClassification(file.id, {
        category: typeof patch?.category === 'string' ? patch.category : file.category,
        ai_subject: typeof patch?.ai_subject === 'string' ? patch.ai_subject : file.ai_subject,
        ai_project: typeof patch?.ai_project === 'string' ? patch.ai_project : file.ai_project,
        ai_suggested_folder:
          typeof patch?.ai_suggested_folder === 'string'
            ? patch.ai_suggested_folder
            : file.ai_suggested_folder,
        ai_summary: typeof patch?.ai_summary === 'string' ? patch.ai_summary : file.ai_summary,
        classification_source: 'manual',
        status: (patch?.status as FileRecord['status']) ?? file.status,
      });
      return { file: db.getFileById(file.id) };
    }
  );

  ipcMain.handle('db:runAiClassify', async (event, fileIds?: unknown) => {
    assertValidSender(event);
    const ids = Array.isArray(fileIds) ? fileIds.map(String) : undefined;
    return runHybridClassification(db, ids);
  });

  ipcMain.handle('db:extractPreview', async (event, fileId: unknown) => {
    assertValidSender(event);
    const file = db.getFileById(String(fileId));
    if (!file) throw new Error('File not found');
    const settings = db.getSettings();
    return extractMinimalFileText(file.path, file.extension, settings.maxAiFileSizeMb);
  });

  ipcMain.handle('db:getStorageAnalysis', (event) => {
    assertValidSender(event);
    return computeStorageAnalysis(db);
  });

  ipcMain.handle('db:getMonitorStatus', (event) => {
    assertValidSender(event);
    return monitor.getStatus();
  });

  ipcMain.handle('db:getMonitorRules', (event) => {
    assertValidSender(event);
    return { rules: db.getMonitoringRules() };
  });

  ipcMain.handle('db:upsertMonitorRule', async (event, rule: Record<string, unknown>) => {
    assertValidSender(event);
    const check = validateUserPath(String(rule?.folderPath || ''), {
      appInstallDir,
      mustExist: true,
    });
    if (!check.valid) throw new Error(check.reason || 'Invalid folder path');
    const saved = db.upsertMonitoringRule({
      id: typeof rule?.id === 'string' ? rule.id : crypto.randomUUID(),
      folder_path: check.resolved,
      enabled: Boolean(rule?.enabled ?? true),
      auto_organize: Boolean(rule?.autoOrganize ?? false),
      ignore_temp_files: Boolean(rule?.ignoreTempFiles ?? true),
      stability_delay_ms: Number(rule?.stabilityDelayMs ?? 1500),
    });
    await monitor.syncWithRules();
    return { rule: saved, status: monitor.getStatus() };
  });

  ipcMain.handle('db:deleteMonitorRule', async (event, id: unknown) => {
    assertValidSender(event);
    db.deleteMonitoringRule(String(id));
    await monitor.syncWithRules();
    return { ok: true, status: monitor.getStatus() };
  });

  ipcMain.handle('db:pauseMonitor', async (event) => {
    assertValidSender(event);
    await monitor.pause();
    return monitor.getStatus();
  });

  ipcMain.handle('db:resumeMonitor', async (event) => {
    assertValidSender(event);
    await monitor.resume();
    return monitor.getStatus();
  });

  ipcMain.handle('db:getMonitorEvents', (event, limit?: unknown) => {
    assertValidSender(event);
    return { events: db.getMonitorEvents(typeof limit === 'number' ? limit : 100) };
  });

  ipcMain.handle('db:getOperations', (event, limit?: unknown) => {
    assertValidSender(event);
    return { operations: db.getOperations(typeof limit === 'number' ? limit : 300) };
  });

  ipcMain.handle('db:getCategories', (event) => {
    assertValidSender(event);
    return { categories: db.getCategories() };
  });

  ipcMain.handle('db:updateCategory', (event, id: unknown, patch: Record<string, unknown>) => {
    assertValidSender(event);
    const updated = db.updateCategory(
      Number(id),
      String(patch?.folder_name || ''),
      typeof patch?.enabled === 'boolean' ? patch.enabled : undefined
    );
    if (!updated) throw new Error('Category not found');
    return { category: updated };
  });

  ipcMain.handle('db:addCategory', (event, payload: Record<string, unknown>) => {
    assertValidSender(event);
    const created = db.addCustomCategory(
      String(payload?.name || ''),
      String(payload?.folder_name || payload?.name || ''),
      String(payload?.description || '')
    );
    return { category: created };
  });

  ipcMain.handle('db:getSettings', (event) => {
    assertValidSender(event);
    return { settings: db.getSettings() };
  });

  ipcMain.handle('db:updateSettings', async (event, incoming: Partial<AppSettings>) => {
    assertValidSender(event);
    if (incoming.defaultDestination) {
      const check = validateUserPath(incoming.defaultDestination, { appInstallDir });
      if (!check.valid) throw new Error(check.reason);
      incoming.defaultDestination = check.resolved;
    }
    if (incoming.quarantineFolder) {
      const check = validateUserPath(incoming.quarantineFolder, { appInstallDir });
      if (!check.valid) throw new Error(check.reason);
      incoming.quarantineFolder = check.resolved;
    }
    const updated = db.updateSettings(incoming);
    db.pruneExpiredHistory(updated.historyRetentionDays);
    await monitor.syncWithRules();
    return { settings: updated };
  });
}
