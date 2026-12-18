import 'dotenv/config';
import { app, BrowserWindow, Notification, session } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { SmartFileDatabase } from '../backend/database.ts';
import { FileMonitoringService } from '../backend/fileMonitor.ts';
import { FolderScanner } from '../backend/scanner.ts';
import { DesktopNotificationPayload } from '../backend/types.ts';
import { registerDatabaseIpc } from './ipc/database.ts';
import { registerOrganizerIpc } from './ipc/organizer.ts';
import { registerScannerIpc } from './ipc/scanner.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let db: SmartFileDatabase | null = null;
let monitor: FileMonitoringService | null = null;

function resolveAppPaths() {
  const isPackaged = app.isPackaged;
  const appRoot = isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const resourcesRoot = isPackaged ? process.resourcesPath : appRoot;
  const schemaPath = path.join(resourcesRoot, 'database', 'schema.sql');
  const iconPath = path.join(appRoot, 'build', 'icon.png');
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'smartfile.db');
  const defaultWorkspace = path.join(os.homedir(), 'Documents');

  return {
    appRoot,
    resourcesRoot,
    schemaPath,
    iconPath,
    dbPath,
    defaultWorkspace,
    appInstallDir: path.dirname(app.getPath('exe')),
  };
}

function showDesktopNotification(payload: DesktopNotificationPayload, iconPath?: string): void {
  try {
    if (!Notification.isSupported()) return;
    const notice = new Notification({
      title: payload.title,
      body: payload.body,
      icon: iconPath && fs.existsSync(iconPath) ? iconPath : undefined,
    });
    notice.show();
  } catch {
    // Non-fatal if OS notification host is unavailable
  }
}

function createWindow(iconPath?: string) {
  const preloadPath = path.join(__dirname, 'preload.cjs');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    title: 'SmartFile AI',
    icon: iconPath && fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#0B0F17',
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;

  // Restrict external navigation and popup windows inside the desktop shell
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedPrefix = devUrl ? new URL(devUrl).origin : 'file://';
    if (!targetUrl.startsWith(allowedPrefix)) {
      event.preventDefault();
    }
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    const indexPath = path.resolve(__dirname, '..', 'dist', 'index.html');
    mainWindow.loadFile(indexPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.setAppUserModelId('com.smartfileai.desktop');

app.whenReady().then(async () => {
  // Enforce clean permission denial for unexpected browser media/geo requests
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  const paths = resolveAppPaths();
  fs.mkdirSync(path.dirname(paths.dbPath), { recursive: true });

  db = new SmartFileDatabase(paths.dbPath, paths.schemaPath, paths.defaultWorkspace);
  db.pruneExpiredHistory();

  const notify = (payload: DesktopNotificationPayload) =>
    showDesktopNotification(payload, paths.iconPath);

  const scanner = new FolderScanner(db, paths.appInstallDir, { onNotify: notify });
  monitor = new FileMonitoringService(db, paths.appInstallDir, undefined, { onNotify: notify });

  registerScannerIpc(scanner, () => mainWindow, paths.appInstallDir);
  registerOrganizerIpc(db, () => mainWindow, paths.appInstallDir);
  registerDatabaseIpc(db, monitor, paths.appInstallDir, paths.appRoot);

  await monitor.syncWithRules().catch((err) => {
    notify({
      type: 'error',
      title: 'SmartFile AI Monitoring Error',
      body: err instanceof Error ? err.message : 'Unable to initialize folder watchers.',
    });
  });

  createWindow(paths.iconPath);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(paths.iconPath);
    }
  });
});

app.on('before-quit', async () => {
  if (monitor) {
    await monitor.stopAll().catch(() => {});
  }
  if (db) {
    db.close();
    db = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
