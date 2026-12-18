import { BrowserWindow, dialog, ipcMain, IpcMainInvokeEvent } from 'electron';
import { SmartFileDatabase } from '../../backend/database.ts';
import { detectDuplicates, quarantineDuplicateItems } from '../../backend/duplicateDetector.ts';
import { buildOrganizationPlan, CustomPlanOverride, executeOrganizationBatch } from '../../backend/organizer.ts';
import { isProtectedSystemPath } from '../../backend/pathSecurity.ts';
import { OrganizationPlanItem, OrganizeStrategy } from '../../backend/types.ts';
import { undoBatch, undoOperation } from '../../backend/undoManager.ts';

function assertValidSender(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url || '';
  if (url && !url.startsWith('file://') && !url.startsWith('http://localhost:')) {
    throw new Error('Unauthorized IPC sender origin');
  }
}

export function registerOrganizerIpc(
  db: SmartFileDatabase,
  getMainWindow: () => BrowserWindow | null,
  appInstallDir: string
): void {
  ipcMain.handle('organizer:selectDestination', async (event, defaultPath?: unknown) => {
    assertValidSender(event);
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Select Destination Directory',
      defaultPath: typeof defaultPath === 'string' ? defaultPath : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const picked = res.filePaths[0];
    if (isProtectedSystemPath(picked, appInstallDir)) {
      throw new Error('Cannot select protected Windows system or application folder.');
    }
    return picked;
  });

  ipcMain.handle('organizer:preview', (event, payload: Record<string, unknown>) => {
    assertValidSender(event);
    return buildOrganizationPlan(db, {
      destinationRoot:
        typeof payload?.destinationRoot === 'string' ? payload.destinationRoot : undefined,
      strategy: typeof payload?.strategy === 'string' ? (payload.strategy as OrganizeStrategy) : undefined,
      fileIds: Array.isArray(payload?.fileIds) ? (payload.fileIds as string[]) : undefined,
      overrides: Array.isArray(payload?.overrides)
        ? (payload.overrides as CustomPlanOverride[])
        : undefined,
      appInstallDir,
    });
  });

  ipcMain.handle('organizer:execute', (event, payload: Record<string, unknown>) => {
    assertValidSender(event);
    const items = Array.isArray(payload?.items) ? (payload.items as OrganizationPlanItem[]) : [];
    const destinationRoot =
      typeof payload?.destinationRoot === 'string'
        ? payload.destinationRoot
        : db.getSettings().defaultDestination;
    return executeOrganizationBatch(db, items, destinationRoot, { appInstallDir });
  });

  ipcMain.handle('organizer:getDuplicates', (event) => {
    assertValidSender(event);
    return { groups: db.getDuplicateGroups() };
  });

  ipcMain.handle('organizer:scanDuplicates', async (event) => {
    assertValidSender(event);
    return detectDuplicates(db);
  });

  ipcMain.handle('organizer:quarantineDuplicates', (event, itemIds: unknown) => {
    assertValidSender(event);
    if (!Array.isArray(itemIds)) {
      throw new Error('itemIds must be an array');
    }
    return quarantineDuplicateItems(db, itemIds.map(String), { appInstallDir });
  });

  ipcMain.handle('organizer:keepDuplicate', (event, itemId: unknown) => {
    assertValidSender(event);
    db.updateDuplicateItemStatus(String(itemId), 'kept');
    return { ok: true };
  });

  ipcMain.handle('organizer:undoOperation', (event, id: unknown) => {
    assertValidSender(event);
    return undoOperation(db, String(id), { appInstallDir });
  });

  ipcMain.handle('organizer:undoBatch', (event, batchId: unknown) => {
    assertValidSender(event);
    return undoBatch(db, String(batchId), { appInstallDir });
  });
}
