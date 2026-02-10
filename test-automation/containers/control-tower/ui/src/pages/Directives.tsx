import { useEffect, useState } from 'react';
import { 
  MessageSquare, 
  Send, 
  Clock, 
  CheckCircle, 
  XCircle,
  Users,
  User,
  AlertTriangle,
  Trash2
} from 'lucide-react';

interface Directive {
  directive_id: string;
  agent_id: string;
  agent_type?: string;
  type: 'permanent' | 'one-off';
  instruction: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  created_at: string;
  expires_at?: string;
  acknowledged_at?: string;
  executed_at?: string;
  active: boolean;
}

interface Agent {
  agent_id: string;
  type: string;
}

export default function Directives() {
  const [directives, setDirectives] = useState<Directive[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  
  // Form state
  const [targetType, setTargetType] = useState<'all' | 'type' | 'specific'>('all');
  const [selectedAgent, setSelectedAgent] = useState('');
  const [selectedAgentType, setSelectedAgentType] = useState('');
  const [directiveType, setDirectiveType] = useState<'one-off' | 'permanent'>('one-off');
  const [instruction, setInstruction] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('normal');

  useEffect(() => {
    Promise.all([
      fetch('/api/directives').then(r => r.json()),
      fetch('/api/agents').then(r => r.json()),
    ])
      .then(([dirs, ags]) => {
        setDirectives(dirs);
        setAgents(ags);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const body: Record<string, unknown> = {
      type: directiveType,
      instruction,
      priority,
    };

    if (targetType === 'specific') {
      body.agent_id = selectedAgent;
    } else if (targetType === 'type') {
      body.agent_id = '*';
      body.agent_type = selectedAgentType;
    } else {
      body.agent_id = '*';
    }

    const res = await fetch('/api/directives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const newDirective = await res.json();
      setDirectives([newDirective, ...directives]);
      setShowForm(false);
      setInstruction('');
    }
  };

  const handleDeactivate = async (id: string) => {
    const res = await fetch(`/api/directives/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setDirectives(directives.map(d => 
        d.directive_id === id ? { ...d, active: false } : d
      ));
    }
  };

  const priorityColors = {
    low: 'text-gray-400',
    normal: 'text-blue-400',
    high: 'text-yellow-400',
    critical: 'text-red-400',
  };

  const agentTypes = [...new Set(agents.map(a => a.type))];

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
      </div>
    );
  }

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <MessageSquare className="w-7 h-7" />
          Agent Directives
        </h1>
        <button
          onClick={() => setShowForm(!showForm)}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-2"
        >
          <Send className="w-4 h-4" />
          New Directive
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-gray-800 rounded-lg border border-gray-700 p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4">Create Directive</h2>
          
          <div className="grid grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-sm text-gray-400 mb-1">Target</label>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as 'all' | 'type' | 'specific')}
                className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2"
              >
                <option value="all">All Agents</option>
                <option value="type">By Agent Type</option>
                <option value="specific">Specific Agent</option>
              </select>
            </div>

            {targetType === 'type' && (
              <div>
                <label className="block text-sm text-gray-400 mb-1">Agent Type</label>
                <select
                  value={selectedAgentType}
                  onChange={(e) => setSelectedAgentType(e.target.value)}
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2"
                >
                  <option value="">Select type...</option>
                  {agentTypes.map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            )}

            {targetType === 'specific' && (
              <div>
                <label className="block text-sm text-gray-400 mb-1">Agent</label>
                <select
                  value={selectedAgent}
                  onChange={(e) => setSelectedAgent(e.target.value)}
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2"
                >
                  <option value="">Select agent...</option>
                  {agents.map(a => (
                    <option key={a.agent_id} value={a.agent_id}>{a.agent_id}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-sm text-gray-400 mb-1">Type</label>
              <select
                value={directiveType}
                onChange={(e) => setDirectiveType(e.target.value as 'one-off' | 'permanent')}
                className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2"
              >
                <option value="one-off">One-off (execute once)</option>
                <option value="permanent">Permanent (always apply)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm text-gray-400 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'low' | 'normal' | 'high' | 'critical')}
                className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2"
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-sm text-gray-400 mb-1">Instruction</label>
            <textarea
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="Enter the directive instruction for the agent(s)..."
              className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 h-32"
              required
            />
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded flex items-center gap-2"
            >
              <Send className="w-4 h-4" />
              Send Directive
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="space-y-4">
        {directives.length === 0 ? (
          <div className="bg-gray-800 rounded-lg border border-gray-700 p-8 text-center text-gray-400">
            No directives yet. Create one to give instructions to your agents.
          </div>
        ) : (
          directives.map(directive => (
            <div
              key={directive.directive_id}
              className={`bg-gray-800 rounded-lg border ${directive.active ? 'border-gray-700' : 'border-gray-800 opacity-50'} p-4`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    {directive.agent_id === '*' ? (
                      <Users className="w-4 h-4 text-purple-400" />
                    ) : (
                      <User className="w-4 h-4 text-blue-400" />
                    )}
                    <span className="text-sm text-gray-400">
                      {directive.agent_id === '*' 
                        ? (directive.agent_type ? `All ${directive.agent_type}s` : 'All Agents')
                        : directive.agent_id}
                    </span>
                    <span className={`text-xs px-2 py-0.5 rounded ${
                      directive.type === 'permanent' ? 'bg-purple-900 text-purple-300' : 'bg-blue-900 text-blue-300'
                    }`}>
                      {directive.type}
                    </span>
                    <span className={`text-xs ${priorityColors[directive.priority]}`}>
                      {directive.priority}
                    </span>
                  </div>
                  
                  <p className="text-white mb-2">{directive.instruction}</p>
                  
                  <div className="flex items-center gap-4 text-xs text-gray-500">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(directive.created_at).toLocaleString()}
                    </span>
                    {directive.acknowledged_at && (
                      <span className="flex items-center gap-1 text-yellow-500">
                        <AlertTriangle className="w-3 h-3" />
                        Acknowledged
                      </span>
                    )}
                    {directive.executed_at && (
                      <span className="flex items-center gap-1 text-green-500">
                        <CheckCircle className="w-3 h-3" />
                        Executed
                      </span>
                    )}
                    {!directive.active && (
                      <span className="flex items-center gap-1 text-red-500">
                        <XCircle className="w-3 h-3" />
                        Inactive
                      </span>
                    )}
                  </div>
                </div>

                {directive.active && (
                  <button
                    onClick={() => handleDeactivate(directive.directive_id)}
                    className="p-2 text-gray-400 hover:text-red-400 hover:bg-gray-700 rounded"
                    title="Deactivate"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
