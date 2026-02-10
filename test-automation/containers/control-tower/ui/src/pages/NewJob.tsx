import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Plus, Trash2, CheckCircle } from 'lucide-react';

export default function NewJob() {
  const navigate = useNavigate();
  const [targetUrl, setTargetUrl] = useState('http://host.docker.internal:3000');
  const [testCases, setTestCases] = useState<string[]>([]);
  const [availableTests, setAvailableTests] = useState<string[]>([]);
  const [ttlSeconds, setTtlSeconds] = useState(3600);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/test-cases')
      .then(res => res.json())
      .then(setAvailableTests)
      .catch(() => setAvailableTests([]));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (testCases.length === 0) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_url: targetUrl,
          test_cases: testCases,
          ttl_seconds: ttlSeconds,
        }),
      });
      const data = await res.json();
      setSuccess(data.job_id);
      setTimeout(() => navigate('/runs'), 2000);
    } catch (error) {
      console.error('Failed to submit job:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleTestCase = (test: string) => {
    setTestCases(prev =>
      prev.includes(test)
        ? prev.filter(t => t !== test)
        : [...prev, test]
    );
  };

  if (success) {
    return (
      <div className="p-8 flex flex-col items-center justify-center min-h-[50vh]">
        <CheckCircle className="w-16 h-16 text-green-500 mb-4" />
        <h1 className="text-2xl font-bold mb-2">Job Submitted!</h1>
        <p className="text-gray-400">Job ID: {success}</p>
        <p className="text-gray-400 mt-2">Redirecting to runs...</p>
      </div>
    );
  }

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6 flex items-center gap-2">
        <Play className="w-6 h-6" />
        Create New Test Job
      </h1>

      <form onSubmit={handleSubmit} className="max-w-2xl space-y-6">
        {/* Target URL */}
        <div>
          <label className="block text-sm font-medium mb-2">Target URL</label>
          <input
            type="url"
            value={targetUrl}
            onChange={e => setTargetUrl(e.target.value)}
            className="w-full bg-gray-800 border border-gray-700 rounded px-4 py-2"
            placeholder="http://localhost:3000"
            required
          />
          <p className="text-xs text-gray-400 mt-1">
            Use host.docker.internal to access services on your host machine
          </p>
        </div>

        {/* TTL */}
        <div>
          <label className="block text-sm font-medium mb-2">Timeout (seconds)</label>
          <input
            type="number"
            value={ttlSeconds}
            onChange={e => setTtlSeconds(parseInt(e.target.value))}
            className="w-full bg-gray-800 border border-gray-700 rounded px-4 py-2"
            min={60}
            max={86400}
          />
        </div>

        {/* Test Cases */}
        <div>
          <label className="block text-sm font-medium mb-2">
            Test Cases ({testCases.length} selected)
          </label>
          
          {availableTests.length > 0 ? (
            <div className="bg-gray-800 border border-gray-700 rounded max-h-64 overflow-auto">
              {availableTests.map(test => (
                <label
                  key={test}
                  className="flex items-center gap-3 p-3 hover:bg-gray-700 cursor-pointer border-b border-gray-700 last:border-0"
                >
                  <input
                    type="checkbox"
                    checked={testCases.includes(test)}
                    onChange={() => toggleTestCase(test)}
                    className="rounded"
                  />
                  <span>{test}</span>
                </label>
              ))}
            </div>
          ) : (
            <div className="bg-gray-800 border border-gray-700 rounded p-4">
              <p className="text-gray-400 text-sm mb-3">
                No test cases found. Add test case files manually:
              </p>
              <div className="space-y-2">
                {testCases.map((test, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={test}
                      onChange={e => {
                        const newTests = [...testCases];
                        newTests[i] = e.target.value;
                        setTestCases(newTests);
                      }}
                      className="flex-1 bg-gray-700 border border-gray-600 rounded px-3 py-1 text-sm"
                      placeholder="login.yaml"
                    />
                    <button
                      type="button"
                      onClick={() => setTestCases(prev => prev.filter((_, j) => j !== i))}
                      className="text-red-500 hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setTestCases(prev => [...prev, ''])}
                  className="flex items-center gap-1 text-blue-500 hover:text-blue-400 text-sm"
                >
                  <Plus className="w-4 h-4" />
                  Add test case
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={submitting || testCases.length === 0}
          className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 disabled:cursor-not-allowed text-white py-3 px-4 rounded-lg flex items-center justify-center gap-2 font-medium"
        >
          {submitting ? (
            <>
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white" />
              Submitting...
            </>
          ) : (
            <>
              <Play className="w-5 h-5" />
              Submit Job
            </>
          )}
        </button>
      </form>
    </div>
  );
}
