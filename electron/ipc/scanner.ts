import { BrowserWindow, dialog, ipcMain, IpcMainInvokeEvent } from 'electron';
import { FolderScanner } from '../../backend/scanner.ts';
import { isProtectedSystemPath } from '../../backend/pathSecurity.ts';

function assertValidSender(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url || '';
  if (url && !url.startsWith('file://') && !url.startsWith('http://localhost:')) {
    throw new Error('Unauthorized IPC sender origin');
  }
}

export function registerScannerIpc(
  scanner: FolderScanner,
  getMainWindow: () => BrowserWindow | null,
  appInstallDir: string
): void {
  ipcMain.handle('scanner:selectFolders', async (event) => {
    assertValidSender(event);
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Select Folders to Scan',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (res.canceled) return [];
    return res.filePaths.filter((p) => !isProtectedSystemPath(p, appInstallDir));
  });

  ipcMain.handle('scanner:start', async (event, folders: unknown) => {
    assertValidSender(event);
    if (!Array.isArray(folders) || !folders.every((f) => typeof f === 'string')) {
      throw new Error('folders must be an array of directory paths');
    }
    const scan = await scanner.startScan(folders, {
      mode: 'desktop',
      asyncBackground: true,
    });
    return { scan };
  });

  ipcMain.handle('scanner:status', (event) => {
    assertValidSender(event);
    return scanner.getStatus();
  });

  ipcMain.handle('scanner:pause', (event) => {
    assertValidSender(event);
    return { ok: scanner.pause() };
  });

  ipcMain.handle('scanner:resume', (event) => {
    assertValidSender(event);
    return { ok: scanner.resume() };
  });

  ipcMain.handle('scanner:cancel', (event) => {
    assertValidSender(event);
    return { ok: scanner.cancel() };
  });
}
