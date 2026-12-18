import fs from 'fs';
import path from 'path';

export interface SandboxWorkspaceInfo {
  rootDir: string;
  sampleFolders: string[];
  organizedDir: string;
  quarantineDir: string;
}

function createMinimalValidPdf(title: string, bodyText: string): Buffer {
  const safeBody = bodyText.replace(/[()\\]/g, ' ').slice(0, 500);
  const streamContent = `BT /F1 12 Tf 50 740 Td (${title}) Tj 0 -24 Td (${safeBody}) Tj ET`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf-8')} >> stream\n${streamContent}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf-8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf-8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf-8');
}

export function ensureSandboxWorkspace(rootDir: string): SandboxWorkspaceInfo {
  const downloadsDir = path.join(rootDir, 'Downloads_Sample');
  const documentsDir = path.join(rootDir, 'Documents_Sample');
  const desktopDir = path.join(rootDir, 'Desktop_Sample');
  const organizedDir = path.join(rootDir, 'SmartFileAI_Organized');
  const quarantineDir = path.join(rootDir, 'SmartFileAI_Quarantine');

  const alreadySeeded = fs.existsSync(downloadsDir) && fs.existsSync(documentsDir);

  fs.mkdirSync(downloadsDir, { recursive: true });
  fs.mkdirSync(documentsDir, { recursive: true });
  fs.mkdirSync(desktopDir, { recursive: true });
  fs.mkdirSync(organizedDir, { recursive: true });
  fs.mkdirSync(quarantineDir, { recursive: true });

  if (!alreadySeeded) {
    // 1. Academic PDF (real valid PDF so pdf-parse extracts text!)
    fs.writeFileSync(
      path.join(downloadsDir, 'DBMS_Unit1.pdf'),
      createMinimalValidPdf(
        'Database Management Systems - Unit 1',
        'Relational Algebra, ER Modeling, BCNF Normalization, ACID Transactions and Concurrency Control.'
      )
    );

    fs.writeFileSync(
      path.join(downloadsDir, 'Computer_Networks_Lecture3.pdf'),
      createMinimalValidPdf(
        'Computer Networks - Transport Layer',
        'TCP congestion control, UDP datagrams, sliding window protocol, and socket multiplexing.'
      )
    );

    // 2. Finance & Career Docs
    fs.writeFileSync(
      path.join(documentsDir, 'Q4_Cloud_Invoice_2026.txt'),
      'INVOICE #INV-2026-0412\nVendor: Northwind Cloud Infrastructure\nAmount Due: $1,420.00\nBilling Period: October - December 2026\nDepartment: Engineering Operations'
    );

    fs.writeFileSync(
      path.join(documentsDir, 'Software_Engineer_Resume_2026.md'),
      '# Candidate Resume\n## Experience\nSenior TypeScript & Electron Desktop Engineer.\nBuilt distributed indexing pipelines and SQLite storage layers.'
    );

    // 3. Programming Scripts
    fs.writeFileSync(
      path.join(downloadsDir, 'data_pipeline.py'),
      'import sqlite3\nimport hashlib\n\ndef compute_digest(path: str) -> str:\n    h = hashlib.sha256()\n    with open(path, "rb") as f:\n        h.update(f.read())\n    return h.hexdigest()\n'
    );

    fs.writeFileSync(
      path.join(desktopDir, 'api_client.ts'),
      'export async function fetchInventory(endpoint: string): Promise<unknown> {\n  const res = await fetch(endpoint);\n  if (!res.ok) throw new Error("Request failed");\n  return res.json();\n}\n'
    );

    // 4. Spreadsheets & SQL
    fs.writeFileSync(
      path.join(documentsDir, 'Annual_Budget_2026.csv'),
      'Month,Category,Planned,Actual\nJan,Infrastructure,1200,1150\nFeb,Software,450,450\nMar,Hardware,2100,1980\n'
    );

    fs.writeFileSync(
      path.join(desktopDir, 'analytics_schema.sql'),
      'CREATE TABLE metrics_daily (day TEXT PRIMARY KEY, active_users INTEGER, storage_mb REAL);\n'
    );

    // 5. Images / Design / Archives / Presentations (realistic synthetic binary headers)
    fs.writeFileSync(
      path.join(desktopDir, 'Screenshot_2026_12_15.png'),
      Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(18420, 0x41)])
    );

    fs.writeFileSync(
      path.join(downloadsDir, 'Architecture_Deck_v2.pptx'),
      Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(32500, 0x50)])
    );

    fs.writeFileSync(
      path.join(downloadsDir, 'Release_Assets_Bundle.zip'),
      Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(48200, 0x5a)])
    );

    fs.writeFileSync(
      path.join(desktopDir, 'brand_mark_vector.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#2563EB"/><path d="M18 20h18l10 10v14H18z" fill="#fff"/></svg>'
    );

    // 6. Real byte-identical Duplicate files across folders for SHA-256 verification
    const dupPayloadA = Buffer.from(
      'SmartFile AI Duplicate Verification Payload A - Lecture Notes Backup 2026\n'.repeat(120),
      'utf-8'
    );
    fs.writeFileSync(path.join(downloadsDir, 'DBMS_Backup_Copy.txt'), dupPayloadA);
    fs.writeFileSync(path.join(desktopDir, 'DBMS_Backup_Copy (1).txt'), dupPayloadA);

    const dupPayloadB = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      Buffer.alloc(12400, 0x7f),
    ]);
    fs.writeFileSync(path.join(downloadsDir, 'UI_Mockup_Export.png'), dupPayloadB);
    fs.writeFileSync(path.join(documentsDir, 'UI_Mockup_Export_Duplicate.png'), dupPayloadB);

    // 7. Older unmodified file (backdate mtime by 140 days for Storage Analyzer)
    const oldFilePath = path.join(documentsDir, 'Legacy_2025_Archive_Notes.txt');
    fs.writeFileSync(oldFilePath, 'Archived project retrospective notes from previous year.');
    const oldDate = new Date(Date.now() - 140 * 86400_000);
    fs.utimesSync(oldFilePath, oldDate, oldDate);

    // 8. Empty folder for Storage Analyzer
    fs.mkdirSync(path.join(desktopDir, 'Empty_Temp_Folder'), { recursive: true });
  }

  return {
    rootDir,
    sampleFolders: [downloadsDir, documentsDir, desktopDir],
    organizedDir,
    quarantineDir,
  };
}
