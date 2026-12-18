import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { SmartFileDatabase } from './database.ts';
import { resolveUniquePath, validateUserPath } from './pathSecurity.ts';
import { DuplicateGroupRecord, FileRecord } from './types.ts';

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', (err) => reject(err));
  });
}

export async function detectDuplicates(
  db: SmartFileDatabase,
  scanId?: string
): Promise<{
  groups: DuplicateGroupRecord[];
  candidatesChecked: number;
  recoverableBytes: number;
}> {
  const allFiles = db
    .getFiles({ scanId, limit: 2000 })
    .filter((f) => f.status !== 'quarantined' && f.size_bytes > 0 && fs.existsSync(f.path));

  // Stage 1: Group by file size first
  const sizeGroups = new Map<number, FileRecord[]>();
  for (const file of allFiles) {
    const list = sizeGroups.get(file.size_bytes) ?? [];
    list.push(file);
    sizeGroups.set(file.size_bytes, list);
  }

  // Stage 2: Compute SHA-256 only for matching-size candidates
  const hashGroups = new Map<string, FileRecord[]>();
  let candidatesChecked = 0;

  for (const [, filesWithSameSize] of sizeGroups) {
    if (filesWithSameSize.length < 2) continue;

    for (const file of filesWithSameSize) {
      candidatesChecked += 1;
      try {
        let hash = file.sha256_hash;
        if (!hash) {
          hash = await computeFileSha256(file.path);
          db.updateFileHash(file.id, hash);
        }
        const key = `${file.size_bytes}:${hash}`;
        const list = hashGroups.get(key) ?? [];
        list.push({ ...file, sha256_hash: hash });
        hashGroups.set(key, list);
      } catch {
        // Skip inaccessible file safely
      }
    }
  }

  const effectiveScanId = scanId || db.getLatestScan()?.id || 'manual';
  const toInsert: Array<{
    id: string;
    sha256_hash: string;
    file_size: number;
    file_count: number;
    recoverable_bytes: number;
    items: Array<{ id: string; file_id: string; file_path: string; is_primary: number }>;
  }> = [];

  let totalRecoverable = 0;

  for (const [, matchedFiles] of hashGroups) {
    if (matchedFiles.length < 2) continue;
    // Sort oldest modified first so original is primary
    matchedFiles.sort((a, b) => a.modified_at.localeCompare(b.modified_at));
    const fileSize = matchedFiles[0].size_bytes;
    const recoverable = fileSize * (matchedFiles.length - 1);
    totalRecoverable += recoverable;

    toInsert.push({
      id: crypto.randomUUID(),
      sha256_hash: matchedFiles[0].sha256_hash!,
      file_size: fileSize,
      file_count: matchedFiles.length,
      recoverable_bytes: recoverable,
      items: matchedFiles.map((f, index) => ({
        id: crypto.randomUUID(),
        file_id: f.id,
        file_path: f.path,
        is_primary: index === 0 ? 1 : 0,
      })),
    });
  }

  db.replaceDuplicateGroups(effectiveScanId, toInsert);
  db.updateLatestStorageSnapshotDuplicates(totalRecoverable, scanId ? effectiveScanId : undefined);

  return {
    groups: db.getDuplicateGroups(),
    candidatesChecked,
    recoverableBytes: totalRecoverable,
  };
}

export function quarantineDuplicateItems(
  db: SmartFileDatabase,
  itemIds: string[],
  options: { appInstallDir: string; allowedDestinationRoots?: string[] }
): {
  batchId: string;
  quarantined: number;
  failures: Array<{ itemId: string; error: string }>;
} {
  const settings = db.getSettings();
  const quarantineCheck = validateUserPath(settings.quarantineFolder, {
    appInstallDir: options.appInstallDir,
    allowedRoots: options.allowedDestinationRoots,
  });

  if (!quarantineCheck.valid) {
    throw new Error(quarantineCheck.reason || 'Invalid quarantine folder');
  }

  fs.mkdirSync(quarantineCheck.resolved, { recursive: true });

  const groups = db.getDuplicateGroups();
  const itemMap = new Map<string, { file_id: string; file_path: string; is_primary: number }>();
  for (const g of groups) {
    for (const item of g.items) {
      itemMap.set(item.id, item);
    }
  }

  const batchId = crypto.randomUUID();
  let quarantined = 0;
  const failures: Array<{ itemId: string; error: string }> = [];

  for (const itemId of itemIds) {
    const item = itemMap.get(itemId);
    if (!item) {
      failures.push({ itemId, error: 'Duplicate item not found' });
      continue;
    }

    const fileRec = db.getFileById(item.file_id);
    const sourcePath = fileRec?.path || item.file_path;

    if (!fs.existsSync(sourcePath)) {
      failures.push({ itemId, error: 'Source file no longer exists on disk' });
      continue;
    }

    const targetCandidate = path.join(quarantineCheck.resolved, path.basename(sourcePath));
    const uniqueTarget = resolveUniquePath(targetCandidate);

    try {
      const stat = fs.statSync(sourcePath);
      try {
        fs.renameSync(sourcePath, uniqueTarget.path);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
          fs.copyFileSync(sourcePath, uniqueTarget.path);
          fs.unlinkSync(sourcePath);
        } else {
          throw err;
        }
      }

      db.transaction(() => {
        db.updateDuplicateItemStatus(itemId, 'quarantined');
        if (fileRec) {
          db.updateFileLocation(fileRec.id, uniqueTarget.path, 'quarantined', uniqueTarget.path);
        }
        db.insertOperation({
          id: crypto.randomUUID(),
          batch_id: batchId,
          file_id: fileRec?.id ?? null,
          original_path: sourcePath,
          new_path: uniqueTarget.path,
          operation_type: 'quarantine',
          file_size: stat.size,
          status: 'completed',
          error_message: null,
        });
      });
      quarantined += 1;
    } catch (err) {
      failures.push({
        itemId,
        error: err instanceof Error ? err.message : 'Unable to quarantine file',
      });
    }
  }

  return { batchId, quarantined, failures };
}
