import { useEffect, useState } from 'react';
import {
  FileText,
  Play,
  Eye,
  Edit3,
  Save,
  X,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';

interface TestCaseDetail {
  filename: string;
  id?: string;
  name?: string;
  description?: string;
  steps?: number;
  error?: string;
}

type ViewMode = 'list' | 'view' | 'edit';

export default function TestScripts() {
  const [scripts, setScripts] = useState<TestCaseDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [editContent, setEditContent] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<{ job_id: string; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchScripts = () => {
    setLoading(true);
    fetch('/api/test-cases-detail')
      .then(res => res.ok ? res.json() : [])
      .then(setScripts)
      .catch(() => setScripts([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchScripts(); }, []);

  const viewScript = async (filename: string) => {
    try {
      const res = await fetch(`/api/test-cases/${encodeURIComponent(filename)}`);
      const data = await res.json();
      setFileContent(data.content);
      setEditContent(data.content);
      setSelectedFile(filename);
      setViewMode('view');
      setError(null);
    } catch (e) {
      setError(`Failed to load ${filename}`);
    }
  };

  const saveScript = async () => {
    if (!selectedFile) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/test-cases/${encodeURIComponent(selectedFile)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editContent }),
      });
      if (!res.ok) throw new Error('Save failed');
      setFileContent(editContent);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      setViewMode('view');
      fetchScripts();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const runScript = async (filename: string) => {
    setRunning(filename);
    setRunResult(null);
    setError(null);
    try {
      const res = await fetch(`/api/test-cases/${encodeURIComponent(filename)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      setRunResult(data);
    } catch (e) {
      setError(`Failed to run ${filename}: ${e}`);
    } finally {
      setRunning(null);
    }
  };

  const parseSteps = (content: string): Array<{ action: string; detail: string; comment?: string }> => {
    const steps: Array<{ action: string; detail: string; comment?: string }> = [];
    const lines = content.split('\n');
    let currentComment = '';
    let inSteps = false;

    for (const line of lines) {
      if (line.match(/^steps:/)) { inSteps = true; continue; }
      if (!inSteps) continue;
      if (line.match(/^[a-zA-Z]/)) break; // next top-level key

      const commentMatch = line.match(/^\s+#\s*(.+)/);
      if (commentMatch) {
        currentComment = commentMatch[1];
        continue;
      }

      const actionMatch = line.match(/^\s+- action:\s*(\w+)/);
      if (actionMatch) {
        steps.push({ action: actionMatch[1], detail: '', comment: currentComment || undefined });
        currentComment = '';
        continue;
      }

      if (steps.length > 0) {
        const selectorMatch = line.match(/^\s+selector:\s*['"]?(.+?)['"]?\s*$/);
        const valueMatch = line.match(/^\s+value:\s*(.+)/);
        const timeoutMatch = line.match(/^\s+timeout:\s*(\d+)/);

        if (selectorMatch) steps[steps.length - 1].detail += `selector: ${selectorMatch[1]}`;
        if (valueMatch) {
          const val = valueMatch[1].trim();
          if (val === '|') {
            steps[steps.length - 1].detail += '(multi-line text)';
          } else {
            steps[steps.length - 1].detail += val.length > 60 ? val.slice(0, 60) + '...' : val;
          }
        }
        if (timeoutMatch) {
          const ms = parseInt(timeoutMatch[1]);
          steps[steps.length - 1].detail += ` (${ms >= 1000 ? `${ms / 1000}s` : `${ms}ms`} timeout)`;
        }
      }
    }
    return steps;
  };

  const actionIcons: Record<string, { emoji: string; color: string; label: string }> = {
    navigate: { emoji: '🌐', color: 'text-blue-400', label: 'Navigate' },
    click: { emoji: '👆', color: 'text-green-400', label: 'Click' },
    type: { emoji: '⌨️', color: 'text-yellow-400', label: 'Type' },
    wait: { emoji: '⏳', color: 'text-gray-400', label: 'Wait' },
    screenshot: { emoji: '📸', color: 'text-purple-400', label: 'Screenshot' },
    scroll: { emoji: '📜', color: 'text-cyan-400', label: 'Scroll' },
    assert: { emoji: '✅', color: 'text-emerald-400', label: 'Assert' },
  };

  // List view
  if (viewMode === 'list') {
    return (
      <div className="p-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileText className="w-6 h-6" />
            Test Scripts
          </h1>
          <button
            onClick={fetchScripts}
            className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg flex items-center gap-2 text-sm"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-900/30 border border-red-700 rounded-lg flex items-center gap-2 text-red-400">
            <AlertCircle className="w-4 h-4" />
            {error}
          </div>
        )}

        {runResult && (
          <div className="mb-4 p-3 bg-green-900/30 border border-green-700 rounded-lg flex items-center gap-2 text-green-400">
            <CheckCircle className="w-4 h-4" />
            Job submitted: {runResult.job_id} — check Runs page for results
          </div>
        )}

        {loading && scripts.length === 0 ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
          </div>
        ) : scripts.length === 0 ? (
          <div className="bg-gray-800 border border-gray-700 rounded-lg p-12 text-center text-gray-400">
            <FileText className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>No test scripts found</p>
            <p className="text-sm mt-2">Add YAML test case files to the test-cases/ directory</p>
          </div>
        ) : (
          <div className="space-y-3">
            {scripts.map(script => (
              <div
                key={script.filename}
                className="bg-gray-800 border border-gray-700 rounded-lg p-4 hover:border-gray-600 transition-colors"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3">
                      <FileText className="w-5 h-5 text-blue-400" />
                      <h3 className="font-medium text-white">
                        {script.name || script.filename}
                      </h3>
                      {script.steps !== undefined && (
                        <span className="text-xs bg-gray-700 px-2 py-0.5 rounded">
                          {script.steps} steps
                        </span>
                      )}
                    </div>
                    {script.description && (
                      <p className="text-sm text-gray-400 mt-1 ml-8">{script.description}</p>
                    )}
                    <p className="text-xs text-gray-500 mt-1 ml-8 font-mono">{script.filename}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => viewScript(script.filename)}
                      className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded flex items-center gap-1.5 text-sm"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View
                    </button>
                    <button
                      onClick={() => runScript(script.filename)}
                      disabled={running === script.filename}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 rounded flex items-center gap-1.5 text-sm"
                    >
                      {running === script.filename ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      Run
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // View / Edit mode
  const steps = parseSteps(fileContent);
  const scriptMeta = scripts.find(s => s.filename === selectedFile);

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => { setViewMode('list'); setSelectedFile(null); }}
            className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg text-sm"
          >
            &larr; Back
          </button>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <FileText className="w-5 h-5" />
            {scriptMeta?.name || selectedFile}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {viewMode === 'view' ? (
            <>
              <button
                onClick={() => { setEditContent(fileContent); setViewMode('edit'); }}
                className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg flex items-center gap-2 text-sm"
              >
                <Edit3 className="w-4 h-4" />
                Edit
              </button>
              <button
                onClick={() => selectedFile && runScript(selectedFile)}
                disabled={!!running}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 rounded-lg flex items-center gap-2 text-sm"
              >
                {running ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                Run Test
              </button>
            </>
          ) : (
            <>
              <button
                onClick={saveScript}
                disabled={saving}
                className="px-3 py-1.5 bg-green-600 hover:bg-green-700 disabled:bg-gray-600 rounded-lg flex items-center gap-2 text-sm"
              >
                {saved ? <CheckCircle className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                {saved ? 'Saved' : saving ? 'Saving...' : 'Save'}
              </button>
              <button
                onClick={() => setViewMode('view')}
                className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg flex items-center gap-2 text-sm"
              >
                <X className="w-4 h-4" />
                Cancel
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-900/30 border border-red-700 rounded-lg flex items-center gap-2 text-red-400">
          <AlertCircle className="w-4 h-4" />
          {error}
        </div>
      )}

      {runResult && (
        <div className="mb-4 p-3 bg-green-900/30 border border-green-700 rounded-lg flex items-center gap-2 text-green-400">
          <CheckCircle className="w-4 h-4" />
          Job submitted: {runResult.job_id}
        </div>
      )}

      <div className="grid grid-cols-2 gap-6">
        {/* Left: Human-readable steps */}
        <div>
          <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">
            <ArrowRight className="w-5 h-5" />
            Browser Steps ({steps.length})
          </h2>
          <div className="space-y-2">
            {steps.map((step, i) => {
              const info = actionIcons[step.action] || { emoji: '?', color: 'text-gray-400', label: step.action };
              return (
                <div key={i} className="bg-gray-800 border border-gray-700 rounded-lg p-3">
                  {step.comment && (
                    <p className="text-xs text-gray-500 mb-1 italic">{step.comment}</p>
                  )}
                  <div className="flex items-center gap-3">
                    <span className="text-xs bg-gray-700 text-gray-400 px-2 py-0.5 rounded min-w-[28px] text-center">
                      {i + 1}
                    </span>
                    <span className="text-lg">{info.emoji}</span>
                    <span className={`font-medium text-sm ${info.color}`}>{info.label}</span>
                    {step.detail && (
                      <span className="text-xs text-gray-400 truncate">{step.detail}</span>
                    )}
                  </div>
                </div>
              );
            })}
            {steps.length === 0 && (
              <p className="text-gray-500 text-sm">No steps parsed from this file</p>
            )}
          </div>
        </div>

        {/* Right: YAML source */}
        <div>
          <h2 className="text-lg font-semibold mb-3">
            {viewMode === 'edit' ? 'Edit YAML' : 'YAML Source'}
          </h2>
          {viewMode === 'edit' ? (
            <textarea
              value={editContent}
              onChange={e => setEditContent(e.target.value)}
              className="w-full h-[600px] bg-gray-900 border border-gray-700 rounded-lg p-4 font-mono text-sm text-gray-300 resize-none focus:outline-none focus:border-blue-500"
              spellCheck={false}
            />
          ) : (
            <pre className="w-full h-[600px] bg-gray-900 border border-gray-700 rounded-lg p-4 font-mono text-sm text-gray-300 overflow-auto whitespace-pre-wrap">
              {fileContent}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
