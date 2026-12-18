import { BrowserWindow, dialog, ipcMain } from 'electron';
import { FolderScanner } from '../../backend/scanner.ts';
import { isProtectedSystemPath } from '../../backend/pathSecurity.ts';
import { assertValidSender } from './security.ts';

export function registerScannerIpc(
  scanner: FolderScanner,
  getMainWindow: () => BrowserWindow | null,
  appInstallDir: string
): void {
  ipcMain.handle('scanner:selectFolders', async (event) => {
    assertValidSender(event);
    const win = getMainWindow();
    const dialogOpts: Electron.OpenDialogOptions = {
      title: 'Select Folders to Scan',
      properties: ['openDirectory', 'multiSelections'],
    };
    const res = win
      ? await dialog.showOpenDialog(win, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts);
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
