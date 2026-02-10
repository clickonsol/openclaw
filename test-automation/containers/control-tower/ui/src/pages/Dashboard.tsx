import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { 
  Activity, 
  CheckCircle, 
  XCircle, 
  Clock, 
  Users,
  AlertTriangle,
  TrendingUp
} from 'lucide-react';

interface DashboardData {
  agents: {
    total: number;
    healthy: number;
    list: Array<{ agent_id: string; type: string; status: string; last_heartbeat_at: string }>;
  };
  runs: {
    total: number;
    active: number;
    passed: number;
    failed: number;
    recent: Array<{
      run_id: string;
      agent_id: string;
      phase: string;
      state: string;
      started_at: string;
      summary?: string;
    }>;
  };
  approvals: {
    pending: number;
    list: Array<{ approval_id: string; run_id: string; requested_at: string }>;
  };
}

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/dashboard')
      .then(res => res.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
      </div>
    );
  }

  if (!data) {
    return <div className="p-8 text-red-500">Failed to load dashboard</div>;
  }

  const stats = [
    { label: 'Active Runs', value: data.runs.active, icon: Activity, color: 'text-blue-500' },
    { label: 'Passed', value: data.runs.passed, icon: CheckCircle, color: 'text-green-500' },
    { label: 'Failed', value: data.runs.failed, icon: XCircle, color: 'text-red-500' },
    { label: 'Agents', value: `${data.agents.healthy}/${data.agents.total}`, icon: Users, color: 'text-purple-500' },
    { label: 'Pending Approvals', value: data.approvals.pending, icon: AlertTriangle, color: 'text-yellow-500' },
  ];

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6">Dashboard</h1>

      {/* Stats Grid */}
      <div className="grid grid-cols-5 gap-4 mb-8">
        {stats.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="bg-gray-800 rounded-lg p-4 border border-gray-700">
            <div className="flex items-center gap-3">
              <Icon className={`w-8 h-8 ${color}`} />
              <div>
                <p className="text-2xl font-bold">{value}</p>
                <p className="text-sm text-gray-400">{label}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Recent Runs */}
        <div className="bg-gray-800 rounded-lg border border-gray-700">
          <div className="p-4 border-b border-gray-700 flex items-center justify-between">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <TrendingUp className="w-5 h-5" />
              Recent Runs
            </h2>
            <Link to="/runs" className="text-blue-500 text-sm hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-gray-700">
            {data.runs.recent.slice(0, 5).map(run => (
              <Link
                key={run.run_id}
                to={`/runs/${run.run_id}`}
                className="p-4 flex items-center justify-between hover:bg-gray-700 transition-colors"
              >
                <div>
                  <p className="font-medium">{run.run_id.slice(0, 20)}...</p>
                  <p className="text-sm text-gray-400">{run.agent_id}</p>
                </div>
                <div className="flex items-center gap-2">
                  {run.state === 'passed' && <CheckCircle className="w-5 h-5 text-green-500" />}
                  {run.state === 'failed' && <XCircle className="w-5 h-5 text-red-500" />}
                  {run.state === 'running' && <Clock className="w-5 h-5 text-blue-500 animate-pulse" />}
                  <span className={`text-sm ${
                    run.state === 'passed' ? 'text-green-500' :
                    run.state === 'failed' ? 'text-red-500' : 'text-blue-500'
                  }`}>
                    {run.state}
                  </span>
                </div>
              </Link>
            ))}
            {data.runs.recent.length === 0 && (
              <p className="p-4 text-gray-400 text-center">No runs yet</p>
            )}
          </div>
        </div>

        {/* Agents */}
        <div className="bg-gray-800 rounded-lg border border-gray-700">
          <div className="p-4 border-b border-gray-700 flex items-center justify-between">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <Users className="w-5 h-5" />
              Agents
            </h2>
            <Link to="/agents" className="text-blue-500 text-sm hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-gray-700">
            {data.agents.list.map(agent => {
              const status = typeof agent.status === 'object' ? (agent.status as { status?: string })?.status || 'unknown' : agent.status;
              return (
                <div key={agent.agent_id} className="p-4 flex items-center justify-between">
                  <div>
                    <p className="font-medium">{agent.agent_id}</p>
                    <p className="text-sm text-gray-400">{agent.type}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full ${
                      status === 'idle' ? 'bg-green-500' :
                      status === 'busy' ? 'bg-yellow-500' : 'bg-gray-500'
                    }`} />
                    <span className="text-sm text-gray-400">{status}</span>
                  </div>
                </div>
              );
            })}
            {data.agents.list.length === 0 && (
              <p className="p-4 text-gray-400 text-center">No agents registered</p>
            )}
          </div>
        </div>
      </div>

      {/* Pending Approvals */}
      {data.approvals.pending > 0 && (
        <div className="mt-6 bg-yellow-900/20 border border-yellow-700 rounded-lg p-4">
          <h2 className="text-lg font-semibold flex items-center gap-2 text-yellow-500 mb-3">
            <AlertTriangle className="w-5 h-5" />
            Pending Approvals ({data.approvals.pending})
          </h2>
          <div className="space-y-2">
            {data.approvals.list.slice(0, 3).map(approval => (
              <Link
                key={approval.approval_id}
                to="/approvals"
                className="block p-3 bg-gray-800 rounded hover:bg-gray-700 transition-colors"
              >
                <p className="font-medium">Run: {approval.run_id}</p>
                <p className="text-sm text-gray-400">
                  Requested: {new Date(approval.requested_at).toLocaleString()}
                </p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
