import { useEffect, useState } from 'react';
import { FileCheck, Clock, CheckCircle, XCircle, AlertTriangle } from 'lucide-react';

interface Approval {
  approval_id: string;
  run_id: string;
  request_id: string;
  requested_at: string;
  expires_at: string;
  decision?: 'approve' | 'deny';
  decided_at?: string;
  notes?: string;
}

export default function Approvals() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [loading, setLoading] = useState(true);
  const [showPendingOnly, setShowPendingOnly] = useState(true);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const url = showPendingOnly ? '/api/approvals?pending=true' : '/api/approvals';
    fetch(url)
      .then(res => res.json())
      .then(setApprovals)
      .finally(() => setLoading(false));
  }, [showPendingOnly]);

  const handleDecision = async (approvalId: string, decision: 'approve' | 'deny') => {
    try {
      const res = await fetch(`/api/approvals/${approvalId}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, notes }),
      });
      if (res.ok) {
        setApprovals(prev => prev.map(a => 
          a.approval_id === approvalId 
            ? { ...a, decision, decided_at: new Date().toISOString(), notes }
            : a
        ));
        setDecidingId(null);
        setNotes('');
      }
    } catch (error) {
      console.error('Failed to submit decision:', error);
    }
  };

  const getTimeRemaining = (expiresAt: string) => {
    const remaining = new Date(expiresAt).getTime() - Date.now();
    if (remaining <= 0) return 'Expired';
    const minutes = Math.floor(remaining / 60000);
    if (minutes < 60) return `${minutes}m remaining`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m remaining`;
  };

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <FileCheck className="w-6 h-6" />
          Approvals
        </h1>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={showPendingOnly}
            onChange={e => setShowPendingOnly(e.target.checked)}
            className="rounded"
          />
          <span className="text-sm">Show pending only</span>
        </label>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
        </div>
      ) : (
        <div className="space-y-4">
          {approvals.map(approval => (
            <div
              key={approval.approval_id}
              className={`bg-gray-800 rounded-lg border p-6 ${
                approval.decision ? 'border-gray-700' : 'border-yellow-600'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold flex items-center gap-2">
                    {!approval.decision && <AlertTriangle className="w-5 h-5 text-yellow-500" />}
                    {approval.decision === 'approve' && <CheckCircle className="w-5 h-5 text-green-500" />}
                    {approval.decision === 'deny' && <XCircle className="w-5 h-5 text-red-500" />}
                    Run: {approval.run_id}
                  </h2>
                  <p className="text-gray-400 text-sm mt-1">
                    Request ID: {approval.request_id}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-gray-400">
                    Requested: {new Date(approval.requested_at).toLocaleString()}
                  </p>
                  {!approval.decision && (
                    <p className="text-sm text-yellow-500 flex items-center gap-1 justify-end mt-1">
                      <Clock className="w-4 h-4" />
                      {getTimeRemaining(approval.expires_at)}
                    </p>
                  )}
                </div>
              </div>

              {approval.decision ? (
                <div className="mt-4 p-3 bg-gray-700 rounded">
                  <p className="text-sm">
                    <span className="font-medium">Decision:</span>{' '}
                    <span className={approval.decision === 'approve' ? 'text-green-500' : 'text-red-500'}>
                      {approval.decision.toUpperCase()}
                    </span>
                  </p>
                  {approval.notes && (
                    <p className="text-sm text-gray-400 mt-1">Notes: {approval.notes}</p>
                  )}
                  <p className="text-xs text-gray-500 mt-2">
                    Decided: {new Date(approval.decided_at!).toLocaleString()}
                  </p>
                </div>
              ) : decidingId === approval.approval_id ? (
                <div className="mt-4 space-y-3">
                  <textarea
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    placeholder="Add notes (optional)..."
                    className="w-full bg-gray-700 border border-gray-600 rounded p-3 text-sm"
                    rows={2}
                  />
                  <div className="flex gap-3">
                    <button
                      onClick={() => handleDecision(approval.approval_id, 'approve')}
                      className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2 px-4 rounded flex items-center justify-center gap-2"
                    >
                      <CheckCircle className="w-4 h-4" />
                      Approve
                    </button>
                    <button
                      onClick={() => handleDecision(approval.approval_id, 'deny')}
                      className="flex-1 bg-red-600 hover:bg-red-700 text-white py-2 px-4 rounded flex items-center justify-center gap-2"
                    >
                      <XCircle className="w-4 h-4" />
                      Deny
                    </button>
                    <button
                      onClick={() => setDecidingId(null)}
                      className="bg-gray-600 hover:bg-gray-500 text-white py-2 px-4 rounded"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-4">
                  <button
                    onClick={() => setDecidingId(approval.approval_id)}
                    className="bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded"
                  >
                    Make Decision
                  </button>
                </div>
              )}
            </div>
          ))}

          {approvals.length === 0 && (
            <div className="text-center py-12 text-gray-400">
              <FileCheck className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>{showPendingOnly ? 'No pending approvals' : 'No approvals found'}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
