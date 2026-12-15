import {PointIndex} from './PointIndex'
import {gesture,zoomAt,type TouchPoint} from './navigation'
import {frameParts,inStudy,type StudyView} from './dissection'
import {AnatomicalLabels} from './AnatomicalLabels';
import {defaultAnatomySource} from './labelLayout';
import {boundsFor} from './geometry';
import type {ClipPlane} from './geometry';
import type {ActivationFrame} from './activation';
import {electricalLayer} from './activation';
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { Phase, Marker } from '../cases'
import { axes, axisProjection, studySegments, closestSegment, phaseOrder } from './study'
import { atlasUrl, myocardiumUrl, decodeAtlas } from './mesh'
import { localMeshes } from './local'
import { posterUrl } from './poster'
import { createHeartRenderer, type Vector, type Camera, type Layer, type Mesh, type Mode } from './render'
import './anatomy.css'

type Language = 'es' | 'en'
type Props = {
  language: Language
  finding: string
  activation?:ActivationFrame
  phase: Phase | null
  progress: number
  playing: boolean
  axisDeg: number | null
  lead?: string
  cursor?: number
  markers?: readonly Marker[]
  onSeek?: (seconds:number)=>void
  allowRemote?: boolean
}
const home: Camera = { yaw: -0.08, pitch: 0.03, zoom: 1 }
const views: Mode[] = ['surface', 'inside', 'conduction', 'axis']
const structures: Record<string, [string, string]> = {
  'heart': ['Superficie cardíaca', 'Cardiac surface'],
  'right-atrium': ['Aurícula derecha', 'Right atrium'],
  'left-atrium': ['Aurícula izquierda', 'Left atrium'],
  'right-ventricle': ['Ventrículo derecho', 'Right ventricle'],
  'left-ventricle': ['Ventrículo izquierdo', 'Left ventricle'],
  'atrial-conduction':['Conducción auricular esquemática','Schematic atrial conduction'],
  'accessory-pathway':['Vía accesoria esquemática','Schematic accessory pathway'],
  'left-main-coronary-artery':['Tronco coronario izquierdo','Left main coronary artery'],
  'coronary-sinus':['Seno coronario','Coronary sinus'],
  'left-papillary-anterior':['Músculo papilar anterior izquierdo','Left anterior papillary muscle'],
  'left-papillary-anterolateral':['Músculo papilar anterolateral izquierdo','Left anterolateral papillary muscle'],
  'left-papillary-posteromedial':['Músculo papilar posteromedial izquierdo','Left posteromedial papillary muscle'],
  'right-papillary-septal':['Músculo papilar septal derecho','Right septal papillary muscle'],
  'right-papillary-posterior':['Músculo papilar posterior derecho','Right posterior papillary muscle'],
  'interventricular-septum': ['Tabique interventricular', 'Interventricular septum'],
  'ventricular-wall': ['Pared ventricular', 'Ventricular wall'],
  'tricuspid-valve': ['Válvula tricúspide', 'Tricuspid valve'],
  'mitral-valve': ['Válvula mitral', 'Mitral valve'],
  'aortic-valve': ['Válvula aórtica', 'Aortic valve'],
  'pulmonary-valve': ['Válvula pulmonar', 'Pulmonary valve'],
  'aorta': ['Aorta', 'Aorta'],
  'pulmonary-trunk': ['Tronco pulmonar', 'Pulmonary trunk'],
  'superior-vena-cava': ['Vena cava superior', 'Superior vena cava'],
  'inferior-vena-cava': ['Vena cava inferior', 'Inferior vena cava'],
  'pulmonary-veins': ['Venas pulmonares', 'Pulmonary veins'],
  'right-papillary-muscles': ['Músculos papilares derechos', 'Right papillary muscles'],
  'left-papillary-muscles': ['Músculos papilares izquierdos', 'Left papillary muscles'],
  'right-coronary-artery': ['Arteria coronaria derecha', 'Right coronary artery'],
  'left-coronary-artery': ['Arteria coronaria izquierda', 'Left coronary artery'],
  'left-anterior-descending-artery': ['Arteria descendente anterior', 'Left anterior descending artery'],
  'circumflex-artery': ['Arteria circunfleja', 'Circumflex artery'],
  'cardiac-veins': ['Venas cardíacas', 'Cardiac veins'],
  'sa-node': ['Nodo sinoauricular', 'Sinoatrial node'],
  'av-node': ['Nodo auriculoventricular', 'Atrioventricular node'],
  'bundle-of-his': ['Haz de His', 'Bundle of His'],
  'left-bundle-branch': ['Rama izquierda', 'Left bundle branch'],
  'right-bundle-branch': ['Rama derecha', 'Right bundle branch'],
  'purkinje-fibers': ['Fibras de Purkinje', 'Purkinje fibers'],
  'purkinje-left': ['Purkinje ventricular izquierdo', 'Left ventricular Purkinje fibers'],
  'purkinje-right': ['Purkinje ventricular derecho', 'Right ventricular Purkinje fibers'],
}

const phrases = {
  es: {
    modes: ['Superficie', 'Interior', 'Conducción', 'Eje QRS'],
    label: 'Modelo cardíaco 3D', layer: 'Vista del corazón', structure: 'Estructura anatómica', all: 'Todas',
    anterior: 'Vista anterior', posterior: 'Vista posterior', left: 'Vista lateral', closer: 'Acercar', farther: 'Alejar',
    hint: 'Toca una estructura para resaltarla. Arrastra para girar. Usa + y − para cambiar el tamaño.',
    basis: 'Anatomía humana de referencia. La conducción es una representación docente, no una simulación del tejido de esta persona.',
    partial: 'Vista local con estructuras de referencia. El atlas completo añade otras estructuras y capas.',
    atlas: 'Reintentar atlas anatómico', busy: 'Cargando atlas anatómico…', failure: 'No se pudo cargar el atlas ampliado. Se muestra la malla de respaldo con menos detalle.',
    static: 'Vista anatómica de referencia',
    noGraphics: 'Este navegador no ofrece la vista 3D. Puedes consultar el atlas interactivo.',
    reference: 'Fuentes y licencia de la anatomía', openAtlas: 'Abrir Heart Atlas',
    axisTitle: 'Eje eléctrico frontal del QRS', axisMissing: 'Sin estimación del eje para este caso.',
    categories: ['Eje normal en adultos', 'Desviación izquierda', 'Desviación derecha', 'Eje extremo'],
    axisNote: 'El vector representa la dirección eléctrica media en el plano frontal.',
    conductionNote: 'Nodo sinoauricular, nodo auriculoventricular, haz de His, ramas y fibras de Purkinje.',
    delayLeft: 'La rama izquierda se bloquea y la activación del ventrículo izquierdo se retrasa.',
    delayRight: 'La rama derecha se bloquea y la activación del ventrículo derecho se retrasa.',
    fibrillation: 'La activación auricular se muestra desorganizada.',
  },
  en: {
    modes: ['Surface', 'Inside', 'Conduction', 'QRS axis'],
    label: '3D heart model', layer: 'Heart view', structure: 'Anatomical structure', all: 'All structures',
    anterior: 'Anterior view', posterior: 'Posterior view', left: 'Lateral view', closer: 'Zoom in', farther: 'Zoom out',
    hint: 'Tap a structure to highlight it. Drag to orbit. Use + and − to zoom.',
    basis: 'Human reference anatomy. Conduction is a teaching illustration, not a simulation of this person’s tissue.',
    partial: 'Local view with reference structures. The full atlas adds structures and layers.',
    atlas: 'Retry anatomical atlas', busy: 'Loading anatomical atlas…', failure: 'The extended atlas could not be loaded. The fallback mesh has less detail.',
    static: 'Anatomical reference view',
    noGraphics: 'This browser cannot display the 3D view. You can open the interactive atlas.',
    reference: 'Anatomy sources and license', openAtlas: 'Open Heart Atlas',
    axisTitle: 'Frontal QRS axis', axisMissing: 'No axis estimate for this case.',
    categories: ['Normal adult axis', 'Left axis deviation', 'Right axis deviation', 'Extreme axis'],
    axisNote: 'The vector shows the mean electrical direction in the frontal plane.',
    conductionNote: 'Sinoatrial node, atrioventricular node, bundle of His, bundle branches, and Purkinje fibers.',
    delayLeft: 'The left bundle is blocked and left ventricular activation is delayed.',
    delayRight: 'The right bundle is blocked and right ventricular activation is delayed.',
    fibrillation: 'Atrial activation is shown as disorganized.',
  },
}

const isConduction = (id: string) => /node|bundle|purkinje|conduction|accessory/.test(id)
const isInternal = (id: string) => /valve|papillary|septum/.test(id)
const isBody = (id: string) => /atrium|ventric|heart|wall/.test(id)
const axisPoint = (axis: number, radius: number) => [110 + Math.cos(axis * Math.PI / 180) * radius, 100 + Math.sin(axis * Math.PI / 180) * radius] as const

export function axisCategory(degrees: number | null): number | null {
  if (degrees === null || !Number.isFinite(degrees) || degrees < -180 || degrees > 180) return null
  if (degrees >= -30 && degrees <= 90) return 0
  if (degrees >= -90 && degrees < -30) return 1
  if (degrees > 90 && degrees < 180) return 2
  return 3
}

function Axis({ degrees, language, lead }: { degrees: number | null; language: Language; lead:string }) {
  const copy = phrases[language]
  const cat = axisCategory(degrees)
  const marker = useId()
  const endpoint = cat === null ? null : axisPoint(degrees!, 62)
  const projection=axisProjection(degrees,lead)
  const axis=axes.find(a=>a.name===lead)
  const es=language==='es'
  return (
    <div className="heart3d-axis">
      <svg viewBox="0 0 220 208" role="img" aria-label={copy.axisTitle}>
        <defs><marker id={marker} orient="auto" refX="8" refY="5" markerWidth="6" markerHeight="6"><path d="M0 0L10 5L0 10Z" fill="currentColor"/></marker></defs>
        <circle cx="110" cy="100" r="72" fill="none" stroke="currentColor" opacity=".28"/>
        <circle cx="110" cy="100" r="57" fill="none" stroke="currentColor" opacity=".14"/>
        {axes.map(axis => {
          const [x1, y1] = axisPoint(axis.deg + 180, 72)
          const [x2, y2] = axisPoint(axis.deg, 72)
          const [x, y] = axisPoint(axis.deg, 85)
          return <g key={axis.name} color={axis.name===lead?"#ffbe78":"currentColor"}><line x1={x1} x2={x2} y1={y1} y2={y2} stroke="currentColor" opacity={axis.name===lead?1:.28} strokeWidth={axis.name===lead?2:1}/><text x={x} y={y + 4} textAnchor="middle" fill="currentColor" fontSize="10">{axis.name}</text></g>
        })}
        <circle cx="110" cy="100" r="3" fill="currentColor"/>
        {endpoint && <line x1="110" y1="100" x2={endpoint[0]} y2={endpoint[1]} stroke="currentColor" strokeWidth="3" markerEnd={`url(#${marker})`}/>}
      </svg>
      <div><strong>{cat === null ? copy.axisMissing : `${degrees! > 0 ? '+' : ''}${degrees}° · ${copy.categories[cat]}`}</strong><p>{copy.axisNote}</p>
        {lead && <p>{axis ? <>{lead} · {axis.deg}° {projection && <><br/>{es?'Proyección relativa':'Relative projection'} ≈ {projection.dot.toLocaleString(es?'es':'en')}. {es?'Producto escalar de vectores unitarios, sin unidades de voltaje.':'Unit vector dot product, without voltage units.'}</>}</> : (es?'Las precordiales exploran el plano horizontal. El eje frontal se compara con las derivaciones de miembros.':'Precordial leads explore the horizontal plane. Compare the frontal axis with limb leads.')}</p>}</div>
    </div>
  )
}


export function Heart3D({ language, finding, phase:inputPhase, progress:inputProgress, playing, axisDeg,activation, lead='', cursor=0, markers, onSeek }: Props) {
  const es = language==='es'
  const segments=useMemo(()=>studySegments(markers??[],finding),[markers,finding])
  const current=segments.find(m=>m.start<=cursor && cursor<m.end)
  const gap=current?.phase==='pr'||current?.phase==='st'?current.phase:null
  const phase=markers?.length ? current && current.phase!=='pr' && current.phase!=='st'?current.phase:null : inputPhase
  const progress=current?(cursor-current.start)/(current.end-current.start):Number.isFinite(inputProgress)?inputProgress:0
  const [expanded,setExpanded]=useState(false)
  const [backdrop,setBackdrop]=useState('pearl')
  const [points,setPoints]=useState(false)
  const fingers=useRef(new Map<number,TouchPoint>())
  const [night,setNight]=useState(false)
  const expandRef=useRef<HTMLButtonElement>(null)
  const tap=useRef<[number,number]|null>(null)
  useEffect(()=>{
    if(!expanded)return
    const panel=frame.current?.closest<HTMLElement>('.heart-card')
    if(!panel)return
    const previous=panel.scrollTop
    const outside:HTMLElement[]=[]
    for(let node:HTMLElement|null=panel;node&&node!==document.body;node=node.parentElement){
      for(const sibling of node.parentElement?.children??[]){
        if(sibling!==node && sibling instanceof HTMLElement && !sibling.inert){sibling.inert=true;outside.push(sibling)}
      }
    }
    const escape=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape')setExpanded(false)}
    document.addEventListener('keydown',escape)
    panel.scrollTop=0
    return ()=>{outside.forEach(el=>{el.inert=false});document.removeEventListener('keydown',escape);panel.scrollTop=previous;expandRef.current?.focus({preventScroll:true})}
  },[expanded])
  const copy = phrases[language]
  const labelFor = (id: string) => structures[id]?.[language === 'es' ? 0 : 1] ?? id.replace(/-/g, ' ')
  const [view, setView] = useState<Mode>('surface')
  const [pose, setCamera] = useState(home)
  const [step,setStep]=useState(-1)
  const [study,setStudy]=useState<StudyView>('whole')
  const [removed,setRemoved]=useState<string[]>([])
  const [selected, setSelected] = useState('')
  const [anatomySource,setAnatomySource]=useState<'hra'|'atlas'>(defaultAnatomySource)
  const [isolate,setIsolate]=useState(false),[labels,setLabels]=useState(true)
  const [cutAxis,setCutAxis]=useState<'none'|'0'|'1'|'2'>('none')
  const [cutPosition,setCutPosition]=useState(50),[cutInvert,setCutInvert]=useState(false)
  const [contextOpacity,setContextOpacity]=useState(.31)
  const [meshes, setMeshes] = useState<Mesh[]>([])
  const [loading, setLoading] = useState(false)
  const [full, setFull] = useState(false)
  const [failed, setFailed] = useState(false)
  const [graphics, setGraphics] = useState(true)
  const [aspect, setAspect] = useState(1)
  const [viewport,setViewport]=useState({width:640,height:360})
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ pointer: number; x: number; y: number } | null>(null)
  const renderer = useRef<ReturnType<typeof createHeartRenderer> | null>(null)
  const abort = useRef<AbortController | null>(null)
  const frame = useRef<HTMLDivElement>(null)

  useEffect(() => { void loadAtlas(defaultAnatomySource); return () => abort.current?.abort() }, [])
  useEffect(() => {
    const element = frame.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (height > 0) {setAspect(width / height);setViewport({width,height})}
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !meshes.length) return
    try {
      renderer.current = createHeartRenderer(canvas)
      renderer.current.setMeshes(meshes)
      setGraphics(true)
    } catch {
      setGraphics(false)
    }
    const lost = () => setGraphics(false)
    canvas.addEventListener('webglcontextlost', lost)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      renderer.current?.dispose()
      renderer.current = null
    }
  }, [meshes])

  async function loadAtlas(source=anatomySource) {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setFailed(false)
    setLoading(true)
    try {
      const response = await fetch(source==='hra'?myocardiumUrl:atlasUrl, { signal: controller.signal, referrerPolicy: 'no-referrer', credentials: 'omit' })
      if (!response.ok) throw new Error('Atlas unavailable')
      const data = await response.arrayBuffer()
      if (data.byteLength > 5 * 1024 * 1024) throw new Error('Atlas exceeds size limit')
      const reference = decodeAtlas(data,source)
      if (!reference.some(mesh => mesh.id === 'right-ventricle') || !reference.some(mesh => mesh.id === 'av-node')) throw new Error('Unexpected model')
      if (controller.signal.aborted) return
      resetTools();setView('surface');setAnatomySource(source)
      setMeshes(reference)
      setFull(true)
      setSelected('')
      setCamera(home)
      setCutAxis('none')
    } catch {
      if (!controller.signal.aborted) {resetTools();setView("surface");setFailed(true);setFull(false);setSelected("");setIsolate(false);setCutAxis("none");setMeshes(localMeshes())}
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const sourceMeshes=useMemo(()=>meshes.filter(mesh=>mesh.id!=='accessory-pathway'||/wpw|preexcitation|pre-excitation/.test(finding)),[meshes,finding])
  const referenceMeshes=useMemo(()=>sourceMeshes.filter(m=>inStudy(m.id,study)&&!removed.includes(m.id)),[sourceMeshes,study,removed])
  const framing=useMemo(()=>{
    if(isolate&&selected)return frameParts(referenceMeshes.filter(m=>m.id===selected),aspect)
    if(study==='valves'||study==='vessels')return frameParts(referenceMeshes,aspect)
    return {scale:anatomySource==='atlas'?1.04:Math.min(.94,aspect*.92)}
  },[referenceMeshes,study,aspect,isolate,selected,anatomySource])
  const camera=useMemo(()=>({...pose,...framing}),[pose,framing])
  const list = useMemo(() => [...new Set(referenceMeshes.filter(mesh => {
    if (view === 'surface') return !isConduction(mesh.id) && !isInternal(mesh.id)
    if (view === 'inside') return !isConduction(mesh.id)
    return isConduction(mesh.id)
  }).map(mesh => mesh.id))], [referenceMeshes, view])
  const clip=useMemo<ClipPlane|null>(()=>{if(cutAxis==='none')return null;const axis=Number(cutAxis) as 0|1|2,[low,high]=boundsFor(meshes,axis);return {axis,position:low+(high-low)*cutPosition/100,invert:cutInvert}},[cutAxis,cutPosition,cutInvert,meshes])
  const tissue = useRef({ finding, phase, progress, playing,activation })
  tissue.current = { finding, phase, progress, playing,activation }
  function chamberContraction(id:string,activePhase:Phase|null,activeProgress:number,activeFinding:string){
    const p=Math.min(1,Math.max(0,activeProgress))
    if(/atrium|atrial/.test(id)){
      if(activeFinding==='af')return 0.15+0.12*Math.sin(p*Math.PI*6)
      return activePhase==='p'?Math.sin(Math.PI*p)*0.78:0
    }
    if(/ventricle|septum|papillary/.test(id)){
      if(activePhase==='qrs')return Math.sin(Math.PI*0.5*p)
      if(activePhase==='t')return (1-p)*0.85
    }
    return 0
  }
  function activationLayer(id:string,color:Vector):Layer{
    const state=tissue.current,frame=state.activation;
    const channel=frame?(/atrium|atrial|sa-node/.test(id)?frame.atrial:id==='av-node'?(frame.ventricular.phase?frame.ventricular:frame.atrial):frame.ventricular):state;
    if(gap==='pr' && id==='av-node')return {color:[1,.83,.25] as Vector,emission:.74}
    if(gap==='st' && /ventricle|septum|papillary/.test(id))return {color,emission:.14,contraction:1-progress*.15}
    const base=electricalLayer(id,color,channel.phase,channel.progress,state.finding);
    return {...base,contraction:chamberContraction(id,channel.phase,channel.progress,state.finding)};
  }

  useEffect(() => {
    if (!renderer.current || view === 'axis') return
    function layer(mesh: Mesh): Layer | null {
      const { id, color } = mesh
      if(id==='accessory-pathway'&&!/wpw|preexcitation|pre-excitation/.test(String(tissue.current.finding)))return null
      if(!inStudy(id,study)||removed.includes(id)||isolate&&selected&&id!==selected)return null
      if (view === 'surface' && (isInternal(id) || isConduction(id))) return null
      if (view === 'inside' && isConduction(id)) return null
      if (view === 'inside' && study!=='section' && isBody(id) && selected !== id) return {...activationLayer(id,color), opacity: contextOpacity}
      if (view === 'conduction' && !isConduction(id)) return isInternal(id) ? null : {...activationLayer(id,color), opacity: contextOpacity}
      const electrical=activationLayer(id,color)
      if (view === 'conduction') return selected===id ? {...electrical, color:[.26,.87,1] as Vector,emission:.65} : electrical
      if (selected === id && !isolate) return { color: [0.96, 0.57, 0.32], emission: 0.12, contraction: electrical.contraction }
      return electrical
    }
    renderer.current.draw(camera, layer,clip)
  }, [camera, aspect, viewport, gap, meshes, selected, view, finding, phase, progress, playing, activation, clip, isolate, contextOpacity, study, removed])

  const [orbit,setOrbit]=useState(false)
  const motion=useRef(0)
  function stopMotion(){
    setOrbit(false)
    cancelAnimationFrame(motion.current)
  }
  useEffect(()=>{
    if(view==='axis')setOrbit(false)
    if(!orbit||view==='axis')return
    let last=performance.now()
    function turn(now:number){
      const step=Math.min(50,now-last)*0.00036
      last=now
      setCamera(c=>({...c,yaw:c.yaw+step}))
      motion.current=requestAnimationFrame(turn)
    }
    motion.current=requestAnimationFrame(turn)
    return ()=>cancelAnimationFrame(motion.current)
  },[orbit,view])
  useEffect(()=>()=>cancelAnimationFrame(motion.current),[])
  function orient(target:Camera){
    stopMotion()
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){setCamera(target);return}
    const start=performance.now()
    const delta=target.yaw-camera.yaw
    const arc=Math.atan2(Math.sin(delta),Math.cos(delta))
    function move(now:number){
      const t=1-Math.pow(1-Math.min(1,Math.max(0,(now-start)/480)),3)
      setCamera({yaw:camera.yaw+arc*t,pitch:camera.pitch+(target.pitch-camera.pitch)*t,zoom:camera.zoom+(target.zoom-camera.zoom)*t})
      if(t<1)motion.current=requestAnimationFrame(move)
    }
    motion.current=requestAnimationFrame(move)
  }
  function resetTools(){
    stopMotion()
    setStep(-1)
    setStudy('whole')
    setSelected('')
    setIsolate(false)
    setRemoved([])
    setCutAxis('none')
    setCutInvert(false)
    setCutPosition(50)
  }
  function sectionPose(axis:string,invert:boolean){
    return {...home,yaw:axis==='0'?(invert?-1:1)*Math.PI/2:axis==='2'&&!invert?Math.PI:0,pitch:axis==='1'?(invert?1:-1)*Math.PI/2:0}
  }
  function explore(mode:Mode,next:StudyView='whole'){
    resetTools()
    setView(mode)
    setStudy(next)
    if(next==='section'){
      setCutAxis('2')
      setCutInvert(true)
    }
    orient({...home,pitch:next==='valves'?1.16:home.pitch,zoom:next==='section'&&anatomySource==='atlas'?1.27:1})
  }
  const tour=[
    {mode:'surface',study:'whole',es:'Gira el corazón para ver sus caras anterior y posterior.',en:'Rotate the heart to see its front and back.'},
    {mode:'surface',study:'vessels',es:'Sigue los vasos. Selecciona una rama y pulsa Aislar.',en:'Follow the vessels. Select a branch and choose Isolate.'},
    {mode:'inside',study:'section',es:'Desplaza el plano para explorar las cavidades. Invierte el corte para ver la otra mitad.',en:'Slide through the chambers. Flip to see the other half.'},
    {mode:'inside',study:'valves',es:'Selecciona la mitral o la tricúspide y gira la vista para comparar sus formas.',en:'Select the mitral or tricuspid valve and rotate to compare their shapes.'},
    {mode:'conduction',study:'whole',es:'Explora las vías esquemáticas. Si el ECG tiene marcas, elige una fase para verla en el modelo.',en:'Explore the schematic pathways. Choose a phase if ECG markers are available.'}
  ] as const
  const stops=tour.filter(t=>sourceMeshes.some(m=>inStudy(m.id,t.study)))
  function visit(index:number){
    const stop=stops[index]
    if(!stop){explore('surface');return}
    explore(stop.mode,stop.study)
    setStep(index)
    if(window.matchMedia('(max-width:700px)').matches){
      const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches
      frame.current?.scrollIntoView({block:'start',behavior:reduce?'instant':'smooth'})
    }
  }
  function rotate(yaw: number, pitch: number) {
    setCamera(current => ({
      ...current,
      yaw: (current.yaw + yaw) % (Math.PI * 2),
      pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, current.pitch + pitch)),
    }))
  }
  function zoom(change: number) {
    if(!orbit)stopMotion()
    setCamera(current => zoomAt(current,current.zoom+change))
  }
  useEffect(()=>{
    const canvas=canvasRef.current
    if(!canvas)return
    function wheel(e:WheelEvent){
      if(!canvas||e.ctrlKey||e.metaKey||(!expanded&&document.activeElement!==canvas))return
      e.preventDefault()
      stopMotion()
      const rect=canvas.getBoundingClientRect()
      const factor=Math.exp(-Math.max(-200,Math.min(200,e.deltaY*(e.deltaMode?16:1)))*.0018)
      setCamera(c=>zoomAt(c,c.zoom*factor,2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height))
    }
    canvas.addEventListener('wheel',wheel,{passive:false})
    return ()=>canvas.removeEventListener('wheel',wheel)
  },[expanded])
  function release(id:number){
    fingers.current.delete(id)
    tap.current=null
    drag.current=null
  }
  function key(event: KeyboardEvent<HTMLCanvasElement>) {
    stopMotion()
    const directions: Record<string, [number, number]> = { ArrowLeft: [-0.13, 0], ArrowRight: [0.13, 0], ArrowUp: [0, -0.13], ArrowDown: [0, 0.13] }
    if (directions[event.key]) rotate(...directions[event.key])
    else if (event.key === '+' || event.key === '=') zoom(0.12)
    else if (event.key === '-') zoom(-0.12)
    else if (event.key === 'Home') setCamera(home)
    else return
    event.preventDefault()
  }
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const previous = drag.current
    if (!previous || previous.pointer !== event.pointerId) return
    rotate((event.clientX - previous.x) * 0.012, (event.clientY - previous.y) * 0.012)
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY }
  }
  const interactive = graphics && meshes.length > 0
  const status = view === 'conduction' && (finding === 'lbbb' ? copy.delayLeft : finding === 'rbbb' ? copy.delayRight : finding === 'af' ? copy.fibrillation : '')

  return <section className="heart3d" data-expanded={expanded} data-night={night} data-backdrop={backdrop} aria-label={copy.label}>
    <div className="atlas-actions">
      <button type="button" ref={expandRef} aria-pressed={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?(es?'Salir de pantalla completa':'Exit full screen'):(es?'Pantalla completa':'Full screen')}</button>
      <button type="button" aria-pressed={night} onClick={()=>{setNight(v=>!v);setBackdrop(night?'pearl':'ink')}}>{es?'Modo oscuro':'Dark mode'}</button>
      {view!=='axis' && interactive && <button type="button" aria-pressed={labels} onClick={()=>{setPoints(false);setLabels(v=>!v)}}>{es?'Etiquetas':'Labels'}</button>}
    </div>
    <div className="heart3d-tabs" role="group" aria-label={copy.layer}>
      {views.map((mode, index) => <button key={mode} type="button" aria-pressed={view === mode&&study==='whole'} onClick={()=>explore(mode)}>{copy.modes[index]}</button>)}
      {interactive&&<>
        {sourceMeshes.some(m=>inStudy(m.id,'vessels'))&&<button type="button" aria-pressed={study==='vessels'} onClick={()=>explore('surface','vessels')}>{es?'Coronarias':'Coronaries'}</button>}
        {sourceMeshes.some(m=>inStudy(m.id,'valves'))&&<button type="button" aria-pressed={study==='valves'} onClick={()=>explore('inside','valves')}>{es?'Válvulas':'Valves'}</button>}
        <button type="button" aria-pressed={study==='section'} onClick={()=>explore('inside','section')}>{es?'Corte':'Section'}</button>
        <button type="button" aria-pressed={step>=0} onClick={()=>visit(step<0?0:-1)}>{step<0?(es?'Recorrido':'Tour'):(es?'Salir':'Exit')}</button>
      </>}
    </div>
    {interactive&&view!=='axis'&&<div className="dissect-tools">
      {stops[step]&&<div className="tour-steps" aria-live="polite">
        <b>{step+1} / {stops.length}</b>
        <button type="button" disabled={!step} onClick={()=>visit(step-1)}>{es?'Anterior':'Back'}</button>
        <button type="button" onClick={()=>visit(step+1)}>{step+1===stops.length?(es?'Finalizar':'Finish'):(es?'Siguiente':'Next')}</button>
        <span>{stops[step][language]}</span>
      </div>}
      {study==='section'?<>
        <select aria-label={es?'Orientar corte':'Orient section'} value={cutAxis} onChange={e=>{
          const axis=e.target.value as '0'|'1'|'2'
          setCutAxis(axis);setCutPosition(50);setCutInvert(true)
          orient(sectionPose(axis,true))
        }}>
          <option value="2">{es?'Frontal':'Frontal'}</option><option value="0">{es?'Sagital':'Sagittal'}</option><option value="1">{es?'Transversal':'Transverse'}</option>
        </select>
        <input type="range" aria-label={es?'Profundidad':'Depth'} min="3" max="97" value={cutPosition} onChange={e=>setCutPosition(+e.target.value)}/>
        <button type="button" onClick={()=>{setCutInvert(!cutInvert);orient(sectionPose(cutAxis,!cutInvert))}}>{es?'Invertir':'Flip'}</button>
        <small>{es?'Bordes abiertos. Desliza para recorrer el corte.':'Open edges. Slide to explore the section.'}</small>
      </>:step<0&&<span>{study==='valves'?(es?'Válvulas y músculos papilares':'Valves and papillary muscles'):study==='vessels'?(es?'Arterias coronarias y drenaje venoso':'Coronary arteries and venous drainage'):copy.hint}</span>}
      {removed.length>0&&<button type="button" onClick={()=>setRemoved(items=>items.slice(0,-1))}>{es?'Deshacer':'Undo'} ({removed.length})</button>}
      {(removed.length>0||selected||study!=='whole')&&<button type="button" onClick={()=>explore('surface')}>{es?'Restaurar':'Restore'}</button>}
    </div>}
    {view !== 'axis' && <label className="heart3d-picker">{language==='es'?'Atlas anatómico':'Anatomical atlas'}
      <select value={anatomySource} disabled={loading} onChange={e=>{void loadAtlas(e.target.value as 'hra'|'atlas')}}><option value="atlas">{language==='es'?'Heart Atlas · coronarias y vasos':'Heart Atlas · coronaries and vessels'}</option><option value="hra">{language==='es'?'HRA · miocardio, tabique y válvulas':'HRA · myocardium, septum and valves'}</option></select>
    </label>}
    <div className="heart3d-stage" ref={frame}>
      <canvas
        ref={canvasRef} hidden={view === 'axis' || !interactive} tabIndex={interactive && view !== 'axis' ? 0 : -1}
        aria-label={copy.label} onKeyDown={key}
        onPointerDown={event => {
          stopMotion()
          if (event.button !== 0) return
          event.currentTarget.focus({preventScroll:true})
          fingers.current.set(event.pointerId,{x:event.clientX,y:event.clientY})
          event.currentTarget.setPointerCapture(event.pointerId)
          if(fingers.current.size>1){tap.current=null;drag.current=null;return}
          tap.current=[event.clientX,event.clientY]
          drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY }
        }}
        onPointerMove={e=>{
          const fingersNow=fingers.current
          if(!fingersNow.has(e.pointerId))return
          const old=[...fingersNow.values()]
          fingersNow.set(e.pointerId,{x:e.clientX,y:e.clientY})
          if(fingersNow.size>1){
            const [a,b]=fingersNow.values()
            const before=gesture(old[0],old[1]),after=gesture(a,b),r=e.currentTarget.getBoundingClientRect()
            setCamera(c=>zoomAt(c,c.zoom*after.d/before.d,2*(before.x-r.left)/r.width-1,1-2*(before.y-r.top)/r.height,2*(after.x-before.x)/r.width,-2*(after.y-before.y)/r.height))
            return
          }
          if(e.shiftKey){
            tap.current=null
            const r=e.currentTarget.getBoundingClientRect()
            setCamera(c=>zoomAt(c,c.zoom,0,0,2*(e.clientX-old[0].x)/r.width,-2*(e.clientY-old[0].y)/r.height))
            drag.current={pointer:e.pointerId,x:e.clientX,y:e.clientY}
            return
          }
          if(tap.current && Math.hypot(e.clientX-tap.current[0],e.clientY-tap.current[1])>5)tap.current=null
          if(!tap.current)pointerMove(e)
        }}
        onPointerUp={event => {
          if(tap.current && drag.current?.pointer===event.pointerId){
            const rect=event.currentTarget.getBoundingClientRect()
            const id=renderer.current?.pick((event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height,list)
            if(id)setSelected(id===selected&&!isolate?'':id)
          }
          release(event.pointerId)
        }}
        onPointerCancel={e=>release(e.pointerId)}
        onLostPointerCapture={e=>release(e.pointerId)}
      />
      {view !== 'axis' && !interactive && <img className="heart3d-poster" alt={copy.static} src={posterUrl}/>}
      {view !== 'axis' && interactive && labels && <AnatomicalLabels all={points?sourceMeshes:undefined} visibleIds={list} meshes={referenceMeshes} camera={camera} view={view} selected={selected} clip={clip} isolate={isolate} width={viewport.width} height={viewport.height} language={language} labelFor={labelFor} onSelect={setSelected}/>}
      {view === 'axis' && <Axis degrees={axisDeg} language={language} lead={lead}/>}
      {view !== 'axis' && interactive && (
        <div className="heart3d-phase-hud" data-phase={gap ?? phase ?? 'rest'}>
          <span className="heart3d-phase-dot" aria-hidden="true"/>
          <span>
            {gap==='pr'?(es?'Segmento PR · Conducción AV':'PR segment · AV conduction')
              :gap==='st'?(es?'Segmento ST · Meseta ventricular':'ST segment · Ventricular plateau')
              :phase === 'p'
              ? (language === 'es' ? 'Onda P · Despolarización auricular' : 'P wave · Atrial depolarization')
              : phase === 'qrs'
                ? (language === 'es' ? 'QRS · Despolarización ventricular' : 'QRS · Ventricular depolarization')
                : phase === 't'
                  ? (language === 'es' ? 'Onda T · Repolarización' : 'T wave · Repolarization')
                  : (language === 'es' ? 'Entre marcas' : 'Between markers')}
          </span>
        </div>
      )}
    </div>
    {interactive&&view!=='axis'&&<>
      <div className="atlas-focus">
        <div className="atlas-magnify">
          <button type="button" aria-label={copy.farther} onClick={()=>zoom(-.15)}>−</button>
          <input aria-label="Zoom" type="range" min="55" max="400" step="1" value={Math.round(pose.zoom*100)} onChange={e=>zoom(+e.target.value/100-pose.zoom)}/>
          <button type="button" aria-label={copy.closer} onClick={()=>zoom(.15)}>+</button>
          <button type="button" onClick={()=>{stopMotion();setCamera(home)}} title={es?'Restablecer vista':'Reset view'}>{Math.round(pose.zoom*100)}% ↺</button>
        </div>
        <p>{es?'Pellizca o pulsa el modelo y usa la rueda. Desplaza con dos dedos o Mayús y arrastre.':'Pinch or click the model and scroll. Pan with two fingers or Shift and drag.'}</p>
        <div className="atlas-palette" role="group" aria-label={es?'Fondo del modelo':'Model background'}>
          <span>{es?'Fondo':'Background'}</span>
          {['pearl','rose','slate','ink'].map((tone,i)=><button type="button" key={tone} aria-label={(es?['Perla','Rosa','Pizarra','Negro']:['Pearl','Rose','Slate','Black'])[i]} aria-pressed={backdrop===tone} onClick={()=>setBackdrop(tone)}><i style={{background:['#eeeef1','#f1d7ce','#425162','#101014'][i]}}/></button>)}
        </div>
      </div>
      <PointIndex meshes={sourceMeshes} es={es} labelFor={labelFor} enabled={points} selected={selected}
       toggle={()=>{setPoints(!points);setLabels(true)}}
       onSelect={id=>{
        if(isolate&&selected===id){explore('surface');return}
        resetTools()
        setView(isConduction(id)?'conduction':isInternal(id)?'inside':'surface')
        setSelected(id);setIsolate(true);setCamera(home)
        if(window.matchMedia('(max-width:700px)').matches)frame.current?.scrollIntoView({block:'center'})
       }}/>
    </>}
    {segments.length>0 && onSeek && <div className="anatomy-phases">
      <div role="group" aria-label={es?'Explorar marcas del ECG':'Explore ECG markers'}>
        {phaseOrder.map(key=>{
          const segment=closestSegment(segments,key,cursor)
          return <button key={key} type="button" aria-pressed={current?.phase===key} disabled={!segment} onClick={()=>{if(segment)onSeek((segment.start+segment.end)/2)}}>{key.toUpperCase()}</button>
        })}
      </div>
      <p>{lead} · {current?`${current.phase.toUpperCase()} ≈ ${Math.round((current.end-current.start)*1000)} ms`:(es?'Elige una marca':'Pick a marker')} · {es?'PR y ST indican segmentos estimados.':'PR and ST are estimated segments.'}</p>
    </div>}
    {selected && view!=='axis' && <div className="atlas-selected">
        <strong>{labelFor(selected)}</strong>
        {list.length>1&&<button type='button' onClick={()=>{setRemoved([...removed,selected]);setSelected('');setIsolate(false)}}>{es?'Ocultar':'Hide'}</button>}
        <button type="button" aria-pressed={isolate} onClick={()=>setIsolate(v=>!v)}>{isolate?(es?'Ver conjunto':'Show all'):(es?'Aislar':'Isolate')}</button>
        <button type="button" aria-label={es?'Quitar selección':'Clear selection'} onClick={()=>{setSelected('');setIsolate(false)}}>×</button>
    </div>}
    {view !== 'axis' && interactive && <div className="heart3d-camera" role="group" aria-label={language === 'es' ? 'Orientación y zoom' : 'Orientation and zoom'}>
      <div className="heart3d-angles">
        <button type="button" aria-pressed={orbit} onClick={()=>{stopMotion();setOrbit(!orbit)}}>{orbit?(es?'Pausar giro':'Stop orbit'):(es?'Girar 360°':'Orbit 360°')}</button>
        <button type="button" onClick={()=>orient({...home,yaw:-Math.PI/2})}>{es?'Derecha':'Right'}</button>
        <button type="button" onClick={()=>orient({...home,pitch:0.95})}>{es?'Oblicua':'Oblique'}</button>
        <button type="button" onClick={() => orient(home)}>{copy.anterior}</button>
        <button type="button" onClick={() => orient({ ...home, yaw: Math.PI })}>{copy.posterior}</button>
        <button type="button" onClick={() => orient({ ...home, yaw: Math.PI / 2 })}>{copy.left}</button>
      </div>

    </div>}
    {view !== 'axis' && interactive && <details className="heart3d-more"><summary>{language==='es'?'Estructuras, etiquetas y cortes':'Structures, labels and sections'}</summary>
      <p className="heart3d-hint">{copy.hint} {labels&&(language==='es'?'Pulsa un nombre sobre el modelo para seleccionar esa estructura. D e I señalan la derecha e izquierda anatómicas; el ápex marca la punta ventricular.':'Tap a name on the model to select that structure. R and L show anatomical right and left; the apex marks the ventricular tip.')}</p>
      <label className="heart3d-picker">{copy.structure}
        <select value={selected} onChange={event => {setSelected(event.target.value);if(!event.target.value)setIsolate(false)}}>
          <option value="">{copy.all}</option>
          {list.map(id => <option key={id} value={id}>{labelFor(id)}</option>)}
        </select>
      </label>
      <div className="heart3d-settings">
       <label><input type="checkbox" checked={isolate} disabled={!selected} onChange={e=>setIsolate(e.target.checked)}/>{language==='es'?'Aislar estructura seleccionada':'Isolate selected structure'}</label>
       <label><input type="checkbox" checked={labels} onChange={e=>setLabels(e.target.checked)}/>{language==='es'?'Referencias anatómicas visibles':'Visible anatomical references'}</label>
       <label>{language==='es'?'Opacidad del contexto':'Context opacity'} <input type="range" min=".10" max=".85" step=".02" value={contextOpacity} onChange={e=>setContextOpacity(Number(e.target.value))}/></label>
      </div>
      {study!=='section'&&<fieldset className="heart3d-section"><legend>{language==='es'?'Corte anatómico':'Anatomical section'}</legend>
       <label>{language==='es'?'Plano':'Plane'} <select value={cutAxis} onChange={e=>setCutAxis(e.target.value as typeof cutAxis)}><option value="none">{language==='es'?'Sin corte':'No section'}</option><option value="2">{language==='es'?'Frontal':'Frontal'}</option><option value="0">{language==='es'?'Sagital':'Sagittal'}</option><option value="1">{language==='es'?'Transversal':'Transverse'}</option></select></label>
       {cutAxis!=='none'&&<><label>{language==='es'?'Posición del corte':'Section position'} <input type="range" min="0" max="100" step="1" value={cutPosition} onChange={e=>setCutPosition(Number(e.target.value))}/></label><label><input type="checkbox" checked={cutInvert} onChange={e=>setCutInvert(e.target.checked)}/>{language==='es'?'Invertir lado visible':'Reverse visible side'}</label><p>{language==='es'?'El plano corta la geometría real del atlas. Los bordes quedan abiertos; no se inventa tejido para cerrar el corte.':'The plane clips the atlas geometry. Edges remain open; no tissue is invented to close the section.'}</p></>}
      </fieldset>}
      <p className="heart3d-detail">{anatomySource==='hra'?(language==='es'?'HRA: tabique interventricular con malla propia, paredes ventriculares, cavidades, válvulas y papilares. Los vasos y coronarias se exploran en el otro atlas.':'HRA: separate interventricular septum mesh, ventricular walls, chambers, valves and papillary muscles. Explore vessels and coronaries in the other atlas.'):(language==='es'?'Heart Atlas: cavidades, vasos, coronarias y válvulas. Las superficies ventriculares representan las cavidades; los tabiques no tienen malla propia.':'Heart Atlas: chambers, vessels, coronaries and valves. Ventricular surfaces represent cavities; septa have no separate mesh.')}</p>
    </details>}
    {view !== 'axis' && !graphics && <p>{copy.noGraphics}</p>}
    {view === 'conduction' && <p className="heart3d-detail">{copy.conductionNote} {status}</p>}
    {graphics && !full && <button className="heart3d-remote" type="button" onClick={()=>{void loadAtlas()}} disabled={loading}>{loading ? copy.busy : copy.atlas}</button>}
    {loading && <p className="heart3d-hint" role="status">{copy.busy}</p>}
    {failed && <p className="heart3d-hint" role="status">{copy.failure}</p>}
    <p className="heart3d-credit"><a href="https://www.msdmanuals.com/professional/cardiovascular-disorders/cardiovascular-tests-and-procedures/electrocardiography" target="_blank" rel="noopener noreferrer">{es?'Ondas e intervalos · Manual MSD':'Waves and intervals · MSD Manual'}</a> · {interactive && !full ? copy.partial : copy.basis}{' '}
      <a href={anatomySource==='hra'?'https://humanatlas.io/3d-reference-library':'https://w3lld1.github.io/heart-atlas/en/anatomy/'} target="_blank" rel="noopener noreferrer">{anatomySource==='hra'?'Human Reference Atlas':copy.openAtlas}</a>
      {' · '}<a href={anatomySource==='hra'?'/anatomy/LICENSE-HRA.txt':full || !interactive ? 'https://github.com/w3lld1/heart-atlas/blob/1b9fdd321cbc517802ffff4e0f896457a4a2b9a4/LICENSE-CONTENT' : 'https://github.com/fkong7/HeartDeformNets/tree/679c11169e100fca540855921a26c3e9f81d90dd/templates/meshes'} target="_blank" rel="noopener noreferrer">{copy.reference}</a>
      {full && anatomySource==='atlas' && <>{' · '}<a href="/anatomy/LICENSES.yaml" target="_blank" rel="noopener noreferrer">BodyParts3D · Heart Atlas · CC BY-SA 4.0</a></>}
    </p>
  </section>
}
