import { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Play, Download, Eye, ArrowLeft, AlertTriangle, ClipboardList, FileText } from 'lucide-react';
import { mappingsApi, dataSourcesApi, downloadFile } from '../lib/api';

/** Special select value for calculated / free expression */
const CUSTOM_VALUE = '__custom__';

/** Minimum readiness score required to export (unless forced) */
const READINESS_EXPORT_MIN = 55;


/** Preset transforms available in the UI */
const TRANSFORM_PRESETS: Array<{
  key: string;
  label: string;
  transformation: any | null;
}> = [
  { key: '', label: '— Aucune —', transformation: null },
  { key: 'trim', label: 'Trim (espaces)', transformation: { type: 'trim' } },
  { key: 'uppercase', label: 'MAJUSCULES', transformation: { type: 'uppercase' } },
  { key: 'lowercase', label: 'minuscules', transformation: { type: 'lowercase' } },
  {
    key: 'normalizePhone',
    label: 'Téléphone → chiffres seulement',
    transformation: { type: 'normalizePhone' },
  },
  {
    key: 'normalizePostalCA',
    label: 'Code postal CA → A1A 1AA',
    transformation: { type: 'normalizePostalCA' },
  },
  {
    key: 'split_first',
    label: 'Split → 1er mot (prénom)',
    transformation: { type: 'split', params: { separator: ' ', index: 'first' } },
  },
  {
    key: 'split_last',
    label: 'Split → dernier mot (nom)',
    transformation: { type: 'split', params: { separator: ' ', index: 'last' } },
  },
  {
    key: 'removeAccents',
    label: 'Retirer accents',
    transformation: { type: 'removeAccents' },
  },
];

function transformKey(t: any | null | undefined): string {
  if (!t) return '';
  if (t.type === 'split') {
    const idx = t.params?.index;
    if (idx === 'first' || idx === 0 || idx === '0') return 'split_first';
    if (idx === 'last' || idx === -1 || idx === '-1') return 'split_last';
  }
  if (t.type === 'normalizePhone') return 'normalizePhone';
  if (t.type === 'normalizePostalCA') return 'normalizePostalCA';
  return t.type || '';
}

export default function MappingPage() {
  const { id } = useParams<{ id: string }>();
  const [mapping, setMapping] = useState<any>(null);
  const [rules, setRules] = useState<any[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [format, setFormat] = useState('csv');
  const [simulation, setSimulation] = useState<any>(null);
  const [report, setReport] = useState<any>(null);
  const [exportBlocked, setExportBlocked] = useState(false);


  const [customMode, setCustomMode] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!id) return;
    mappingsApi
      .get(id)
      .then((m) => {
        setMapping(m);
        const loadedRules = m.rules || [];
        setRules(loadedRules);

        const cols = new Set(
          (m.source?.profile?.columns || []).map((c: any) => c.name as string)
        );
        const initialCustom: Record<string, boolean> = {};
        for (const r of loadedRules) {
          if (
            r.sourceColumn &&
            !cols.has(r.sourceColumn) &&
            String(r.sourceColumn).includes('+')
          ) {
            initialCustom[r.id] = true;
          }
        }
        setCustomMode(initialCustom);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  const sourceColumns: string[] = useMemo(() => {
    const cols = mapping?.source?.profile?.columns;
    if (Array.isArray(cols) && cols.length > 0) {
      return cols.map((c: any) => c.name as string);
    }
    const schema = mapping?.source?.schema;
    if (Array.isArray(schema) && schema.length > 0) {
      return schema.map((c: any) => c.name as string);
    }
    return [];
  }, [mapping]);

  const sourceColumnSet = useMemo(() => new Set(sourceColumns), [sourceColumns]);

  const softWarnings = useMemo(() => {
    const warnings: Array<{ ruleId: string; destination: string; message: string }> = [];
    for (const r of rules) {
      if (!r.sourceColumn) continue;
      const expr = String(r.sourceColumn).trim();
      if (!expr) continue;

      if (expr.includes('+')) {
        const parts = expr.split('+').map((p) => p.trim()).filter(Boolean);
        const missing = parts.filter((p) => !sourceColumnSet.has(p));
        if (missing.length > 0) {
          warnings.push({
            ruleId: r.id,
            destination: r.destinationColumn,
            message: `« ${r.destinationColumn} » : colonnes introuvables → ${missing.join(', ')} (valeurs vides)`,
          });
        }
      } else if (!sourceColumnSet.has(expr)) {
        warnings.push({
          ruleId: r.id,
          destination: r.destinationColumn,
          message: `« ${r.destinationColumn} » : la colonne source « ${expr} » n’existe pas (valeur null)`,
        });
      }
    }
    return warnings;
  }, [rules, sourceColumnSet]);

  const handlePreview = async () => {
    if (!mapping?.sourceId) return;
    setWorking(true);
    setError('');
    try {
      const res = await dataSourcesApi.preview(mapping.sourceId, rules, 15);
      setPreview(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const handleTransform = async (force = false) => {
    if (!mapping?.sourceId) return;
    setWorking(true);
    setError('');
    setExportBlocked(false);
    try {
      // Always refresh simulation before export gate
      let sim = simulation;
      if (!force) {
        const simRes = await dataSourcesApi.simulate({
          sourceId: mapping.sourceId,
          destinationId: mapping.destinationId,
          rules,
        });
        sim = simRes.simulation;
        setSimulation(sim);
      }

      const score = sim?.readinessScore ?? 0;
      if (!force && score < READINESS_EXPORT_MIN) {
        setExportBlocked(true);
        setError(
          `Export bloqué : score de préparation ${score}/100 (minimum ${READINESS_EXPORT_MIN}). Corrigez les mappings ou forcez l’export.`
        );
        setWorking(false);
        return;
      }

      const res = await dataSourcesApi.transform({
        sourceId: mapping.sourceId,
        rules,
        format,
        projectId: mapping.projectId,
        mappingId: mapping.id,
        forceExport: force,
      } as any);
      setResult(res);
      setExportBlocked(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };


  const handleSimulate = async () => {
    if (!mapping?.sourceId) return;
    setWorking(true);
    setError('');
    try {
      const res = await dataSourcesApi.simulate({
        sourceId: mapping.sourceId,
        destinationId: mapping.destinationId,
        rules,
      });
      setSimulation(res.simulation);
      setReport(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const handleReport = async () => {
    if (!mapping?.sourceId) return;
    setWorking(true);
    setError('');
    try {
      const res = await dataSourcesApi.report({
        sourceId: mapping.sourceId,
        destinationId: mapping.destinationId,
        mappingId: mapping.id,
        projectId: mapping.projectId,
        rules,
        format: 'json',
      });
      setReport(res.report);
      if (res.simulation) setSimulation(res.simulation);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const openHtmlReport = async () => {
    if (!mapping?.sourceId) return;
    setWorking(true);
    setError('');
    try {
      const token = localStorage.getItem('db_token');
      const res = await fetch('/api/datasources/report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          sourceId: mapping.sourceId,
          destinationId: mapping.destinationId,
          mappingId: mapping.id,
          projectId: mapping.projectId,
          rules,
          format: 'html',
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Rapport HTML échoué');
      }
      const html = await res.text();
      const w = window.open('', '_blank');
      if (w) {
        w.document.write(html);
        w.document.close();
      } else {
        // fallback download
        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `migration-report-${Date.now()}.html`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  };

  const updateRule = (ruleId: string, field: string, value: any) => {
    setRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, [field]: value } : r))
    );
  };

  const handleSourceSelect = (ruleId: string, value: string) => {
    if (value === CUSTOM_VALUE) {
      setCustomMode((m) => ({ ...m, [ruleId]: true }));
      return;
    }
    setCustomMode((m) => ({ ...m, [ruleId]: false }));
    setRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              sourceColumn: value || null,
              matchType:
                r.transformation?.type === 'split'
                  ? 'transformation_required'
                  : value
                  ? r.matchType === 'no_match'
                    ? 'manual_mapping'
                    : r.matchType
                  : r.matchType,
            }
          : r
      )
    );
  };

  const handleTransformSelect = (ruleId: string, key: string) => {
    const preset = TRANSFORM_PRESETS.find((p) => p.key === key);
    const transformation = preset ? preset.transformation : null;
    setRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              transformation,
              matchType: transformation
                ? 'transformation_required'
                : r.matchType === 'transformation_required'
                ? 'manual_mapping'
                : r.matchType,
            }
          : r
      )
    );
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
      </div>
    );
  }
  if (!mapping) return <div className="text-red-600">{error || 'Not found'}</div>;

  return (
    <div className="space-y-6">
      <div>
        <Link
          to={`/projects/${mapping.projectId}`}
          className="text-sm text-brand-600 hover:underline flex items-center gap-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to project
        </Link>
        <h1 className="text-2xl font-bold mt-2">{mapping.name}</h1>
        <p className="text-sm text-slate-500">
          {mapping.source?.name} → {mapping.destination?.name} · v{mapping.version}
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 text-red-700 text-sm px-4 py-3">{error}</div>
      )}

      {softWarnings.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm px-4 py-3">
          <p className="font-medium flex items-center gap-1.5 mb-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Avertissements (contrainte souple — la transformation reste possible)
          </p>
          <ul className="list-disc list-inside space-y-0.5 text-amber-800 text-xs">
            {softWarnings.map((w) => (
              <li key={w.ruleId + w.message}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs px-4 py-3">
        <strong className="text-slate-900">Astuce — nom complet → prénom / nom</strong>
        <br />
        Source = une colonne type <code className="font-mono">FullName</code> (« Jean Dupont »)
        <br />
        • Destination FirstName → Source = FullName + Transform ={' '}
        <em>Split → 1er mot (prénom)</em>
        <br />
        • Destination LastName → Source = FullName + Transform ={' '}
        <em>Split → dernier mot (nom)</em>
      </div>

      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-semibold text-sm">Mapping Rules</h2>
          {sourceColumns.length > 0 && (
            <span className="text-xs text-slate-400">
              {sourceColumns.length} colonnes source disponibles
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2.5 min-w-[200px]">Source Column</th>
                <th className="px-4 py-2.5">Destination</th>
                <th className="px-4 py-2.5 min-w-[180px]">Transform</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rules.map((r) => {
                const isCustom = !!customMode[r.id];
                const isInvalid =
                  !!r.sourceColumn &&
                  !String(r.sourceColumn).includes('+') &&
                  !sourceColumnSet.has(r.sourceColumn);
                const isInvalidCalc =
                  !!r.sourceColumn &&
                  String(r.sourceColumn).includes('+') &&
                  String(r.sourceColumn)
                    .split('+')
                    .map((p: string) => p.trim())
                    .filter(Boolean)
                    .some((p: string) => !sourceColumnSet.has(p));

                return (
                  <tr
                    key={r.id}
                    className={isInvalid || isInvalidCalc ? 'bg-amber-50/50' : undefined}
                  >
                    <td className="px-4 py-2">
                      <div className="space-y-1.5 min-w-[180px]">
                        <select
                          className={`input text-xs py-1.5 ${
                            isInvalid || isInvalidCalc ? 'border-amber-400' : ''
                          }`}
                          value={
                            isCustom
                              ? CUSTOM_VALUE
                              : r.sourceColumn && sourceColumnSet.has(r.sourceColumn)
                              ? r.sourceColumn
                              : r.sourceColumn
                              ? CUSTOM_VALUE
                              : ''
                          }
                          onChange={(e) => handleSourceSelect(r.id, e.target.value)}
                        >
                          <option value="">— Aucune (null) —</option>
                          {sourceColumns.map((col) => (
                            <option key={col} value={col}>
                              {col}
                            </option>
                          ))}
                          <option value={CUSTOM_VALUE}>⚡ Expression calculée…</option>
                        </select>

                        {(isCustom ||
                          (r.sourceColumn && !sourceColumnSet.has(r.sourceColumn))) && (
                          <input
                            className={`input text-xs font-mono py-1 ${
                              isInvalid || isInvalidCalc ? 'border-amber-400' : ''
                            }`}
                            value={r.sourceColumn || ''}
                            onChange={(e) => {
                              setCustomMode((m) => ({ ...m, [r.id]: true }));
                              updateRule(r.id, 'sourceColumn', e.target.value || null);
                            }}
                            placeholder="ex. First_Name + Last_Name"
                          />
                        )}

                        {(isInvalid || isInvalidCalc) && (
                          <p className="text-[10px] text-amber-700 flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            Colonne absente du fichier source
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{r.destinationColumn}</td>
                    <td className="px-4 py-2">
                      <select
                        className="input text-xs py-1.5"
                        value={transformKey(r.transformation)}
                        onChange={(e) => handleTransformSelect(r.id, e.target.value)}
                      >
                        {TRANSFORM_PRESETS.map((p) => (
                          <option key={p.key || 'none'} value={p.key}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2 text-xs capitalize">
                      {(r.matchType || '').replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-2 text-xs">{r.confidence}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2 border-t border-slate-100 text-[11px] text-slate-400">
          Concaténer : expression <code className="font-mono">A + B</code>. Séparer un nom
          complet : même colonne source + transform Split (1er / dernier mot).
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-secondary" onClick={handlePreview} disabled={working}>
          <Eye className="h-4 w-4" /> Preview
        </button>
        <button className="btn-secondary" onClick={handleSimulate} disabled={working}>
          <ClipboardList className="h-4 w-4" /> Simuler
        </button>
        <button className="btn-secondary" onClick={handleReport} disabled={working}>
          <FileText className="h-4 w-4" /> Rapport
        </button>
        <select
          className="input w-auto"
          value={format}
          onChange={(e) => setFormat(e.target.value)}
        >
          <option value="csv">CSV</option>
          <option value="xlsx">XLSX</option>
          <option value="json">JSON</option>
        </select>
        <button
          className="btn-primary"
          onClick={() => handleTransform(false)}
          disabled={working}
          title={`Score minimum requis : ${READINESS_EXPORT_MIN}/100`}
        >
          <Play className="h-4 w-4" /> {working ? 'Running…' : 'Transform & Export'}
        </button>
        {exportBlocked && (
          <button
            className="btn-danger text-xs"
            onClick={() => handleTransform(true)}
            disabled={working}
            title="Ignorer le seuil de préparation"
          >
            Forcer l&apos;export quand même
          </button>
        )}
        {softWarnings.length > 0 && (
          <span className="text-xs text-amber-700">
            {softWarnings.length} avertissement{softWarnings.length > 1 ? 's' : ''} — export
            autorisé
          </span>
        )}
      </div>

      
      {/* Simulation panel */}
      {simulation && (
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-brand-600" />
              Simulation de migration
            </h2>
            <div className="flex items-center gap-2">
              <span
                className={`text-2xl font-bold ${
                  simulation.readinessScore >= 80
                    ? 'text-green-600'
                    : simulation.readinessScore >= 55
                    ? 'text-amber-600'
                    : 'text-red-600'
                }`}
              >
                {simulation.readinessScore}/100
              </span>
              <span className="text-xs text-slate-500">
                readiness · export min. {READINESS_EXPORT_MIN}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-xs text-slate-500">Lignes source</p>
              <p className="text-lg font-bold">{simulation.totalSourceRows}</p>
            </div>
            <div className="bg-green-50 rounded-lg p-3">
              <p className="text-xs text-green-600">Valides</p>
              <p className="text-lg font-bold text-green-700">{simulation.validRows}</p>
            </div>
            <div className="bg-red-50 rounded-lg p-3">
              <p className="text-xs text-red-600">Erreurs</p>
              <p className="text-lg font-bold text-red-700">{simulation.errorRows}</p>
            </div>
            <div className="bg-amber-50 rounded-lg p-3">
              <p className="text-xs text-amber-600">Doublons</p>
              <p className="text-lg font-bold text-amber-700">{simulation.duplicateRows}</p>
            </div>
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-xs text-slate-500">Transformées</p>
              <p className="text-lg font-bold">{simulation.transformedRows}</p>
            </div>
          </div>

          {simulation.unmappedFields?.length > 0 && (
            <div className="text-sm">
              <p className="font-medium text-slate-700 mb-1">Champs non mappés</p>
              <p className="text-xs text-slate-500 font-mono">
                {simulation.unmappedFields.join(', ')}
              </p>
            </div>
          )}

          {simulation.recommendations?.length > 0 && (
            <div className="text-sm">
              <p className="font-medium text-slate-700 mb-1">Recommandations</p>
              <ul className="list-disc list-inside text-xs text-slate-600 space-y-0.5">
                {simulation.recommendations.map((r: string, i: number) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          {simulation.rejectedSamples?.length > 0 && (
            <div className="text-sm">
              <p className="font-medium text-red-700 mb-1">Échantillon d&apos;erreurs</p>
              <div className="overflow-x-auto max-h-40">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-slate-500">
                    <tr>
                      <th className="px-2 py-1">Ligne</th>
                      <th className="px-2 py-1">Colonne</th>
                      <th className="px-2 py-1">Valeur</th>
                      <th className="px-2 py-1">Erreur</th>
                    </tr>
                  </thead>
                  <tbody>
                    {simulation.rejectedSamples.slice(0, 15).map((e: any, i: number) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="px-2 py-1">{e.row}</td>
                        <td className="px-2 py-1 font-mono">{e.column}</td>
                        <td className="px-2 py-1 truncate max-w-[120px]">{String(e.value ?? '')}</td>
                        <td className="px-2 py-1 text-red-600">{e.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button className="btn-secondary text-xs" onClick={handleReport} disabled={working}>
              <FileText className="h-3.5 w-3.5" /> Générer rapport
            </button>
            <button className="btn-secondary text-xs" onClick={openHtmlReport} disabled={working}>
              Ouvrir rapport HTML / PDF
            </button>
          </div>
        </div>
      )}

      {/* Report summary */}
      {report && (
        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold flex items-center gap-2">
              <FileText className="h-5 w-5 text-brand-600" />
              {report.title}
            </h2>
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                report.summary?.status === 'ready'
                  ? 'bg-green-100 text-green-700'
                  : report.summary?.status === 'caution'
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-red-100 text-red-700'
              }`}
            >
              {report.summary?.status === 'ready'
                ? 'Prêt'
                : report.summary?.status === 'caution'
                ? 'Attention'
                : 'Bloqué'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Généré le{' '}
            {report.generatedAt
              ? new Date(report.generatedAt).toLocaleString()
              : '—'}
          </p>
          <div className="grid md:grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-slate-500">Source</p>
              <p className="font-medium">
                {report.source?.name} · qualité {report.source?.qualityScore ?? '—'}/100
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Destination</p>
              <p className="font-medium">{report.destination?.name || '—'}</p>
            </div>
          </div>
          {report.warnings?.length > 0 && (
            <ul className="text-xs text-amber-700 list-disc list-inside">
              {report.warnings.map((w: string, i: number) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          <button className="btn-secondary text-xs" onClick={openHtmlReport} disabled={working}>
            Imprimer / enregistrer en PDF
          </button>
        </div>
      )}

{preview && (
        <div className="card overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 font-semibold text-sm">
            Preview (before → after)
          </div>
          <div className="grid md:grid-cols-2 gap-0 divide-x divide-slate-100">
            <div className="overflow-x-auto p-3">
              <p className="text-xs font-medium text-slate-500 mb-2">Source sample</p>
              <pre className="text-[10px] bg-slate-50 p-2 rounded overflow-auto max-h-64">
                {JSON.stringify(preview.before?.slice(0, 5), null, 2)}
              </pre>
            </div>
            <div className="overflow-x-auto p-3">
              <p className="text-xs font-medium text-slate-500 mb-2">Transformed sample</p>
              <pre className="text-[10px] bg-green-50 p-2 rounded overflow-auto max-h-64">
                {JSON.stringify(preview.after?.slice(0, 5), null, 2)}
              </pre>
            </div>
          </div>
          {preview.errors?.length > 0 && (
            <div className="px-4 py-2 bg-red-50 text-xs text-red-700">
              {preview.errors.length} error(s) in sample
            </div>
          )}
        </div>
      )}

      {result && (
        <div className="card p-5 space-y-3">
          <h2 className="font-semibold flex items-center gap-2">
            <Download className="h-5 w-5 text-green-600" /> Transformation Complete
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-xs text-slate-500">Total rows</p>
              <p className="text-lg font-bold">{result.stats?.total}</p>
            </div>
            <div className="bg-green-50 rounded-lg p-3">
              <p className="text-xs text-green-600">Success</p>
              <p className="text-lg font-bold text-green-700">{result.stats?.success}</p>
            </div>
            <div className="bg-red-50 rounded-lg p-3">
              <p className="text-xs text-red-600">Errors</p>
              <p className="text-lg font-bold text-red-700">{result.stats?.errors}</p>
            </div>
            <div className="bg-brand-50 rounded-lg p-3 flex items-center">
              {result.downloadUrl && (
                <button
                  type="button"
                  className="btn-primary text-xs w-full justify-center"
                  onClick={async () => {
                    try {
                      await downloadFile(
                        result.downloadUrl,
                        result.filename || `export.${result.format || 'csv'}`
                      );
                    } catch (e: any) {
                      setError(e.message || 'Téléchargement échoué');
                    }
                  }}
                >
                  <Download className="h-3.5 w-3.5" /> Download ({(result.format || format || 'csv').toUpperCase()})
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
