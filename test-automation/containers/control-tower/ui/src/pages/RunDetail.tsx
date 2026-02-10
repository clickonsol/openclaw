import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { 
  ArrowLeft, 
  CheckCircle, 
  XCircle, 
  Clock, 
  FileText, 
  Image as ImageIcon,
  Download
} from 'lucide-react';

interface RunDetail {
  run_id: string;
  job_id?: string;
  agent_id: string;
  phase: string;
  state: string;
  started_at: string;
  updated_at: string;
  completed_at?: string;
  summary?: string;
  events: Array<{
    timestamp: string;
    level: string;
    message: string;
    metadata?: Record<string, unknown>;
  }>;
  artifacts: Array<{
    run_id: string;
    type: string;
    path: string;
    name: string;
    created_at: string;
    size?: number;
  }>;
}

export default function RunDetail() {
  const { id } = useParams<{ id: string }>();
  const [run, setRun] = useState<RunDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'events' | 'artifacts' | 'summary'>('events');
  const [markdownContent, setMarkdownContent] = useState<string>('');

  useEffect(() => {
    fetch(`/api/runs/${id}`)
      .then(res => res.json())
      .then(setRun)
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (run && activeTab === 'summary') {
      const summaryArtifact = run.artifacts.find(a => a.name === 'summary.md' || a.name === 'investigation.md');
      if (summaryArtifact) {
        fetch(`/api/artifacts/file?path=${encodeURIComponent(summaryArtifact.path)}`)
          .then(res => res.text())
          .then(setMarkdownContent);
      }
    }
  }, [run, activeTab]);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
      </div>
    );
  }

  if (!run) {
    return <div className="p-8 text-red-500">Run not found</div>;
  }

  const getStateIcon = (state: string) => {
    switch (state) {
      case 'passed': return <CheckCircle className="w-6 h-6 text-green-500" />;
      case 'failed': return <XCircle className="w-6 h-6 text-red-500" />;
      default: return <Clock className="w-6 h-6 text-blue-500" />;
    }
  };

  const screenshots = run.artifacts.filter(a => a.type === 'screenshot');
  const markdowns = run.artifacts.filter(a => a.type === 'markdown');

  return (
    <div className="p-8">
      <Link to="/runs" className="flex items-center gap-2 text-gray-400 hover:text-white mb-6">
        <ArrowLeft className="w-4 h-4" />
        Back to Runs
      </Link>

      {/* Header */}
      <div className="bg-gray-800 rounded-lg border border-gray-700 p-6 mb-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-3">
              {getStateIcon(run.state)}
              Run: {run.run_id}
            </h1>
            <p className="text-gray-400 mt-2">Agent: {run.agent_id}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-gray-400">Started: {new Date(run.started_at).toLocaleString()}</p>
            {run.completed_at && (
              <p className="text-sm text-gray-400">Completed: {new Date(run.completed_at).toLocaleString()}</p>
            )}
          </div>
        </div>
        {run.summary && (
          <div className="mt-4 p-3 bg-gray-700 rounded">
            <p>{run.summary}</p>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-4 mb-6">
        {(['events', 'artifacts', 'summary'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 rounded-lg transition-colors ${
              activeTab === tab
                ? 'bg-blue-600 text-white'
                : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
            }`}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {/* Events Tab */}
      {activeTab === 'events' && (
        <div className="bg-gray-800 rounded-lg border border-gray-700 overflow-hidden">
          <div className="max-h-96 overflow-auto">
            {run.events.map((event, i) => (
              <div
                key={i}
                className={`p-3 border-b border-gray-700 ${
                  event.level === 'error' ? 'bg-red-900/20' :
                  event.level === 'warn' ? 'bg-yellow-900/20' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-xs text-gray-500">
                    {new Date(event.timestamp).toLocaleTimeString()}
                  </span>
                  <span className={`text-xs px-2 py-0.5 rounded ${
                    event.level === 'error' ? 'bg-red-600' :
                    event.level === 'warn' ? 'bg-yellow-600' : 'bg-gray-600'
                  }`}>
                    {event.level}
                  </span>
                  <span>{event.message}</span>
                </div>
              </div>
            ))}
            {run.events.length === 0 && (
              <p className="p-8 text-center text-gray-400">No events recorded</p>
            )}
          </div>
        </div>
      )}

      {/* Artifacts Tab */}
      {activeTab === 'artifacts' && (
        <div className="space-y-6">
          {/* Screenshots */}
          {screenshots.length > 0 && (
            <div>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                <ImageIcon className="w-5 h-5" />
                Screenshots ({screenshots.length})
              </h3>
              <div className="grid grid-cols-3 gap-4">
                {screenshots.map(artifact => (
                  <div key={artifact.path} className="bg-gray-800 rounded-lg border border-gray-700 overflow-hidden">
                    <img
                      src={`/api/artifacts/file?path=${encodeURIComponent(artifact.path)}`}
                      alt={artifact.name}
                      className="w-full h-48 object-cover"
                    />
                    <div className="p-3">
                      <p className="text-sm truncate">{artifact.name}</p>
                      <a
                        href={`/api/artifacts/file?path=${encodeURIComponent(artifact.path)}`}
                        download
                        className="text-blue-500 text-sm flex items-center gap-1 mt-1"
                      >
                        <Download className="w-4 h-4" />
                        Download
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Markdown Files */}
          {markdowns.length > 0 && (
            <div>
              <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
                <FileText className="w-5 h-5" />
                Reports ({markdowns.length})
              </h3>
              <div className="space-y-2">
                {markdowns.map(artifact => (
                  <div key={artifact.path} className="bg-gray-800 rounded-lg border border-gray-700 p-4 flex items-center justify-between">
                    <span>{artifact.name}</span>
                    <button
                      onClick={() => {
                        fetch(`/api/artifacts/file?path=${encodeURIComponent(artifact.path)}`)
                          .then(res => res.text())
                          .then(content => {
                            setMarkdownContent(content);
                            setActiveTab('summary');
                          });
                      }}
                      className="text-blue-500 hover:underline"
                    >
                      View
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {run.artifacts.length === 0 && (
            <p className="text-center text-gray-400 py-8">No artifacts found</p>
          )}
        </div>
      )}

      {/* Summary Tab */}
      {activeTab === 'summary' && (
        <div className="bg-gray-800 rounded-lg border border-gray-700 p-6">
          {markdownContent ? (
            <div className="prose prose-invert max-w-none">
              <ReactMarkdown>{markdownContent}</ReactMarkdown>
            </div>
          ) : (
            <p className="text-gray-400 text-center">No summary available. Select a markdown file from artifacts.</p>
          )}
        </div>
      )}
    </div>
  );
}
