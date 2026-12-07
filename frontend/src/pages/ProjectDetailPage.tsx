import { useEffect, useState, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  Upload,
  ArrowRight,
  FileSpreadsheet,
  Database,
  GitCompare,
  AlertTriangle,
  Pencil,
  Trash2,
  ArrowLeftRight,
  X,
  Download,
} from 'lucide-react';
import { projectsApi, dataSourcesApi, downloadFile, mappingsApi } from '../lib/api';

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<any>(null);
  const [error, setError] = useState('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadRole, setUploadRole] = useState<'source' | 'destination'>('source');

  // Edit project
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => {
    if (!id) return;
    setLoading(true);
    projectsApi
      .get(id)
      .then((p) => {
        setProject(p);
        setEditName(p.name || '');
        setEditDescription(p.description || '');
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [id]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !id) return;
    setUploading(true);
    setError('');
    try {
      await dataSourcesApi.upload(file, { projectId: id, role: uploadRole });
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSaving(true);
    setError('');
    try {
      await projectsApi.update(id, {
        name: editName.trim(),
        description: editDescription.trim() || undefined,
      });
      setEditing(false);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!id) return;
    if (
      !confirm(
        `Supprimer le projet « ${project?.name} » ?\nCette action est irréversible (sources, mappings et jobs associés seront supprimés).`
      )
    ) {
      return;
    }
    setActionLoading('project-delete');
    setError('');
    try {
      await projectsApi.remove(id);
      navigate('/projects');
    } catch (err: any) {
      setError(err.message);
      setActionLoading(null);
    }
  };

  const handleToggleRole = async (ds: any) => {
    const newRole = ds.role === 'source' ? 'destination' : 'source';
    if (
      !confirm(
        `Changer le rôle de « ${ds.name} » en ${newRole === 'source' ? 'Source' : 'Destination'} ?`
      )
    ) {
      return;
    }
    setActionLoading(ds.id);
    setError('');
    try {
      await dataSourcesApi.update(ds.id, { role: newRole });
      setComparison(null);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteSource = async (ds: any) => {
    if (
      !confirm(
        `Supprimer la source de données « ${ds.name} » ?\nLe fichier uploadé sera également supprimé.`
      )
    ) {
      return;
    }
    setActionLoading(ds.id);
    setError('');
    try {
      await dataSourcesApi.remove(ds.id);
      setComparison(null);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(null);
    }
  };


  const handleDeleteMapping = async (m: any) => {
    if (!confirm(`Supprimer le mapping « ${m.name} » ?`)) return;
    setActionLoading(m.id);
    setError('');
    try {
      await mappingsApi.remove(m.id);
      setComparison(null);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setActionLoading(null);
    }
  };

  const handleDownloadJob = async (job: any) => {
    if (!job.resultPath) return;
    const filename = String(job.resultPath).split(/[/\\]/).pop();
    if (!filename) return;
    setActionLoading(job.id);
    setError('');
    try {
      await downloadFile(`/api/datasources/download/${filename}`, filename);
    } catch (err: any) {
      setError(err.message || 'Téléchargement impossible (fichier expiré ou absent)');
    } finally {
      setActionLoading(null);
    }
  };

  const sources = project?.dataSources?.filter((d: any) => d.role === 'source') || [];
  const destinations =
    project?.dataSources?.filter((d: any) => d.role === 'destination') || [];

  const handleCompare = async () => {
    if (!sources[0] || !destinations[0] || !id) return;
    setComparing(true);
    setError('');
    try {
      const res = await dataSourcesApi.compare(sources[0].id, destinations[0].id, id);
      setComparison(res);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setComparing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
      </div>
    );
  }
  if (!project) return <div className="text-red-600">{error || 'Project not found'}</div>;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <Link to="/projects" className="text-sm text-brand-600 hover:underline">
          ← Projects
        </Link>

        {editing ? (
          <form onSubmit={handleSaveProject} className="mt-3 card p-5 max-w-xl space-y-3">
            <h2 className="font-semibold">Modifier le projet</h2>
            <div>
              <label className="label">Nom</label>
              <input
                className="input"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label">Description</label>
              <textarea
                className="input"
                rows={2}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setEditing(false);
                  setEditName(project.name || '');
                  setEditDescription(project.description || '');
                }}
              >
                Annuler
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-start justify-between mt-2 gap-4">
            <div>
              <h1 className="text-2xl font-bold">{project.name}</h1>
              {project.description && (
                <p className="text-slate-500 text-sm mt-0.5">{project.description}</p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-medium capitalize">
                {project.status}
              </span>
              <button
                type="button"
                className="btn-secondary text-xs px-2.5 py-1.5"
                onClick={() => setEditing(true)}
                title="Modifier le projet"
              >
                <Pencil className="h-3.5 w-3.5" />
                Modifier
              </button>
              <button
                type="button"
                className="btn-danger text-xs px-2.5 py-1.5"
                onClick={handleDeleteProject}
                disabled={actionLoading === 'project-delete'}
                title="Supprimer le projet"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {actionLoading === 'project-delete' ? '…' : 'Supprimer'}
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 text-red-700 text-sm px-4 py-3 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-red-500 hover:text-red-700">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Upload section */}
      <div className="card p-5">
        <h2 className="font-semibold mb-4 flex items-center gap-2">
          <Upload className="h-5 w-5 text-brand-600" /> Upload Data
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <select
            className="input w-auto"
            value={uploadRole}
            onChange={(e) => setUploadRole(e.target.value as any)}
          >
            <option value="source">As Source</option>
            <option value="destination">As Destination</option>
          </select>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,.xls,.json,.txt"
            className="text-sm"
            onChange={handleUpload}
            disabled={uploading}
          />
          {uploading && <span className="text-sm text-slate-500">Uploading & profiling…</span>}
        </div>
        <p className="text-xs text-slate-400 mt-2">
          Supported: CSV, XLSX, JSON · Auto type detection & quality profiling
          <br />
          Vous pourrez changer le rôle (Source ↔ Destination) après l’upload si besoin.
        </p>
      </div>

      {/* Sources & Destinations */}
      <div className="grid md:grid-cols-2 gap-4">
        <DataSourceColumn
          title="Sources"
          iconColor="text-brand-600"
          items={sources}
          emptyLabel="Upload a source file"
          actionLoading={actionLoading}
          onToggleRole={handleToggleRole}
          onDelete={handleDeleteSource}
        />
        <DataSourceColumn
          title="Destinations"
          iconColor="text-indigo-600"
          items={destinations}
          emptyLabel="Upload a destination schema/file"
          actionLoading={actionLoading}
          onToggleRole={handleToggleRole}
          onDelete={handleDeleteSource}
        />
      </div>

      {/* Compare */}
      {sources.length > 0 && destinations.length > 0 && (
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold flex items-center gap-2">
                <GitCompare className="h-5 w-5 text-brand-600" /> Compare & Map
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Automatically generate mapping suggestions between source and destination
              </p>
            </div>
            <button className="btn-primary" onClick={handleCompare} disabled={comparing}>
              {comparing ? 'Analyzing…' : 'Generate Mapping'}
            </button>
          </div>
        </div>
      )}

      {/* Comparison results */}
      {comparison && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
            <h2 className="font-semibold">Mapping Suggestions</h2>
            <div className="flex items-center gap-3">
              <span className="text-sm">
                Readiness:{' '}
                <strong
                  className={
                    comparison.comparison.readinessScore >= 80
                      ? 'text-green-600'
                      : comparison.comparison.readinessScore >= 50
                      ? 'text-amber-600'
                      : 'text-red-600'
                  }
                >
                  {comparison.comparison.readinessScore}/100
                </strong>
              </span>
              {comparison.mappingId && (
                <Link to={`/mappings/${comparison.mappingId}`} className="btn-primary text-xs">
                  Open Mapping <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Destination</th>
                  <th className="px-4 py-2.5">Match</th>
                  <th className="px-4 py-2.5">Confidence</th>
                  <th className="px-4 py-2.5">Transformation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comparison.comparison.suggestedMappings
                  .filter((m: any) => m.sourceColumn)
                  .map((m: any) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-xs">{m.sourceColumn}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{m.destinationColumn}</td>
                      <td className="px-4 py-2.5">
                        <MatchBadge type={m.matchType} />
                      </td>
                      <td className="px-4 py-2.5">
                        <ConfidenceBar value={m.confidence} />
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {m.transformation
                          ? `${m.transformation.type}${
                              m.transformation.params
                                ? ` (${JSON.stringify(m.transformation.params).slice(0, 40)}…)`
                                : ''
                            }`
                          : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {comparison.comparison.incompatibilities?.length > 0 && (
            <div className="px-5 py-3 border-t border-slate-100 bg-amber-50">
              <p className="text-sm font-medium text-amber-800 flex items-center gap-1.5 mb-1">
                <AlertTriangle className="h-4 w-4" /> Incompatibilities
              </p>
              <ul className="text-xs text-amber-700 space-y-0.5">
                {comparison.comparison.incompatibilities.map((i: any, idx: number) => (
                  <li key={idx}>
                    {i.sourceColumn} → {i.destinationColumn}: {i.issue}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Existing mappings */}
      {project.mappings?.length > 0 && (
        <div className="card">
          <div className="px-5 py-3 border-b border-slate-100 font-semibold text-sm">
            Saved Mappings
          </div>
          <div className="divide-y divide-slate-50">
            {project.mappings.map((m: any) => (
              <div
                key={m.id}
                className="flex items-center justify-between px-5 py-3 hover:bg-slate-50 gap-2"
              >
                <Link to={`/mappings/${m.id}`} className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{m.name}</p>
                  <p className="text-xs text-slate-400">
                    v{m.version} · {m.source?.name} → {m.destination?.name}
                  </p>
                </Link>
                <div className="flex items-center gap-1 shrink-0">
                  <Link
                    to={`/mappings/${m.id}`}
                    className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-brand-600"
                    title="Ouvrir"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <button
                    type="button"
                    className="p-1.5 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600"
                    title="Supprimer ce mapping"
                    onClick={() => handleDeleteMapping(m)}
                    disabled={actionLoading === m.id}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Jobs / exports persistants */}
      {project.jobs?.length > 0 && (
        <div className="card">
          <div className="px-5 py-3 border-b border-slate-100 font-semibold text-sm">
            Exports & jobs
          </div>
          <div className="divide-y divide-slate-50">
            {project.jobs.map((j: any) => {
              const filename = j.resultPath
                ? String(j.resultPath).split(/[/\\]/).pop()
                : null;
              return (
                <div
                  key={j.id}
                  className="flex items-center justify-between px-5 py-3 gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {j.status === 'completed' ? 'Export terminé' : j.status}
                      {filename ? (
                        <span className="text-slate-400 font-normal"> · {filename}</span>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-400">
                      {j.totalRows != null
                        ? `${j.validRows ?? 0}/${j.totalRows} lignes`
                        : '—'}
                      {j.completedAt
                        ? ` · ${new Date(j.completedAt).toLocaleString()}`
                        : ''}
                    </p>
                  </div>
                  {filename && j.status === 'completed' && (
                    <button
                      type="button"
                      className="btn-secondary text-xs shrink-0"
                      onClick={() => handleDownloadJob(j)}
                      disabled={actionLoading === j.id}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {actionLoading === j.id ? '…' : 'Télécharger'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="px-5 py-2 text-[11px] text-slate-400 border-t border-slate-100">
            Les exports restent disponibles tant que le fichier est sur le serveur
            (dossier uploads). Après redémarrage local sans volume, ils peuvent disparaître.
          </p>
        </div>
      )}
    </div>
  );
}

function DataSourceColumn({
  title,
  iconColor,
  items,
  emptyLabel,
  actionLoading,
  onToggleRole,
  onDelete,
}: {
  title: string;
  iconColor: string;
  items: any[];
  emptyLabel: string;
  actionLoading: string | null;
  onToggleRole: (ds: any) => void;
  onDelete: (ds: any) => void;
}) {
  return (
    <div className="card">
      <div className="px-4 py-3 border-b border-slate-100 font-semibold text-sm flex items-center gap-2">
        <Database className={`h-4 w-4 ${iconColor}`} /> {title} ({items.length})
      </div>
      <div className="divide-y divide-slate-50">
        {items.length === 0 && (
          <p className="p-4 text-sm text-slate-400">{emptyLabel}</p>
        )}
        {items.map((s: any) => (
          <div key={s.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-slate-400 shrink-0" />
                  <span className="text-sm font-medium truncate">{s.name}</span>
                  <QualityBadge score={s.qualityScore} />
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {s.rowCount} rows · {s.columnCount} cols · {String(s.type || '').toUpperCase()}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-brand-600"
                  title={
                    s.role === 'source'
                      ? 'Passer en Destination'
                      : 'Passer en Source'
                  }
                  onClick={() => onToggleRole(s)}
                  disabled={actionLoading === s.id}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className="p-1.5 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600"
                  title="Supprimer"
                  onClick={() => onDelete(s)}
                  disabled={actionLoading === s.id}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function QualityBadge({ score }: { score?: number | null }) {
  if (score == null) return null;
  const color =
    score >= 90
      ? 'bg-green-100 text-green-700'
      : score >= 70
      ? 'bg-amber-100 text-amber-700'
      : 'bg-red-100 text-red-700';
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${color}`}>{score}/100</span>
  );
}

function MatchBadge({ type }: { type: string }) {
  const colors: Record<string, string> = {
    exact_match: 'bg-green-100 text-green-700',
    name_match: 'bg-blue-100 text-blue-700',
    semantic_match: 'bg-indigo-100 text-indigo-700',
    transformation_required: 'bg-amber-100 text-amber-700',
    type_conversion: 'bg-purple-100 text-purple-700',
    no_match: 'bg-slate-100 text-slate-500',
  };
  return (
    <span
      className={`text-[10px] px-1.5 py-0.5 rounded font-medium uppercase ${
        colors[type] || colors.no_match
      }`}
    >
      {type.replace(/_/g, ' ')}
    </span>
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const color =
    value >= 90
      ? 'bg-green-500'
      : value >= 70
      ? 'bg-blue-500'
      : value >= 50
      ? 'bg-amber-500'
      : 'bg-red-400';
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${value}%` }} />
      </div>
      <span className="text-xs text-slate-600">{value}%</span>
    </div>
  );
}
