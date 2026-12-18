import fs from 'fs';
import os from 'os';
import path from 'path';

export interface NativeDependencyCheck {
  name: string;
  mechanism: string;
  arm64Status: 'native' | 'pure-js';
  x64Status: 'native' | 'pure-js';
}

export interface RuntimeInfo {
  appName: string;
  appVersion: string;
  platform: string;
  windowsVersion: string;
  osRelease: string;
  hostArchitecture: string;
  buildArchitecture: string;
  isEmulated: boolean;
  cpuModel: string;
  cpuCores: number;
  totalMemoryGb: number;
  nodeVersion: string;
  electronVersion: string | null;
  updateChannel: string;
  nativeDependencies: NativeDependencyCheck[];
}

function readPackageVersion(appRoot?: string): string {
  try {
    const pkgPath = path.resolve(appRoot || process.cwd(), 'package.json');
    if (fs.existsSync(pkgPath)) {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
      if (parsed.version) return parsed.version;
    }
  } catch {
    // fallback below
  }
  return '1.0.0';
}

export function normalizeArchName(raw: string | undefined): string {
  if (!raw) return process.arch;
  const lower = raw.trim().toLowerCase();
  if (lower === 'arm64' || lower === 'aarch64') return 'arm64';
  if (lower === 'amd64' || lower === 'x86_64' || lower === 'x64') return 'x64';
  if (lower === 'x86' || lower === 'ia32') return 'ia32';
  return lower;
}

export function detectHostArchitecture(
  env: NodeJS.ProcessEnv = process.env,
  fallbackArch: string = process.arch
): string {
  if (process.platform === 'win32') {
    const wow64 = env.PROCESSOR_ARCHITEW6432;
    const nativeProc = env.PROCESSOR_ARCHITECTURE;
    if (wow64) return normalizeArchName(wow64);
    if (nativeProc) return normalizeArchName(nativeProc);
  }
  return normalizeArchName(fallbackArch);
}

export function formatWindowsVersion(
  platform: string = process.platform,
  release: string = os.release(),
  osVer: string = typeof os.version === 'function' ? os.version() : ''
): string {
  if (platform !== 'win32') {
    return `${osVer || os.type()} (${platform} ${release})`;
  }
  const parts = release.split('.').map((n) => Number.parseInt(n, 10));
  const build = Number.isFinite(parts[2]) ? parts[2] : 0;
  const friendly =
    build >= 22000 ? 'Windows 11' : build >= 10240 ? 'Windows 10' : `Windows (${release})`;
  return `${friendly}${osVer ? ` · ${osVer}` : ''} (Build ${build || release})`;
}

export function getRuntimeInfo(appRoot?: string, appVersionOverride?: string): RuntimeInfo {
  const buildArchitecture = normalizeArchName(process.arch);
  const hostArchitecture = detectHostArchitecture(process.env, buildArchitecture);
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() || 'Unknown Processor';
  const totalMemoryGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;

  return {
    appName: 'SmartFile AI',
    appVersion: appVersionOverride || readPackageVersion(appRoot),
    platform: process.platform,
    windowsVersion: formatWindowsVersion(),
    osRelease: os.release(),
    hostArchitecture,
    buildArchitecture,
    isEmulated: hostArchitecture !== buildArchitecture,
    cpuModel,
    cpuCores: cpus.length,
    totalMemoryGb,
    nodeVersion: process.version,
    electronVersion: process.versions.electron || null,
    updateChannel: `${process.platform}-${buildArchitecture}`,
    nativeDependencies: [
      {
        name: 'SQLite Database',
        mechanism: 'Built-in Node.js node:sqlite (DatabaseSync)',
        arm64Status: 'native',
        x64Status: 'native',
      },
      {
        name: 'File Monitoring',
        mechanism: 'Chokidar v6 (Node fs.watch, zero C++ addons)',
        arm64Status: 'pure-js',
        x64Status: 'pure-js',
      },
      {
        name: 'Document Extraction',
        mechanism: 'pdf-parse & mammoth (pure JavaScript)',
        arm64Status: 'pure-js',
        x64Status: 'pure-js',
      },
      {
        name: 'Gemini AI SDK',
        mechanism: '@google/genai HTTP Interactions API',
        arm64Status: 'pure-js',
        x64Status: 'pure-js',
      },
    ],
  };
}
