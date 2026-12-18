import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { SmartFileDatabase } from './database.ts';
import { resolveUniquePath, validateUserPath } from './pathSecurity.ts';
import { OperationRecord } from './types.ts';

export interface UndoResult {
  restoredCount: number;
  failedCount: number;
  failures: Array<{ operationId: string; path: string; error: string }>;
}

function restoreSingleOperation(
  db: SmartFileDatabase,
  op: OperationRecord,
  appInstallDir: string,
  allowedRoots?: string[]
): { ok: boolean; restoredTo?: string; error?: string } {
  if (op.status !== 'completed') {
    return { ok: false, error: `Operation is already ${op.status}.` };
  }

  const currentCheck = validateUserPath(op.new_path, {
    appInstallDir,
    allowedRoots,
    mustExist: true,
  });
  if (!currentCheck.valid) {
    return { ok: false, error: currentCheck.reason || 'Current file path invalid or missing.' };
  }

  const origCheck = validateUserPath(op.original_path, {
    appInstallDir,
    allowedRoots,
  });
  if (!origCheck.valid) {
    return { ok: false, error: origCheck.reason || 'Original destination is invalid.' };
  }

  if (!fs.existsSync(currentCheck.resolved)) {
    return { ok: false, error: 'File no longer exists at its organized location.' };
  }

  const origDir = path.dirname(origCheck.resolved);
  fs.mkdirSync(origDir, { recursive: true });

  // Never overwrite if another file now occupies original_path
  const resolvedRestore = resolveUniquePath(origCheck.resolved);
  const restoreTarget = resolvedRestore.path;

  try {
    const stat = fs.statSync(currentCheck.resolved);
    try {
      fs.renameSync(currentCheck.resolved, restoreTarget);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
        fs.copyFileSync(currentCheck.resolved, restoreTarget);
        const copiedStat = fs.statSync(restoreTarget);
        if (copiedStat.size !== stat.size) {
          fs.unlinkSync(restoreTarget);
          return { ok: false, error: 'Cross-device restore size verification failed.' };
        }
        fs.unlinkSync(currentCheck.resolved);
      } else {
        throw err;
      }
    }

    // Mark undone ONLY after physical restoration succeeds
    db.transaction(() => {
      db.markOperationUndone(op.id);
      if (op.file_id) {
        const existingFile = db.getFileById(op.file_id);
        if (existingFile) {
          db.updateFileLocation(op.file_id, restoreTarget, 'scanned', null);
        }
        if (op.operation_type === 'quarantine') {
          db.restoreDuplicateItemStatusByFileId(op.file_id);
        }
      }
      db.insertOperation({
        id: crypto.randomUUID(),
        batch_id: op.batch_id,
        file_id: op.file_id,
        original_path: currentCheck.resolved,
        new_path: restoreTarget,
        operation_type: 'restore',
        file_size: stat.size,
        status: 'completed',
        error_message: null,
      });
    });

    return { ok: true, restoredTo: restoreTarget };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to restore file.',
    };
  }
}

export function undoOperation(
  db: SmartFileDatabase,
  operationId: string,
  options: { appInstallDir: string; allowedRoots?: string[] }
): UndoResult {
  const op = db.getOperationById(operationId);
  if (!op) {
    return {
      restoredCount: 0,
      failedCount: 1,
      failures: [{ operationId, path: '', error: 'Operation record not found.' }],
    };
  }

  const res = restoreSingleOperation(db, op, options.appInstallDir, options.allowedRoots);
  if (res.ok) {
    return { restoredCount: 1, failedCount: 0, failures: [] };
  }
  return {
    restoredCount: 0,
    failedCount: 1,
    failures: [{ operationId, path: op.original_path, error: res.error || 'Restore failed' }],
  };
}

export function undoBatch(
  db: SmartFileDatabase,
  batchId: string,
  options: { appInstallDir: string; allowedRoots?: string[] }
): UndoResult {
  const ops = db
    .getOperationsByBatch(batchId)
    .filter((o) => o.status === 'completed' && o.operation_type !== 'restore');

  let restoredCount = 0;
  let failedCount = 0;
  const failures: Array<{ operationId: string; path: string; error: string }> = [];

  for (const op of ops) {
    const res = restoreSingleOperation(db, op, options.appInstallDir, options.allowedRoots);
    if (res.ok) {
      restoredCount += 1;
    } else {
      failedCount += 1;
      failures.push({
        operationId: op.id,
        path: op.original_path,
        error: res.error || 'Restore failed',
      });
    }
  }

  return { restoredCount, failedCount, failures };
}
