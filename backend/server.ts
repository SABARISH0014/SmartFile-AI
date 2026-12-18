import crypto from 'crypto';
import express, { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { runHybridClassification } from './classifier.ts';
import { SmartFileDatabase } from './database.ts';
import { detectDuplicates, quarantineDuplicateItems } from './duplicateDetector.ts';
import { FileMonitoringService } from './fileMonitor.ts';
import { isGeminiConfigured } from './geminiService.ts';
import { buildOrganizationPlan, CustomPlanOverride, executeOrganizationBatch } from './organizer.ts';
import { sanitizeFileName, validateUserPath } from './pathSecurity.ts';
import { ensureSandboxWorkspace, SandboxWorkspaceInfo } from './sandboxSeeder.ts';
import { FolderScanner } from './scanner.ts';
import { computeDashboardMetrics, computeStorageAnalysis } from './storageAnalyzer.ts';
import { extractMinimalFileText } from './textExtractor.ts';
import { OrganizationPlanItem, OrganizeStrategy } from './types.ts';
import { getRuntimeInfo } from './runtimeInfo.ts';
import { undoBatch, undoOperation } from './undoManager.ts';

export interface BackendContext {
  app: Express;
  db: SmartFileDatabase;
  scanner: FolderScanner;
  monitor: FileMonitoringService;
  mode: 'sandbox' | 'desktop';
  sandboxInfo?: SandboxWorkspaceInfo;
  allowedRoots?: string[];
  appInstallDir: string;
}

export function createBackendApp(options: {
  dbPath: string;
  schemaPath: string;
  baseWorkspaceDir: string;
  appInstallDir: string;
  mode: 'sandbox' | 'desktop';
}): BackendContext {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  let sandboxInfo: SandboxWorkspaceInfo | undefined;
  let allowedRoots: string[] | undefined;

  if (options.mode === 'sandbox') {
    sandboxInfo = ensureSandboxWorkspace(options.baseWorkspaceDir);
    allowedRoots = [sandboxInfo.rootDir];
  }

  const db = new SmartFileDatabase(options.dbPath, options.schemaPath, options.baseWorkspaceDir);
  db.pruneExpiredHistory();
  const scanner = new FolderScanner(db, options.appInstallDir);
  const monitor = new FileMonitoringService(db, options.appInstallDir, allowedRoots);

  if (sandboxInfo) {
    // Seed a default disabled monitoring rule pointing at Downloads_Sample if empty
    const existingRules = db.getMonitoringRules();
    if (existingRules.length === 0) {
      db.upsertMonitoringRule({
        id: crypto.randomUUID(),
        folder_path: sandboxInfo.sampleFolders[0],
        enabled: true,
        auto_organize: false,
        ignore_temp_files: true,
        stability_delay_ms: 1000,
      });
    }
  }

  monitor.syncWithRules().catch(() => {});

  const handleErr = (res: Response, err: unknown, status = 400) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    res.status(status).json({ error: message });
  };

  // Health & Environment
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      mode: options.mode,
      geminiConfigured: isGeminiConfigured(),
      sandboxRoot: sandboxInfo?.rootDir ?? null,
      sampleFolders: sandboxInfo?.sampleFolders ?? [],
      platform: process.platform,
    });
  });

  app.get('/api/runtime', (_req: Request, res: Response) => {
    res.json({
      runtime: getRuntimeInfo(options.appInstallDir),
    });
  });

  app.post('/api/updates/check', (_req: Request, res: Response) => {
    const info = getRuntimeInfo(options.appInstallDir);
    res.json({
      status: 'unavailable',
      currentVersion: info.appVersion,
      channel: `latest-${info.buildArchitecture}`,
      architecture: info.buildArchitecture,
      message:
        options.mode === 'sandbox'
          ? `Browser preview running v${info.appVersion} (${info.updateChannel}). Auto-updates run against GitHub Releases (SABARISH0014/SmartFile-AI) in packaged Windows NSIS installers.`
          : `Update checks are only available inside packaged Windows desktop installers (GitHub Releases: SABARISH0014/SmartFile-AI).`,
    });
  });

  // Sandbox Preview Helpers (strictly inside sandboxRoot)
  app.get('/api/sandbox/folders', (_req: Request, res: Response) => {
    if (!sandboxInfo) {
      res.status(404).json({ error: 'Sandbox mode is not active' });
      return;
    }
    const folders = sandboxInfo.sampleFolders.map((folderPath) => {
      let itemCount = 0;
      try {
        itemCount = fs.readdirSync(folderPath).length;
      } catch {
        itemCount = 0;
      }
      return {
        path: folderPath,
        name: path.basename(folderPath),
        itemCount,
      };
    });
    res.json({
      rootDir: sandboxInfo.rootDir,
      organizedDir: sandboxInfo.organizedDir,
      quarantineDir: sandboxInfo.quarantineDir,
      folders,
    });
  });

  app.post('/api/sandbox/simulate-file', (req: Request, res: Response) => {
    try {
      if (!sandboxInfo) {
        res.status(400).json({ error: 'Sandbox simulation is only available in preview mode.' });
        return;
      }
      const folderPath = String(req.body?.folderPath || sandboxInfo.sampleFolders[0]);
      const check = validateUserPath(folderPath, {
        allowedRoots,
        appInstallDir: options.appInstallDir,
        mustExist: true,
      });
      if (!check.valid) {
        res.status(403).json({ error: check.reason });
        return;
      }
      const fileName = sanitizeFileName(
        String(req.body?.fileName || `OS_Lecture_Notes_${Date.now().toString().slice(-4)}.txt`)
      );
      const content = String(
        req.body?.content ||
          'Operating Systems Lecture Notes: Process Scheduling, Deadlock Avoidance, Virtual Memory Paging, and File System Inodes.'
      );
      const target = path.join(check.resolved, fileName);
      fs.writeFileSync(target, content, 'utf-8');
      res.json({ ok: true, createdPath: target });
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.post('/api/sandbox/reset', async (_req: Request, res: Response) => {
    try {
      if (!sandboxInfo) {
        res.status(400).json({ error: 'Sandbox reset is only available in preview mode.' });
        return;
      }
      await monitor.stopAll();
      fs.rmSync(sandboxInfo.rootDir, { recursive: true, force: true });
      sandboxInfo = ensureSandboxWorkspace(options.baseWorkspaceDir);
      db.clearAllScannedData();
      await monitor.syncWithRules();
      res.json({ ok: true, sampleFolders: sandboxInfo.sampleFolders });
    } catch (err) {
      handleErr(res, err);
    }
  });

  // Dashboard
  app.get('/api/dashboard', (_req: Request, res: Response) => {
    try {
      res.json(computeDashboardMetrics(db));
    } catch (err) {
      handleErr(res, err, 500);
    }
  });

  // Scanner
  app.post('/api/scan/start', async (req: Request, res: Response) => {
    try {
      const folders = Array.isArray(req.body?.folders) ? (req.body.folders as string[]) : [];
      const asyncBackground = Boolean(req.body?.asyncBackground ?? true);
      const scan = await scanner.startScan(folders, {
        mode: options.mode,
        allowedRoots,
        asyncBackground,
      });
      res.json({ scan });
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.get('/api/scan/status', (_req: Request, res: Response) => {
    res.json(scanner.getStatus());
  });

  app.post('/api/scan/pause', (_req: Request, res: Response) => {
    res.json({ ok: scanner.pause() });
  });

  app.post('/api/scan/resume', (_req: Request, res: Response) => {
    res.json({ ok: scanner.resume() });
  });

  app.post('/api/scan/cancel', (_req: Request, res: Response) => {
    res.json({ ok: scanner.cancel() });
  });

  // Files & Classification
  app.get('/api/files', (req: Request, res: Response) => {
    try {
      const files = db.getFiles({
        category: req.query.category ? String(req.query.category) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 1000,
      });
      res.json({ files });
    } catch (err) {
      handleErr(res, err, 500);
    }
  });

  app.patch('/api/files/:id/classification', (req: Request, res: Response) => {
    try {
      const file = db.getFileById(String(req.params.id));
      if (!file) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      db.updateFileClassification(file.id, {
        category: String(req.body?.category || file.category),
        ai_subject: req.body?.ai_subject ?? file.ai_subject,
        ai_project: req.body?.ai_project ?? file.ai_project,
        ai_suggested_folder: req.body?.ai_suggested_folder ?? file.ai_suggested_folder,
        ai_summary: req.body?.ai_summary ?? file.ai_summary,
        classification_source: 'manual',
        status: req.body?.status ?? file.status,
      });
      res.json({ file: db.getFileById(file.id) });
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.post('/api/ai/classify', async (req: Request, res: Response) => {
    try {
      const fileIds = Array.isArray(req.body?.fileIds) ? (req.body.fileIds as string[]) : undefined;
      const result = await runHybridClassification(db, fileIds);
      res.json(result);
    } catch (err) {
      handleErr(res, err, 500);
    }
  });

  app.post('/api/ai/extract-preview', async (req: Request, res: Response) => {
    try {
      const fileId = String(req.body?.fileId || '');
      const file = db.getFileById(fileId);
      if (!file) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      const settings = db.getSettings();
      const extracted = await extractMinimalFileText(
        file.path,
        file.extension,
        settings.maxAiFileSizeMb
      );
      res.json(extracted);
    } catch (err) {
      handleErr(res, err);
    }
  });

  // Organizer
  app.post('/api/organize/preview', (req: Request, res: Response) => {
    try {
      const plan = buildOrganizationPlan(db, {
        destinationRoot: req.body?.destinationRoot ? String(req.body.destinationRoot) : undefined,
        strategy: req.body?.strategy as OrganizeStrategy | undefined,
        fileIds: Array.isArray(req.body?.fileIds) ? (req.body.fileIds as string[]) : undefined,
        overrides: Array.isArray(req.body?.overrides)
          ? (req.body.overrides as CustomPlanOverride[])
          : undefined,
        appInstallDir: options.appInstallDir,
        allowedDestinationRoots: allowedRoots,
      });
      res.json(plan);
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.post('/api/organize/execute', (req: Request, res: Response) => {
    try {
      const items = Array.isArray(req.body?.items) ? (req.body.items as OrganizationPlanItem[]) : [];
      const destinationRoot = String(req.body?.destinationRoot || db.getSettings().defaultDestination);
      if (items.length === 0) {
        res.status(400).json({ error: 'No files selected for organization.' });
        return;
      }
      const result = executeOrganizationBatch(db, items, destinationRoot, {
        appInstallDir: options.appInstallDir,
        allowedSourceRoots: allowedRoots,
        allowedDestinationRoots: allowedRoots,
      });
      res.json(result);
    } catch (err) {
      handleErr(res, err);
    }
  });

  // Duplicates
  app.get('/api/duplicates', (_req: Request, res: Response) => {
    try {
      res.json({ groups: db.getDuplicateGroups() });
    } catch (err) {
      handleErr(res, err, 500);
    }
  });

  app.post('/api/duplicates/scan', async (_req: Request, res: Response) => {
    try {
      const result = await detectDuplicates(db);
      res.json(result);
    } catch (err) {
      handleErr(res, err, 500);
    }
  });

  app.post('/api/duplicates/quarantine', (req: Request, res: Response) => {
    try {
      const itemIds = Array.isArray(req.body?.itemIds) ? (req.body.itemIds as string[]) : [];
      if (itemIds.length === 0) {
        res.status(400).json({ error: 'Select at least one duplicate copy to move to Quarantine.' });
        return;
      }
      const result = quarantineDuplicateItems(db, itemIds, {
        appInstallDir: options.appInstallDir,
        allowedDestinationRoots: allowedRoots,
      });
      res.json(result);
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.post('/api/duplicates/keep', (req: Request, res: Response) => {
    try {
      const itemId = String(req.body?.itemId || '');
      db.updateDuplicateItemStatus(itemId, 'kept');
      res.json({ ok: true });
    } catch (err) {
      handleErr(res, err);
    }
  });

  // Storage Analyzer
  app.get('/api/storage/analysis', (_req: Request, res: Response) => {
    try {
      res.json(computeStorageAnalysis(db));
    } catch (err) {
      handleErr(res, err, 500);
    }
  });

  // Monitoring & Automation
  app.get('/api/monitor/status', (_req: Request, res: Response) => {
    res.json(monitor.getStatus());
  });

  app.get('/api/monitor/rules', (_req: Request, res: Response) => {
    res.json({ rules: db.getMonitoringRules() });
  });

  app.post('/api/monitor/rules', async (req: Request, res: Response) => {
    try {
      const folderPath = String(req.body?.folderPath || '');
      const check = validateUserPath(folderPath, {
        allowedRoots,
        appInstallDir: options.appInstallDir,
        mustExist: true,
      });
      if (!check.valid) {
        res.status(403).json({ error: check.reason });
        return;
      }
      const rule = db.upsertMonitoringRule({
        id: String(req.body?.id || crypto.randomUUID()),
        folder_path: check.resolved,
        enabled: Boolean(req.body?.enabled ?? true),
        auto_organize: Boolean(req.body?.autoOrganize ?? false),
        ignore_temp_files: Boolean(req.body?.ignoreTempFiles ?? true),
        stability_delay_ms: Number(req.body?.stabilityDelayMs ?? 1500),
      });
      await monitor.syncWithRules();
      res.json({ rule, status: monitor.getStatus() });
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.delete('/api/monitor/rules/:id', async (req: Request, res: Response) => {
    try {
      db.deleteMonitoringRule(String(req.params.id));
      await monitor.syncWithRules();
      res.json({ ok: true, status: monitor.getStatus() });
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.post('/api/monitor/pause', async (_req: Request, res: Response) => {
    await monitor.pause();
    res.json(monitor.getStatus());
  });

  app.post('/api/monitor/resume', async (_req: Request, res: Response) => {
    await monitor.resume();
    res.json(monitor.getStatus());
  });

  app.get('/api/monitor/events', (req: Request, res: Response) => {
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    res.json({ events: db.getMonitorEvents(limit) });
  });

  // Organization History & Undo
  app.get('/api/history/operations', (req: Request, res: Response) => {
    const limit = req.query.limit ? Number(req.query.limit) : 300;
    res.json({ operations: db.getOperations(limit) });
  });

  app.post('/api/history/undo/operation/:id', (req: Request, res: Response) => {
    try {
      const result = undoOperation(db, String(req.params.id), {
        appInstallDir: options.appInstallDir,
        allowedRoots,
      });
      res.json(result);
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.post('/api/history/undo/batch/:batchId', (req: Request, res: Response) => {
    try {
      const result = undoBatch(db, String(req.params.batchId), {
        appInstallDir: options.appInstallDir,
        allowedRoots,
      });
      res.json(result);
    } catch (err) {
      handleErr(res, err);
    }
  });

  // Categories
  app.get('/api/categories', (_req: Request, res: Response) => {
    res.json({ categories: db.getCategories() });
  });

  app.patch('/api/categories/:id', (req: Request, res: Response) => {
    try {
      const updated = db.updateCategory(
        Number(req.params.id),
        String(req.body?.folder_name || ''),
        req.body?.enabled
      );
      if (!updated) {
        res.status(404).json({ error: 'Category not found' });
        return;
      }
      res.json({ category: updated });
    } catch (err) {
      handleErr(res, err);
    }
  });

  app.post('/api/categories', (req: Request, res: Response) => {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) {
        res.status(400).json({ error: 'Category name is required' });
        return;
      }
      const created = db.addCustomCategory(
        name,
        String(req.body?.folder_name || name),
        String(req.body?.description || '')
      );
      res.json({ category: created });
    } catch (err) {
      handleErr(res, err);
    }
  });

  // Settings
  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json({ settings: db.getSettings() });
  });

  app.put('/api/settings', async (req: Request, res: Response) => {
    try {
      const incoming = req.body?.settings ?? req.body ?? {};
      if (incoming.defaultDestination) {
        const check = validateUserPath(String(incoming.defaultDestination), {
          appInstallDir: options.appInstallDir,
          allowedRoots,
        });
        if (!check.valid) {
          res.status(403).json({ error: check.reason });
          return;
        }
        incoming.defaultDestination = check.resolved;
      }
      if (incoming.quarantineFolder) {
        const check = validateUserPath(String(incoming.quarantineFolder), {
          appInstallDir: options.appInstallDir,
          allowedRoots,
        });
        if (!check.valid) {
          res.status(403).json({ error: check.reason });
          return;
        }
        incoming.quarantineFolder = check.resolved;
      }

      const updated = db.updateSettings(incoming);
      db.pruneExpiredHistory(updated.historyRetentionDays);
      await monitor.syncWithRules();
      res.json({ settings: updated });
    } catch (err) {
      handleErr(res, err);
    }
  });

  return {
    app,
    db,
    scanner,
    monitor,
    mode: options.mode,
    sandboxInfo,
    allowedRoots,
    appInstallDir: options.appInstallDir,
  };
}
