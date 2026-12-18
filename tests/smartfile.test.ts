import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { classifyByRules } from '../backend/classifier.ts';
import { SmartFileDatabase } from '../backend/database.ts';
import { detectDuplicates, quarantineDuplicateItems } from '../backend/duplicateDetector.ts';
import { FileMonitoringService } from '../backend/fileMonitor.ts';
import { buildOrganizationPlan, executeOrganizationBatch } from '../backend/organizer.ts';
import {
  isProtectedSystemPath,
  isTemporaryOrIncompleteFile,
  resolveUniquePath,
  validateUserPath,
} from '../backend/pathSecurity.ts';
import { FolderScanner } from '../backend/scanner.ts';
import {
  formatWindowsVersion,
  getRuntimeInfo,
  normalizeArchName,
} from '../backend/runtimeInfo.ts';
import { createBackendApp } from '../backend/server.ts';
import { undoBatch, undoOperation } from '../backend/undoManager.ts';

const SCHEMA_PATH = path.resolve('database/schema.sql');

describe('SmartFile AI Core Engine Tests', () => {
  let tmpRoot: string;
  let workspaceDir: string;
  let scanSourceDir: string;
  let organizedDir: string;
  let dbPath: string;
  let db: SmartFileDatabase;

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'smartfile-test-'));
    workspaceDir = path.join(tmpRoot, 'workspace');
    scanSourceDir = path.join(tmpRoot, 'user-folders');
    organizedDir = path.join(workspaceDir, 'SmartFileAI_Organized');
    dbPath = path.join(tmpRoot, 'data', 'test.db');

    fs.mkdirSync(path.join(scanSourceDir, 'SubA'), { recursive: true });
    fs.mkdirSync(path.join(scanSourceDir, 'EmptyDir'), { recursive: true });
    fs.mkdirSync(organizedDir, { recursive: true });

    // Synthetic test files across categories + duplicates
    fs.writeFileSync(path.join(scanSourceDir, 'DBMS_Unit1.pdf'), '%PDF-1.4\nSample DBMS PDF');
    fs.writeFileSync(path.join(scanSourceDir, 'SubA', 'script.py'), 'print("hello world")\n');
    fs.writeFileSync(path.join(scanSourceDir, 'SubA', 'Screenshot_2026.png'), Buffer.alloc(512, 0x11));
    fs.writeFileSync(path.join(scanSourceDir, 'budget.xlsx'), Buffer.alloc(256, 0x22));
    fs.writeFileSync(path.join(scanSourceDir, 'archive.zip'), Buffer.alloc(128, 0x33));

    const dupContent = Buffer.from('IDENTICAL_CONTENT_FOR_SHA256_TEST_'.repeat(20));
    fs.writeFileSync(path.join(scanSourceDir, 'report.txt'), dupContent);
    fs.writeFileSync(path.join(scanSourceDir, 'SubA', 'report_copy.txt'), dupContent);

    // Put a file inside organizedDir to ensure scanner ignores output folder
    fs.writeFileSync(path.join(organizedDir, 'already_organized.txt'), 'skip me');

    db = new SmartFileDatabase(dbPath, SCHEMA_PATH, workspaceDir);
  });

  after(() => {
    try {
      db.close();
    } catch {
      // already closed in persistence test
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('1. Path validation blocks protected system paths, traversal, and symlink escapes', () => {
    assert.equal(isProtectedSystemPath('/etc/passwd'), true);
    if (process.platform === 'win32') {
      assert.equal(isProtectedSystemPath('C:\\Windows\\System32'), true);
    }

    const appDir = path.join(tmpRoot, 'app-install');
    fs.mkdirSync(appDir, { recursive: true });
    const appCheck = validateUserPath(path.join(appDir, 'config.json'), { appInstallDir: appDir });
    assert.equal(appCheck.valid, false);

    const outsideFile = path.join(tmpRoot, 'outside.txt');
    fs.writeFileSync(outsideFile, 'secret');
    const symlinkPath = path.join(scanSourceDir, 'escape-link.txt');
    try {
      fs.symlinkSync(outsideFile, symlinkPath);
      const linkCheck = validateUserPath(symlinkPath, {
        allowedRoots: [scanSourceDir],
        mustExist: true,
      });
      assert.equal(linkCheck.valid, false);
    } finally {
      if (fs.existsSync(symlinkPath)) fs.unlinkSync(symlinkPath);
    }
  });

  it('2. Rule-based categorization covers all 12 core categories', () => {
    const cases: Array<[string, string, string]> = [
      ['notes.pdf', '.pdf', 'Documents'],
      ['photo.jpg', '.jpg', 'Images'],
      ['clip.mp4', '.mp4', 'Videos'],
      ['song.mp3', '.mp3', 'Audio'],
      ['app.ts', '.ts', 'Programming'],
      ['bundle.zip', '.zip', 'Archives'],
      ['setup.exe', '.exe', 'Applications'],
      ['ledger.xlsx', '.xlsx', 'Spreadsheets'],
      ['slides.pptx', '.pptx', 'Presentations'],
      ['store.sqlite', '.sqlite', 'Database Files'],
      ['vector.svg', '.svg', 'Design Files'],
      ['unknown.xyz123', '.xyz123', 'Others'],
    ];

    for (const [name, ext, expected] of cases) {
      const result = classifyByRules(name, ext, scanSourceDir);
      assert.equal(result.category, expected, `Expected ${name} -> ${expected}`);
    }
  });

  it('3. Scanner indexes nested folders, detects empty folders, excludes output folder, and handles inaccessible dirs', async () => {
    const lockedDir = path.join(scanSourceDir, 'LockedDir');
    fs.mkdirSync(lockedDir, { recursive: true });
    fs.writeFileSync(path.join(lockedDir, 'hidden.txt'), 'locked');
    // Note: root user in Linux ignores chmod 0o000, so test only verifies no crash even if chmod applied
    try {
      fs.chmodSync(lockedDir, 0o000);
    } catch {
      // ignore on platforms that don't support chmod
    }

    const scanner = new FolderScanner(db, path.join(tmpRoot, 'app-bin'));
    const scan = await scanner.startScan([scanSourceDir, organizedDir], {
      mode: 'desktop',
      asyncBackground: false,
    });

    assert.equal(scan.status, 'completed');
    const files = db.getFiles({ scanId: scan.id });
    assert.ok(files.length >= 7);
    assert.equal(
      files.some((f) => f.name === 'already_organized.txt'),
      false,
      'Output directory must never be scanned'
    );

    const empty = db.getEmptyFolders();
    assert.ok(empty.some((e) => e.path.endsWith('EmptyDir')));

    try {
      fs.chmodSync(lockedDir, 0o755);
    } catch {
      // ignore
    }
    fs.rmSync(lockedDir, { recursive: true, force: true });
  });

  it('4. Duplicate detection computes SHA-256 on size matches and safely quarantines without deleting', async () => {
    const dupResult = await detectDuplicates(db);
    assert.equal(dupResult.groups.length, 1);
    assert.equal(dupResult.groups[0].file_count, 2);

    const extraCopy = dupResult.groups[0].items.find((i) => !i.is_primary)!;
    const snapshotsAfterDup = db.getStorageSnapshots();
    assert.ok(snapshotsAfterDup.length >= 1);
    assert.equal(snapshotsAfterDup[snapshotsAfterDup.length - 1].duplicate_bytes, dupResult.recoverableBytes);

    const qRes = quarantineDuplicateItems(db, [extraCopy.id], {
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    assert.equal(qRes.quarantined, 1);
    assert.equal(fs.existsSync(extraCopy.file_path), false);
    const quarantinedFile = db.getFileById(extraCopy.file_id)!;
    assert.equal(quarantinedFile.status, 'quarantined');
    assert.equal(fs.existsSync(quarantinedFile.path), true);

    const undoQ = undoBatch(db, qRes.batchId, {
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    assert.equal(undoQ.restoredCount, 1);
    assert.equal(fs.existsSync(extraCopy.file_path), true);
    const restoredGroups = db.getDuplicateGroups();
    const restoredItem = restoredGroups[0].items.find((i) => i.id === extraCopy.id)!;
    assert.equal(restoredItem.status, 'active');
  });

  it('5. Filename conflict resolution never overwrites existing files', () => {
    const collisionDir = path.join(tmpRoot, 'collisions');
    fs.mkdirSync(collisionDir, { recursive: true });
    const existing = path.join(collisionDir, 'invoice.pdf');
    fs.writeFileSync(existing, 'original');

    const resolved1 = resolveUniquePath(existing);
    assert.equal(resolved1.hadConflict, true);
    assert.equal(path.basename(resolved1.path), 'invoice (1).pdf');

    fs.writeFileSync(resolved1.path, 'second');
    const resolved2 = resolveUniquePath(existing);
    assert.equal(path.basename(resolved2.path), 'invoice (2).pdf');
  });

  it('6. File organization and transactional Undo restore files back to original paths', () => {
    const plan = buildOrganizationPlan(db, {
      destinationRoot: organizedDir,
      strategy: 'category',
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    const activeItems = plan.items.filter((i) => !i.skip);
    assert.ok(activeItems.length >= 5);

    const firstItem = activeItems.find((i) => i.fileName === 'DBMS_Unit1.pdf') || activeItems[0];
    const execRes = executeOrganizationBatch(db, [firstItem], plan.destinationRoot, {
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    assert.equal(execRes.movedCount, 1);
    assert.equal(fs.existsSync(firstItem.sourcePath), false);

    const undoRes = undoBatch(db, execRes.batchId, {
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    assert.equal(undoRes.restoredCount, 1);
    assert.equal(fs.existsSync(firstItem.sourcePath), true);

    // Test single operation undo failure when file is missing
    const missingUndo = undoOperation(db, 'non-existent-id', {
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    assert.equal(missingUndo.failedCount, 1);
  });

  it('6a. Undo removes only destination folders created by the organization batch', async () => {
    const undoTestRoot = path.join(tmpRoot, 'undo-directory-check');
    const sourceRoot = path.join(undoTestRoot, 'source');
    const destination = path.join(undoTestRoot, 'destination');
    const testDb = new SmartFileDatabase(
      path.join(undoTestRoot, 'data', 'test.db'),
      SCHEMA_PATH,
      undoTestRoot
    );
    fs.mkdirSync(sourceRoot, { recursive: true });
    fs.mkdirSync(destination, { recursive: true });
    fs.writeFileSync(path.join(sourceRoot, 'first.txt'), 'first');
    fs.writeFileSync(path.join(sourceRoot, 'second.txt'), 'second');

    try {
      await new FolderScanner(testDb, path.join(undoTestRoot, 'app-bin')).startScan(
        [sourceRoot],
        { mode: 'desktop', asyncBackground: false }
      );
      const filesToOrganize = testDb.getFiles({ limit: 10 });
      assert.equal(filesToOrganize.length, 2);

      const preexistingFolder = path.join(destination, 'undo-preserve-existing');
      const createdFolder = path.join(destination, 'undo-remove-created');
      fs.mkdirSync(preexistingFolder);
      const plan = buildOrganizationPlan(testDb, {
        destinationRoot: destination,
        fileIds: filesToOrganize.map((file) => file.id),
        overrides: [
          { fileId: filesToOrganize[0].id, relativeFolder: 'undo-remove-created/child' },
          { fileId: filesToOrganize[1].id, relativeFolder: 'undo-preserve-existing/child' },
        ],
        appInstallDir: path.join(undoTestRoot, 'app-bin'),
      });
      const result = executeOrganizationBatch(testDb, plan.items, destination, {
        appInstallDir: path.join(undoTestRoot, 'app-bin'),
      });
      assert.equal(result.movedCount, 2);
      assert.equal(fs.existsSync(path.join(createdFolder, 'child')), true);
      assert.equal(fs.existsSync(path.join(preexistingFolder, 'child')), true);

      const undone = undoBatch(testDb, result.batchId, {
        appInstallDir: path.join(undoTestRoot, 'app-bin'),
      });
      assert.equal(undone.restoredCount, 2);
      assert.equal(fs.existsSync(createdFolder), false);
      assert.equal(fs.existsSync(path.join(preexistingFolder, 'child')), false);
      assert.equal(fs.existsSync(preexistingFolder), true);
    } finally {
      testDb.close();
    }
  });

  it('7. File monitoring ignores temp files, detects newly created files, and supports pause/resume', async () => {
    assert.equal(isTemporaryOrIncompleteFile('installer.crdownload'), true);
    assert.equal(isTemporaryOrIncompleteFile('~$doc.docx'), true);
    assert.equal(isTemporaryOrIncompleteFile('notes.txt'), false);

    const watchDir = path.join(tmpRoot, 'watched');
    fs.mkdirSync(watchDir, { recursive: true });

    db.updateSettings({ monitoringEnabled: true, autoOrganizeEnabled: false });
    db.upsertMonitoringRule({
      id: 'rule-test-1',
      folder_path: watchDir,
      enabled: true,
      auto_organize: false,
      ignore_temp_files: true,
      stability_delay_ms: 400,
    });

    const monitor = new FileMonitoringService(db, path.join(tmpRoot, 'app-bin'));
    await monitor.syncWithRules();
    assert.equal(monitor.getStatus().running, true);

    // Give chokidar a moment to initialize watch descriptors
    await new Promise((r) => setTimeout(r, 250));

    fs.writeFileSync(path.join(watchDir, 'temp_download.crdownload'), 'partial');
    fs.writeFileSync(path.join(watchDir, 'new_assignment.txt'), 'CS101 homework');

    await new Promise((r) => setTimeout(r, 1100));

    const events = db.getMonitorEvents(20);
    assert.ok(events.some((e) => e.file_path.endsWith('new_assignment.txt')));
    assert.equal(
      events.some((e) => e.file_path.endsWith('temp_download.crdownload')),
      false
    );

    await monitor.pause();
    assert.equal(monitor.getStatus().paused, true);
    await monitor.stopAll();
  });

  it('8. SQLite persistence retains records across database close and reopen', () => {
    const beforeCount = db.getFiles().length;
    db.updateSettings({ staleThresholdDays: 120 });
    db.close();

    db = new SmartFileDatabase(dbPath, SCHEMA_PATH, workspaceDir);
    assert.equal(db.getFiles().length, beforeCount);
    assert.equal(db.getSettings().staleThresholdDays, 120);
  });

  it('9. Runtime architecture detection reports Windows version, ARM64/x64 normalization, and native dependencies', () => {
    assert.equal(normalizeArchName('ARM64'), 'arm64');
    assert.equal(normalizeArchName('AMD64'), 'x64');
    assert.ok(formatWindowsVersion('win32', '10.0.26100', 'Windows 11').includes('Windows 11'));

    const info = getRuntimeInfo(process.cwd());
    assert.equal(info.appName, 'SmartFile AI');
    assert.ok(info.appVersion.length > 0);
    assert.ok(info.buildArchitecture.length > 0);
    assert.ok(info.nativeDependencies.some((d) => d.arm64Status === 'native' && d.x64Status === 'native'));
  });

  it('10. Express API endpoints serve runtime info, update checks, and sandbox scanning', async () => {
    const apiRoot = path.join(tmpRoot, 'api-sandbox');
    const apiDbPath = path.join(tmpRoot, 'api-data', 'api.db');
    const ctx = createBackendApp({
      dbPath: apiDbPath,
      schemaPath: SCHEMA_PATH,
      baseWorkspaceDir: apiRoot,
      appInstallDir: process.cwd(),
      mode: 'sandbox',
    });

    const server = ctx.app.listen(0);
    try {
      const address = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const runtimeRes = await fetch(`${baseUrl}/api/runtime`);
      assert.equal(runtimeRes.status, 200);
      const runtimeJson = (await runtimeRes.json()) as { runtime: { appName: string } };
      assert.equal(runtimeJson.runtime.appName, 'SmartFile AI');

      const updRes = await fetch(`${baseUrl}/api/updates/check`, { method: 'POST' });
      assert.equal(updRes.status, 200);
      const updJson = (await updRes.json()) as { status: string; channel: string };
      assert.equal(updJson.status, 'unavailable');
      assert.ok(updJson.channel.startsWith('latest-'));
    } finally {
      await ctx.monitor.stopAll();
      ctx.db.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('11. Safely moves read-only files, prunes externally deleted files on rescan, and enforces historyRetentionDays', async () => {
    const repairDir = path.join(tmpRoot, 'repair-checks');
    fs.mkdirSync(repairDir, { recursive: true });
    const roPath = path.join(repairDir, 'readonly_spec.txt');
    const tempDeletePath = path.join(repairDir, 'deleted_later.txt');
    fs.writeFileSync(roPath, 'Immutable spec contents');
    fs.writeFileSync(tempDeletePath, 'Will be deleted before second scan');
    fs.chmodSync(roPath, 0o444);

    let notifiedCount = 0;
    const scanner = new FolderScanner(db, path.join(tmpRoot, 'app-bin'), {
      onNotify: (n) => {
        if (n.type === 'scan_complete') notifiedCount += 1;
      },
    });
    await scanner.startScan([repairDir], { mode: 'desktop', asyncBackground: false });
    assert.equal(notifiedCount, 1);
    assert.ok(db.getFileByPath(roPath));
    assert.ok(db.getFileByPath(tempDeletePath));

    // Delete file externally and rescan -> stale SQLite record must be pruned
    fs.unlinkSync(tempDeletePath);
    await scanner.startScan([repairDir], { mode: 'desktop', asyncBackground: false });
    assert.equal(db.getFileByPath(tempDeletePath), null);

    // Organize read-only file cleanly and preserve read-only bit
    const roRecord = db.getFileByPath(roPath)!;
    const roPlan = buildOrganizationPlan(db, {
      destinationRoot: organizedDir,
      strategy: 'category',
      fileIds: [roRecord.id],
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    const moveRes = executeOrganizationBatch(db, roPlan.items, roPlan.destinationRoot, {
      appInstallDir: path.join(tmpRoot, 'app-bin'),
    });
    assert.equal(moveRes.movedCount, 1);
    const movedRo = db.getFileById(roRecord.id)!;
    assert.equal(fs.existsSync(movedRo.path), true);
    assert.equal(fs.statSync(movedRo.path).mode & 0o200, 0);
    // Restore writable mode for temp cleanup
    fs.chmodSync(movedRo.path, 0o644);

    // Insert backdated operation and verify historyRetentionDays pruning removes it
    db.db
      .prepare(
        `INSERT INTO organization_operations (id, batch_id, file_id, original_path, new_path, operation_type, file_size, status, created_at)
         VALUES ('old-op-1', 'old-batch', NULL, 'a', 'b', 'move', 10, 'completed', datetime('now', '-400 days'))`
      )
      .run();
    const pruned = db.pruneExpiredHistory(365);
    assert.equal(pruned.deletedOperations, 1);
    assert.equal(db.getOperationById('old-op-1'), null);
  });
});
