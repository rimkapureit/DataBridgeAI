import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderKanban,
  Database,
  GitCompare,
  CheckCircle2,
  Activity,
  ArrowRight,
} from 'lucide-react';
import { dashboardApi } from '../lib/api';

const statusColors: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-700',
  analysis: 'bg-blue-100 text-blue-700',
  mapping: 'bg-indigo-100 text-indigo-700',
  validation: 'bg-amber-100 text-amber-700',
  ready: 'bg-cyan-100 text-cyan-700',
  running: 'bg-purple-100 text-purple-700',
  completed: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-700',
};

export default function DashboardPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    dashboardApi
      .get()
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  if (error) {
    return <div className="text-red-600">{error}</div>;
  }
  if (!data) {
    return (
      <div className="flex justify-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
      </div>
    );
  }

  const { stats, recentProjects, recentJobs } = data;

  const cards = [
    { label: 'Projects', value: stats.projects, icon: FolderKanban, color: 'text-brand-600' },
    { label: 'Active', value: stats.activeProjects, icon: Activity, color: 'text-amber-600' },
    { label: 'Completed', value: stats.completedMigrations, icon: CheckCircle2, color: 'text-green-600' },
    { label: 'Data Sources', value: stats.dataSources, icon: Database, color: 'text-indigo-600' },
    { label: 'Mappings', value: stats.mappings, icon: GitCompare, color: 'text-purple-600' },
    { label: 'Avg Quality', value: `${stats.averageQuality}/100`, icon: Activity, color: 'text-cyan-600' },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Dashboard</h1>
        <p className="text-slate-500 mt-1">Overview of your data migration workspace</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {cards.map((c) => (
          <div key={c.label} className="card p-4">
            <div className="flex items-center justify-between mb-2">
              <c.icon className={`h-5 w-5 ${c.color}`} />
            </div>
            <p className="text-2xl font-bold">{c.value}</p>
            <p className="text-xs text-slate-500 mt-0.5">{c.label}</p>
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="card">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-semibold">Recent Projects</h2>
            <Link to="/projects" className="text-sm text-brand-600 hover:underline flex items-center gap-1">
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {recentProjects?.length === 0 && (
              <p className="p-5 text-sm text-slate-400">No projects yet</p>
            )}
            {recentProjects?.map((p: any) => (
              <Link
                key={p.id}
                to={`/projects/${p.id}`}
                className="flex items-center justify-between px-5 py-3 hover:bg-slate-50 transition-colors"
              >
                <div>
                  <p className="font-medium text-sm">{p.name}</p>
                  <p className="text-xs text-slate-400">
                    {p._count?.dataSources || 0} sources · {p._count?.mappings || 0} mappings
                  </p>
                </div>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${
                    statusColors[p.status] || statusColors.draft
                  }`}
                >
                  {p.status}
                </span>
              </Link>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-semibold">Recent Jobs</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {(!recentJobs || recentJobs.length === 0) && (
              <p className="p-5 text-sm text-slate-400">No migration jobs yet</p>
            )}
            {recentJobs?.map((j: any) => (
              <div key={j.id} className="px-5 py-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{j.mapping?.name || 'Job'}</p>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${
                      statusColors[j.status] || statusColors.draft
                    }`}
                  >
                    {j.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  {j.project?.name} · {j.totalRows != null ? `${j.validRows}/${j.totalRows} rows` : '—'}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
