import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, Clock, CheckCircle, XCircle, Activity } from 'lucide-react';

interface Job {
  job_id: string;
  pack_ref: {
    type: string;
    repo_root_id?: string;
    subdir?: string;
  };
  runbook_id: string;
  test_mode: string;
  target: {
    mode: string;
    url?: string;
  };
  status: string;
  created_at: string;
  started_at?: string;
  completed_at?: string;
  container_id?: string;
}

export default function Jobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/jobs')
      .then(res => res.json())
      .then(setJobs)
      .finally(() => setLoading(false));
  }, []);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'running': return <Activity className="w-5 h-5 text-blue-500 animate-pulse" />;
      case 'completed': return <CheckCircle className="w-5 h-5 text-green-500" />;
      case 'failed': return <XCircle className="w-5 h-5 text-red-500" />;
      default: return <Clock className="w-5 h-5 text-gray-500" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'running': return 'text-blue-500';
      case 'completed': return 'text-green-500';
      case 'failed': return 'text-red-500';
      default: return 'text-gray-500';
    }
  };

  const formatDate = (timestamp?: string) => {
    if (!timestamp) return 'N/A';
    return new Date(timestamp).toLocaleString();
  };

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
          <Play className="w-6 h-6" />
          Jobs
        </h1>
        <Link
          to="/new-job"
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg flex items-center gap-2"
        >
          <Activity className="w-4 h-4" />
          New Job
        </Link>
      </div>

      <div className="bg-gray-800 rounded-lg border border-gray-700">
        <div className="divide-y divide-gray-700">
          {jobs.map(job => (
            <div key={job.job_id} className="p-4 flex items-center justify-between hover:bg-gray-700/50">
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <p className="font-medium text-white">{job.job_id}</p>
                  <span className={`text-sm ${getStatusColor(job.status)}`}>
                    {job.status}
                  </span>
                </div>
                <div className="flex items-center gap-4 mt-1 text-sm text-gray-400">
                  <span>Runbook: {job.runbook_id}</span>
                  <span>Mode: {job.test_mode}</span>
                  {job.target.url && <span>Target: {job.target.url}</span>}
                </div>
                <div className="flex items-center gap-4 mt-1 text-xs text-gray-500">
                  <span>Created: {formatDate(job.created_at)}</span>
                  {job.started_at && <span>Started: {formatDate(job.started_at)}</span>}
                  {job.completed_at && <span>Completed: {formatDate(job.completed_at)}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {getStatusIcon(job.status)}
              </div>
            </div>
          ))}

          {jobs.length === 0 && (
            <div className="p-12 text-center text-gray-400">
              <Play className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>No jobs yet</p>
              <p className="text-sm mt-2">Create a new job to start testing</p>
              <Link
                to="/new-job"
                className="inline-block mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg"
              >
                Create Job
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
