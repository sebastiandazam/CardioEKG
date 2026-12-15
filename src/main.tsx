import {AcademyReading,useAcademyModel} from './study/AcademyReading'
import {names as academyNames} from './study/academyModel'
import {LiveReferences} from './integrations/LiveReferences'
import {blindCase,compareLabels} from './study/independent'
import {checkRate} from './ecg/signalSupport'
import { GlossarySearch } from './terms/GlossarySearch'
import { version as appVersion } from '../package.json'
import {PreexcitationPanel} from './ecg/PreexcitationPanel';
import {ClinicalDisclaimer} from './ClinicalDisclaimer';
import { PresumptivePanel } from './ecg/knowledge/PresumptivePanel';
import { DiagnosisList, ReviewOverview } from './ecg/ReviewOverview';
import { MultiLeadGrid } from './ecg/MultiLeadGrid';
import { InteractiveCalipers } from './ecg/InteractiveCalipers';
import {initialSession,sessionReducer,pageFromHash} from './navigation/session';
import type {Page} from './navigation/session';
import { ClinicalContextForm } from './ecg/ClinicalContextForm';
import type {ClinicalContext} from './ecg/context';
import {makeAnalysisPrompt} from './ecg/evidencePrompt';
import {sanitizeContextForExternal,scrubPhiText} from './privacy/hipaa';
import {TrainingStatus} from './ecg/TrainingStatus';
import {assessComparability} from './ecg/provenance';
import {analyzeCase} from './ecg/analyze';
import {AnalysisPanel} from './ecg/AnalysisPanel';

import type {WaveMavenSample} from './integrations/waveMaven';
import {BioDigitalPanel} from './integrations/BioDigital';
import {OpenEvidencePanel} from './integrations/OpenEvidence';

import {usePythonAnalysis} from './ecg/usePythonAnalysis';
import {PythonStatus} from './ecg/PythonStatus';
import type {CaseAnalysis} from './ecg/analysisTypes';
import {measurementReason} from './ecg/estimate';
import {teachingCycle} from './anatomy/activation';
import { Component, Fragment, lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { getEvidence, getManagement, type FindingId } from './evidence'
import { LanguageContext, strings, useLanguage, type Language } from './locale'
import { leads, simulations, type Lead, type Marker, type Phase, type ViewerCase } from './cases'
import { clinicalCases } from './clinical'
import { GitHubMark, Icon, type IconName } from './icons'
import { Landing } from './landing/Landing'
import { Intake, SafetyReminder, type IntakeAnswers } from './intake/Intake'
import { ExpressIntake, defaultExpressIntake } from './intake/ExpressIntake'
import type { StudyManifestEntry } from './study/studyCatalog'
import { Terms, TermsEnabled } from './terms/context'
import { Trace } from './Trace'
import type { ResearchCase } from './research/ResearchCapture'
import './style.css'
import './redesign.css'
import './brand.css'
import './workspace.css'
import './controls.css'
import './evolution.css'
import './academy.css'
import './reading.css'
import './interface.css'
import './glass.css'
import './review.css'
import './studyControls.css'
import './integrations/medicalAI.css'
import {CrossCheck} from './ecg/CrossCheck'
import {FormulaReview} from './ecg/FormulaReview'
import { BrandLogo } from './BrandLogo'

const researchEnabled = import.meta.env.MODE === 'research' && import.meta.env.VITE_APPROVED_RESEARCH === '1'
const Capture = lazy(() => import('./research/install').then(module => ({
  default: (props: Omit<Parameters<typeof module.ResearchCapture>[0], 'approvedModel'>) =>
    <module.ResearchCapture {...props} approvedModel={researchEnabled ? module.approvedModel : undefined}/>,
})))
const StudyLibrary = lazy(() => import('./study/StudyLibrary').then(module => ({ default: module.StudyLibrary })));

const Heart3D = lazy(() => import('./anatomy/Heart3D').then(module => ({ default: module.Heart3D })))
type ExternalBridgeRef = { caseId: number; context: { es: string; en: string }; diagnosis: { es: string; en: string }; launchUrl: string; attribution: string }

class LazyErrorBoundary extends Component<
  { language: Language; onHome?: () => void; resetKey?: string | number; children: ReactNode },
  { hasError: boolean; retryCount: number }
> {
  state = { hasError: false, retryCount: 0 }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidUpdate(prevProps: { resetKey?: string | number }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false })
    }
  }

  render() {
    if (this.state.hasError) {
      const es = this.props.language === 'es'
      return (
        <div className="card lazy-error" role="alert">
          <p>{es ? 'No se pudo cargar este módulo en este momento. Comprueba la conexión e inténtalo de nuevo.' : 'Could not load this module right now. Check your connection and try again.'}</p>
          <div className="lazy-error-actions">
            <button
              type="button"
              className="button button--primary"
              onClick={() => this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }))}
            >
              {es ? 'Reintentar' : 'Retry'}
            </button>
            <button
              type="button"
              className="button button--subtle"
              onClick={() => {
                this.setState({ hasError: false })
                if (this.props.onHome) this.props.onHome()
                else window.location.hash = '#home'
              }}
            >
              {es ? 'Volver al inicio' : 'Return home'}
            </button>
          </div>
        </div>
      )
    }
    return <Fragment key={this.state.retryCount}>{this.props.children}</Fragment>
  }
}

type ViewerSnapshot={longSelected?:boolean;lead:Lead;cursor:number;context:ClinicalContext}
const ui = {
  es: {
    start: 'Analizar ECG', examples: 'Casos', terms: 'Glosario', heart: 'Anatomía cardíaca 3D',
    reference: 'Modelo de referencia', loadingModel: 'Cargando modelo 3D…', review: 'Revisión del ECG',
    practice: 'ECG revisado', caseContext: 'Contexto del trazado',
    indications: { rhythm: 'Palpitaciones o sospecha de arritmia', symptoms: 'Otros síntomas', followUp: 'Control o seguimiento', other: 'Motivo sin especificar' },
    settings: { outpatient: 'Consulta ambulatoria', hospital: 'Urgencias u hospitalización', unknown: 'Entorno sin especificar' },
  },
  en: {
    start: 'Analyze ECG', examples: 'Cases', terms: 'Glossary', heart: '3D Cardiac Anatomy',
    reference: 'Reference anatomy', loadingModel: 'Loading the 3D model…', review: 'ECG Review',
    practice: 'Reviewed ECG', caseContext: 'Recording context',
    indications: { rhythm: 'Palpitations or suspected arrhythmia', symptoms: 'Other symptoms', followUp: 'Routine check or follow-up', other: 'Reason unspecified' },
    settings: { outpatient: 'Outpatient clinic', hospital: 'Emergency or inpatient care', unknown: 'Setting unspecified' },
  },
}
const catalog = [...clinicalCases, ...simulations]
const labels = ['0', '1', '2', '3', '4', '5']
const phases: Phase[] = ['p', 'qrs', 't']

function Origin({ item }: { item: ViewerCase }) {
  const { copy, language } = useLanguage()
  if (item.origin === 'clinical') return <span className="tag tag--green"><span/> {copy.clinical}</span>
  if (item.origin === 'research') return <span className="tag tag--green"><span/> {researchEnabled ? copy.privateCase : ui[language].practice}</span>
  return <span className="tag"><span/> {copy.simulation}</span>
}

function SourceLinks({ ids }: { ids: readonly string[] }) {
  const { language } = useLanguage()
  const { sources } = getEvidence(language)
  return <div className="source-links">{ids.map(id => {
    const source = sources.find(entry => entry.id === id)
    return source && <a key={id} href={source.url} target="_blank" rel="noreferrer">{source.id === "liquid-glass" && <GitHubMark/>}{source.name}<Icon name="external"/></a>
  })}</div>
}

function Evidence({analysis, context, recordingContext, localMode, enableExternal}: {
  enableExternal:()=>void;
  analysis: CaseAnalysis;
  context?: ClinicalContext;
  recordingContext?: string;

  localMode: boolean;
}) {
  const {language} = useLanguage()
  const prompt = makeAnalysisPrompt(analysis, language, {...context, freeText: undefined}, recordingContext)
  return <OpenEvidencePanel enableExternal={enableExternal} language={language} prompt={makeAnalysisPrompt(analysis,language,{...context,freeText:undefined},recordingContext,true)} comparison={prompt} localMode={localMode}
    />
}

function Management({ item,analysis }: { item: ViewerCase;analysis:CaseAnalysis }) {
  const { language, copy } = useLanguage()
  const observed:FindingId=analysis.findings.some(f=>f.id==='rbbb-morphology')?'rbbb':analysis.findings.some(f=>f.id==='lbbb-morphology')?'lbbb':analysis.findings.some(f=>f.id==='sinus-compatible')?'sinus':'indeterminate'
  const guidance = getManagement(observed, language)
  const screening = analysis.screening
  const primary = analysis.presumptive?.primary
  const rawSteps = [
    ...(primary?.nextSteps ? [primary.nextSteps[language]] : []),
    ...(screening?.triage.immediateActions.map(a => a[language]) ?? []),
    ...(screening?.scales.filter(s => s.applicability === 'indicated' && (s.riskLevel === 'high' || s.riskLevel === 'positive' || s.riskLevel === 'moderate')).map(s => s.recommendation[language]) ?? []),
  ]
  const steps = rawSteps.filter((s, i, all) => !!s && all.indexOf(s) === i)
  const displaySteps = steps.length ? steps : guidance.initialSteps
  const urgentText = screening?.triage.redFlags.length
    ? screening.triage.redFlags.map(r => r[language]).join(' ')
    : screening?.triage.level === 'emergent' || screening?.triage.level === 'urgent'
      ? `${screening.triage.rationale[language]} ${guidance.urgent}`
      : guidance.urgent
  const sourceIds = Array.from(new Set([
    ...guidance.sourceIds,
    ...(screening?.triage.sourceIds ?? []),
    ...(screening?.scales.filter(s => s.applicability === 'indicated').map(s => s.referenceId) ?? []),
  ]))
  return <section id="presumptive-diagnosis" className="card management" aria-labelledby="management-heading" tabIndex={-1}>
    <div className="management-top">
      <span className="heading-icon"><Icon name="info"/></span>
      <div><h2 id="management-heading">{language==='es'?'Conducta sugerida':'Suggested next steps'}</h2>
        {screening && <p className="management-scope"><strong>{screening.triage.label[language]}</strong></p>}
      </div>
    </div>
    <div className="management-grid">
      <div><h3>{copy.initialManagement}</h3><ul>{displaySteps.map(step => <li key={step}><Terms>{step}</Terms></li>)}</ul></div>
      <div className="urgent-care"><h3>{copy.urgentEvaluation}</h3><p><Terms>{urgentText}</Terms></p></div>
    </div>
    <details className="management-sources"><summary>{copy.clinicalEvidence}</summary><SourceLinks ids={sourceIds}/></details>
  </section>
}

function Viewer({ item, onHome, onDiscard, intake,snapshot,onSnapshot, enableExternal, quizMode, studyMeta, localMode }: { item: ViewerCase; enableExternal:()=>void; localMode: boolean; onHome?: () => void; onDiscard?: () => void; intake: IntakeAnswers | null;snapshot?:ViewerSnapshot;onSnapshot?:(value:ViewerSnapshot)=>void; quizMode?: boolean; studyMeta?: StudyManifestEntry }) {
  const { language, copy } = useLanguage()
  const [activeTab, setActiveTab] = useState<'summary' | 'diagnosis' | 'context' | 'overview' | 'details' | 'evidence' | 'report'>(quizMode?'summary':'overview')
  const [quizRevealed, setQuizRevealed] = useState(false)
  useEffect(() => { setQuizRevealed(false);setActiveTab(quizMode?'summary':'overview') }, [item.id, quizMode])
  const [attempt,setAttempt]=useState("")
  const isAcademy=!!studyMeta?.id.startsWith('academy-')&&item.id===studyMeta.id&&item.origin==='clinical'
  const ranking=useAcademyModel(item,isAcademy)
  const maskQuiz = !!quizMode && !quizRevealed
  const [context,setContext]=useState<ClinicalContext>(snapshot?.context??item.clinicalContext??{})
  const [axisConfirmed,setAxisConfirmed]=useState(item.captureProvenance?.userConfirmedComparable??false)
  const [manualWindows,setManualWindows]=useState<ViewerCase['measurementWindows']>(undefined)
  const mergedWindows=useMemo(()=>manualWindows?{...item.measurementWindows,...manualWindows}:item.measurementWindows,[item.measurementWindows,manualWindows])
  const engineItem=useMemo(()=>({...item,measurementWindows:mergedWindows,...(axisConfirmed||manualWindows?{pythonAnalysis:undefined}:{}),...(axisConfirmed?{captureProvenance:{commonRecording:true,commonCalibration:true,timing:'unknown' as const,...item.captureProvenance,userConfirmedComparable:true}}:{})}),[item,axisConfirmed,manualWindows,mergedWindows])
  const pythonState=usePythonAnalysis(engineItem)
  const analysisItem=useMemo(()=>({...engineItem,measurementEngine:'python' as const,pythonAnalysis:pythonState.result,clinicalContext:context}),[engineItem,pythonState.result,context])
  const comparison=useMemo(()=>assessComparability(analysisItem.traces,analysisItem.captureProvenance,analysisItem.synchronized,pythonState.result?.estimate.leadDetails??null),[analysisItem])
  const analysis=useMemo(()=>analyzeCase(analysisItem),[analysisItem])
  const recordingContext=intake?`${ui[language].indications[intake.indication]}; ${ui[language].settings[intake.setting]}; ${language==='es'?'signos de alarma declarados':'reported warning signs'}: ${intake.safety==='clear'?'no':intake.safety==='urgent'?(language==='es'?'sí':'yes'):(language==='es'?'no se sabe':'unknown')}`:undefined
  const resolved={...item.measurements,...Object.fromEntries(analysis.measurements.map(m=>[m.key,m.value]))}

  const [visitedEvidence,setVisitedEvidence]=useState(false)
  useEffect(()=>{if(activeTab==='evidence')setVisitedEvidence(true)},[activeTab])

  const [includeReportNote,setIncludeReportNote]=useState(false);
  const [detailedReport,setDetailedReport]=useState(false);
  useEffect(()=>setIncludeReportNote(false),[context.freeText]);
  const [reportBusy,setReportBusy]=useState(false),[reportError,setReportError]=useState('')
  async function download(){if(reportBusy||pythonState.status!=='ready')return;setReportBusy(true);setReportError('');try{const module=await import('./report/report');const safeAnalysisItem=localMode?{...analysisItem,clinicalContext:sanitizeContextForExternal(analysisItem.clinicalContext,language)}:analysisItem;await module.downloadReport({...safeAnalysisItem,measurements:resolved,externalEvidence:undefined},analysis,language,{detailed:detailedReport,includeFreeText:includeReportNote,includeExternalEvidence:false,academyPrediction:isAcademy&&ranking?.length?academyNames[ranking[0]][es?0:1]:undefined});setIncludeReportNote(false);}catch{setReportError(language==='es'?'No se pudo generar el informe en este dispositivo. Conserva el caso y vuelve a intentar.':'Could not generate the report on this device. Keep the case and retry.');}finally{setReportBusy(false);}}
  function serializeTrace(t: ViewerCase['rhythmTrace'] | undefined){
    if(!t||!t.mv?.length||!(t.seconds>0))return null;
    return {
      seconds:t.seconds,
      sampleRateHz:Number((t.mv.length/t.seconds).toFixed(3)),
      samples:t.mv.length,
      mv:Array.from(t.mv,v=>(Number.isFinite(v)?v:0)),
    };
  }
  function exportAnonymousJson(){
    const safeCtx=sanitizeContextForExternal(context,language);
    const {freeText: _omitFreeText, ...structuredContext}=safeCtx??{};
    const serializedTraces=Object.fromEntries(leads.flatMap(l=>{const s=serializeTrace(item.traces[l]);return s?[[l,s]]:[];}));
    const serializedRhythmTrace=serializeTrace(item.rhythmTrace);
    const payload={
      schemaVersion:1,
      appVersion:'v' + appVersion,
      freeTextOmitted: true,
      exportedYear:new Date().getUTCFullYear(),
      language,
      engine:pythonState.result?.engine??analysisItem.measurementEngine??'unknown',
      pattern:item.pattern,
      measurements:analysis.measurements.map(m=>({key:m.key,value:m.value,unit:m.unit,status:m.status,confidence:m.confidence,sourceLeads:m.sourceLeads})),
      clinicalContext:structuredContext,
      presumptive:analysis.presumptive??null,
      traces:serializedTraces,
      rhythmTrace:serializedRhythmTrace,
    };
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download=`cardioekg-${item.id||'caso'}.json`;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const finding = getEvidence(language).findings[item.pattern]
  const availableDefaultLead=(item.rhythmLead&&item.traces[item.rhythmLead]?item.rhythmLead:leads.find(l=>item.traces[l])??'I') as Lead
  const [longSelected,setLongSelected]=useState(snapshot?.longSelected??!!item.rhythmTrace);
  const [lead, setLead] = useState<Lead>(snapshot?.lead??availableDefaultLead)
  const [cursor, setCursor] = useState(() => {
    if(snapshot)return snapshot.cursor
    const qrs = item.markers?.find(marker => marker.phase === 'qrs')
    return qrs ? (qrs.start + qrs.end) / 2 : 0
  })
  const [playing, setPlaying] = useState(false)
  const [toolsOpen,setToolsOpen]=useState(false)
  const [viewMode, setViewMode] = useState<'single' | 'grid'>(leads.every(l=>item.traces[l]) && !window.matchMedia('(max-width: 640px)').matches?'grid':'single')
  const [gainMmMv, setGainMmMv] = useState<5 | 10 | 20 | 'auto'>('auto')
  const [calipersEnabled, setCalipersEnabled] = useState(false)
  const [caliperT1, setCaliperT1] = useState(0.4)
  const [caliperT2, setCaliperT2] = useState(0.56)
  const [caliperPickMode, setCaliperPickMode] = useState<'seek' | 't1' | 't2'>('seek')
  const [caliperRefMv, setCaliperRefMv] = useState<number | null>(null)
  const [teachingEnabled,setTeachingEnabled]=useState(false)
  const [teachingPattern,setTeachingPattern]=useState<string>('unassigned')
  const [showBounds,setShowBounds]=useState(false)
  const [manualPhase, setManualPhase] = useState<Phase | null>(null)
  const [speed, setSpeed] = useState(1)
  const tabsRef = useRef<HTMLElement>(null)
  const trace = longSelected?item.rhythmTrace:item.traces[lead]
  const duration = trace?.seconds ?? 0
  const [syncWithEcg, setSyncWithEcg] = useState(true)
  const annotated = longSelected?analysis.rhythmAnalysis?.markers:analysis.leads.find(l=>l.lead===lead)?.markers ?? item.markersByLead?.[lead] ?? item.markers
  const markers = annotated?.length && syncWithEcg && !teachingEnabled ? annotated : undefined
  const active: Marker | null = markers?.find(marker => marker.start <= cursor && marker.end >= cursor) ?? null
  const [span,setSpan]=useState(()=>window.matchMedia('(max-width: 640px)').matches?2.5:5)
  const windowLength = duration > 0 ? Math.min(duration, span) : span
  const es=language==='es'
  const ready=pythonState.status==='ready'
  const reading=ready?analysis.systematic:undefined
  const consistency=checkRate(analysis.leads,resolved.rateBpm,item.synchronized&&!item.rhythmTrace)
  const match=isAcademy?(ranking?.length&&studyMeta?.referenceCode?(ranking[0]===studyMeta.referenceCode?'same':'different'):'unknown'):studyMeta?compareLabels(analysis.presumptive?.resolution!=='insufficient-to-differentiate'&&analysis.presumptive?.primary?.status==='met'?analysis.presumptive.primary.name[language]:undefined,studyMeta.title[language]):'unknown'
  const evaluated=analysis.leads.filter(l=>l.status==='evaluated')
  const unavailable=leads.filter(l=>!evaluated.some(x=>x.lead===l))
  const critical=reading?.sections.flatMap(s=>s.statements).filter(s=>s.urgent)??[]
  useEffect(()=>{if(activeTab!=='summary')setPlaying(false)},[activeTab])
  const from = Math.max(0, Math.min(Math.floor(cursor / windowLength) * windowLength, duration - windowLength))
  const teaching=teachingCycle(cursor,resolved.rateBpm,teachingPattern)
  const teachingPlayback=teachingEnabled
  const syncLabel = teachingPlayback ? (es?'Secuencia docente independiente del ECG':'Teaching sequence independent of ECG')
    : !annotated?.length ? (es?'Sin marcas para sincronizar esta derivación · vista manual':'No timing markers for this lead · manual view')
    : !syncWithEcg ? (es?'Vista manual':'Manual view')
    : item.automaticMarkers ? (es?'Activación según las marcas estimadas del ECG':'Activation follows estimated ECG markers')
    : (es?'Activación según las marcas del ECG':'Activation follows ECG markers')
  const activePhase = teachingPlayback ? teaching.phase : markers?.length ? active?.phase ?? null : manualPhase
  const phaseProgress = teachingPlayback ? teaching.progress : active ? (cursor - active.start) / (active.end - active.start) : 0.73
  useEffect(()=>{onSnapshot?.({lead,cursor,context,longSelected})},[lead,cursor,context,longSelected,onSnapshot])
  const timeline = useRef(cursor)
  useEffect(() => { timeline.current = cursor }, [cursor])
  useEffect(() => {
    if (!playing || !duration) return
    let frame = 0
    let previous = 0
    const render = (now: number) => {
      if (previous) {
        timeline.current = (timeline.current + Math.min((now - previous) / 1000, 0.1) * speed) % duration
        setCursor(timeline.current)
      }
      previous = now
      frame = requestAnimationFrame(render)
    }
    frame = requestAnimationFrame(render)
    return () => cancelAnimationFrame(frame)
  }, [duration, playing, speed])
  function toggleMeasure(enabled:boolean){
    setCalipersEnabled(enabled)
    setCaliperPickMode(enabled?'t1':'seek')
    if(!enabled)return
    setPlaying(false)
    setViewMode('single')
    setCaliperT1(from+windowLength*.36)
    setCaliperT2(from+windowLength*.36+Math.min(.16,windowLength*.24))
  }
  useEffect(()=>{
    if(!calipersEnabled)return
    setCaliperT1(v=>Math.min(duration,v))
    setCaliperT2(v=>Math.min(duration,v))
    setCaliperRefMv(null)
    setCaliperPickMode('t1')
  },[duration,lead,longSelected])
  function seek(value: number) {
    setCursor(Math.max(0, Math.min(duration, value)))
  }
  function changeLead(value: Lead) {
    setLead(value)
    setCursor(0)
    setPlaying(false)
  }
  function selectPhase(phase: Phase) {
    setTeachingEnabled(false)
    setPlaying(false)
    setManualPhase(phase)
    const marker = annotated?.find(entry => entry.phase === phase && entry.start >= from) ?? annotated?.find(entry => entry.phase === phase)
    if (marker && syncWithEcg) seek(marker.start + (marker.end - marker.start) * 0.73)
  }
  function step() {
    setTeachingEnabled(false)
    setPlaying(false)
    if (markers) {
      const next = markers.find(marker => marker.start > cursor + 0.01) ?? markers[0]
      if (next) seek(next.start + (next.end - next.start) * 0.7)
    } else {
      const available = item.pattern === 'af' ? phases.slice(1) : phases
      const current = manualPhase ? available.indexOf(manualPhase) : -1
      setManualPhase(available[(current + 1) % available.length])
    }
  }
  const highlightedText=useMemo(()=>{
    const pre=analysis.presumptive;
    if(!pre)return '';
    const p=pre.primary;
    const parts=[...pre.sharedFindings.map(x=>x[language])];
    if(p)parts.push(...p.met.map(x=>x[language]),...p.supportingSpecific.map(x=>x[language]),...p.supportingShared.map(x=>x[language]),...p.context.map(x=>x[language]));
    return parts.join(' ');
  },[analysis.presumptive,language]);
  function jumpToTab(tab: 'summary' | 'diagnosis' | 'context' | 'overview' | 'details' | 'evidence' | 'report') {
    setActiveTab(tab)
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth', block: 'nearest' }))
  }
  const measurements: { key: keyof ViewerCase['measurements']; label: string; value: number | null; unit: string; icon: IconName }[] = [
    { key: 'rateBpm', label: copy.rate, value: resolved.rateBpm, unit: copy.beatsPerMinute, icon: 'heart' },
    { key: 'prMs', label: copy.pr, value: resolved.prMs, unit: 'ms', icon: 'clock' },
    { key: 'qrsMs', label: copy.qrs, value: resolved.qrsMs, unit: 'ms', icon: 'pulse' },
    { key: 'qtMs', label: copy.qt, value: resolved.qtMs, unit: 'ms', icon: 'wave' },
    { key: 'axisDeg', label: copy.axis, value: resolved.axisDeg, unit: '°', icon: 'axis' },
  ]
  const referencePanel = !maskQuiz && ready && (studyMeta||item.educationalReference) && <section className="card teaching-result">

      {(!isAcademy||ranking!==undefined)&&<details className="teaching-reference"><summary>{es?'Revelar diagnóstico de referencia':'Reveal reference diagnosis'}</summary>
      {studyMeta&&<p>{match==='same'?(es?'Coincide la categoría principal. Comprueba también los demás hallazgos.':'The primary label matches. Check additional findings.'):match==='different'?(es?'La predicción y la referencia difieren. Revisa el trazado y contrasta los criterios antes de concluir.':'Labels differ. Review the tracing and compare criteria.'):es?'Sin diagnóstico principal comparable.':'No comparable primary diagnosis.'}</p>}
    {studyMeta && (!quizMode || quizRevealed) && <section className="card educational-reference">
      {attempt && <p><strong>{language==="es"?"Mi lectura":"My interpretation"}</strong> · {attempt}</p>}<h2>{studyMeta.source.toUpperCase()} · {studyMeta.recordId}</h2>
      {isAcademy&&ranking?.length?<p>{es?'Predicción docente':'Teaching prediction'} · {academyNames[ranking[0]][es?0:1]} ({ranking[0]})</p>:null}
      <p><strong>{es?'Referencia':'Reference'} · <Terms>{studyMeta.title[language]}</Terms> {studyMeta.referenceCode}</strong></p>
      <p><Terms>{studyMeta.summary[language]}</Terms></p>
      {studyMeta.teachingPoints[language]?.length > 0 && <ul>{studyMeta.teachingPoints[language].map((pt, i) => <li key={i}><Terms>{pt}</Terms></li>)}</ul>}
      <a href={studyMeta.sourceUrl} target="_blank" rel="noreferrer">{studyMeta.attribution[language]}</a>
    </section>}
    {item.educationalReference && !maskQuiz && <section className="card educational-reference"><h2>{language === 'es' ? 'Referencia docente de Wave-Maven' : 'Wave-Maven teaching reference'} · {item.educationalReference.caseId}</h2><p><strong><Terms>{item.educationalReference.diagnosis[language]}</Terms></strong></p><p>{language === 'es' ? 'Diagnóstico publicado por la fuente. Se muestra separado de las medidas y de la impresión calculadas por CardioEKG.' : 'Diagnosis published by the source. Displayed separately from CardioEKG measurements and computed impression.'}</p><a href={item.educationalReference.sourceUrl} target="_blank" rel="noreferrer">{item.educationalReference.attribution}</a></section>}
    </details>}</section>
  const metricStrip = !maskQuiz && (['summary','details'].includes(activeTab)||(ready&&activeTab==='overview')) && <section className="measurements-strip-wrap" aria-label={copy.measurements}>
      <div className="measurements measurements--strip" title={es?"≈ Estimación · QTcF corregido por Fridericia":"≈ Estimate · QTcF corrected by Fridericia"}>
        {measurements.map(metric => {
          const detail = analysis.measurements.find(m => m.key === metric.key)!
          return <div key={metric.key} className="card measure">
            <span className="measure-icon"><Icon name={metric.icon}/></span>
            <div>
              <span title={metric.label}><Terms>{({rateBpm:es?'FC':'HR',prMs:'PR',qrsMs:'QRS',qtMs:'QT',axisDeg:es?'Eje':'Axis'} as Record<string,string>)[metric.key]}</Terms></span>
              <strong>{detail.status === 'estimated' && metric.value !== null ? '≈ ' : ''}{detail.status === 'not-applicable' ? (language === 'es' ? 'No aplicable' : 'Not applicable') : metric.value === null ? '—' : new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(metric.value)} <small>{metric.value === null ? '' : metric.unit}</small></strong>
              <span className="metric-source">{detail.status==='manual'?copy.calipers:detail.status==='source'?(es?'Caso':'Case'):''}</span>
            </div>
          </div>
        })}
        <div className="card measure"><div><span title="QTc · Fridericia">QTcF</span>
          <strong>{reading?.qtcMs!=null ? <>{reading.qtcMs} <small>ms</small></> : '—'}</strong>

        </div></div>
      </div>
      {resolved.axisDeg === null && comparison.requiresConfirmation && (!item.captureProvenance || item.captureProvenance.commonCalibration) && (
        <div className="axis-comparison">
          <p>{comparison.reason[language]}</p>
          <label><input type="checkbox" checked={axisConfirmed} onChange={e => setAxisConfirmed(e.target.checked)}/>{language === 'es' ? 'Confirmo que I y aVF pertenecen al mismo ECG, tienen la misma calibración y contienen latidos comparables.' : 'I confirm that I and aVF belong to the same ECG, have the same calibration and contain comparable beats.'}</label>
        </div>
      )}
      {ready && <PythonStatus state={pythonState} language={language} compact/>}
    </section>
  const triage=analysis.screening?.triage
  const highPriority=triage&&['urgent','emergent'].includes(triage.level)
  const alerts=[...new Set([
    ...(triage?.redFlags.length?triage.redFlags:highPriority?[triage.rationale]:[]).map(r=>r[language]),
    ...critical.map(s=>s.text[language])
  ])]
  const readingHeader = ready&&!maskQuiz&&<>
    {isAcademy&&<AcademyReading ranking={ranking} es={es} rule={analysis.presumptive?.primary?.status==='met'&&analysis.presumptive.resolution!=='insufficient-to-differentiate'?analysis.presumptive.primary.id:undefined}/>}
    <DiagnosisList analysis={analysis} language={language} go={jumpToTab} full={activeTab==='diagnosis'}/>
  </>
  return <>
    <header className="viewer-header">
      <div className="viewer-header-main">
        <div className="viewer-header-meta">{studyMeta?<span>{es?"Caso docente":"Teaching case"} · {studyMeta.source.toUpperCase()}</span>:<Origin item={item}/>}</div>
        <h1>{maskQuiz ? (es?'Autoevaluación':'Self-assessment') : (studyMeta?(es?'Caso ':'Case ')+studyMeta.recordId.split('/').pop()?.replace(/_(hr|lr)$/,''):undefined) ?? item.title?.[language]?.replace(/ · (PTB-XL|LUDB)$/i,'') ?? (es?'Revisión del ECG':'ECG review')}</h1>
        {intake && <p className="case-context"><strong>{ui[language].caseContext}</strong> · {ui[language].indications[intake.indication]} · {ui[language].settings[intake.setting]}</p>}
      </div>
    </header>

    {maskQuiz && <section className="card quiz-banner" role="region" aria-label={language === 'es' ? 'Modo autoevaluación' : 'Self-assessment mode'}>
      <div>
        <textarea aria-label={language==="es"?"Mi lectura":"My interpretation"} placeholder={language==="es"?"Anota ritmo, eje, intervalos y tu hipótesis antes de comparar…":"Record rhythm, axis, intervals and your interpretation…"} rows={3} value={attempt} onChange={e=>setAttempt(e.target.value)}/>
        <strong>{language === 'es' ? 'Modo Autoevaluación (Quiz) activo' : 'Quiz Mode active (diagnosis hidden)'}</strong>
        {studyMeta && <p>{studyMeta.clinicalVignette[language]}</p>}
      </div>
      <button type="button" className="button button--primary" onClick={() => {setQuizRevealed(true);jumpToTab('overview')}}>{language === 'es' ? 'Ver lectura de CardioEKG' : 'Show CardioEKG reading'}</button>
    </section>}


    <ClinicalDisclaimer language={language}/>
    {!ready && <PythonStatus state={pythonState} language={language} compact/>}

    <nav hidden={maskQuiz} style={maskQuiz?{display:"none"}:undefined} className="viewer-tabs" ref={tabsRef} role="tablist"
      onKeyDown={event=>{
        // Manual activation keeps costly panels closed until Enter or Space.
        const tabs=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
        const index=tabs.indexOf(event.target as HTMLButtonElement)
        if(index<0||event.altKey||event.metaKey||event.ctrlKey)return
        const columns=tabs.filter(t=>t.offsetTop===tabs[0].offsetTop).length
        const step=columns===tabs.length?1:columns
        const next:Record<string,number>={ArrowRight:index+1,ArrowLeft:index-1,ArrowDown:columns===4?(index<4?Math.min(index+4,6):index-4):index+step,ArrowUp:columns===4?(index>=4?index-4:Math.min(index+4,6)):index-step,Home:0,End:tabs.length-1}
        if(!Object.hasOwn(next,event.key))return
        event.preventDefault()
        tabs[(next[event.key]+tabs.length)%tabs.length].focus()
      }} aria-label={language === 'es' ? 'Secciones del visor ECG' : 'ECG viewer sections'}>
      {([
        ['overview','grid','Resumen','Overview'],
        ['diagnosis','target','Lectura','Reading'],
        ['details','book','Detalles','Details'],
        ['summary','wave','ECG y 3D','ECG & 3D'],
        ['context','history','Historia','History'],
        ['evidence','external','IA médica','Medical AI'],
        ['report','report','Informe','Report'],
      ] as const).map(([key,icon,spanish,english])=>(
        <button key={key} type="button" role="tab" id={'tab-'+key}
          aria-controls={activeTab===key?'panel-'+key:undefined}
          aria-selected={activeTab===key} tabIndex={activeTab===key?0:-1}
          onClick={()=>setActiveTab(key)}>
          <Icon name={icon}/><span>{es?spanish:english}</span>
        </button>
      ))}
    </nav>
    {!maskQuiz&&ready&&alerts.length>0&&<div className="review-danger" role="alert">
      <strong>{highPriority?triage.label[language]:(es?'Hallazgos prioritarios':'Priority findings')}</strong>
      {alerts.map(text=><p key={text}><Terms>{text}</Terms></p>)}
    </div>}
    {!maskQuiz&&activeTab==='overview'&&<div className="viewer-tabpanel overview-panel" role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" tabIndex={0}>
      {readingHeader}{metricStrip}
      <ReviewOverview pending={!ready} analysis={analysis} context={context} trace={trace} label={longSelected?(es?'II larga':'II long'):lead} language={language} go={jumpToTab}/>
      {referencePanel}
    </div>}
    {!maskQuiz&&activeTab==='diagnosis'&&<div className="viewer-tabpanel overview-panel" role="tabpanel" id="panel-diagnosis" aria-labelledby="tab-diagnosis" tabIndex={0}>
      {readingHeader}
              {!maskQuiz && ready && <section className="reading" aria-label={es?'Lectura orientativa':'Preliminary reading'}>
          <header><strong>{es?'Lectura orientativa':'Preliminary reading'}</strong>
            <span>{evaluated.length}/12 {es?'derivaciones evaluadas':'leads evaluated'}</span>
            <button type="button" onClick={()=>jumpToTab('details')}>{es?'Ver criterios':'Review criteria'} →</button>
          </header>

          {unavailable.length>0 && <p>{es?'Sin evaluar':'Not assessed'} · {unavailable.join(', ')}</p>}
          {reading ? <div className="reading-columns">{reading.sections.filter(s=>['rhythm','qrs','st-t'].includes(s.id)).map(section=>{
            const statements=section.statements.filter(s=>!s.urgent).sort((a,b)=>Number(['normal','context'].includes(a.status))-Number(['normal','context'].includes(b.status)))
            if(!statements.length)return null
            const line=(s:typeof statements[number])=><div><Terms>{s.text[language]}</Terms>{s.leads?.map(l=>item.traces[l]&&<button key={l} type="button" onClick={()=>{changeLead(l);setLongSelected(false);setViewMode('single');jumpToTab('summary')}}>{l}</button>)}</div>
            return <article key={section.id}><h3>{section.title[language]}</h3>{line(statements[0])}
              {statements.length>1&&<details><summary>{es?'Ver más':'More'} ({statements.length-1})</summary>{statements.slice(1).map((s,i)=><Fragment key={i}>{line(s)}</Fragment>)}</details>}
            </article>
          })}</div>:<p><Terms>{analysis.impression[language]}</Terms></p>}
          {!!(analysis.warnings.length+analysis.limitations.length)&&<details><summary>{es?'Advertencias y límites del registro':'Warnings and limitations'}</summary>{[...analysis.warnings,...analysis.limitations].map((x,i)=><p key={i}><Terms>{x[language]}</Terms></p>)}</details>}
        </section>}
      {referencePanel}
      {ready&&<Management item={item} analysis={analysis}/>}
    </div>}
    {activeTab!=='overview'&&metricStrip}
    {activeTab === 'summary' && (
      <div className="viewer-tabpanel" role="tabpanel" id="panel-summary" aria-labelledby="tab-summary" tabIndex={0}>
        {!maskQuiz&&<div className="trace-jumps"><strong>{es?'Trazado y corazón 3D':'ECG and 3D heart'}</strong>
          <button type="button" className="button" onClick={()=>{const section=document.getElementById('linked-heart');section?.focus({preventScroll:true});section?.scrollIntoView({block:'start'})}}><Icon name="layers"/>{es?'Ir al corazón 3D':'Go to 3D heart'} ↓</button></div>}
        <section className="card waveform-card" aria-label={copy.waveform} data-view={viewMode}>
          <div className="card-head">
            <div className="section-title">

              <div><h2>{copy.waveform}</h2><p>{item.synchronized ? copy.simultaneous : lead === 'II' ? (longSelected ? copy.rhythmLong : copy.rhythmShort) : copy.leadSegment}</p></div>
            </div>
            <div className="plot-toolbar">
              <button type="button" className="button button--subtle plot-pill-toggle" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode(v => v === 'single' ? 'grid' : 'single')}>
                {viewMode==='grid'?(es?'Ampliar '+lead:'Expand '+lead):(es?'Todas':'All leads')}
              </button>
              {viewMode==='single' && <label className="lead-picker"><span className="sr-only">{copy.selectedLead}</span>
                <select value={longSelected?'II-long':lead} onChange={e=>{const long=e.target.value==='II-long';changeLead(long?'II':e.target.value as Lead);setLongSelected(long)}}>
                 {leads.filter(l=>item.traces[l]).map(l=><option key={l}>{l}</option>)}
                 {item.rhythmTrace&&<option value="II-long">{es?'II larga':'II long'}</option>}
                </select></label>}
              <button type="button" className="button button--subtle" aria-pressed={calipersEnabled&&viewMode==='single'} disabled={!trace} onClick={()=>toggleMeasure(!calipersEnabled||viewMode==='grid')}>{es?'Compás':'Calipers'}</button>
              <button type="button" className="button button--subtle" aria-expanded={toolsOpen} aria-controls="plot-options" onClick={()=>setToolsOpen(!toolsOpen)}>{es?'Ajustar':'Adjust'}</button>
            </div>
          </div>
          <div id="plot-options" className="plot-toolbar" hidden={!toolsOpen}>
              <label className="plot-gain-label">
                <span className="sr-only">{language === 'es' ? 'Ganancia vertical' : 'Vertical gain'}</span>
                <select className="plot-gain-select" aria-label={language === 'es' ? 'Ganancia vertical (mm/mV)' : 'Vertical gain (mm/mV)'} value={String(gainMmMv)} onChange={e => { const v = e.target.value; setGainMmMv(v === 'auto' ? 'auto' : Number(v) as 5 | 10 | 20); }}>
                  <option value="auto">Auto</option>
                  <option value="5">5 mm/mV</option>
                  <option value="10">10 mm/mV</option>
                  <option value="20">20 mm/mV</option>
                </select>
              </label>
              {viewMode === 'single' && (
                <>
                  <label className="span-picker">{es?'Ventana':'Window'} <select value={span} onChange={e=>setSpan(+e.target.value)}>{[1,2.5,5,10].map(n=><option key={n} value={n} disabled={n>duration && n!==span}>{n} s</option>)}</select></label>
                  <button type="button" className="button button--subtle plot-pill-toggle" aria-pressed={showBounds} onClick={() => setShowBounds(v => !v)}>
                    {language === 'es' ? 'Límites P·QRS·T' : 'P·QRS·T bounds'}
                  </button>

                </>
              )}
          </div>
          {viewMode === 'grid' ? (
            <MultiLeadGrid traces={item.traces} rhythmTrace={item.rhythmTrace} selectedLead={lead} longSelected={longSelected} highlightedText={maskQuiz?undefined:highlightedText} gainMmMv={gainMmMv} language={language} onSelectLead={(selected, isLong) => { if (isLong) { changeLead('II'); setLongSelected(true); } else { setLongSelected(false); changeLead(selected); } setViewMode('single'); }}/>
          ) : (
            <>
              <div className="lead-controls" aria-label={copy.selectedLead}>
                {leads.map(value => <button key={value} className={!longSelected && lead === value ? 'selected' : ''} disabled={!item.traces[value]} aria-pressed={lead === value} onClick={() => { setLongSelected(false); changeLead(value) }}>{value}</button>)}
                {item.rhythmTrace && <button className={longSelected ? 'selected' : ''} aria-pressed={longSelected} onClick={() => { changeLead('II'); setLongSelected(true) }}>{language === 'es' ? 'Tira larga de II' : 'Long II strip'}</button>}
              </div>
              {calipersEnabled&&<div className="measure-hint"><strong>{Math.round(Math.abs(caliperT2-caliperT1)*1000)} ms</strong>
                <span>{caliperPickMode==='t1'?(es?'Toca el primer punto (A).':'Tap the first point (A).'):caliperPickMode==='t2'?(es?'Ahora toca el segundo punto (B).':'Now tap the second point (B).'):(es?'Arrastra A o B para ajustar.':'Drag A or B to adjust.')}</span>
                <button type="button" onClick={()=>toggleMeasure(true)}>{es?'Medir de nuevo':'Measure again'}</button>
              </div>}
              <div className="plot-container">
                <Trace calipers={calipersEnabled ? { t1: caliperT1, t2: caliperT2 } : null} caliperT1={calipersEnabled ? caliperT1 : undefined} caliperT2={calipersEnabled ? caliperT2 : undefined} caliperRefMv={calipersEnabled ? caliperRefMv : null} caliperPickMode={calipersEnabled ? caliperPickMode : 'seek'} onPickCaliper={(target, ms, drag) => { setPlaying(false);setCaliperPickMode(drag?"seek":target==="t1"?"t2":"seek"); const sec = Math.max(0, Math.min(duration || 10, Number((ms / 1000).toFixed(3)))); if (target === 't1') setCaliperT1(sec); else setCaliperT2(sec); }} gainMmMv={gainMmMv} deltaWindows={showBounds ? (longSelected ? analysis.rhythmAnalysis?.features.deltaEvidence?.windows : analysis.preexcitation?.leads[lead]?.windows) : undefined} measurementWindows={showBounds ? analysis.measurements.flatMap(m => (m.windows ?? []).filter(w => w.lead === lead && (w.captureLead ?? w.lead) === (longSelected ? 'II-long' : lead)).map(w => ({ ...w, label: m.key }))) : undefined} boundaries={showBounds ? (longSelected ? analysis.rhythmAnalysis?.markers : analysis.leads.find(l => l.lead === lead)?.markers) : undefined} trace={trace} lead={lead} from={from} length={windowLength} cursor={cursor} active={active} onSeek={seek}/>
                <div className="ticks" aria-hidden="true">{labels.map((n, index) => <span key={n}>{Number((from + index * windowLength / 5).toFixed(2)).toLocaleString(copy.locale)} s</span>)}</div>
              </div>
              <div className="playback">
                <button className="play-button" aria-label={playing ? copy.pause : copy.play} onClick={() => setPlaying(value => !value)} disabled={!trace}><Icon name={playing ? 'pause' : 'play'}/></button>
                <span className="play-time">{cursor.toLocaleString(copy.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</span>
                <input aria-label={copy.position} type="range" min={0} max={duration || 1} step={0.01} value={cursor} onChange={event => seek(event.currentTarget.valueAsNumber)} disabled={!trace}/>
                <label className="speed"><span className="sr-only">{copy.speed}</span><select value={speed} onChange={event => setSpeed(Number(event.currentTarget.value))}><option value={0.5}>{(0.5).toLocaleString(copy.locale)}×</option><option value={1}>1×</option><option value={2}>2×</option></select></label>
              </div>
              {calipersEnabled && (
                <InteractiveCalipers enabled={calipersEnabled} onToggle={next => { setCalipersEnabled(next); if (!next) setCaliperPickMode('seek'); }} t1={caliperT1} t2={caliperT2} onChangeT1={setCaliperT1} onChangeT2={setCaliperT2} cursor={cursor} duration={duration} lead={longSelected ? 'II' : lead} captureLead={longSelected ? 'II-long' : lead} rateBpm={resolved.rateBpm} manualWindows={manualWindows} onApplyWindow={(key, win) => setManualWindows(prev => ({ ...prev, [key]: [win] }))} onClearManual={() => setManualWindows(undefined)} trace={trace?.mv} sampleRateHz={trace && trace.seconds > 0 ? trace.mv.length / trace.seconds : undefined} durationMs={duration > 0 ? Math.round(duration * 1000) : undefined} gainMmMv={gainMmMv} pickMode={caliperPickMode} onPickModeChange={setCaliperPickMode} refMv={caliperRefMv} onRefMvChange={setCaliperRefMv} language={language}/>
              )}
            </>
          )}
        </section>
        {!maskQuiz&&<section className="model-room" id="linked-heart" tabIndex={-1}>
          <div className="trace-jumps"><strong>{es?'Corazón 3D':'3D heart'} · {longSelected?'II':lead}</strong>
            <button type="button" className="button" onClick={()=>tabsRef.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus()}>{es?'Volver al ECG':'Back to ECG'} ↑</button></div>
        <div className="model-column">
          <section className="card heart-card" aria-label={copy.conductionModel}>
            <div className="heart-head">
              <div className="section-title"><div><h2>{ui[language].heart}</h2><p>{syncLabel}</p></div></div>
              <label className="heart-sync-badge">
                <input type="checkbox" checked={syncWithEcg && !!annotated?.length && !teachingEnabled} disabled={!annotated?.length} onChange={e => {setTeachingEnabled(false);setSyncWithEcg(e.target.checked)}}/>
                <span>{language === 'es' ? 'Sincronizar con ECG' : 'Sync with ECG'}</span>
              </label>
            </div>
            {trace && (
              <div className="heart-ecg-sync">
                <div className="heart-ecg-strip-wrap">
                  <Trace
                    calipers={null}
                    gainMmMv={gainMmMv}
                    boundaries={showBounds ? (longSelected ? analysis.rhythmAnalysis?.markers : analysis.leads.find(l => l.lead === lead)?.markers) : undefined}
                    trace={trace}
                    lead={lead}
                    from={from}
                    length={windowLength}
                    cursor={cursor}
                    active={active}
                    onSeek={seek}
                  />
                </div>
                <div className="playback heart-playback">
                  <button type="button" className="play-button" aria-label={playing ? copy.pause : copy.play} onClick={() => setPlaying(value => !value)} disabled={!trace}><Icon name={playing ? 'pause' : 'play'}/></button>
                  <span className="play-time">{cursor.toLocaleString(copy.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</span>
                  <input aria-label={copy.position} type="range" min={0} max={duration || 1} step={0.01} value={cursor} onChange={event => seek(event.currentTarget.valueAsNumber)} disabled={!trace}/>
                  <label className="heart-lead-select">
                    <span className="sr-only">{copy.selectedLead}</span>
                    <select
                      value={longSelected ? 'II-long' : lead}
                      onChange={e => {
                        const val = e.target.value
                        if (val === 'II-long') { changeLead('II'); setLongSelected(true) }
                        else { setLongSelected(false); changeLead(val as Lead) }
                      }}
                    >
                      {leads.filter(v => item.traces[v]).map(v => <option key={v} value={v}>{v}</option>)}
                      {item.rhythmTrace && <option value="II-long">{language === 'es' ? 'II (largo)' : 'II (long)'}</option>}
                    </select>
                  </label>
                  <label className="speed"><span className="sr-only">{copy.speed}</span><select value={speed} onChange={event => setSpeed(Number(event.target.value))}><option value={0.5}>{(0.5).toLocaleString(copy.locale)}×</option><option value={1}>1×</option><option value={2}>2×</option></select></label>
                </div>
              </div>
            )}
            <LazyErrorBoundary language={language} onHome={onHome} resetKey={item.id}>
              <Suspense fallback={<p className="anatomy-loading" role="status">{ui[language].loadingModel}</p>}>
                <Heart3D lead={lead} cursor={cursor} markers={syncWithEcg && !teachingPlayback ? markers : undefined} onSeek={value=>{setTeachingEnabled(false);setPlaying(false);seek(value)}} language={language} phase={activePhase} progress={phaseProgress} activation={teachingPlayback ? teaching : undefined} finding={teachingEnabled ? teachingPattern : item.pattern} playing={playing} axisDeg={resolved.axisDeg} allowRemote={!researchEnabled && item.origin !== 'research'}/>
              </Suspense>
            </LazyErrorBoundary>
            <div className="heart-footer"><div className="phase-controls" aria-label={copy.phase}>{phases.map(phase => <button key={phase} disabled={item.pattern === 'af' && phase === 'p'} aria-pressed={activePhase === phase} onClick={() => selectPhase(phase)}>{copy.phaseLabels[phase]}</button>)}</div><button className="icon-button heart-step" aria-label={copy.nextPhase} onClick={step}><Icon name="step"/></button></div>
            <label className="heart3d-teaching-toggle"><input type="checkbox" checked={teachingEnabled} onChange={e => setTeachingEnabled(e.target.checked)}/>{language === 'es' ? 'Secuencia docente continua al recorrer el ECG' : 'Continuous teaching sequence while moving through the ECG'}</label>
            {teachingEnabled && <label className="teaching-scenario">{language === 'es' ? 'Mecanismo docente (no diagnóstico del registro)' : 'Teaching mechanism (not a diagnosis of the recording)'}<select value={teachingPattern} onChange={e => setTeachingPattern(e.target.value)}>{[['unassigned', 'Elegir mecanismo', 'Choose mechanism'], ['sinus', 'Sinusal', 'Sinus'], ['af', 'Fibrilación auricular', 'Atrial fibrillation'], ['rbbb', 'Bloqueo de rama derecha', 'Right bundle branch block'], ['lbbb', 'Bloqueo de rama izquierda', 'Left bundle branch block'], ['avblock1', 'Retraso AV', 'AV delay'], ['avblock2', 'Bloqueo AV de segundo grado', 'Second-degree AV block'], ['avblock3', 'Bloqueo AV completo', 'Complete AV block'], ['wpw', 'Vía accesoria / preexcitación', 'Accessory pathway / pre-excitation']].map(([value, esLabel, enLabel]) => <option key={value} value={value}>{language === 'es' ? esLabel : enLabel}</option>)}</select></label>}
            {teachingPlayback && <p className="heart3d-teaching" role="note">{language === 'es' ? 'Animación docente: secuencia ilustrativa al ritmo estimado (60 lpm si no hay estimación). No identifica las ondas P, QRS o T de este ECG.' : 'Teaching animation: illustrative sequence at the estimated rate (60 bpm if unavailable). It does not identify this ECG’s P, QRS or T waves.'}</p>}
            {item.automaticMarkers && !teachingPlayback && <p className="heart-caption">{language === 'es' ? 'Límites temporales estimados automáticamente; no son anotaciones clínicas verificadas.' : 'Automatically estimated temporal boundaries; these are not verified clinical annotations.'}</p>}
            {!localMode && <BioDigitalPanel language={language}/>}
            <p className="heart-caption">{activePhase ? copy.phaseNames[activePhase] : item.pattern === 'af' ? copy.disorganized : copy.betweenPhases}{!markers && ` · ${copy.referenceDiagram}`}{playing && !item.synchronized && annotated && ` · ${copy.annotatedQrs}`}</p>
          </section>
        </div>
        </section>}
      </div>
    )}
    {activeTab === 'details' && (
      <div className="viewer-tabpanel" role="tabpanel" id="panel-details" aria-labelledby="tab-details" tabIndex={0}>
        {pythonState.status !== 'ready' ? (
          <p className="card tab-pending" role="status">{language === 'es' ? 'El motor está calculando las medidas. El análisis diferencial y las escalas aparecerán al completarse.' : 'The engine is calculating measurements. Differential analysis and scales will appear when complete.'}</p>
        ) : (
          <div className="viewer-diagnosis-stack">
          <details className="signal-review"><summary>{es?'Cómo verificar la lectura':'How to check this reading'} · {evaluated.length}/12</summary>
          <p>{es?'La confianza clínica no está calibrada. Verifica las derivaciones indicadas y corrige los límites con el compás si no coinciden con el original.':'Clinical confidence is uncalibrated. Check the indicated leads and adjust boundaries with calipers against the original.'}</p>
          <p>{consistency?(es?'FC en '+consistency.count+' derivaciones simultáneas. Diferencia máxima de ':'HR across '+consistency.count+' simultaneous leads. Maximum difference of ')+consistency.spread.toFixed(1)+(es?' lpm. ':' bpm. ')+(consistency.consistent?(es?'Frecuencia reproducible.':'Rate is repeatable.'):(es?'Revisa la detección de cada QRS.':'Check QRS detection.')):(es?'No hay suficientes complejos simultáneos comparables para comprobar la frecuencia entre derivaciones.':'Insufficient comparable simultaneous complexes for rate verification.')}</p>
          <button type="button" className="button button--subtle" onClick={()=>{setViewMode('single');setToolsOpen(true);setShowBounds(true);toggleMeasure(true);setPlaying(false);setActiveTab('summary');requestAnimationFrame(()=>document.querySelector('.waveform-card')?.scrollIntoView({block:'start'}))}}>{es?'Revisar límites con el compás':'Check boundaries with calipers'}</button>
          {analysis.measurements.filter(m=>m.value===null).map(m=><p key={m.key}>{measurements.find(v=>v.key===m.key)?.label} · {m.reason[language]}</p>)}
          </details>
        {!maskQuiz && <details className="reading-extra"><summary>{es?'Fórmulas y comprobación de medidas':'Formulas and measurement checks'}</summary>
        {!maskQuiz && pythonState.result && <aside className="card math24">
          <CrossCheck item={item} data={resolved} es={language==='es'}/>
          <strong>{language==='es'?'Qué comprobar en el trazado':'Check on the tracing'}</strong>
          <p>{language==='es'?'Referencia de ritmo':'Rhythm reference'} · {pythonState.result.quality.referenceLead} · {language==='es'?'P evaluable para PR en':'P evaluable for PR in'} {pythonState.result.quality.pDetectedLeads} {language==='es'?'derivaciones':'leads'}</p>
          {pythonState.result.quality.irregular&&<p><Terms>{language==='es'?'Comprueba los RR y las ondas P. La irregularidad también puede deberse a extrasístoles, ruido o detecciones dobles.':'Verify RR and P waves. Ectopy, noise or double detections can also explain irregularity.'}</Terms></p>}
        </aside>}
        {!maskQuiz && pythonState.result && <FormulaReview data={resolved} regular={pythonState.result.quality.irregular===false && pythonState.result.derived.qtcFridericiaMs!=null} es={language==='es'}/>}
        </details>}
            <AnalysisPanel
              analysis={analysis}
              language={language}
              showConclusion={false}
              differentialSlot={
                (analysis.preexcitation?.status === 'supported' || analysis.presumptive) ? (
                  <div className="viewer-differential-slot">
                    {analysis.preexcitation?.status === 'supported' && (
                      <PreexcitationPanel review={analysis.preexcitation} prMs={resolved.prMs} language={language}/>
                    )}
                    {analysis.presumptive && (
                      <PresumptivePanel result={analysis.presumptive} language={language}/>
                    )}
                  </div>
                ) : undefined
              }
            />
            <GlossarySearch/>
          </div>
        )}
      </div>
    )}

    {!maskQuiz&&ready&&<div hidden={activeTab!=='details'}>
      <LiveReferences key={item.id} es={es} localMode={localMode} enableExternal={enableExternal}/>
    </div>}

    {activeTab === 'context' && (
      <div className="viewer-tabpanel" role="tabpanel" id="panel-context" aria-labelledby="tab-context" tabIndex={0}>

          <div id="viewer-clinical-context" className="review-context">
            <ClinicalContextForm value={context} onChange={setContext} language={language}/>
          </div>
      </div>)}
    {activeTab === 'evidence' && pythonState.status !== 'ready' && (
      <div className="viewer-tabpanel" role="tabpanel" id="panel-evidence" aria-labelledby="tab-evidence" tabIndex={0}>
        <p className="card tab-pending" role="status">{language === 'es' ? 'El motor está calculando las medidas. Al terminar podrás revisar el resumen clínico.' : 'The engine is calculating measurements. You will be able to review the clinical summary once finished.'}</p>
      </div>
    )}
    {pythonState.status === 'ready' && (activeTab === 'evidence'||visitedEvidence) && (
      <div className="viewer-tabpanel viewer-evidence-stack" style={{display:activeTab==='evidence'?undefined:'none'}} role="tabpanel" id="panel-evidence" aria-labelledby="tab-evidence" tabIndex={0}>

        <Evidence enableExternal={enableExternal} key={item.id} localMode={localMode} analysis={analysis} context={context} recordingContext={recordingContext}/>

      </div>
    )}

    {activeTab === 'report' && (
      <div className="viewer-tabpanel viewer-report-stack" role="tabpanel" id="panel-report" aria-labelledby="tab-report" tabIndex={0}>
        {onDiscard && <button type="button" className="button button--subtle button--danger-subtle" onClick={onDiscard}>{es?'Descartar ECG':'Discard ECG'}</button>}
        <section className="report-download card" aria-label={language === 'es' ? 'Informe y exportación' : 'Report & export'}>
          <h2>{language === 'es' ? 'Informe y exportación' : 'Report & export'}</h2>
          <label><input type="checkbox" checked={detailedReport} onChange={e => setDetailedReport(e.target.checked)}/>{language === 'es' ? 'Informe técnico ampliado: método, trazados completos y bibliografía completa' : 'Expanded technical report: methods, full tracings and complete bibliography'}</label>

          {context.freeText?.trim() && (
            <div className="report-note-option">
              <label><input type="checkbox" checked={includeReportNote} onChange={e => setIncludeReportNote(e.target.checked)}/>{language === 'es' ? 'Incluir nota clínica (redactada con HIPAA Safe Harbor) en esta descarga.' : 'Include clinical note (HIPAA Safe Harbor redacted) in this download.'}</label>
              <p className="report-note-preview">{localMode ? scrubPhiText(context.freeText, language) : context.freeText}</p>
            </div>
          )}
          <div className="report-actions">
            <button type="button" className="button button--primary" disabled={maskQuiz || reportBusy || pythonState.status !== 'ready'} onClick={download}>{reportBusy ? (language === 'es' ? 'Generando PDF…' : 'Generating PDF…') : (language === 'es' ? 'Descargar informe PDF' : 'Download PDF report')}</button>
            <button type="button" className="button button--subtle" disabled={pythonState.status !== 'ready'} onClick={exportAnonymousJson}>{language === 'es' ? 'Exportar JSON anónimo' : 'Export anonymous JSON'}</button>
          </div>
          {reportError && <p role="status">{reportError}</p>}
          <span>{language === 'es' ? 'PDF resumido por defecto: conclusión, medidas y ventanas representativas de las 12 derivaciones.' : 'Summary PDF by default: conclusion, measurements and representative windows of all 12 leads.'}</span>
        </section>

        <section className="card interpretation review-source">
          <div className="section-title"><span className="heading-icon"><Icon name="target"/></span><div><h2>{language === 'es' ? 'Fuente del registro' : 'Recording source'}</h2><p>{copy.findingOrigins[item.findingOrigin]}</p></div></div>
          <div className="interpretation-body">
            {item.pattern !== 'indeterminate' && <p><Terms>{finding.mechanism}</Terms></p>}
            {finding.leads.length > 0 && <p className="lead-hint"><Icon name="pulse"/> {copy.leadsOfInterest} · {finding.leads.join(', ')}</p>}
            {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="attribution">{item.attribution?.[language]} <Icon name="external"/></a>}
            {item.licenseUrl && <div><a className="attribution" href={item.licenseUrl} target="_blank" rel="noreferrer">{copy.recordLicense} <Icon name="external"/></a></div>}
          </div>
          {Object.values(item.measurementOrigins ?? {}).includes('automatic') && (
            <p className="measurement-method-note">{language === 'es' ? 'Estimaciones automáticas de la señal, sin validación clínica independiente. PR: inicio de P a inicio de QRS; QRS: duración del complejo; QT sin corrección por frecuencia: inicio de QRS a final de T por pendiente terminal. El eje usa el área neta del QRS en I y aVF. Confirma las medidas antes de usarlas clínicamente.' : 'Automatic signal estimates, without independent clinical validation. PR: P onset to QRS onset; QRS: complex duration; QT without rate correction: QRS onset to T end using the terminal slope. Axis uses net QRS area in I and aVF. Confirm measurements before clinical use.'}</p>
          )}
        </section>

        <section className="review-technical-panel card" aria-label={language === 'es' ? 'Motor de análisis y validación' : 'Analysis engine & validation'}>
          <h2>{language === 'es' ? 'Motor de análisis y validación' : 'Analysis engine & validation'}</h2>
          {item.origin === 'research' && item.pattern === 'indeterminate' && item.findingOrigin === 'manual' && <p className="capture-result-note" role="status">{language === 'es' ? 'La impresión calculada integra medidas, morfología, eje y contexto clínico opcional. Revisa sus evidencias, alternativas y confianza antes de usarla para una decisión clínica.' : 'The calculated impression integrates measurements, morphology, axis and optional clinical context. Review its evidence, alternatives and confidence before using it for a clinical decision.'}</p>}
          <PythonStatus state={pythonState} language={language} showWhenClean/>

          <TrainingStatus language={language}/>
        </section>
      </div>
    )}
  </>
}

function Library({
  select,
  onWaveAnalyze,
  onWaveExternalBridge,
  onHome,
}: {
  select: (item: ViewerCase, options?: { quizMode?: boolean; studyMeta?: StudyManifestEntry }) => void;
  onWaveAnalyze: (sample: WaveMavenSample) => void;
  onWaveExternalBridge?: (entry: ExternalBridgeRef) => void;
  onHome?: () => void;
}) {
  const { language } = useLanguage()
  return <>
    <div className="page-heading"><h1>{ui[language].examples}</h1></div>
    <LazyErrorBoundary language={language} onHome={onHome}>
      <Suspense fallback={<p role="status">{language === 'es' ? 'Cargando casos de estudio…' : 'Loading study cases…'}</p>}>
        <StudyLibrary
          language={language}
          builtInCases={catalog}
          onSelectCase={select}
          onWaveAnalyze={onWaveAnalyze}
          onWaveExternalBridge={onWaveExternalBridge}
        />
      </Suspense>
    </LazyErrorBoundary>
  </>
}

const ClinicalLibrary=lazy(()=>import('./ecg/knowledge/ClinicalLibrary').then(m=>({default:m.ClinicalLibrary})))

function Sources({ onHome,localMode,enableExternal }: { onHome?: () => void;localMode:boolean;enableExternal:()=>void }) {
  const { language, copy } = useLanguage()
  const { sources } = getEvidence(language)
  return <><div className="page-heading"><div><h1>{copy.sources}</h1><p>{copy.sourcesIntro}</p></div></div>
    <LiveReferences es={language==='es'} localMode={localMode} enableExternal={enableExternal}/>
    <details className="rules-archive"><summary>{language==='es'?'Fuentes históricas de las reglas · auditoría':'Historical rule sources · audit'}</summary>
    <LazyErrorBoundary language={language} onHome={onHome}><Suspense fallback={<p>{language==='es'?'Cargando biblioteca…':'Loading library…'}</p>}><ClinicalLibrary language={language}/></Suspense></LazyErrorBoundary>
    </details>
    <div className="source-grid">{(['Medicina', 'Datos', 'Diseño', 'Consulta'] as const).map(kind => <section className="card source-card" key={kind}><h2>{copy.sourceKinds[kind]}</h2><SourceLinks ids={sources.filter(source => source.kind === kind).map(source => source.id)}/></section>)}</div>
  </>
}

function App() {
  const [localMode, setLocalMode] = useState(true)
  const [language, setLanguage] = useState<Language>('es')
  const [termsEnabled, setTermsEnabled] = useState(true)
  const copy = strings[language]
  const [{page,item,intake,caseIntake,generation},dispatch]=useReducer(sessionReducer,initialSession)
  const [captureKey,setCaptureKey]=useState(0);
  const [pendingSample,setPendingSample]=useState<WaveMavenSample|null>(null),[captureSample,setCaptureSample]=useState<WaveMavenSample|null>(null);
  const [captureContext,setCaptureContext]=useState<ClinicalContext>({});
  const [externalBridge,setExternalBridge]=useState<ExternalBridgeRef|null>(null);
  const [viewerMeta,setViewerMeta]=useState<{quizMode?:boolean;studyMeta?:StudyManifestEntry}|null>(null);
  const viewerSnapshot=useRef<{key:string;state:ViewerSnapshot}|null>(null)
  const viewRef = useRef<HTMLElement>(null)

  useEffect(() => {
    document.documentElement.lang = language
    document.title = language === 'es' ? 'CardioEKG · Revisión guiada de ECG' : 'CardioEKG · Guided ECG Review'
    document.querySelector('meta[name="description"]')?.setAttribute('content', copy.description)
  }, [language, copy])

  function navigate(next: Page) {
    dispatch({type:'navigate',page:next})
    if(window.location.hash!==`#${next}`)window.history.pushState({cardioekg:true,page:next},'',`#${next}`)
    requestAnimationFrame(()=>{if(next!=='intake')viewRef.current?.focus({preventScroll:true});window.scrollTo(0,0)})
  }
  function openExpressCapture(opts?: { sample?: WaveMavenSample; context?: ClinicalContext; bridge?: ExternalBridgeRef; forceNew?: boolean }) {
    const switching = Boolean(opts?.sample || opts?.bridge || opts?.forceNew || !intake);
    if (switching) {
      setPendingSample(null);
      setCaptureSample(opts?.sample ?? null);
      setExternalBridge(opts?.bridge ?? null);
      setCaptureContext(opts?.context ?? opts?.sample?.clinicalContext ?? {});
      setCaptureKey(k => k + 1);
      dispatch({ type: 'intake', value: defaultExpressIntake() });
    }
    navigate('capture');
  }
  function openCase(selected:ViewerCase, options?: { quizMode?: boolean; studyMeta?: StudyManifestEntry }){
    setViewerMeta(options ?? null);
    dispatch({type:'open',item:options?.studyMeta?blindCase(selected):selected});
    window.history.pushState({cardioekg:true,page:'viewer'},'','#viewer');
    window.scrollTo(0,0);
  }
  function purgeSessionAll(){dispatch({type:'discard'});dispatch({type:'discard-capture'});viewerSnapshot.current=null;setPendingSample(null);setCaptureSample(null);setExternalBridge(null);setCaptureContext({});setViewerMeta(null);window.history.pushState({cardioekg:true,page:'home'},'','#home')}
  function discardCase(){if(!window.confirm(language==='es'?'¿Descartar el caso de esta sesión?':'Discard this session’s case?'))return;purgeSessionAll()}
  useEffect(()=>{
    const requested=pageFromHash(window.location.hash)
    const first=requested==='viewer'?'home':requested==='capture'?'intake':requested
    dispatch({type:'navigate',page:first})
    window.history.replaceState({cardioekg:true,page:first},'',`#${first}`)
    const back=()=>dispatch({type:'navigate',page:pageFromHash(window.location.hash)})
    window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back)
  },[])

  useEffect(()=>{
    if(!intake && item?.origin!=='research')return;
    let timer=window.setTimeout(()=>{purgeSessionAll();},15*60*1000);
    const reset=()=>{window.clearTimeout(timer);timer=window.setTimeout(()=>{purgeSessionAll();},15*60*1000);};
    const events=['pointerdown','keydown','scroll','touchstart'] as const;
    events.forEach(ev=>window.addEventListener(ev,reset,{passive:true}));
    return()=>{window.clearTimeout(timer);events.forEach(ev=>window.removeEventListener(ev,reset));};
  },[intake,item?.origin]);

  useEffect(()=>{if(!intake)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[intake]);
  const settings=useRef<HTMLDialogElement>(null)
  return <LanguageContext.Provider value={language}><TermsEnabled.Provider value={termsEnabled}>
    <header className="topbar app-bar">
      <button className="brand" onClick={() => navigate('home')}><BrandLogo/></button>
      <nav className="header-nav" aria-label={copy.navigation}>
        <button type="button" aria-current={page === 'home' ? 'page' : undefined} onClick={() => navigate('home')}><Icon name="home"/>{language === 'es' ? 'Inicio' : 'Home'}</button>
        <button type="button" aria-current={page === 'capture' || page === 'intake' ? 'page' : undefined} onClick={() => openExpressCapture()}><Icon name="pulse"/>{ui[language].start}{intake && page !== 'capture' && <span className="nav-dot" aria-hidden="true"/>}</button>
        <button type="button" aria-current={page === 'library' ? 'page' : undefined} onClick={() => navigate('library')}><Icon name="grid"/>{ui[language].examples}</button>
        {item && <button type="button" aria-current={page === 'viewer' ? 'page' : undefined} onClick={() => navigate('viewer')}><Icon name="wave"/>{language === 'es' ? 'Visor' : 'Viewer'}{page !== 'viewer' && <span className="nav-dot" aria-hidden="true"/>}</button>}
        <button type="button" aria-current={page === 'sources' ? 'page' : undefined} onClick={() => navigate('sources')}><Icon name="book"/>{language === 'es' ? 'Guías' : 'Guides'}</button>
      </nav>
      <button type="button" className="preferences-button" aria-haspopup="dialog" onClick={()=>settings.current?.showModal()}>
        <Icon name={localMode?'lock':'external'}/>{localMode?'Local':language==='es'?'Externo':'External'}
        <Icon name="settings"/>
        <span className="sr-only">{language==='es'?'Ajustes':'Settings'}</span>
      </button>
    </header>
    <dialog ref={settings} className="preferences" aria-labelledby="preferences-title" onClick={e=>{if(e.target===e.currentTarget)settings.current?.close()}}>
      <div>
        <form method="dialog"><h2 id="preferences-title">{language==='es'?'Ajustes':'Settings'}</h2><button aria-label={language==='es'?'Cerrar':'Close'}>×</button></form>
      <div className="top-right">
        <button type="button" className="definition-toggle" role="switch" aria-label={ui[language].terms} aria-checked={termsEnabled} onClick={() => setTermsEnabled(value => !value)}>
          <Icon name="book"/><span>{ui[language].terms}</span><i aria-hidden="true"/>
        </button>
        <div className="language-control" role="group" aria-label={copy.language}>
          <button type="button" lang="es" aria-label="Español" aria-pressed={language === 'es'} onClick={() => setLanguage('es')}>ES</button>
          <button type="button" lang="en" aria-label="English" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>EN</button>
        </div>
      </div>
    <aside className="experimental-release" aria-label={language === 'es' ? 'Estado experimental y privacidad' : 'Experimental status and privacy'}>
      <div className="release-settings">
        <strong className="release-version">v{appVersion}</strong>
        <fieldset className="privacy-mode-picker">
          <legend className="sr-only">{language === 'es' ? 'Modo de consulta' : 'Consultation mode'}</legend>
          <label>
            <input className="sr-only" type="radio" name="consultation-mode" checked={localMode} onChange={() => setLocalMode(true)}/>
            <span><Icon name="lock"/>Local</span>
          </label>
          <label>
            <input className="sr-only" type="radio" name="consultation-mode" checked={!localMode} onChange={() => setLocalMode(false)}/>
            <span><Icon name="external"/>{language === 'es' ? 'Consulta externa' : 'External consultation'}</span>
          </label>
        </fieldset>
      </div>
      {(intake || item) && (
        <button type="button" className="button button--subtle button--danger-subtle hipaa-purge-btn" onClick={()=>{settings.current?.close();discardCase()}} title={language === 'es' ? 'Purga todos los trazados y notas de esta sesión (auto-limpieza 15 min)' : 'Purge all tracings and notes from this session (15-min auto-clear)'}>
          {language === 'es' ? 'Limpiar sesión' : 'Purge session'}
        </button>
      )}
    </aside>
    <button type="button" className="button button--primary" onClick={()=>settings.current?.close()}>{language==='es'?'Listo':'Done'}</button>
    </div></dialog>
    <main data-page={page} className={page === 'home' ? 'landing-page' : 'content case-content'} ref={viewRef} tabIndex={-1}>
      {((page==='capture'&&intake&&intake.safety==='urgent')||(page==='viewer'&&item?.origin==='research'&&caseIntake&&caseIntake.safety!=='clear'))&&<SafetyReminder language={language}/>}
      {page === 'home' && <Landing clinical={researchEnabled} onStart={() => openExpressCapture()} onExample={() => navigate('library')}/>}
      {page==='intake'&&pendingSample&&<p className="card educational-reference">Wave-Maven · {pendingSample.reference.caseId}: {pendingSample.reference.context[language]}</p>}
      {page === 'intake' && <Intake language={language} onBack={() => navigate('home')} onComplete={answers => {if(intake&&!window.confirm(language==='es'?'¿Descartar la captura pendiente e iniciar otra?':'Discard the pending capture and start another?'))return;setCaptureSample(pendingSample);setPendingSample(null);setCaptureKey(k=>k+1);dispatch({type:'intake',value:answers}); navigate('capture') }}/>}
      {intake && <div style={{display:page==='capture'?'block':'none'}} aria-hidden={page!=='capture'}>
        {externalBridge&&<article className="card educational-reference">
          <strong>Wave-Maven · {language==='es'?'Caso':'Case'} {externalBridge.caseId}</strong>
          <p>{externalBridge.context[language]}</p>
          <p>{language==='es'?'Descarga o copia la imagen/GIF en Wave-Maven y pégala o suéltala aquí abajo para estudiarla en Cardioscopio:':'Copy or download the ECG image/GIF from Wave-Maven and paste or drop it below to study it inside Cardioscope:'} <a href={externalBridge.launchUrl} target="_blank" rel="noreferrer">{externalBridge.launchUrl}</a></p>
        </article>}
        {!captureSample && !externalBridge && <section className="card triage24" role="group" aria-labelledby="alarm-heading">
          <h2 id="alarm-heading">{language==='es'?'¿Hay signos de alarma ahora?':'Any warning signs now?'}</h2>
          <p>{language==='es'?'Dolor torácico, disnea intensa, desmayo reciente o dificultad súbita para hablar o mover un lado del cuerpo. Si están presentes, busca atención urgente sin esperar el ECG.':'Chest pain, severe breathlessness, recent fainting or sudden speech difficulty or weakness on one side. Seek emergency care immediately if present.'}</p>
          {(['urgent','clear','uncertain'] as const).map((s,i)=><button type="button" className="button" key={s} aria-pressed={intake.safety===s} onClick={()=>dispatch({type:'intake',value:{...intake,safety:s,warningAcknowledged:false}})}>{(language==='es'?['Sí','No','Sin confirmar']:['Yes','No','Unconfirmed'])[i]}</button>)}
        </section>}
        <ExpressIntake language={language} context={captureContext} onChangeContext={setCaptureContext} />
        <LazyErrorBoundary language={language} onHome={() => {dispatch({type:'discard-capture'});setCaptureSample(null);setPendingSample(null);setExternalBridge(null);navigate('home')}} resetKey={captureKey}><Suspense fallback={<p role="status">{copy.loadingCapture}</p>}>
          <Capture key={captureKey} format={intake.format} initialDocument={captureSample?.file} initialClinicalContext={Object.keys(captureContext).length?captureContext:captureSample?.clinicalContext} language={language} onDigitalCase={viewerCase=>{setExternalBridge(null);setCaptureSample(null);openCase({...viewerCase,clinicalContext:{...captureContext,...viewerCase.clinicalContext}});}} onConfirm={result => {const reference=captureSample?.reference ?? (externalBridge ? { provider: 'ECG Wave-Maven' as const, caseId: externalBridge.caseId, diagnosis: externalBridge.diagnosis, attribution: externalBridge.attribution, sourceUrl: externalBridge.launchUrl, context: externalBridge.context } : undefined);openCase({ ...result,id:reference?`wave-maven-${reference.caseId}-session`:'private-session',clinicalContext:Object.keys(captureContext).length?captureContext:result.clinicalContext,...(reference?{educationalReference:reference,title:reference.context,sourceUrl:reference.sourceUrl,attribution:{es:reference.attribution,en:reference.attribution}}:{})});setCaptureSample(null);setExternalBridge(null);}} onExit={() => {dispatch({type:'discard-capture'});setCaptureSample(null);setPendingSample(null);setExternalBridge(null);navigate('home')}}/>
        </Suspense></LazyErrorBoundary>
      </div>}
      {page === 'library' && <Library select={openCase} onWaveAnalyze={sample => openExpressCapture({ sample, forceNew: true })} onWaveExternalBridge={entry => { window.open(entry.launchUrl, '_blank', 'noopener,noreferrer'); openExpressCapture({ bridge: entry, forceNew: true }); }} onHome={() => navigate('home')}/>}
      {page === 'viewer' && item && (
        <Viewer enableExternal={()=>setLocalMode(false)} key={generation + item.id} item={item} localMode={localMode} quizMode={viewerMeta?.quizMode} studyMeta={viewerMeta?.studyMeta} snapshot={viewerSnapshot.current?.key===`${generation}:${item.id}`?viewerSnapshot.current.state:undefined} onSnapshot={value=>{viewerSnapshot.current={key:`${generation}:${item.id}`,state:value}}} intake={caseIntake} onHome={() => navigate('home')} onDiscard={item.origin === 'research' ? discardCase : undefined}/>
      )}
      {page === 'sources' && <Sources localMode={localMode} enableExternal={()=>setLocalMode(false)} onHome={() => navigate('home')}/>}
    </main>
    <footer className="site-footer"><BrandLogo/><small>v{appVersion}</small><button type="button" onClick={() => navigate('sources')}>{copy.sources}</button></footer>
    <nav className="mobile-bottom-nav" aria-label={copy.navigation}>
      <button type="button" aria-current={page === 'home' ? 'page' : undefined} onClick={() => navigate('home')}>
        <Icon name="home"/><span>{language === 'es' ? 'Inicio' : 'Home'}</span>
      </button>
      <button type="button" aria-current={page === 'capture' || page === 'intake' ? 'page' : undefined} onClick={() => openExpressCapture()}>
        <Icon name="pulse"/><span>{language === 'es' ? 'Analizar' : 'Analyze'}</span>
      </button>
      <button type="button" aria-current={page === 'library' ? 'page' : undefined} onClick={() => navigate('library')}>
        <Icon name="grid"/><span>{language === 'es' ? 'Casos' : 'Cases'}</span>
      </button>
      {item && (
        <button type="button" aria-current={page === 'viewer' ? 'page' : undefined} onClick={() => navigate('viewer')}>
          <Icon name="wave"/><span>{language === 'es' ? 'Visor' : 'Viewer'}</span>
        </button>
      )}
      <button type="button" aria-current={page === 'sources' ? 'page' : undefined} onClick={() => navigate('sources')}>
          <Icon name="book"/><span>{language === 'es' ? 'Guías' : 'Guides'}</span>
        </button>
    </nav>
  </TermsEnabled.Provider></LanguageContext.Provider>
}

createRoot(document.getElementById('root')!).render(<App/>)
