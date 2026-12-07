import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, FolderKanban, Trash2, Pencil } from 'lucide-react';
import { projectsApi } from '../lib/api';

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

export default function ProjectsPage() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Inline edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => {
    setLoading(true);
    projectsApi
      .list()
      .then(setProjects)
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await projectsApi.create({ name, description });
      setShowCreate(false);
      setName('');
      setDescription('');
      load();
    } catch (err) {
      console.error(err);
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (p: any, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(p.id);
    setEditName(p.name || '');
    setEditDescription(p.description || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    setSaving(true);
    try {
      await projectsApi.update(editingId, {
        name: editName.trim(),
        description: editDescription.trim() || undefined,
      });
      setEditingId(null);
      load();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: any, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (
      !confirm(
        `Supprimer le projet « ${p.name} » ?\nCette action est irréversible.`
      )
    ) {
      return;
    }
    setDeletingId(p.id);
    try {
      await projectsApi.remove(p.id);
      load();
    } catch (err) {
      console.error(err);
      alert('Échec de la suppression');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Projects</h1>
          <p className="text-slate-500 text-sm mt-1">Manage your migration projects</p>
        </div>
        <button className="btn-primary" onClick={() => setShowCreate(true)}>
          <Plus className="h-4 w-4" /> New Project
        </button>
      </div>

      {showCreate && (
        <div className="card p-5">
          <h2 className="font-semibold mb-4">Create Project</h2>
          <form onSubmit={handleCreate} className="space-y-3 max-w-lg">
            <div>
              <label className="label">Name</label>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label">Description</label>
              <textarea
                className="input"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" className="btn-primary" disabled={creating}>
                {creating ? 'Creating…' : 'Create'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
        </div>
      ) : projects.length === 0 ? (
        <div className="card p-12 text-center">
          <FolderKanban className="h-12 w-12 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500">
            No projects yet. Create your first migration project.
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) =>
            editingId === p.id ? (
              <div key={p.id} className="card p-5">
                <form onSubmit={handleSaveEdit} className="space-y-3">
                  <div>
                    <label className="label">Nom</label>
                    <input
                      className="input"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                      autoFocus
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
                    <button type="submit" className="btn-primary text-xs" disabled={saving}>
                      {saving ? '…' : 'Enregistrer'}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary text-xs"
                      onClick={() => setEditingId(null)}
                    >
                      Annuler
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div
                key={p.id}
                className="card p-5 hover:shadow-md transition-shadow relative group"
              >
                <Link to={`/projects/${p.id}`} className="block">
                  <div className="flex items-start justify-between mb-3 gap-2">
                    <h3 className="font-semibold text-slate-900 pr-16">{p.name}</h3>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize shrink-0 ${
                        statusColors[p.status] || statusColors.draft
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                  {p.description && (
                    <p className="text-sm text-slate-500 line-clamp-2 mb-3">{p.description}</p>
                  )}
                  <div className="flex items-center gap-4 text-xs text-slate-400">
                    <span>{p._count?.dataSources ?? 0} sources</span>
                    <span>{p._count?.mappings ?? 0} mappings</span>
                    <span>{p._count?.jobs ?? 0} jobs</span>
                  </div>
                </Link>

                {/* Actions */}
                <div className="absolute top-3 right-3 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    className="p-1.5 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-brand-600 hover:border-brand-300 shadow-sm"
                    title="Modifier"
                    onClick={(e) => startEdit(p, e)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="p-1.5 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-red-600 hover:border-red-300 shadow-sm"
                    title="Supprimer"
                    onClick={(e) => handleDelete(p, e)}
                    disabled={deletingId === p.id}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
