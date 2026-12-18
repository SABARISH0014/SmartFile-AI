import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { SmartFileDatabase } from './database.ts';
import {
  isPathInside,
  resolveUniquePath,
  sanitizeFileName,
  sanitizeFolderSegment,
  sanitizeRelativeSubpath,
  validateUserPath,
} from './pathSecurity.ts';
import { FileRecord, OrganizationPlanItem, OrganizeStrategy } from './types.ts';

export interface CustomPlanOverride {
  fileId: string;
  relativeFolder?: string;
  newFileName?: string;
  skip?: boolean;
}

function buildRelativeFolderForFile(
  file: FileRecord,
  strategy: OrganizeStrategy,
  categoryFolderMap: Map<string, string>
): string {
  const customCatFolder = sanitizeFolderSegment(categoryFolderMap.get(file.category) || file.category);

  if (strategy === 'category') {
    return customCatFolder;
  }

  if (strategy === 'extension') {
    const extLabel = file.extension ? file.extension.replace(/^\./, '').toUpperCase() : 'No_Extension';
    return path.join(customCatFolder, sanitizeFolderSegment(extLabel));
  }

  if (strategy === 'date') {
    const d = new Date(file.modified_at);
    const year = Number.isNaN(d.getTime()) ? 'Unknown' : String(d.getFullYear());
    const month = Number.isNaN(d.getTime())
      ? '00'
      : String(d.getMonth() + 1).padStart(2, '0');
    return path.join(customCatFolder, year, `${year}-${month}`);
  }

  if (strategy === 'project') {
    const proj = sanitizeFolderSegment(file.ai_project || 'General');
    return path.join(customCatFolder, proj);
  }

  // Default: 'ai_subject'
  if (file.ai_suggested_folder && file.ai_suggested_folder.trim().length > 0) {
    const sanitized = sanitizeRelativeSubpath(file.ai_suggested_folder);
    const parts = sanitized.split(path.sep).filter(Boolean);
    if (parts.length > 0) {
      // Map first segment to customized category folder if it matches the file's category
      if (parts[0].toLowerCase() === file.category.toLowerCase()) {
        parts[0] = customCatFolder;
        return parts.join(path.sep);
      }
      return path.join(customCatFolder, ...parts);
    }
  }

  if (file.ai_subject) {
    return path.join(customCatFolder, sanitizeFolderSegment(file.ai_subject));
  }
  return customCatFolder;
}

export function buildOrganizationPlan(
  db: SmartFileDatabase,
  options: {
    destinationRoot?: string;
    strategy?: OrganizeStrategy;
    fileIds?: string[];
    overrides?: CustomPlanOverride[];
    appInstallDir: string;
    allowedDestinationRoots?: string[];
  }
): { destinationRoot: string; items: OrganizationPlanItem[] } {
  const settings = db.getSettings();
  const rawDest = options.destinationRoot?.trim() || settings.defaultDestination;
  const destCheck = validateUserPath(rawDest, {
    appInstallDir: options.appInstallDir,
    allowedRoots: options.allowedDestinationRoots,
  });
  if (!destCheck.valid) {
    throw new Error(destCheck.reason || 'Invalid destination directory.');
  }

  const strategy = options.strategy || settings.organizeStrategy || 'ai_subject';
  const categories = db.getCategories();
  const categoryFolderMap = new Map<string, string>();
  for (const cat of categories) {
    categoryFolderMap.set(cat.name, cat.folder_name);
  }

  const overrideMap = new Map<string, CustomPlanOverride>();
  for (const ov of options.overrides || []) {
    overrideMap.set(ov.fileId, ov);
  }

  let files: FileRecord[];
  if (options.fileIds && options.fileIds.length > 0) {
    files = options.fileIds
      .map((id) => db.getFileById(id))
      .filter((f): f is FileRecord => Boolean(f));
  } else {
    files = db
      .getFiles({ limit: 1000 })
      .filter((f) => f.status !== 'organized' && f.status !== 'quarantined');
  }

  const plannedTargets = new Set<string>();
  const items: OrganizationPlanItem[] = [];

  for (const file of files) {
    const ov = overrideMap.get(file.id);
    const relativeFolder = ov?.relativeFolder
      ? sanitizeRelativeSubpath(ov.relativeFolder)
      : buildRelativeFolderForFile(file, strategy, categoryFolderMap);

    const targetName = sanitizeFileName(ov?.newFileName || file.name);
    const rawTargetPath = path.resolve(destCheck.resolved, relativeFolder, targetName);

    // Ensure target remains strictly inside destinationRoot
    if (!isPathInside(rawTargetPath, destCheck.resolved)) {
      continue;
    }

    let resolvedTarget = resolveUniquePath(rawTargetPath);
    while (plannedTargets.has(resolvedTarget.path.toLowerCase())) {
      const ext = path.extname(resolvedTarget.path);
      const stem = path.basename(resolvedTarget.path, ext);
      resolvedTarget = {
        path: path.join(path.dirname(resolvedTarget.path), `${stem} (copy)${ext}`),
        hadConflict: true,
      };
    }
    plannedTargets.add(resolvedTarget.path.toLowerCase());

    items.push({
      fileId: file.id,
      fileName: targetName,
      sourcePath: file.path,
      destinationPath: rawTargetPath,
      relativeFolder: relativeFolder.replace(/\\/g, '/'),
      category: file.category,
      sizeBytes: file.size_bytes,
      classificationSource: file.classification_source,
      aiSubject: file.ai_subject,
      aiConfidence: file.ai_confidence,
      hasConflict: resolvedTarget.hadConflict,
      conflictResolvedPath: resolvedTarget.path,
      skip: Boolean(ov?.skip || file.status === 'skipped'),
    });
  }

  return {
    destinationRoot: destCheck.resolved,
    items,
  };
}

function prepareMovableFile(filePath: string): { restoreMode: number | null } {
  const stat = fs.statSync(filePath);
  let temporarilyWritable = false;

  try {
    const fd = fs.openSync(filePath, 'r+');
    fs.closeSync(fd);
    return { restoreMode: null };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    const isReadOnlyBitCleared = (stat.mode & 0o200) === 0;
    if ((code === 'EPERM' || code === 'EACCES') && isReadOnlyBitCleared) {
      fs.chmodSync(filePath, stat.mode | 0o200);
      temporarilyWritable = true;
      try {
        const fd = fs.openSync(filePath, 'r+');
        fs.closeSync(fd);
        return { restoreMode: stat.mode };
      } catch (retryErr) {
        if (temporarilyWritable) {
          try {
            fs.chmodSync(filePath, stat.mode);
          } catch {
            // ignore restore failure
          }
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

export function executeOrganizationBatch(
  db: SmartFileDatabase,
  planItems: OrganizationPlanItem[],
  destinationRoot: string,
  options: {
    appInstallDir: string;
    allowedSourceRoots?: string[];
    allowedDestinationRoots?: string[];
  }
): {
  batchId: string;
  movedCount: number;
  skippedCount: number;
  failedCount: number;
  failures: Array<{ fileId: string; fileName: string; error: string }>;
} {
  const destCheck = validateUserPath(destinationRoot, {
    appInstallDir: options.appInstallDir,
    allowedRoots: options.allowedDestinationRoots,
  });
  if (!destCheck.valid) {
    throw new Error(destCheck.reason || 'Destination directory rejected by path security policy.');
  }

  let destinationRootCreated = !fs.existsSync(destCheck.resolved);
  fs.mkdirSync(destCheck.resolved, { recursive: true });

  const batchId = crypto.randomUUID();
  let movedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const failures: Array<{ fileId: string; fileName: string; error: string }> = [];

  for (const item of planItems) {
    if (item.skip) {
      skippedCount += 1;
      db.updateFileStatus(item.fileId, 'skipped');
      continue;
    }

    const srcCheck = validateUserPath(item.sourcePath, {
      appInstallDir: options.appInstallDir,
      allowedRoots: options.allowedSourceRoots,
      mustExist: true,
    });
    if (!srcCheck.valid) {
      failedCount += 1;
      failures.push({
        fileId: item.fileId,
        fileName: item.fileName,
        error: srcCheck.reason || 'Source path failed validation',
      });
      continue;
    }

    const safeRelFolder = sanitizeRelativeSubpath(item.relativeFolder);
    const safeFileName = sanitizeFileName(item.fileName);
    const candidateTarget = path.resolve(destCheck.resolved, safeRelFolder, safeFileName);

    if (!isPathInside(candidateTarget, destCheck.resolved)) {
      failedCount += 1;
      failures.push({
        fileId: item.fileId,
        fileName: item.fileName,
        error: 'Target path escaped approved destination directory',
      });
      continue;
    }

    const finalTarget = resolveUniquePath(candidateTarget).path;
    const targetDir = path.dirname(finalTarget);

    let restoreMode: number | null = null;
    try {
      if (!fs.existsSync(srcCheck.resolved)) {
        throw new Error('Source file does not exist.');
      }
      ({ restoreMode } = prepareMovableFile(srcCheck.resolved));

      const stat = fs.statSync(srcCheck.resolved);
      const createdDirectories: string[] = [];
      let directory = targetDir;
      while (directory !== destCheck.resolved && isPathInside(directory, destCheck.resolved)) {
        if (!fs.existsSync(directory)) createdDirectories.push(directory);
        directory = path.dirname(directory);
      }
      if (destinationRootCreated) createdDirectories.push(destCheck.resolved);
      fs.mkdirSync(targetDir, { recursive: true });

      const opType: 'move' | 'rename' =
        path.basename(srcCheck.resolved) !== path.basename(finalTarget) &&
        path.dirname(srcCheck.resolved) === targetDir
          ? 'rename'
          : 'move';

      try {
        fs.renameSync(srcCheck.resolved, finalTarget);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
          fs.copyFileSync(srcCheck.resolved, finalTarget);
          const copiedStat = fs.statSync(finalTarget);
          if (copiedStat.size !== stat.size) {
            fs.unlinkSync(finalTarget);
            throw new Error('Cross-device copy verification failed: size mismatch');
          }
          fs.unlinkSync(srcCheck.resolved);
        } else {
          throw err;
        }
      }

      if (restoreMode !== null) {
        try {
          fs.chmodSync(finalTarget, restoreMode);
        } catch {
          // non-fatal if target FS ignores mode bits
        }
      }

      db.transaction(() => {
        db.updateFileLocation(item.fileId, finalTarget, 'organized', finalTarget);
        db.insertOperation({
          id: crypto.randomUUID(),
          batch_id: batchId,
          file_id: item.fileId,
          original_path: srcCheck.resolved,
          new_path: finalTarget,
          operation_type: opType,
          file_size: stat.size,
          status: 'completed',
          error_message: null,
          created_directories_json: JSON.stringify(createdDirectories),
        });
      });

      destinationRootCreated = false;
      movedCount += 1;
    } catch (err) {
      if (restoreMode !== null && fs.existsSync(srcCheck.resolved)) {
        try {
          fs.chmodSync(srcCheck.resolved, restoreMode);
        } catch {
          // ignore
        }
      }
      const msg = err instanceof Error ? err.message : 'File move failed';
      failedCount += 1;
      failures.push({ fileId: item.fileId, fileName: item.fileName, error: msg });
      db.insertOperation({
        id: crypto.randomUUID(),
        batch_id: batchId,
        file_id: item.fileId,
        original_path: srcCheck.resolved,
        new_path: finalTarget,
        operation_type: 'move',
        file_size: item.sizeBytes,
        status: 'failed',
        error_message: msg,
      });
    }
  }

  if (destinationRootCreated) {
    try {
      fs.rmdirSync(destCheck.resolved);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') throw err;
    }
  }

  return { batchId, movedCount, skippedCount, failedCount, failures };
}
