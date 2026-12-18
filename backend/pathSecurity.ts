import fs from 'fs';
import path from 'path';

const PROTECTED_WINDOWS_PREFIXES = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata',
  'c:\\system volume information',
  'c:\\$recycle.bin',
  'c:\\recovery',
  'c:\\boot',
];

const PROTECTED_POSIX_PREFIXES = [
  '/etc',
  '/bin',
  '/sbin',
  '/usr',
  '/lib',
  '/lib64',
  '/proc',
  '/sys',
  '/dev',
  '/boot',
  '/root',
];

function normalizeForCompare(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isPathInside(candidatePath: string, parentDir: string): boolean {
  const resolvedCandidate = normalizeForCompare(candidatePath);
  const resolvedParent = normalizeForCompare(parentDir);
  if (resolvedCandidate === resolvedParent) {
    return true;
  }
  const suffix = resolvedParent.endsWith(path.sep) ? resolvedParent : resolvedParent + path.sep;
  return resolvedCandidate.startsWith(suffix);
}

export function isProtectedSystemPath(targetPath: string, appInstallDir?: string): boolean {
  const resolved = path.resolve(targetPath);
  const normalized = normalizeForCompare(resolved);

  if (process.platform === 'win32') {
    if (/^[a-z]:\\$/i.test(resolved)) return true; // drive root itself
    for (const prefix of PROTECTED_WINDOWS_PREFIXES) {
      if (normalized === prefix || normalized.startsWith(prefix + '\\')) {
        return true;
      }
    }
    if (normalized.includes('\\appdata\\local\\programs\\smartfile')) {
      return true;
    }
  } else {
    if (resolved === '/') return true;
    for (const prefix of PROTECTED_POSIX_PREFIXES) {
      if (normalized === prefix || normalized.startsWith(prefix + '/')) {
        return true;
      }
    }
  }

  if (appInstallDir) {
    const appDirNorm = normalizeForCompare(appInstallDir);
    if (normalized === appDirNorm || normalized.startsWith(appDirNorm + path.sep)) {
      return true;
    }
  }

  return false;
}

export function validateUserPath(
  targetPath: string,
  options?: {
    allowedRoots?: string[];
    appInstallDir?: string;
    mustExist?: boolean;
  }
): { valid: boolean; resolved: string; reason?: string } {
  if (!targetPath || typeof targetPath !== 'string') {
    return { valid: false, resolved: '', reason: 'Path must be a non-empty string.' };
  }
  if (targetPath.includes('\0')) {
    return { valid: false, resolved: '', reason: 'Invalid null byte in path.' };
  }

  const resolved = path.resolve(targetPath);

  if (isProtectedSystemPath(resolved, options?.appInstallDir)) {
    return {
      valid: false,
      resolved,
      reason: `Access denied: "${resolved}" is a protected system or application directory.`,
    };
  }

  if (options?.allowedRoots && options.allowedRoots.length > 0) {
    const insideAllowed = options.allowedRoots.some((root) => isPathInside(resolved, root));
    if (!insideAllowed) {
      return {
        valid: false,
        resolved,
        reason: `Path "${resolved}" is outside approved directories.`,
      };
    }
  }

  if (options?.mustExist) {
    try {
      const stat = fs.lstatSync(resolved);
      if (stat.isSymbolicLink()) {
        const real = fs.realpathSync(resolved);
        if (isProtectedSystemPath(real, options?.appInstallDir)) {
          return { valid: false, resolved, reason: 'Symlink points to protected directory.' };
        }
        if (options?.allowedRoots && options.allowedRoots.length > 0) {
          const realInside = options.allowedRoots.some((root) => isPathInside(real, root));
          if (!realInside) {
            return {
              valid: false,
              resolved,
              reason: 'Symlink target resolves outside approved directories.',
            };
          }
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Path does not exist';
      return { valid: false, resolved, reason: message };
    }
  }

  return { valid: true, resolved };
}

export function sanitizeFolderSegment(segment: string): string {
  const cleaned = segment
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\.\./g, '_')
    .replace(/^[/\\]+|[/\\]+$/g, '')
    .trim();
  return cleaned || 'Uncategorized';
}

export function sanitizeRelativeSubpath(relativePath: string): string {
  const parts = relativePath
    .split(/[/\\]+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p !== '.' && p !== '..')
    .map(sanitizeFolderSegment);
  return parts.join(path.sep);
}

export function sanitizeFileName(fileName: string): string {
  const base = path.basename(fileName).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return base || 'unnamed_file';
}

export function resolveUniquePath(targetFilePath: string): { path: string; hadConflict: boolean } {
  const resolved = path.resolve(targetFilePath);
  if (!fs.existsSync(resolved)) {
    return { path: resolved, hadConflict: false };
  }
  const dir = path.dirname(resolved);
  const ext = path.extname(resolved);
  const stem = path.basename(resolved, ext);

  let counter = 1;
  while (counter < 10000) {
    const candidate = path.join(dir, `${stem} (${counter})${ext}`);
    if (!fs.existsSync(candidate)) {
      return { path: candidate, hadConflict: true };
    }
    counter += 1;
  }
  return {
    path: path.join(dir, `${stem}_${Date.now()}${ext}`),
    hadConflict: true,
  };
}

export function isTemporaryOrIncompleteFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    lower.endsWith('.crdownload') ||
    lower.endsWith('.part') ||
    lower.endsWith('.partial') ||
    lower.endsWith('.tmp') ||
    lower.endsWith('.temp') ||
    lower.endsWith('.download') ||
    lower.startsWith('~$') ||
    lower === 'thumbs.db' ||
    lower === 'desktop.ini' ||
    lower === '.ds_store'
  );
}
