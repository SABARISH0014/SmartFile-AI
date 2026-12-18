import { GoogleGenAI } from '@google/genai';
import { CORE_CATEGORIES } from './types.ts';

export interface GeminiFileInput {
  fileId: string;
  fileName: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  currentParentFolder: string;
  ruleCategory: string;
  extractedSnippet: string;
}

export interface GeminiClassificationItem {
  fileId: string;
  category: string;
  subject: string;
  project: string;
  suggestedFolder: string;
  summary: string;
  confidence: number;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

export async function classifyBatchWithGemini(
  items: GeminiFileInput[],
  allowedCategories: string[] = [...CORE_CATEGORIES]
): Promise<GeminiClassificationItem[]> {
  if (items.length === 0) return [];

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error(
      'GEMINI_API_KEY is not configured in the server environment. Enable Offline Rule-Based Mode or configure GEMINI_API_KEY in Secrets.'
    );
  }

  const systemInstruction = `You are SmartFile AI's document and file classification engine.
Analyze each file's metadata and minimal extracted text snippet to determine:
1. category: Must be one of [${allowedCategories.join(', ')}].
2. subject: Concise topic or subject (e.g., "Database Management Systems", "Q4 Financial Budget", "REST API Authentication").
3. project: High-level workspace/context (e.g., "College Studies", "Client Work", "Personal Finance", "Backend Engineering", "Personal Media").
4. suggestedFolder: A clean relative folder path using forward slashes without leading/trailing slashes (e.g., "College/DBMS/Unit 1", "Finance/2026 Invoices", "Programming/Python/Automation"). Never use ".." or drive letters.
5. summary: One clear, plain-English sentence describing the file's purpose.
6. confidence: Number between 0.0 and 1.0 reflecting classification certainty.`;

  const payloadText = JSON.stringify(
    items.map((item) => ({
      fileId: item.fileId,
      fileName: item.fileName,
      extension: item.extension,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      currentParentFolder: item.currentParentFolder,
      layer1Category: item.ruleCategory,
      snippet: item.extractedSnippet.slice(0, 2200),
    })),
    null,
    2
  );

  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Classify these ${items.length} local files into structured organization recommendations:\n\n${payloadText}`,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                fileId: { type: 'string' },
                category: { type: 'string' },
                subject: { type: 'string' },
                project: { type: 'string' },
                suggestedFolder: { type: 'string' },
                summary: { type: 'string' },
                confidence: { type: 'number' },
              },
              required: [
                'fileId',
                'category',
                'subject',
                'project',
                'suggestedFolder',
                'summary',
                'confidence',
              ],
            },
          },
        },
      });

      const raw = interaction.output_text?.trim() || '[]';
      const parsed = JSON.parse(raw) as GeminiClassificationItem[];
      if (!Array.isArray(parsed)) {
        throw new Error('Unexpected non-array JSON response from Gemini.');
      }
      return parsed.map((entry) => ({
        ...entry,
        category: allowedCategories.includes(entry.category) ? entry.category : 'Others',
        confidence: Math.max(0, Math.min(1, Number(entry.confidence) || 0.75)),
      }));
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
      }
    }
  }

  throw lastError ?? new Error('Gemini classification request failed.');
}
