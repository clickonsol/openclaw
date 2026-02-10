import { Routes, Route, Link, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { 
  LayoutDashboard, 
  Play, 
  Users, 
  FileCheck, 
  Activity,
  AlertCircle,
  CheckCircle,
  Clock,
  XCircle,
  MessageSquare,
  Settings as SettingsIcon,
  FileText
} from 'lucide-react';
import Dashboard from './pages/Dashboard';
import Runs from './pages/Runs';
import RunDetail from './pages/RunDetail';
import Jobs from './pages/Jobs';
import Agents from './pages/Agents';
import Approvals from './pages/Approvals';
import NewJob from './pages/NewJob';
import Directives from './pages/Directives';
import Settings from './pages/Settings';
import TestScripts from './pages/TestScripts';

interface WebSocketMessage {
  type: string;
  data: unknown;
  timestamp: string;
}

function App() {
  const location = useLocation();
  const [wsConnected, setWsConnected] = useState(false);
  const [notifications, setNotifications] = useState<WebSocketMessage[]>([]);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data) as WebSocketMessage;
      setNotifications(prev => [message, ...prev].slice(0, 50));
    };

    return () => ws.close();
  }, []);

  const navItems = [
    { path: '/', icon: LayoutDashboard, label: 'Dashboard' },
    { path: '/runs', icon: Play, label: 'Runs' },
    { path: '/jobs', icon: Activity, label: 'Jobs' },
    { path: '/agents', icon: Users, label: 'Agents' },
    { path: '/directives', icon: MessageSquare, label: 'Directives' },
    { path: '/approvals', icon: FileCheck, label: 'Approvals' },
    { path: '/test-scripts', icon: FileText, label: 'Test Scripts' },
    { path: '/settings', icon: SettingsIcon, label: 'Settings' },
  ];

  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <aside className="w-64 bg-gray-800 border-r border-gray-700 flex flex-col">
        <div className="p-4 border-b border-gray-700">
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Activity className="w-6 h-6 text-blue-500" />
            Control Tower
          </h1>
          <p className="text-xs text-gray-400 mt-1">Test Automation Hub</p>
        </div>

        <nav className="flex-1 p-4">
          <ul className="space-y-2">
            {navItems.map(({ path, icon: Icon, label }) => (
              <li key={path}>
                <Link
                  to={path}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${
                    location.pathname === path
                      ? 'bg-blue-600 text-white'
                      : 'text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="p-4 border-t border-gray-700">
          <div className="flex items-center gap-2 text-sm">
            <div className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-green-500' : 'bg-red-500'}`} />
            <span className="text-gray-400">
              {wsConnected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-auto">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/runs" element={<Runs />} />
          <Route path="/runs/:id" element={<RunDetail />} />
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/agents" element={<Agents />} />
          <Route path="/approvals" element={<Approvals />} />
          <Route path="/directives" element={<Directives />} />
          <Route path="/new-job" element={<NewJob />} />
          <Route path="/test-scripts" element={<TestScripts />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </main>

      {/* Notifications panel */}
      {notifications.length > 0 && (
        <aside className="w-80 bg-gray-800 border-l border-gray-700 p-4 overflow-auto">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <AlertCircle className="w-5 h-5" />
            Live Updates
          </h2>
          <ul className="space-y-2">
            {notifications.slice(0, 10).map((n, i) => (
              <li key={i} className="text-sm p-2 bg-gray-700 rounded">
                <div className="flex items-center gap-2">
                  {n.type.includes('passed') && <CheckCircle className="w-4 h-4 text-green-500" />}
                  {n.type.includes('failed') && <XCircle className="w-4 h-4 text-red-500" />}
                  {n.type.includes('update') && <Clock className="w-4 h-4 text-blue-500" />}
                  <span className="font-medium">{n.type}</span>
                </div>
                <p className="text-gray-400 text-xs mt-1">
                  {new Date(n.timestamp).toLocaleTimeString()}
                </p>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}

export default App;
