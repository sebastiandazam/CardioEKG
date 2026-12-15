import type {StudyManifestEntry,StudyCategory} from './studyCatalog'
type Row=[string,number,'female'|'male',string,string[]]
const guide:Record<string,[StudyCategory,string,string,string,string]>={
 NORM:['normal','ECG etiquetado normal','ECG labelled normal','Busca P antes de cada QRS en II. Mide dos RR y revisa la progresión de R.','Check P before QRS in II, measure two RR intervals and review R progression.'],
 IMI:['ischemia','Patrón inferior','Inferior pattern','Compara las Q en II, III y aVF. ¿Es un cambio aislado en III?','Compare Q waves in II, III and aVF. Is the change isolated to III?'],
 ASMI:['ischemia','Patrón anteroseptal','Anteroseptal pattern','Sigue R de V1 a V6 y localiza complejos QS. Considera la colocación de electrodos.','Track R from V1 to V6 and locate QS complexes. Consider electrode placement.'],
 LVH:['hypertrophy','Hipertrofia ventricular izquierda','Left ventricular hypertrophy','Mide S en V1 y R en V5 y V6. Contrasta el voltaje con la repolarización lateral.','Measure S in V1 and R in V5 and V6. Compare voltage with lateral repolarization.'],
 LAFB:['conduction','Hemibloqueo anterior izquierdo','Left anterior fascicular block','Estima el eje en I y aVF. Comprueba II, qR en aVL y rS inferiores.','Estimate axis in I and aVF. Check II, qR in aVL and inferior rS.'],
 CLBBB:['conduction','Bloqueo completo de rama izquierda','Complete left bundle branch block','Delimita QRS en V1, I y V6. Examina la relación entre QRS y ST.','Mark QRS in V1, I and V6. Examine QRS and ST direction.'],
 CRBBB:['conduction','Bloqueo completo de rama derecha','Complete right bundle branch block','Mide QRS y localiza su porción terminal en V1 y V2. Busca una S terminal ancha en I y V6.','Measure QRS and locate terminal forces in V1 and V2. Look for a wide terminal S in I and V6.'],
 '1AVB':['conduction','Bloqueo AV de primer grado','First-degree AV block','Busca P en II y V1. Compara tres PR y verifica conducción 1 a 1.','Locate P in II and V1. Compare three PR intervals and check one-to-one conduction.'],
 AFIB:['arrhythmia','Fibrilación auricular','Atrial fibrillation','Compara cinco RR y busca actividad auricular organizada en II y V1. Considera extrasístoles.','Compare five RR intervals and look for organized atrial activity in II and V1. Consider ectopy.'],
 STACH:['arrhythmia','Taquicardia sinusal','Sinus tachycardia','Calcula la frecuencia en diez segundos y revisa P y PR.','Calculate rate over ten seconds and check P and PR.']
}
export function academyEntries(rows:Row[]):StudyManifestEntry[]{
 const quota:Record<string,number>={NORM:31,LVH:30,IMI:30,ASMI:30,CLBBB:30,CRBBB:30,LAFB:30,'1AVB':30,AFIB:8,STACH:1}
 return rows.map(([id,age,sex,code,tags],i)=>{
  const [category,es,en,task,exercise]=guide[code]
  const guided=quota[code]>0
  quota[code]-=1
  const recordId=id.padStart(5,'0'),other=tags.filter(x=>x!==code).join(' · '),label=tags.join(', ')
  const credit='PTB-XL 1.0.3 · Wagner et al. · CC BY 4.0'
  return {id:'academy-'+i,source:'ptb-xl',recordId,attribution:{es:credit+' · señal reempaquetada',en:credit+' · repacked signal'},sourceUrl:'https://physionet.org/content/ptb-xl/1.0.3/',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',category,difficulty:category==='normal'?'basic':other?'advanced':'intermediate',title:{es:es+' · '+recordId,en:en+' · '+recordId},
  summary:{es:'Anotaciones seleccionadas · '+label+'. No determinan antigüedad.',en:'Selected annotations · '+label+'. Timing unknown.'},
  clinicalVignette:{es:'Registro '+recordId+' · 12 derivaciones · 10 s · 100 Hz',en:'Record '+recordId+' · 12 leads · 10 s · 100 Hz'},
  clinicalContext:{ageYears:age<90?age:undefined,sexAtBirth:sex},
  teachingPoints:guided?{es:[task,other?'Busca evidencia independiente de los otros códigos · '+other:'¿Qué hallazgo te haría cambiar de hipótesis?','Compara con CardioEKG. Verifica las diferencias en el trazado y revisa la calidad antes de concluir.'],en:[exercise,other?'Find independent evidence for the other codes · '+other:'What would change your hypothesis?','Compare with CardioEKG. Check differences on the tracing and assess quality.']}:{es:[],en:[]},
  referenceCode:code,expectedPattern:'indeterminate',searchKeywords:label,sampleRate:100,guided}
 })
}
