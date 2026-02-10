import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, XCircle, Clock, Filter, Trash2, AlertTriangle, RefreshCw } from 'lucide-react';

interface Run {
  run_id: string;
  job_id?: string;
  agent_id: string;
  phase: string;
  state: string;
  started_at: string;
  updated_at: string;
  summary?: string;
  progress?: { completed: number; total: number };
}

export default function Runs() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [showConfirm, setShowConfirm] = useState<'selected' | 'stale' | 'all' | null>(null);

  const fetchRuns = () => {
    setLoading(true);
    const url = filter ? `/api/runs?state=${filter}` : '/api/runs';
    fetch(url)
      .then(res => res.json())
      .then((data) => { setRuns(data); setSelected(new Set()); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchRuns(); }, [filter]);

  const getStateIcon = (state: string) => {
    switch (state) {
      case 'passed': return <CheckCircle className="w-5 h-5 text-green-500" />;
      case 'failed': return <XCircle className="w-5 h-5 text-red-500" />;
      case 'running': return <Clock className="w-5 h-5 text-blue-500 animate-pulse" />;
      default: return <Clock className="w-5 h-5 text-gray-500" />;
    }
  };

  const toggleSelect = (runId: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(runId)) next.delete(runId); else next.add(runId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selected.size === runs.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(runs.map(r => r.run_id)));
    }
  };

  const deleteSelected = async () => {
    if (selected.size === 0) return;
    setDeleting(true);
    try {
      await fetch('/api/runs/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ run_ids: [...selected] }),
      });
      fetchRuns();
    } finally {
      setDeleting(false);
      setShowConfirm(null);
    }
  };

  const deleteStaleRuns = async () => {
    setDeleting(true);
    try {
      await fetch('/api/runs/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: 'running' }),
      });
      fetchRuns();
    } finally {
      setDeleting(false);
      setShowConfirm(null);
    }
  };

  const deleteAllRuns = async () => {
    setDeleting(true);
    try {
      const allIds = runs.map(r => r.run_id);
      await fetch('/api/runs/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ run_ids: allIds }),
      });
      fetchRuns();
    } finally {
      setDeleting(false);
      setShowConfirm(null);
    }
  };

  const deleteSingle = async (runId: string) => {
    await fetch(`/api/runs/${encodeURIComponent(runId)}`, { method: 'DELETE' });
    fetchRuns();
  };

  const staleCount = runs.filter(r => r.state === 'running').length;

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Test Runs</h1>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchRuns}
            className="px-3 py-2 bg-gray-700 hover:bg-gray-600 rounded text-sm flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {staleCount > 0 && (
            <button
              onClick={() => setShowConfirm('stale')}
              className="px-3 py-2 bg-yellow-700 hover:bg-yellow-600 rounded text-sm flex items-center gap-1.5"
            >
              <AlertTriangle className="w-4 h-4" />
              Clean {staleCount} Stale
            </button>
          )}

          {selected.size > 0 && (
            <button
              onClick={() => setShowConfirm('selected')}
              className="px-3 py-2 bg-red-700 hover:bg-red-600 rounded text-sm flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" />
              Delete {selected.size} Selected
            </button>
          )}

          {runs.length > 0 && (
            <button
              onClick={() => setShowConfirm('all')}
              className="px-3 py-2 bg-gray-700 hover:bg-red-700 rounded text-sm flex items-center gap-1.5 text-gray-400 hover:text-white"
            >
              <Trash2 className="w-4 h-4" />
              Delete All
            </button>
          )}

          <Filter className="w-5 h-5 text-gray-400" />
          <select
            value={filter}
            onChange={e => setFilter(e.target.value)}
            className="bg-gray-800 border border-gray-700 rounded px-3 py-2 text-sm"
          >
            <option value="">All States</option>
            <option value="running">Running</option>
            <option value="passed">Passed</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>

      {/* Confirmation dialog */}
      {showConfirm && (
        <div className="mb-4 p-4 bg-red-900/30 border border-red-700 rounded-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-red-400">
              <AlertTriangle className="w-5 h-5" />
              <span className="font-medium">
                {showConfirm === 'stale' && `Delete ${staleCount} stale "running" runs? These are from dead containers and can be safely removed.`}
                {showConfirm === 'selected' && `Delete ${selected.size} selected run(s)? This cannot be undone.`}
                {showConfirm === 'all' && `Delete ALL ${runs.length} runs? This cannot be undone.`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  if (showConfirm === 'stale') deleteStaleRuns();
                  else if (showConfirm === 'selected') deleteSelected();
                  else if (showConfirm === 'all') deleteAllRuns();
                }}
                disabled={deleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-gray-600 rounded text-sm font-medium"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
              <button
                onClick={() => setShowConfirm(null)}
                className="px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
        </div>
      ) : (
        <div className="bg-gray-800 rounded-lg border border-gray-700 overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-700">
              <tr>
                <th className="p-4 w-10">
                  <input
                    type="checkbox"
                    checked={runs.length > 0 && selected.size === runs.length}
                    onChange={toggleSelectAll}
                    className="rounded bg-gray-600 border-gray-500"
                  />
                </th>
                <th className="text-left p-4">Run ID</th>
                <th className="text-left p-4">Agent</th>
                <th className="text-left p-4">Phase</th>
                <th className="text-left p-4">State</th>
                <th className="text-left p-4">Progress</th>
                <th className="text-left p-4">Started</th>
                <th className="p-4 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {runs.map(run => (
                <tr key={run.run_id} className={`hover:bg-gray-700 transition-colors ${selected.has(run.run_id) ? 'bg-gray-750 bg-opacity-50' : ''}`}>
                  <td className="p-4">
                    <input
                      type="checkbox"
                      checked={selected.has(run.run_id)}
                      onChange={() => toggleSelect(run.run_id)}
                      className="rounded bg-gray-600 border-gray-500"
                    />
                  </td>
                  <td className="p-4">
                    <Link to={`/runs/${run.run_id}`} className="text-blue-500 hover:underline">
                      {run.run_id.slice(0, 24)}...
                    </Link>
                  </td>
                  <td className="p-4 text-gray-300">{run.agent_id}</td>
                  <td className="p-4">
                    <span className="px-2 py-1 bg-gray-700 rounded text-sm">{run.phase}</span>
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      {getStateIcon(run.state)}
                      <span>{run.state}</span>
                    </div>
                  </td>
                  <td className="p-4">
                    {run.progress && (
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-2 bg-gray-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-500"
                            style={{ width: `${(run.progress.completed / run.progress.total) * 100}%` }}
                          />
                        </div>
                        <span className="text-sm text-gray-400">
                          {run.progress.completed}/{run.progress.total}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="p-4 text-gray-400 text-sm">
                    {new Date(run.started_at).toLocaleString()}
                  </td>
                  <td className="p-4">
                    <button
                      onClick={() => deleteSingle(run.run_id)}
                      className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-gray-600 rounded"
                      title="Delete run"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {runs.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-gray-400">
                    No runs found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
