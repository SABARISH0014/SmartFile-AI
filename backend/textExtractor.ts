import fs from 'fs';
import path from 'path';
import mammoth from 'mammoth';

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.log',
  '.sql',
  '.py',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.go',
  '.rs',
  '.rb',
  '.php',
  '.html',
  '.css',
  '.scss',
  '.sh',
  '.ps1',
  '.bat',
]);

const MAX_SNIPPET_CHARS = 2800;

export function isTextExtractable(extension: string): boolean {
  const ext = extension.toLowerCase();
  return ext === '.pdf' || ext === '.docx' || TEXT_EXTENSIONS.has(ext);
}

export async function extractMinimalFileText(
  filePath: string,
  extension: string,
  maxFileSizeMb: number
): Promise<{ text: string; extracted: boolean; reason?: string }> {
  const ext = extension.toLowerCase();
  if (!isTextExtractable(ext)) {
    return { text: '', extracted: false, reason: 'Binary or unsupported text format' };
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    return {
      text: '',
      extracted: false,
      reason: err instanceof Error ? err.message : 'Unable to stat file',
    };
  }

  const maxBytes = Math.max(1, maxFileSizeMb) * 1024 * 1024;
  if (stat.size > maxBytes) {
    return {
      text: '',
      extracted: false,
      reason: `File exceeds ${maxFileSizeMb} MB limit for AI text extraction`,
    };
  }

  try {
    if (ext === '.pdf') {
      const { PDFParse } = await import('pdf-parse');
      const buffer = fs.readFileSync(filePath);
      const parser = new PDFParse({ data: buffer });
      try {
        const result = await parser.getText();
        const cleaned = (result.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_SNIPPET_CHARS);
        return { text: cleaned, extracted: cleaned.length > 0 };
      } finally {
        await parser.destroy().catch(() => {});
      }
    }

    if (ext === '.docx') {
      const result = await mammoth.extractRawText({ path: filePath });
      const cleaned = (result.value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_SNIPPET_CHARS);
      return { text: cleaned, extracted: cleaned.length > 0 };
    }

    // Plain text / source files: read only first 16 KB instead of loading huge files
    const fd = fs.openSync(filePath, 'r');
    try {
      const readLen = Math.min(stat.size, 16384);
      const buffer = Buffer.alloc(readLen);
      fs.readSync(fd, buffer, 0, readLen, 0);
      const raw = buffer.toString('utf-8').replace(/\u0000/g, '').trim();
      return { text: raw.slice(0, MAX_SNIPPET_CHARS), extracted: raw.length > 0 };
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    return {
      text: '',
      extracted: false,
      reason: err instanceof Error ? err.message : 'Extraction failed',
    };
  }
}

export function getSampleFilePreview(filePath: string, extension: string): string {
  const ext = extension.toLowerCase();
  if (!TEXT_EXTENSIONS.has(ext)) {
    return path.basename(filePath);
  }
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(1024);
      const bytesRead = fs.readSync(fd, buf, 0, 1024, 0);
      return buf.subarray(0, bytesRead).toString('utf-8').trim();
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}
