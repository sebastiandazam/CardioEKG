import { knowledgeDomains } from '../ecg/knowledge/domains.ts'
import type { EvidenceLanguage } from '../evidence.ts'

type Translation = Record<EvidenceLanguage, string>
type Domain = {
  references: { id: string; url: string; citation: string }[]
  entities: { id: string; name: Translation; criteria: { text: Translation; ref?: string; role: string }[] }[]
}
export const domains: Domain[] = knowledgeDomains
const citations = new Map(domains.flatMap(d => d.references.map(r => [r.id, r] as const)))
export function literatureEntries(language: EvidenceLanguage) {
  const es = language === 'es'
  return domains.flatMap(d => d.entities.map(entity => {
    const term = entity.name[language]
    const short = term.split(' (')[0]
    const cited = entity.criteria.filter(c => c.ref && citations.has(c.ref))
    const criterion = cited.find(c => c.role === 'required' && !/context/i.test(c.text.en)) ?? cited.find(c => c.role === 'supporting') ?? cited[0]
    const ref = citations.get(criterion?.ref ?? '')
    if (!ref) throw new Error('Missing glossary source for ' + entity.id)
    return {
      term, aliases: short === term ? [] : [short],
      definition: (es ? 'Uno de los criterios que se revisan' : 'One criterion to review') + ' · ' + criterion.text[language],
      caveat: es ? 'Este dato aislado no confirma ni descarta el diagnóstico.' : 'This finding alone cannot confirm or exclude the diagnosis.',
      sourceIds: [] as string[],
      citation: { id: ref.id, url: ref.url, name: ref.citation },
    }
  }))
}

// Only unambiguous aliases. Preserve distinct entities even when the wording overlaps.
export const concepts: [string,string,string,string,string][] = [
 ['Segmento ST|ST','ST segment|ST','Tramo desde el final del QRS hasta el inicio de la onda T. Su nivel se compara con la línea de referencia.','From the end of the QRS to the start of the T wave. Its level is compared with the baseline.','aha-qt'],
 ['Punto J','J point|J-point','Unión entre el final del QRS y el inicio del segmento ST.','Junction between the end of the QRS and the ST segment.','aha-qt'],
 ['Onda Q|ondas Q','Q wave|Q waves','Primera deflexión negativa del QRS si aparece antes de la primera R.','Initial downward QRS deflection preceding the first R wave.','aha-conduction'],
 ['Onda R|ondas R','R wave|R waves','Primera deflexión positiva del complejo QRS.','First positive deflection of the QRS complex.','aha-conduction'],
 ['Onda S|ondas S','S wave|S waves','Deflexión negativa del QRS que sigue a una onda R.','Negative QRS deflection after an R wave.','aha-conduction'],
 ['Frecuencia cardíaca|FC|frecuencia cardiaca','Heart rate|HR','Número de latidos por minuto.','Number of beats per minute.','aha-tech'],
 ['Latidos por minuto|lpm|bpm','Beats per minute|bpm','Unidad en la que se expresa la frecuencia cardíaca.','Unit used to express heart rate.','aha-tech'],
 ['Milisegundos|ms|milisegundo','Milliseconds|ms|millisecond','Cada milisegundo equivale a una milésima de segundo. En el ECG se usa para medir duraciones.','One thousandth of a second, used to measure ECG durations.','aha-tech'],
 ['Milivoltios|mV|milivoltio','Millivolts|mV|millivolt','Unidad de amplitud eléctrica. Con una ganancia de 10 mm/mV, 1 mV ocupa 10 mm verticales.','Unit of electrical amplitude. At 10 mm/mV gain, 1 mV spans 10 vertical mm.','aha-tech'],
 ['Auriculoventricular|AV|atrioventricular','Atrioventricular|AV','Relativo a la conexión entre las aurículas y los ventrículos.','Relating to the connection between atria and ventricles.','acc-brady'],
 ['Disociación AV|disociación auriculoventricular','AV dissociation|atrioventricular dissociation','Las aurículas y los ventrículos se activan de manera independiente. Puede tener distintas causas.','Atria and ventricles activate independently. Several mechanisms can cause this.','acc-brady'],
 ['Taquicardia de QRS ancho|taquicardia de complejo ancho','Wide-complex tachycardia|wide QRS tachycardia','Ritmo rápido con complejos QRS ensanchados. El ancho por sí solo no determina dónde se origina.','A fast rhythm with broad QRS complexes. Width alone cannot determine its origin.','esc-svt'],
 ['Taquicardia supraventricular|TSV','Supraventricular tachycardia|SVT','Ritmo rápido cuyo mecanismo implica estructuras por encima de los ventrículos.','A rapid rhythm involving structures above the ventricles.','esc-svt'],
 ['Taquicardia por reentrada nodal|AVNRT','AV nodal reentrant tachycardia|AVNRT','Un circuito de activación repetida en la región del nodo AV mantiene la taquicardia.','A repeating circuit near the AV node sustains the tachycardia.','esc-svt'],
 ['Taquicardia por reentrada auriculoventricular|AVRT','Atrioventricular reentrant tachycardia|AVRT','Un circuito que incluye una vía accesoria conecta aurículas y ventrículos y mantiene el ritmo rápido.','A circuit involving an accessory pathway between atria and ventricles sustains a fast rhythm.','esc-svt'],
 ['Vía accesoria|vías accesorias','Accessory pathway|accessory pathways','Conexión eléctrica adicional que permite conducir impulsos fuera de la vía habitual.','An additional electrical connection that can conduct impulses outside the usual pathway.','esc-svt'],
 ['Onda delta','Delta wave','Inicio lento y empastado del QRS que puede aparecer cuando parte del ventrículo se activa por una vía accesoria.','Slurred QRS onset that may reflect early ventricular activation through an accessory pathway.','esc-svt'],
 ['Isquemia|isquemia miocárdica','Ischemia|ischaemia|myocardial ischemia','El aporte de oxígeno al músculo cardíaco resulta insuficiente para sus necesidades.','Oxygen supply to heart muscle falls short of demand.','esc-acs'],
 ['Infarto de miocardio|infarto agudo de miocardio|IAM','Myocardial infarction|acute myocardial infarction|MI','Lesión aguda del músculo cardíaco debida a isquemia. La evaluación integra síntomas, biomarcadores y otras pruebas.','Acute heart muscle injury due to ischemia. Assessment integrates symptoms, biomarkers and other tests.','universal-mi'],
 ['Síndrome coronario agudo|SCA','Acute coronary syndrome|ACS','Grupo de cuadros de isquemia coronaria aguda que incluye el infarto y la angina inestable.','A group of acute coronary ischemic conditions including myocardial infarction and unstable angina.','esc-acs'],
 ['IAMCEST|STEMI|IAM con elevación del ST','STEMI|ST elevation myocardial infarction','Sigla de infarto agudo de miocardio con elevación del ST. Hay otras causas de elevación del ST.','ST elevation myocardial infarction. Other conditions may also elevate the ST segment.','esc-acs'],
 ['IAMSEST|NSTEMI','NSTEMI','Infarto de miocardio sin elevación persistente del ST. El ECG por sí solo no lo establece.','Myocardial infarction without persistent ST elevation. ECG alone cannot establish it.','esc-acs'],
 ['Troponina|troponinas|troponina cardíaca','Troponin|troponins|cardiac troponin','Proteína que se mide en sangre para detectar lesión del músculo cardíaco. Su elevación tiene varias causas.','Blood marker of heart muscle injury. Elevation has multiple possible causes.','universal-mi'],
 ['CHA₂DS₂-VASc|CHA2DS2-VASc','CHA₂DS₂-VASc|CHA2DS2-VASc','Escala de riesgo tromboembólico en fibrilación auricular. Incluye la categoría de sexo, que se omite en CHA₂DS₂-VA.','Thromboembolic risk score in atrial fibrillation. Includes the sex category omitted in CHA₂DS₂-VA.','acc-af'],
 ['Razón de verosimilitud|razones de verosimilitud|LR','Likelihood ratio|likelihood ratios|LR','Compara la probabilidad de observar un resultado entre personas con y sin la condición estudiada.','Compares how likely a result is among people with and without the condition.','methods'],
 ['Sensibilidad','Sensitivity','Proporción de personas con la condición que tienen un resultado positivo.','Proportion of people with the condition whose test is positive.','methods'],
 ['Especificidad','Specificity','Proporción de personas sin la condición que tienen un resultado negativo.','Proportion of people without the condition whose test is negative.','methods'],

 ['Ventrículo izquierdo|VI','Left ventricle|LV','Cavidad que impulsa la sangre hacia la aorta para distribuirla al cuerpo.','Chamber that pumps blood through the aorta to the body.','nhlbi-heart'],
 ['Ventrículo derecho|VD','Right ventricle|RV','Cavidad que impulsa la sangre a los pulmones.','Chamber that pumps blood to the lungs.','nhlbi-heart'],
 ['Auricular|auriculares','Atrial','Relacionado con las aurículas, las cavidades que reciben sangre y la pasan a los ventrículos.','Relating to the chambers that receive blood and pass it to the ventricles.','nhlbi-heart'],
 ['Ventricular|ventriculares','Ventricular','Relacionado con las dos cavidades que impulsan la sangre a los pulmones y al cuerpo.','Relating to the pumping chambers that send blood to the lungs and body.','nhlbi-heart'],
 ['Conducción|conducción eléctrica','Conduction|electrical conduction','Propagación del impulso eléctrico por el corazón.','Spread of electrical impulses through the heart.','aha-conduction'],
 ['Electrodo|electrodos','Electrode|electrodes','Sensor colocado sobre la piel para registrar señales eléctricas. Una derivación combina señales de electrodos.','Skin sensor used to record electrical signals. A lead combines electrode signals.','aha-tech'],
 ['Derivaciones contiguas','Contiguous leads','Derivaciones que observan regiones vecinas del corazón.','Leads that view neighboring regions of the heart.','universal-mi'],
 ['Derivaciones inferiores','Inferior leads','II, III y aVF observan la actividad eléctrica desde la parte inferior.','II, III and aVF view electrical activity from below.','aha-tech'],
 ['Derivaciones laterales','Lateral leads','I, aVL, V5 y V6 ofrecen vistas laterales del corazón.','I, aVL, V5 and V6 provide lateral views of the heart.','aha-tech'],
 ['Morfología','Morphology','Forma de una onda o complejo, incluida la dirección de sus deflexiones.','Shape of a wave or complex, including the direction of its deflections.','aha-tech'],
 ['Amplitud|amplitudes|voltaje','Amplitude|voltage','Altura o profundidad de una señal respecto a la referencia, expresada en unidades de voltaje.','Height or depth of a signal relative to a reference, measured in voltage units.','aha-tech'],
 ['Taquicardia|taquicardias','Tachycardia|tachycardias','Frecuencia cardíaca rápida para la edad y la situación. El término no identifica por sí solo el mecanismo.','A fast heart rate for age and context. The term alone does not identify the mechanism.','esc-svt'],
 ['Bradicardia','Bradycardia','Frecuencia cardíaca lenta para la edad y la situación. Su significado depende del contexto y de los síntomas.','Slow heart rate for age and context. Its significance depends on symptoms and circumstances.','acc-brady'],
 ['Marcapasos','Pacemaker','Dispositivo que puede enviar impulsos eléctricos para estimular el corazón.','Device that can deliver electrical impulses to stimulate the heart.','acc-brady'],
 ['Arritmia|arritmias','Arrhythmia|arrhythmias','Alteración en la formación o propagación de los impulsos que determinan el ritmo cardíaco.','Disturbance in the formation or spread of the impulses that determine heart rhythm.','esc-va'],
 ['Hipertrofia','Hypertrophy','Aumento de la masa muscular. Los criterios eléctricos no miden directamente la masa del corazón.','Increase in muscle mass. ECG criteria do not directly measure heart muscle mass.','aha-conduction'],
 ['Oclusión coronaria|oclusión','Coronary occlusion|occlusion','Obstrucción de un vaso que interrumpe el paso de sangre. El ECG no muestra directamente el interior de las arterias.','Blockage of a vessel that interrupts blood flow. ECG does not directly show the inside of arteries.','esc-acs'],
 ['Reperfusión','Reperfusion','Restablecimiento del flujo de sangre en una región que recibía un aporte insuficiente.','Restoration of blood flow to an area with inadequate supply.','esc-acs'],
 ['ECG seriados|electrocardiogramas seriados','Serial ECGs','Registros tomados en diferentes momentos para detectar cambios en el trazado.','Recordings taken at different times to look for changes in the tracing.','esc-acs'],
 ['Ecocardiograma|ecocardiografía','Echocardiogram|echocardiography','Estudio por ultrasonido que permite ver la estructura y el movimiento del corazón.','Ultrasound examination of the structure and motion of the heart.','aha-chest-pain'],
 ['Torsade de pointes|torsades de pointes|TdP','Torsade de pointes|torsades de pointes|TdP','Taquicardia ventricular polimórfica asociada a QT prolongado en la que los complejos parecen girar alrededor de la línea basal.','Polymorphic ventricular tachycardia linked to prolonged QT, with complexes that appear to twist around the baseline.','aha-tdp'],
]
