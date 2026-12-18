import { useEffect, useState } from 'react';
import { BrainCircuit, Eye, Save } from 'lucide-react';
import { smartfileApi } from '../services/api';
import { formatBytes } from '../services/fileService';
import type { CategoryItem, ScannedFile } from '../types/smartfile';

interface AIClassificationProps {
  geminiConfigured: boolean;
  offlineMode: boolean;
  onUpdated: () => void;
}

export function AIClassification({
  geminiConfigured,
  offlineMode,
  onUpdated,
}: AIClassificationProps) {
  const [files, setFiles] = useState<ScannedFile[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [runningAi, setRunningAi] = useState(false);
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [snippetPreview, setSnippetPreview] = useState<{
    fileName: string;
    text: string;
    extracted: boolean;
    reason?: string;
  } | null>(null);

  const loadData = async () => {
    try {
      const [filesRes, catsRes] = await Promise.all([
        smartfileApi.getFiles({
          category: selectedCategory,
          search: search || undefined,
          limit: 500,
        }),
        smartfileApi.getCategories(),
      ]);
      setFiles(filesRes.files);
      setCategories(catsRes.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load classifications');
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedCategory, search]);

  const handleRunHybrid = async () => {
    setRunningAi(true);
    setError(null);
    setSummaryMsg(null);
    try {
      const res = await smartfileApi.runAiClassify();
      if (res.errors.length > 0) {
        setError(res.errors[0]);
      }
      setSummaryMsg(
        `Processed ${res.processedCount} file(s): ${res.ruleClassifiedCount} via Layer 1 Rules, ${res.aiClassifiedCount} refined via Layer 2 Gemini Flash (${res.mode}).`
      );
      await loadData();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hybrid classification failed');
    } finally {
      setRunningAi(false);
    }
  };

  const handleUpdateFile = async (
    file: ScannedFile,
    patch: { category: string; ai_suggested_folder: string }
  ) => {
    try {
      await smartfileApi.updateFileClassification(file.id, patch);
      setFiles((prev) =>
        prev.map((f) =>
          f.id === file.id
            ? {
                ...f,
                category: patch.category,
                ai_suggested_folder: patch.ai_suggested_folder,
                classification_source: 'manual',
              }
            : f
        )
      );
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save classification override');
    }
  };

  const handleInspectSnippet = async (file: ScannedFile) => {
    try {
      const res = await smartfileApi.extractPreview(file.id);
      setSnippetPreview({
        fileName: file.name,
        text: res.text,
        extracted: res.extracted,
        reason: res.reason,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to extract preview');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-slate-100">
            Two-Layer Hybrid Classification Engine
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Layer 1 runs offline extension, MIME, and filename rules across 12 categories. Layer 2 extracts minimal text snippets from PDF, DOCX, and source files and batches them to Gemini Flash for subject, project, and destination suggestions.
          </p>
          <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
            Engine state:{' '}
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {offlineMode
                ? 'Offline Rule-Based Mode'
                : geminiConfigured
                  ? 'Layer 1 Rules + Layer 2 Gemini Flash Ready'
                  : 'Layer 1 Rules Active (Configure GEMINI_API_KEY in Secrets for Layer 2 AI)'}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={runningAi || files.length === 0}
          onClick={handleRunHybrid}
          className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <BrainCircuit className="w-4 h-4" />
          {runningAi ? 'Analyzing Files...' : 'Run Hybrid Classification'}
        </button>
      </div>

      {summaryMsg && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
          {summaryMsg}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {snippetPreview && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Minimal Extracted Text Preview · {snippetPreview.fileName}
            </div>
            <button
              type="button"
              onClick={() => setSnippetPreview(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Close
            </button>
          </div>
          <pre className="text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 p-3 rounded-lg whitespace-pre-wrap max-h-44 overflow-y-auto">
            {snippetPreview.extracted
              ? snippetPreview.text
              : snippetPreview.reason || 'No extractable text'}
          </pre>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setSelectedCategory('All')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                selectedCategory === 'All'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              All
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.name)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  selectedCategory === cat.name
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by filename, subject, project..."
            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 w-64 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        {files.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No scanned files match this filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {files.map((file) => (
              <ClassificationRow
                key={file.id}
                file={file}
                categories={categories}
                onSave={handleUpdateFile}
                onInspect={() => handleInspectSnippet(file)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ClassificationRow({
  file,
  categories,
  onSave,
  onInspect,
}: {
  file: ScannedFile;
  categories: CategoryItem[];
  onSave: (file: ScannedFile, patch: { category: string; ai_suggested_folder: string }) => void;
  onInspect: () => void;
}) {
  const [category, setCategory] = useState(file.category);
  const [folder, setFolder] = useState(file.ai_suggested_folder || file.category);
  const dirty =
    category !== file.category || folder !== (file.ai_suggested_folder || file.category);

  useEffect(() => {
    setCategory(file.category);
    setFolder(file.ai_suggested_folder || file.category);
  }, [file.category, file.ai_suggested_folder]);

  return (
    <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
      <div className="space-y-1 min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
            {file.name}
          </span>
          <span className="text-slate-400">·</span>
          <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {formatBytes(file.size_bytes)}
          </span>
          <span className="text-slate-400">·</span>
          <span className="text-slate-500 dark:text-slate-400">
            Source: {file.classification_source}
            {file.ai_confidence !== null
              ? ` (${Math.round(file.ai_confidence * 100)}% confidence)`
              : ''}
          </span>
        </div>
        <div className="text-slate-600 dark:text-slate-300">
          {file.ai_subject || 'General'} · Project: {file.ai_project || 'Workspace'}
        </div>
        {file.ai_summary && (
          <div className="text-slate-500 dark:text-slate-400">{file.ai_summary}</div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
        >
          {categories.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
          className="h-8 px-2.5 w-52 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-slate-800 dark:text-slate-200 text-xs"
        />

        <button
          type="button"
          onClick={onInspect}
          title="Inspect extracted text snippet"
          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          Snippet
        </button>

        {dirty && (
          <button
            type="button"
            onClick={() => onSave(file, { category, ai_suggested_folder: folder })}
            className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
        )}
      </div>
    </div>
  );
}
