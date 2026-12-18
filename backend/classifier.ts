import path from 'path';
import mime from 'mime-types';
import { SmartFileDatabase } from './database.ts';
import { classifyBatchWithGemini, GeminiFileInput } from './geminiService.ts';
import { sanitizeRelativeSubpath } from './pathSecurity.ts';
import { extractMinimalFileText } from './textExtractor.ts';
import { CategoryName, FileRecord } from './types.ts';

export interface RuleClassificationResult {
  category: CategoryName;
  mimeType: string;
  suggestedSubfolder: string;
  subject: string;
  project: string;
  summary: string;
  confidence: number;
}

const EXTENSION_CATEGORY_MAP: Record<string, CategoryName> = {
  // Documents
  '.pdf': 'Documents',
  '.doc': 'Documents',
  '.docx': 'Documents',
  '.txt': 'Documents',
  '.md': 'Documents',
  '.markdown': 'Documents',
  '.rtf': 'Documents',
  '.odt': 'Documents',
  '.epub': 'Documents',
  '.tex': 'Documents',
  '.log': 'Documents',

  // Spreadsheets
  '.xlsx': 'Spreadsheets',
  '.xls': 'Spreadsheets',
  '.xlsm': 'Spreadsheets',
  '.csv': 'Spreadsheets',
  '.tsv': 'Spreadsheets',
  '.ods': 'Spreadsheets',
  '.numbers': 'Spreadsheets',

  // Presentations
  '.pptx': 'Presentations',
  '.ppt': 'Presentations',
  '.odp': 'Presentations',
  '.key': 'Presentations',

  // Images
  '.png': 'Images',
  '.jpg': 'Images',
  '.jpeg': 'Images',
  '.webp': 'Images',
  '.gif': 'Images',
  '.bmp': 'Images',
  '.tiff': 'Images',
  '.tif': 'Images',
  '.heic': 'Images',
  '.ico': 'Images',
  '.raw': 'Images',

  // Videos
  '.mp4': 'Videos',
  '.mkv': 'Videos',
  '.mov': 'Videos',
  '.avi': 'Videos',
  '.wmv': 'Videos',
  '.webm': 'Videos',
  '.flv': 'Videos',
  '.m4v': 'Videos',

  // Audio
  '.mp3': 'Audio',
  '.wav': 'Audio',
  '.flac': 'Audio',
  '.aac': 'Audio',
  '.ogg': 'Audio',
  '.m4a': 'Audio',
  '.wma': 'Audio',

  // Programming
  '.py': 'Programming',
  '.js': 'Programming',
  '.jsx': 'Programming',
  '.ts': 'Programming',
  '.tsx': 'Programming',
  '.java': 'Programming',
  '.c': 'Programming',
  '.cpp': 'Programming',
  '.h': 'Programming',
  '.hpp': 'Programming',
  '.cs': 'Programming',
  '.go': 'Programming',
  '.rs': 'Programming',
  '.rb': 'Programming',
  '.php': 'Programming',
  '.html': 'Programming',
  '.css': 'Programming',
  '.scss': 'Programming',
  '.json': 'Programming',
  '.yaml': 'Programming',
  '.yml': 'Programming',
  '.toml': 'Programming',
  '.xml': 'Programming',
  '.sh': 'Programming',
  '.ps1': 'Programming',
  '.bat': 'Programming',

  // Archives
  '.zip': 'Archives',
  '.rar': 'Archives',
  '.7z': 'Archives',
  '.tar': 'Archives',
  '.gz': 'Archives',
  '.bz2': 'Archives',
  '.xz': 'Archives',
  '.iso': 'Archives',

  // Applications
  '.exe': 'Applications',
  '.msi': 'Applications',
  '.msix': 'Applications',
  '.appx': 'Applications',
  '.dmg': 'Applications',
  '.deb': 'Applications',
  '.AppImage': 'Applications',

  // Database Files
  '.db': 'Database Files',
  '.sqlite': 'Database Files',
  '.sqlite3': 'Database Files',
  '.sql': 'Database Files',
  '.mdb': 'Database Files',
  '.accdb': 'Database Files',
  '.parquet': 'Database Files',

  // Design Files
  '.psd': 'Design Files',
  '.ai': 'Design Files',
  '.fig': 'Design Files',
  '.sketch': 'Design Files',
  '.xd': 'Design Files',
  '.svg': 'Design Files',
  '.blend': 'Design Files',
  '.dwg': 'Design Files',
  '.dxf': 'Design Files',
};

const PROGRAMMING_SUBFOLDER: Record<string, string> = {
  '.py': 'Python',
  '.java': 'Java',
  '.ts': 'TypeScript',
  '.tsx': 'Web Development',
  '.js': 'Web Development',
  '.jsx': 'Web Development',
  '.html': 'Web Development',
  '.css': 'Web Development',
  '.scss': 'Web Development',
  '.cs': 'CSharp',
  '.cpp': 'C_CPP',
  '.c': 'C_CPP',
  '.go': 'Go',
  '.rs': 'Rust',
};

export function classifyByRules(fileName: string, extension: string, parentDir: string): RuleClassificationResult {
  const ext = extension.toLowerCase();
  const lowerName = fileName.toLowerCase();
  const mimeLookup = mime.lookup(fileName);
  const mimeType = typeof mimeLookup === 'string' ? mimeLookup : 'application/octet-stream';

  let category: CategoryName = EXTENSION_CATEGORY_MAP[ext] ?? 'Others';

  if (category === 'Others') {
    if (mimeType.startsWith('image/')) category = 'Images';
    else if (mimeType.startsWith('video/')) category = 'Videos';
    else if (mimeType.startsWith('audio/')) category = 'Audio';
    else if (mimeType.startsWith('text/')) category = 'Documents';
  }

  let suggestedSubfolder = category as string;
  let subject = 'General File';
  let project = path.basename(parentDir) || 'Workspace';
  let summary = `${category} file (${ext || 'no extension'})`;
  let confidence = 0.72;

  if (category === 'Images') {
    if (lowerName.includes('screenshot') || lowerName.includes('screen_shot') || lowerName.includes('capture')) {
      suggestedSubfolder = 'Images/Screenshots';
      subject = 'Screen Capture';
      project = 'Visual Captures';
      summary = 'Screenshot or desktop screen capture image.';
      confidence = 0.88;
    } else {
      suggestedSubfolder = 'Images/Photos';
      subject = 'Image Media';
      project = 'Media Library';
      confidence = 0.78;
    }
  } else if (category === 'Programming') {
    const lang = PROGRAMMING_SUBFOLDER[ext] ?? 'Scripts';
    suggestedSubfolder = `Programming/${lang}`;
    subject = `${lang} Source`;
    project = 'Software Engineering';
    summary = `${lang} source code or project configuration file.`;
    confidence = 0.86;
  } else if (category === 'Documents') {
    if (/invoice|receipt|tax|bill|statement/i.test(lowerName)) {
      suggestedSubfolder = 'Documents/Finance';
      subject = 'Financial Record';
      project = 'Personal Finance';
      summary = 'Invoice, receipt, or billing document.';
      confidence = 0.85;
    } else if (/resume|cv|cover[_ -]?letter|offer|portfolio/i.test(lowerName)) {
      suggestedSubfolder = 'Documents/Career';
      subject = 'Career Document';
      project = 'Career';
      summary = 'Resume, cover letter, or employment document.';
      confidence = 0.87;
    } else if (/unit|lecture|syllabus|notes|exam|assignment|lab|dbms|os|network/i.test(lowerName)) {
      suggestedSubfolder = 'Documents/Studies';
      subject = 'Study Material';
      project = 'Education';
      summary = 'Academic notes, coursework, or study material.';
      confidence = 0.84;
    } else {
      suggestedSubfolder = 'Documents/General';
      subject = 'Document';
      confidence = 0.74;
    }
  } else if (category === 'Spreadsheets') {
    suggestedSubfolder = /budget|expense|salary|q[1-4]|revenue|financial/i.test(lowerName)
      ? 'Spreadsheets/Finance'
      : 'Spreadsheets/Data';
    subject = 'Tabular Data';
    project = 'Analytics & Finance';
    confidence = 0.82;
  } else if (category === 'Presentations') {
    suggestedSubfolder = 'Presentations/Decks';
    subject = 'Slide Presentation';
    project = 'Presentations';
    confidence = 0.84;
  } else if (category === 'Database Files') {
    suggestedSubfolder = 'Database Files/Schemas & Stores';
    subject = 'Database Asset';
    project = 'Data Engineering';
    confidence = 0.88;
  } else if (category === 'Design Files') {
    suggestedSubfolder = 'Design Files/Assets';
    subject = 'Design Asset';
    project = 'Creative & UI';
    confidence = 0.85;
  }

  return {
    category,
    mimeType,
    suggestedSubfolder,
    subject,
    project,
    summary,
    confidence,
  };
}

export async function runHybridClassification(
  db: SmartFileDatabase,
  fileIds?: string[]
): Promise<{
  processedCount: number;
  aiClassifiedCount: number;
  ruleClassifiedCount: number;
  mode: 'hybrid' | 'offline-rules';
  errors: string[];
}> {
  const settings = db.getSettings();
  const enabledCategories = db
    .getCategories()
    .filter((c) => c.enabled === 1)
    .map((c) => c.name);

  let targetFiles: FileRecord[];
  if (fileIds && fileIds.length > 0) {
    targetFiles = fileIds
      .map((id) => db.getFileById(id))
      .filter((f): f is FileRecord => Boolean(f));
  } else {
    targetFiles = db.getFiles({ limit: 500 }).filter((f) => f.status !== 'organized' && f.status !== 'quarantined');
  }

  if (targetFiles.length === 0) {
    return {
      processedCount: 0,
      aiClassifiedCount: 0,
      ruleClassifiedCount: 0,
      mode: settings.aiEnabled && !settings.offlineMode ? 'hybrid' : 'offline-rules',
      errors: [],
    };
  }

  // Layer 1 pass first on every selected file (unless manually overridden)
  const aiCandidates: GeminiFileInput[] = [];
  let ruleClassifiedCount = 0;

  for (const file of targetFiles) {
    if (file.classification_source === 'manual') continue;
    const ruleResult = classifyByRules(file.name, file.extension, file.parent_dir);
    db.updateFileClassification(file.id, {
      category: ruleResult.category,
      ai_subject: ruleResult.subject,
      ai_project: ruleResult.project,
      ai_suggested_folder: ruleResult.suggestedSubfolder,
      ai_summary: ruleResult.summary,
      ai_confidence: ruleResult.confidence,
      classification_source: 'rule',
      status: file.status === 'scanned' ? 'pending_approval' : file.status,
    });
    ruleClassifiedCount += 1;

    if (settings.aiEnabled && !settings.offlineMode) {
      const extracted = await extractMinimalFileText(
        file.path,
        file.extension,
        settings.maxAiFileSizeMb
      );
      // Send text-bearing files or ambiguous files with metadata to Gemini
      if (extracted.extracted || ruleResult.confidence < 0.85) {
        aiCandidates.push({
          fileId: file.id,
          fileName: file.name,
          extension: file.extension,
          mimeType: file.mime_type,
          sizeBytes: file.size_bytes,
          currentParentFolder: path.basename(file.parent_dir),
          ruleCategory: ruleResult.category,
          extractedSnippet: extracted.text || `Filename: ${file.name}, Parent: ${path.basename(file.parent_dir)}`,
        });
      }
    }
  }

  if (!settings.aiEnabled || settings.offlineMode || aiCandidates.length === 0) {
    return {
      processedCount: targetFiles.length,
      aiClassifiedCount: 0,
      ruleClassifiedCount,
      mode: 'offline-rules',
      errors: [],
    };
  }

  // Layer 2: Batched Gemini Flash classification
  const batchSize = Math.max(1, Math.min(settings.aiBatchSize || 8, 15));
  let aiClassifiedCount = 0;
  const errors: string[] = [];

  for (let i = 0; i < aiCandidates.length; i += batchSize) {
    const chunk = aiCandidates.slice(i, i + batchSize);
    try {
      const results = await classifyBatchWithGemini(chunk, enabledCategories);
      db.transaction(() => {
        for (const res of results) {
          const safeFolder = sanitizeRelativeSubpath(res.suggestedFolder).replace(/\\/g, '/');
          db.updateFileClassification(res.fileId, {
            category: res.category,
            ai_subject: res.subject,
            ai_project: res.project,
            ai_suggested_folder: safeFolder || res.category,
            ai_summary: res.summary,
            ai_confidence: res.confidence,
            classification_source: 'gemini',
            status: 'pending_approval',
          });
          aiClassifiedCount += 1;
        }
      });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Gemini batch classification failed');
      break; // Stop further AI batches if key/quota fails; Layer 1 results remain safely saved
    }
  }

  return {
    processedCount: targetFiles.length,
    aiClassifiedCount,
    ruleClassifiedCount,
    mode: 'hybrid',
    errors,
  };
}
