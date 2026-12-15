import { useState, useEffect, useTransition } from 'react';
import {
  loadStudyManifest,
  loadStudyCaseViewer,
  filterStudyEntries,
  exportStudyCaseAsCsv,
  exportStudyCaseAsPng,
  type StudyManifestEntry,
  type StudyCategory,
  type StudySource,
} from './studyCatalog';
import {academyEntries} from './academy'
import { WaveMavenLibrary } from '../integrations/WaveMaven.tsx';
import type { ViewerCase } from '../cases';
import type { ClinicalContext } from '../ecg/context';
import type { WaveMavenSample } from '../integrations/waveMaven';

interface StudyLibraryProps {
  language: 'es' | 'en';
  builtInCases: ViewerCase[];
  onSelectCase: (item: ViewerCase, options?: { quizMode?: boolean; studyMeta?: StudyManifestEntry }) => void;
  onWaveAnalyze: (sample: WaveMavenSample) => void;
  onWaveExternalBridge?: (entry: {
    caseId: number;
    context: { es: string; en: string };
    diagnosis: { es: string; en: string };
    launchUrl: string;
    attribution: string;
  }) => void;
}

const categoryLabels: Record<StudyCategory, { es: string; en: string }> = {
  ischemia: { es: 'Isquemia / ST', en: 'Ischemia / ST' },
  arrhythmia: { es: 'Arritmias', en: 'Arrhythmias' },
  conduction: { es: 'Conducción', en: 'Conduction' },
  hypertrophy: { es: 'Hipertrofia / Eje', en: 'Hypertrophy / Axis' },
  repolarization: { es: 'QT / Repolarización', en: 'QT / Repolarization' },
  normal: { es: 'Normal', en: 'Normal' },
};

const sourceLabels: Record<StudySource, string> = {
  'ptb-xl': 'PTB-XL CC BY 4.0',
  ludb: 'LUDB CC BY 4.0',
  builtin: 'PTB / CardioEKG',
  simulation: 'Simulación',
};

const symptomLabels: Record<string, { es: string; en: string }> = {
  'chest-pain': { es: 'dolor torácico', en: 'chest pain' },
  dyspnea: { es: 'disnea', en: 'dyspnea' },
  syncope: { es: 'síncope', en: 'syncope' },
  palpitations: { es: 'palpitaciones', en: 'palpitations' },
  none: { es: 'asintomático', en: 'asymptomatic' },
};

function formatDemographics(ctx: ClinicalContext, language: 'es' | 'en'): string {
  const es = language === 'es';
  const parts: string[] = [];
  if (typeof ctx.ageYears === 'number') parts.push(`${ctx.ageYears} ${es ? 'años' : 'yrs'}`);
  if (ctx.sexAtBirth === 'female') parts.push(es ? 'Femenino' : 'Female');
  else if (ctx.sexAtBirth === 'male') parts.push(es ? 'Masculino' : 'Male');
  const syms = (ctx.symptoms ?? []).map(s => symptomLabels[s]?.[language] ?? s).filter(Boolean);
  if (syms.length) parts.push(syms.join(', '));
  return parts.join(' · ');
}

function builtInToEntry(bc: ViewerCase, idx: number): StudyManifestEntry {
  const category: StudyCategory =
    bc.pattern === 'af'
      ? 'arrhythmia'
      : bc.pattern === 'rbbb' || bc.pattern === 'lbbb'
        ? 'conduction'
        : 'normal';
  const source: StudySource = bc.origin === 'simulation' ? 'simulation' : 'builtin';
  return {
    id: bc.id || `builtin-${idx}`,
    source,
    recordId: bc.id || `builtin-${idx}`,
    attribution: bc.attribution || {
      es: bc.origin === 'simulation' ? 'Simulación fisiológica · CardioEKG' : 'Registro clínico integrado · CardioEKG',
      en: bc.origin === 'simulation' ? 'Physiological simulation · CardioEKG' : 'Built-in clinical record · CardioEKG',
    },
    sourceUrl: bc.sourceUrl || 'https://physionet.org/',
    licenseUrl: bc.licenseUrl || 'https://creativecommons.org/licenses/by/4.0/',
    category,
    difficulty: 'basic',
    title: bc.title || {
      es: bc.origin === 'simulation' ? `Simulación docente (${bc.pattern.toUpperCase()})` : `Caso clínico ${idx + 1}`,
      en: bc.origin === 'simulation' ? `Teaching simulation (${bc.pattern.toUpperCase()})` : `Clinical case ${idx + 1}`,
    },
    summary: {
      es: bc.origin === 'simulation'
        ? 'Señal de 12 derivaciones generada algebraicamente (I + III = II) para práctica interactiva.'
        : 'Registro clínico real integrado de 12 derivaciones calibrado a 250 Hz.',
      en: bc.origin === 'simulation'
        ? '12-lead algebraically consistent signal (I + III = II) for interactive study.'
        : 'Built-in 12-lead real clinical recording calibrated at 250 Hz.',
    },
    clinicalVignette: {
      es: bc.origin === 'simulation'
        ? 'Trazado docente para explorar morfología, eje, intervalos y conducción en 3D.'
        : 'Registro clínico disponible sin conexión en CardioEKG para lectura sistemática.',
      en: bc.origin === 'simulation'
        ? 'Teaching tracing to explore morphology, axis, intervals, and 3D conduction.'
        : 'Offline-ready clinical recording in CardioEKG for systematic reading.',
    },
    clinicalContext: bc.clinicalContext,
    teachingPoints: {
      es: ['Explora derivaciones individuales y vista 4×3', 'Compara medidas calculadas con guías'],
      en: ['Explore single leads and 4×3 grid view', 'Compare computed intervals with guidelines'],
    },
    expectedPattern: bc.pattern || 'indeterminate',
    searchKeywords: `${bc.id} ${bc.pattern} ${bc.origin} ${bc.title?.es ?? ''} ${bc.title?.en ?? ''}`,
    sampleRate: 250,
  };
}

export function StudyLibrary({
  language,
  builtInCases,
  onSelectCase,
  onWaveAnalyze,
  onWaveExternalBridge,
}: StudyLibraryProps) {
  const es = language === 'es';
  const [entries, setEntries] = useState<StudyManifestEntry[]>([]);
  const [page,setPage]=useState(0)
  const [scope,setScope]=useState('all')
  const [bank,setBank]=useState<StudyManifestEntry[]>([])
  const [bankError,setBankError]=useState(false)
  useEffect(()=>{
    let active=true
    fetch('./academy/index.json',{credentials:'omit'}).then(res=>res.json()).then(rows=>{if(active)setBank(academyEntries(rows))}).catch(()=>{if(active)setBankError(true)})
    return ()=>{active=false}
  },[])
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [source, setSource] = useState<string>('all');
  const [quizMode, setQuizMode] = useState(false);
  const [activeTab, setActiveTab] = useState<'open' | 'wave'>('open');
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    void loadStudyManifest().then(manifest => {
      if (!active) return;
      const builtInEntries = (builtInCases || []).map(builtInToEntry);
      setEntries([...manifest, ...builtInEntries]);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [builtInCases]);

  useEffect(()=>setPage(0),[query,category,source,scope])
  const filtered = filterStudyEntries(scope==='guided'?bank.filter(x=>x.guided):scope==='bank'?bank:[...entries,...bank], query, category, source);
  const last=Math.max(0,Math.ceil(filtered.length/12)-1)
  const current=Math.min(page,last)
  function goToPage(index:number){
    setPage(Math.max(0,Math.min(last,index)))
    const anchor=document.querySelector('.study-controls')
    if(anchor && anchor.getBoundingClientRect().bottom<0)anchor.scrollIntoView({block:'start'})
  }
  const controls=<div className="academy-nav case-pager">
   <button className="button" disabled={!current} onClick={()=>goToPage(current-1)}>{es?'Anterior':'Previous'}</button>
   <label>
     <select aria-label={es?'Ir a la página':'Go to page'} disabled={!last} value={current} onChange={e=>goToPage(Number(e.target.value))}>
       {Array.from({length:last+1},(_,i)=><option key={i} value={i}>{i+1} / {last+1}</option>)}
     </select>
   </label>
   <span aria-live="polite">{filtered.length} {es?'casos':'cases'}</span>
   <button className="button" disabled={current===last} onClick={()=>goToPage(current+1)}>{es?'Siguiente':'Next'}</button>
   <button className="button" disabled={!filtered.length||!!exportingId} onClick={()=>void handleSelect(filtered[Math.floor(Math.random()*filtered.length)])}>{es?'Caso al azar':'Random case'}</button>
  </div>

  async function handleSelect(entry: StudyManifestEntry) {
    setExportingId(entry.id);
    setLoadError('');
    try {
      const foundBuiltIn = (builtInCases || []).find(bc => bc.id === entry.id);
      if (foundBuiltIn) {
        onSelectCase(foundBuiltIn, { quizMode, studyMeta: entry });
      } else {
        const viewerCase = await loadStudyCaseViewer(entry, language);
        onSelectCase(viewerCase, { quizMode, studyMeta: entry });
      }
    } catch (caught) {
      setLoadError(
        caught instanceof Error
          ? caught.message
          : es
            ? 'No se pudo cargar este caso clínico.'
            : 'Could not load this clinical case.'
      );
    } finally {
      setExportingId(null);
    }
  }

  async function resolveCase(entry: StudyManifestEntry) {
    const foundBuiltIn = (builtInCases || []).find(bc => bc.id === entry.id);
    return foundBuiltIn ?? (await loadStudyCaseViewer(entry, language));
  }

  async function handleDownloadCsv(entry: StudyManifestEntry, e: React.MouseEvent) {
    e.stopPropagation();
    const viewerCase = await resolveCase(entry);
    const blob = exportStudyCaseAsCsv(viewerCase);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${entry.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleDownloadPng(entry: StudyManifestEntry, e: React.MouseEvent) {
    e.stopPropagation();
    const viewerCase = await resolveCase(entry);
    const blob = await exportStudyCaseAsPng(viewerCase, language);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${entry.id}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="study-library" aria-label={es ? 'Biblioteca interactiva de casos ECG' : 'Interactive ECG Study Library'}>
      <div className="study-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'open'}
          className={`button ${activeTab === 'open' ? 'button--primary' : 'button--subtle'}`}
          onClick={() => setActiveTab('open')}
        >
          {es ? `Interactivos` : `Interactive cases`}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'wave'}
          className={`button ${activeTab === 'wave' ? 'button--primary' : 'button--subtle'}`}
          onClick={() => setActiveTab('wave')}
        >
          {es ? 'Wave-Maven' : 'Wave-Maven'}
        </button>
      </div>

      {activeTab === 'wave' ? (
        <div className="wave-maven-section">
          <p className="analysis-muted">
            {es
              ? 'Los 6 casos locales de Wave-Maven se abren en CardioEKG; para los demás casos externos puedes abrir el enlace y soltar o pegar el GIF directamente en CardioEKG.'
              : '6 bundled Wave-Maven cases open locally; for external entries you can open the source link and paste or drop the GIF straight into CardioEKG.'}
          </p>
          <WaveMavenLibrary language={language} onAnalyze={onWaveAnalyze} onAnalyzeExternal={onWaveExternalBridge} />
        </div>
      ) : (
        <>

          <div className="study-controls">
            <div className="search-box">
              <label htmlFor="study-search">{es ? 'Buscar por diagnóstico, hallazgo, derivación o fuente' : 'Search by diagnosis, finding, lead, or dataset'}</label>
              <input
                id="study-search"
                type="search"
                value={query}
                onChange={e => startTransition(() => setQuery(e.target.value))}
                placeholder={es ? 'Ej. QT largo, WPW, V1…' : 'E.g. STEMI, WPW, long QT, LBBB, AFib, PTB-XL…'}
              />
            </div>

            <details className="case-filters">
              <summary>{es?'Filtros':'Filters'}{(scope!=='all'||category!=='all'||source!=='all')?' •':''}</summary>
              <div>
          <div className="academy-nav">
          {['all','bank','guided'].map((s,i)=><button className="button" key={s} aria-pressed={scope===s} onClick={()=>setScope(s)}>{(es?['Todos','Academia · '+bank.length,'Guiados · '+bank.filter(x=>x.guided).length]:['All','Academy · '+bank.length,'Guided · '+bank.filter(x=>x.guided).length])[i]}</button>)}
          {bankError&&<span role="alert">{es?'Banco no disponible. Recarga para reintentar.':'Bank unavailable. Reload to retry.'}</span>}
          </div>
            <div className="filter-group">
              <label htmlFor="category-select">{es ? 'Categoría' : 'Category'}</label>
              <select id="category-select" value={category} onChange={e => setCategory(e.target.value)}>
                <option value="all">{es ? 'Todos los casos' : 'All categories'}</option>
                {(Object.keys(categoryLabels) as StudyCategory[]).map(cat => (
                  <option key={cat} value={cat}>{categoryLabels[cat][language]}</option>
                ))}
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="source-select">{es ? 'Fuente' : 'Source'}</label>
              <select id="source-select" value={source} onChange={e => setSource(e.target.value)}>
                <option value="all">{es ? 'Todas las fuentes' : 'All sources'}</option>
                <option value="ptb-xl">PTB-XL CC BY 4.0</option>
                <option value="ludb">LUDB CC BY 4.0</option>
                <option value="builtin">{es ? 'Integrados CardioEKG' : 'CardioEKG built-in'}</option>
                <option value="simulation">{es ? 'Simulaciones' : 'Simulations'}</option>
              </select>
            </div>

              </div>
            </details>
            <div className="quiz-toggle-container">
              <label className="toggle-label" htmlFor="quiz-mode-toggle">
                <input
                  id="quiz-mode-toggle"
                  type="checkbox"
                  checked={quizMode}
                  onChange={e => setQuizMode(e.target.checked)}
                />
                <span className="toggle-text">
                  {es ? 'Autoevaluación' : 'Hide diagnosis'}
                </span>
              </label>
              <small className="sr-only">
                {quizMode
                  ? es ? 'Oculta título y diagnóstico hasta revelarlos en el Cardioscopio.' : 'Hides title and diagnosis until revealed inside the Cardioscope.'
                  : es ? 'Modo estudio con diagnóstico visible.' : 'Standard study mode with visible diagnosis.'}
              </small>
            </div>
          </div>

          {loadError && <p className="ecg-r-error" role="alert">{loadError}</p>}

          {controls}
          {loading ? (
            <p className="study-loading" role="status">{es ? 'Cargando casos clínicos interactivos…' : 'Loading interactive clinical cases…'}</p>
          ) : filtered.length === 0 ? (
            <p className="study-empty">{es ? 'No hay coincidencias con ese filtro. Prueba otra palabra clave en español o inglés.' : 'No cases matched this filter. Try another Spanish or English keyword.'}</p>
          ) : (
            <div className="study-grid">
              {filtered.slice(current*12,current*12+12).map((entry,index) => {
                const demoText = entry.clinicalContext ? formatDemographics(entry.clinicalContext, language) : '';
                return (
                  <article key={entry.id} className="card study-card">
                    <div className="study-card-badges">{entry.guided&&<span className="tag">{es?"Guiado":"Guided"}</span>}
                      <span className={`tag tag--${entry.source}`}>{sourceLabels[entry.source]}</span>
                      <span className={`tag tag--diff tag--${entry.difficulty}`}>
                        {entry.difficulty === 'basic' ? (es ? 'Básico' : 'Basic') : entry.difficulty === 'intermediate' ? (es ? 'Intermedio' : 'Intermediate') : (es ? 'Avanzado' : 'Advanced')}
                      </span>
                      </div>

                    <h3>{es?'Caso ':'Case '}{current*12+index+1}</h3>
                    <p className="study-vignette">{entry.clinicalVignette[language]}</p>

                    {demoText && <div className="study-context-pill">{demoText}</div>}

                    <div className="study-actions">
                      <button
                        type="button"
                        className="button button--primary"
                        disabled={exportingId === entry.id}
                        onClick={() => void handleSelect(entry)}
                      >
                        {exportingId === entry.id ? (es ? 'Abriendo…' : 'Opening…') : (es ? 'Analizar con CardioEKG' : 'Analyze with CardioEKG')}
                      </button>
                      <button
                        type="button"
                        className="button button--subtle"
                        onClick={e => void handleDownloadPng(entry, e)}
                        title={es ? 'Descargar hoja PNG (4×3 + tira II) para probar subida' : 'Download 4×3 + rhythm strip PNG sheet for upload testing'}
                      >
                        PNG
                      </button>
                      <button
                        type="button"
                        className="button button--subtle"
                        onClick={e => void handleDownloadCsv(entry, e)}
                        title={es ? 'Descargar señales CSV' : 'Download waveform CSV'}
                      >
                        CSV
                      </button>
                    </div>
                    <small className="study-attribution">{entry.attribution[language]}</small>
                  </article>
                );
              })}
            </div>
          )}
          {filtered.length>12&&controls}
        </>
      )}
    </section>
  );
}
