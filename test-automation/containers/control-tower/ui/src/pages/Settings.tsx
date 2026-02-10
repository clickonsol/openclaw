import { useEffect, useState } from 'react';
import {
  Settings as SettingsIcon,
  Globe,
  Key,
  UserPlus,
  Save,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle,
  AlertCircle,
  FolderOpen,
  RefreshCw,
} from 'lucide-react';

interface TargetSite {
  id: string;
  name: string;
  url: string;
  description: string;
}

interface TestUser {
  id: string;
  label: string;
  username: string;
  password: string;
  role: string;
  notes: string;
}

interface SecretsProfile {
  profile_id: string;
  name: string;
  description?: string;
  has_secrets: boolean;
  created_at: string;
  updated_at: string;
}

interface RepoRoot {
  root_id: string;
  name: string;
  host_path: string;
  container_mount_path: string;
}

type Tab = 'targets' | 'users' | 'secrets' | 'repos' | 'output';

export default function Settings() {
  const [tab, setTab] = useState<Tab>('targets');
  const [targets, setTargets] = useState<TargetSite[]>([]);
  const [testUsers, setTestUsers] = useState<TestUser[]>([]);
  const [secretsProfiles, setSecretsProfiles] = useState<SecretsProfile[]>([]);
  const [repoRoots, setRepoRoots] = useState<RepoRoot[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputDir, setOutputDir] = useState('/shared/reports');
  const [outputFormat, setOutputFormat] = useState<'md' | 'json' | 'both'>('both');
  const [includeScreenshots, setIncludeScreenshots] = useState(true);

  useEffect(() => {
    // Load saved config from localStorage (persisted per browser)
    const savedConfig = localStorage.getItem('ct-settings');
    if (savedConfig) {
      try {
        const cfg = JSON.parse(savedConfig);
        if (cfg.targets) setTargets(cfg.targets);
        if (cfg.testUsers) setTestUsers(cfg.testUsers);
        if (cfg.outputDir) setOutputDir(cfg.outputDir);
        if (cfg.outputFormat) setOutputFormat(cfg.outputFormat);
        if (cfg.includeScreenshots !== undefined) setIncludeScreenshots(cfg.includeScreenshots);
      } catch { /* ignore */ }
    }

    // Load secrets profiles from API
    fetch('/api/secrets-profiles')
      .then(res => res.ok ? res.json() : [])
      .then(setSecretsProfiles)
      .catch(() => {});

    // Load repo roots from API
    fetch('/api/repo-roots')
      .then(res => res.ok ? res.json() : [])
      .then(setRepoRoots)
      .catch(() => {});
  }, []);

  const saveConfig = () => {
    setSaving(true);
    setError(null);
    try {
      const cfg = { targets, testUsers, outputDir, outputFormat, includeScreenshots };
      localStorage.setItem('ct-settings', JSON.stringify(cfg));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  // --- Target Sites ---
  const addTarget = () => {
    setTargets(prev => [...prev, {
      id: `target-${Date.now()}`,
      name: '',
      url: 'http://host.docker.internal:3000',
      description: '',
    }]);
  };

  const updateTarget = (id: string, field: keyof TargetSite, value: string) => {
    setTargets(prev => prev.map(t => t.id === id ? { ...t, [field]: value } : t));
  };

  const removeTarget = (id: string) => {
    setTargets(prev => prev.filter(t => t.id !== id));
  };

  // --- Test Users ---
  const addTestUser = () => {
    setTestUsers(prev => [...prev, {
      id: `user-${Date.now()}`,
      label: '',
      username: '',
      password: '',
      role: 'user',
      notes: '',
    }]);
  };

  const updateTestUser = (id: string, field: keyof TestUser, value: string) => {
    setTestUsers(prev => prev.map(u => u.id === id ? { ...u, [field]: value } : u));
  };

  const removeTestUser = (id: string) => {
    setTestUsers(prev => prev.filter(u => u.id !== id));
  };

  const tabs: { key: Tab; label: string; icon: typeof SettingsIcon }[] = [
    { key: 'targets', label: 'Target Sites', icon: Globe },
    { key: 'users', label: 'Test Users', icon: UserPlus },
    { key: 'secrets', label: 'Secrets Profiles', icon: Key },
    { key: 'repos', label: 'Repo Roots', icon: FolderOpen },
    { key: 'output', label: 'Report Output', icon: FolderOpen },
  ];

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <SettingsIcon className="w-6 h-6" />
          Settings
        </h1>
        <button
          onClick={saveConfig}
          disabled={saving}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 text-white rounded-lg flex items-center gap-2"
        >
          {saved ? (
            <><CheckCircle className="w-4 h-4" /> Saved</>
          ) : saving ? (
            <><RefreshCw className="w-4 h-4 animate-spin" /> Saving...</>
          ) : (
            <><Save className="w-4 h-4" /> Save All</>
          )}
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-900/30 border border-red-700 rounded-lg flex items-center gap-2 text-red-400">
          <AlertCircle className="w-4 h-4" />
          {error}
        </div>
      )}

      {/* Tab Bar */}
      <div className="flex gap-1 mb-6 bg-gray-800 rounded-lg p-1">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              tab === key
                ? 'bg-blue-600 text-white'
                : 'text-gray-400 hover:text-white hover:bg-gray-700'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Target Sites Tab */}
      {tab === 'targets' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Target Sites</h2>
              <p className="text-sm text-gray-400">Configure the sites/apps your tests will run against</p>
            </div>
            <button onClick={addTarget} className="px-3 py-1.5 bg-green-600 hover:bg-green-700 rounded-lg flex items-center gap-2 text-sm">
              <Plus className="w-4 h-4" /> Add Target
            </button>
          </div>

          {targets.length === 0 && (
            <div className="bg-gray-800 border border-gray-700 rounded-lg p-8 text-center text-gray-400">
              <Globe className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>No target sites configured</p>
              <p className="text-sm mt-1">Add a target site to tell test runners where to point their browser</p>
            </div>
          )}

          {targets.map(target => (
            <div key={target.id} className="bg-gray-800 border border-gray-700 rounded-lg p-4">
              <div className="flex items-start justify-between mb-3">
                <div className="flex-1 grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Name</label>
                    <input
                      type="text"
                      value={target.name}
                      onChange={e => updateTarget(target.id, 'name', e.target.value)}
                      className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm"
                      placeholder="My App (Staging)"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">URL</label>
                    <input
                      type="url"
                      value={target.url}
                      onChange={e => updateTarget(target.id, 'url', e.target.value)}
                      className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm"
                      placeholder="http://host.docker.internal:3000"
                    />
                  </div>
                </div>
                <button onClick={() => removeTarget(target.id)} className="ml-3 text-red-500 hover:text-red-400 p-1">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Description</label>
                <input
                  type="text"
                  value={target.description}
                  onChange={e => updateTarget(target.id, 'description', e.target.value)}
                  className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm"
                  placeholder="Staging environment for the main web app"
                />
              </div>
              <p className="text-xs text-gray-500 mt-2">
                Use <code className="bg-gray-700 px-1 rounded">host.docker.internal</code> to reach services on your host machine from inside containers
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Test Users Tab */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Test Users</h2>
              <p className="text-sm text-gray-400">Define login credentials and roles for automated browser tests</p>
            </div>
            <button onClick={addTestUser} className="px-3 py-1.5 bg-green-600 hover:bg-green-700 rounded-lg flex items-center gap-2 text-sm">
              <Plus className="w-4 h-4" /> Add User
            </button>
          </div>

          {testUsers.length === 0 && (
            <div className="bg-gray-800 border border-gray-700 rounded-lg p-8 text-center text-gray-400">
              <UserPlus className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>No test users configured</p>
              <p className="text-sm mt-1">Add test users with credentials that the browser agent will use to log in</p>
            </div>
          )}

          {testUsers.map(user => (
            <TestUserCard
              key={user.id}
              user={user}
              onUpdate={updateTestUser}
              onRemove={removeTestUser}
            />
          ))}
        </div>
      )}

      {/* Secrets Profiles Tab */}
      {tab === 'secrets' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Secrets Profiles</h2>
            <p className="text-sm text-gray-400">Encrypted credential sets managed by the API. Create via API or CLI.</p>
          </div>

          {secretsProfiles.length === 0 ? (
            <div className="bg-gray-800 border border-gray-700 rounded-lg p-8 text-center text-gray-400">
              <Key className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>No secrets profiles found</p>
              <p className="text-sm mt-1">Create one via the API:</p>
              <pre className="mt-3 bg-gray-900 rounded p-3 text-xs text-left max-w-lg mx-auto overflow-x-auto">
{`curl -X POST http://localhost:2001/api/secrets-profiles \\
  -H "Content-Type: application/json" \\
  -d '{
    "profile_id": "staging-creds",
    "name": "Staging Credentials",
    "secrets": {
      "LOGIN_USER": "testuser@example.com",
      "LOGIN_PASS": "test-password-123"
    }
  }'`}
              </pre>
            </div>
          ) : (
            <div className="space-y-3">
              {secretsProfiles.map(profile => (
                <div key={profile.profile_id} className="bg-gray-800 border border-gray-700 rounded-lg p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-medium flex items-center gap-2">
                        <Key className="w-4 h-4 text-yellow-500" />
                        {profile.name}
                      </h3>
                      {profile.description && (
                        <p className="text-sm text-gray-400 mt-1">{profile.description}</p>
                      )}
                    </div>
                    <span className="text-xs text-gray-500">ID: {profile.profile_id}</span>
                  </div>
                  <div className="flex items-center gap-4 mt-2 text-xs text-gray-500">
                    <span>Created: {new Date(profile.created_at).toLocaleDateString()}</span>
                    <span>Updated: {new Date(profile.updated_at).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Repo Roots Tab */}
      {tab === 'repos' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Repo Roots</h2>
            <p className="text-sm text-gray-400">Local directories mounted into test containers for test pack access</p>
          </div>

          {repoRoots.length === 0 ? (
            <div className="bg-gray-800 border border-gray-700 rounded-lg p-8 text-center text-gray-400">
              <FolderOpen className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>No repo roots configured</p>
              <p className="text-sm mt-1">Create one via the API:</p>
              <pre className="mt-3 bg-gray-900 rounded p-3 text-xs text-left max-w-lg mx-auto overflow-x-auto">
{`curl -X POST http://localhost:2001/api/repo-roots \\
  -H "Content-Type: application/json" \\
  -d '{
    "root_id": "my-tests",
    "name": "My Test Packs",
    "host_path": "/Users/me/tests",
    "container_mount_path": "/workspace/tests"
  }'`}
              </pre>
            </div>
          ) : (
            <div className="space-y-3">
              {repoRoots.map(root => (
                <div key={root.root_id} className="bg-gray-800 border border-gray-700 rounded-lg p-4">
                  <h3 className="font-medium flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-blue-500" />
                    {root.name}
                  </h3>
                  <div className="grid grid-cols-2 gap-4 mt-2 text-sm text-gray-400">
                    <div>
                      <span className="text-xs text-gray-500">Host path:</span>
                      <p className="font-mono text-xs">{root.host_path}</p>
                    </div>
                    <div>
                      <span className="text-xs text-gray-500">Container mount:</span>
                      <p className="font-mono text-xs">{root.container_mount_path}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Report Output Tab */}
      {tab === 'output' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Report Output</h2>
            <p className="text-sm text-gray-400">Configure where and how test reports are generated</p>
          </div>

          <div className="bg-gray-800 border border-gray-700 rounded-lg p-4 space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Output Directory (inside container)</label>
              <input
                type="text"
                value={outputDir}
                onChange={e => setOutputDir(e.target.value)}
                className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-2 text-sm font-mono"
                placeholder="/shared/reports"
              />
              <p className="text-xs text-gray-500 mt-1">
                Maps to <code className="bg-gray-700 px-1 rounded">./shared/reports</code> on your host via docker-compose volume
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Report Format</label>
              <div className="flex gap-3">
                {(['md', 'json', 'both'] as const).map(fmt => (
                  <label key={fmt} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="format"
                      checked={outputFormat === fmt}
                      onChange={() => setOutputFormat(fmt)}
                      className="accent-blue-500"
                    />
                    <span className="text-sm">
                      {fmt === 'md' ? 'Markdown (.md)' : fmt === 'json' ? 'JSON (.json)' : 'Both (MD + JSON)'}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeScreenshots}
                  onChange={e => setIncludeScreenshots(e.target.checked)}
                  className="accent-blue-500"
                />
                <span className="text-sm">Include screenshots in reports</span>
              </label>
              <p className="text-xs text-gray-500 mt-1 ml-6">
                Screenshots are saved as PNG files alongside the report in an <code className="bg-gray-700 px-1 rounded">evidence/</code> subfolder
              </p>
            </div>
          </div>

          <div className="bg-gray-800 border border-gray-700 rounded-lg p-4">
            <h3 className="text-sm font-medium mb-2">Report Structure Preview</h3>
            <pre className="text-xs text-gray-400 font-mono leading-relaxed">
{`${outputDir}/
  run-<job-id>/
    report.md          ${outputFormat === 'json' ? '(disabled)' : '# Test results in Markdown'}
    report.json        ${outputFormat === 'md' ? '(disabled)' : '# Structured test results'}
    evidence/
      step-01-login.png       # Screenshot after login
      step-02-dashboard.png   # Screenshot of dashboard
      step-03-error.png       # Screenshot on failure
    trace.zip                 # Playwright trace (if enabled)`}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

// --- Test User Card with password toggle ---
function TestUserCard({
  user,
  onUpdate,
  onRemove,
}: {
  user: TestUser;
  onUpdate: (id: string, field: keyof TestUser, value: string) => void;
  onRemove: (id: string) => void;
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="bg-gray-800 border border-gray-700 rounded-lg p-4">
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1 grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Label</label>
            <input
              type="text"
              value={user.label}
              onChange={e => onUpdate(user.id, 'label', e.target.value)}
              className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm"
              placeholder="Admin User"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Username / Email</label>
            <input
              type="text"
              value={user.username}
              onChange={e => onUpdate(user.id, 'username', e.target.value)}
              className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm"
              placeholder="admin@example.com"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Password</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={user.password}
                onChange={e => onUpdate(user.id, 'password', e.target.value)}
                className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm pr-8"
                placeholder="password123"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
        <button onClick={() => onRemove(user.id)} className="ml-3 text-red-500 hover:text-red-400 p-1">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-gray-400 mb-1">Role</label>
          <select
            value={user.role}
            onChange={e => onUpdate(user.id, 'role', e.target.value)}
            className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm"
          >
            <option value="admin">Admin</option>
            <option value="user">User</option>
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
            <option value="guest">Guest</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1">Notes</label>
          <input
            type="text"
            value={user.notes}
            onChange={e => onUpdate(user.id, 'notes', e.target.value)}
            className="w-full bg-gray-700 border border-gray-600 rounded px-3 py-1.5 text-sm"
            placeholder="Has 2FA disabled for testing"
          />
        </div>
      </div>
    </div>
  );
}
