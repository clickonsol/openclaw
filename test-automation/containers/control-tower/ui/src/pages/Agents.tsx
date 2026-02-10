import { useEffect, useState } from 'react';
import { Users, Activity, Clock, Cpu, RefreshCw } from 'lucide-react';

interface Agent {
  agent_id: string;
  type: string;
  capabilities: string[];
  version: string;
  registered_at: string;
  last_heartbeat_at?: string;
  status?: string | { status?: string; agent_id?: string };
}

function normalizeStatus(status?: string | { status?: string }): string {
  if (!status) return 'unknown';
  if (typeof status === 'object') return status.status || 'unknown';
  return status;
}

export default function Agents() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAgents = () => {
    setLoading(true);
    fetch('/api/agents')
      .then(res => res.json())
      .then(setAgents)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchAgents();
    const interval = setInterval(fetchAgents, 15000);
    return () => clearInterval(interval);
  }, []);

  const getStatusColor = (raw?: string | { status?: string }) => {
    const status = normalizeStatus(raw);
    switch (status) {
      case 'idle': return 'bg-green-500';
      case 'busy': return 'bg-yellow-500';
      case 'investigating': return 'bg-blue-500';
      default: return 'bg-gray-500';
    }
  };

  const getTimeSince = (timestamp?: string) => {
    if (!timestamp) return 'Never';
    const seconds = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    return `${Math.floor(seconds / 3600)}h ago`;
  };

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Users className="w-6 h-6" />
          Agents
        </h1>
        <button
          onClick={fetchAgents}
          className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded-lg flex items-center gap-2 text-sm"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading && agents.length === 0 ? (
        <div className="flex items-center justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-6">
          {agents.map(agent => {
            const status = normalizeStatus(agent.status);
            return (
              <div key={agent.agent_id} className="bg-gray-800 rounded-lg border border-gray-700 p-6">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h2 className="text-xl font-semibold flex items-center gap-2">
                      <Cpu className="w-5 h-5 text-blue-500" />
                      {agent.agent_id}
                    </h2>
                    <p className="text-gray-400">{agent.type}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`w-3 h-3 rounded-full ${getStatusColor(agent.status)}`} />
                    <span className="text-sm">{status}</span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm text-gray-400">
                    <Activity className="w-4 h-4" />
                    <span>Version: {agent.version}</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-400">
                    <Clock className="w-4 h-4" />
                    <span>Last heartbeat: {getTimeSince(agent.last_heartbeat_at)}</span>
                  </div>
                </div>

                <div className="mt-4">
                  <p className="text-sm text-gray-400 mb-2">Capabilities:</p>
                  <div className="flex flex-wrap gap-2">
                    {(agent.capabilities || []).map(cap => (
                      <span key={cap} className="px-2 py-1 bg-gray-700 rounded text-xs">
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}

          {agents.length === 0 && (
            <div className="col-span-2 text-center py-12 text-gray-400">
              <Users className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>No agents registered yet</p>
              <p className="text-sm mt-2">Start a test runner or investigation agent container</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
