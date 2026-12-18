import 'dotenv/config';
import { app, BrowserWindow, session } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { SmartFileDatabase } from '../backend/database.ts';
import { FileMonitoringService } from '../backend/fileMonitor.ts';
import { FolderScanner } from '../backend/scanner.ts';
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
  const appRoot = isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
  const schemaPath = isPackaged
    ? path.join(process.resourcesPath, 'database', 'schema.sql')
    : path.join(appRoot, 'database', 'schema.sql');
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'smartfile.db');
  const defaultWorkspace = path.join(os.homedir(), 'Documents');

  return {
    appRoot,
    schemaPath,
    dbPath,
    defaultWorkspace,
    appInstallDir: path.dirname(app.getPath('exe')),
  };
}

function createWindow() {
  const preloadPath = path.join(__dirname, 'preload.cjs');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    title: 'SmartFile AI',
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

  // Restrict external navigation inside the desktop shell
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devUrl = process.env.VITE_DEV_SERVER_URL;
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

app.whenReady().then(async () => {
  // Enforce clean permission denial for unexpected browser media/geo requests
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  const paths = resolveAppPaths();
  fs.mkdirSync(path.dirname(paths.dbPath), { recursive: true });

  db = new SmartFileDatabase(paths.dbPath, paths.schemaPath, paths.defaultWorkspace);
  const scanner = new FolderScanner(db, paths.appInstallDir);
  monitor = new FileMonitoringService(db, paths.appInstallDir);

  registerScannerIpc(scanner, () => mainWindow, paths.appInstallDir);
  registerOrganizerIpc(db, () => mainWindow, paths.appInstallDir);
  registerDatabaseIpc(db, monitor, paths.appInstallDir, paths.appRoot);

  await monitor.syncWithRules().catch(() => {});

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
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
