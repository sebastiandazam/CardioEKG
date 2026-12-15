import { useLanguage } from '../locale'
import { Icon } from '../icons'

import { Terms } from '../terms/context'

const copyByLanguage = {
  es: {
    heading: 'Del ECG a la', emphasis: 'interpretación.',
    intro: 'Sube un electrocardiograma de 12 derivaciones o practica con un caso de la biblioteca.',
    start: 'Empezar con un ECG', try: 'Explorar casos',
    process: 'Cómo funciona', detail: 'El trazado primero.',
    privacyTitle: 'Tus imágenes se procesan aquí.',
    privacyPractice: 'Puedes revisar un ECG propio que estés autorizado a utilizar, sin identificadores, o explorar los ejemplos. Herramienta experimental: confirma los resultados con un profesional. El uso asistencial requiere validación y autorización institucional.',
    privacyClinical: 'Usa esta instalación con los registros autorizados por tu institución. La revisión del ECG y el contexto clínico siguen a cargo del profesional.',
    steps: [
      ['Comprueba los síntomas', 'Indica si hay signos de alarma. Puedes añadir el contexto clínico cuando lo necesites.'],
      ['Carga y revisa el trazado', 'Sube la hoja completa o fotos por derivación. Verifica la cuadrícula, la velocidad y la ganancia.'],
      ['Examina el resultado', 'Amplía una derivación, revisa los hallazgos y explora la activación en 3D.'],
    ],
  },
  en: {
    heading: 'From ECG to', emphasis: 'interpretation.',
    intro: 'Upload a 12-lead ECG or practice with a case from the library.',
    start: 'Start with an ECG', try: 'Explore cases',
    process: 'How it works', detail: 'Start with the tracing.',
    privacyTitle: 'Your images are processed here.',
    privacyPractice: 'Review an ECG you are authorized to use, without identifiers, or explore the examples. Experimental tool: confirm results with a professional. Clinical use requires institutional validation and authorization.',
    privacyClinical: 'Use this installation for recordings authorized by your institution. The clinician remains responsible for ECG review and clinical context.',
    steps: [
      ['Answer a few questions', 'Provide context for the ECG. We ask why it was taken, what format you have, and whether there are urgent symptoms.'],
      ['Upload and review the tracing', 'Add the images for all 12 leads. Check calibration and compare the reconstructed signal with the photos.'],
      ['Review the result', 'Rotate the 3D heart and relate conduction and the available axis to the tracing. Review the presumptive impression and initial management.'],
    ],
  },
}

export function Landing({ clinical, onStart, onExample }: { clinical: boolean; onStart: () => void; onExample: () => void }) {
  const { language } = useLanguage()
  const copy = copyByLanguage[language]
  return <>
    <section className="landing-hero" aria-labelledby="landing-title">

      <div className="hero-shade"/>
      <div className="rhythm-strip" aria-hidden="true">
        <svg viewBox="0 0 600 300" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <defs>
            <path id="landing-beat" d="M0 180 H23 C34 180 35 166 44 166 S54 180 65 180 H76 L82 191 L91 47 Q92 37 93 48 L101 233 Q102 240 103 232 L111 179 Q118 178 126 179 C141 180 145 147 162 147 S181 180 200 180"/>
            <g id="landing-rhythm">
              <use href="#landing-beat"/>
              <use href="#landing-beat" x="200"/>
              <use href="#landing-beat" x="400"/>
            </g>
          </defs>
          <use href="#landing-rhythm" stroke="#ffdec0" strokeWidth="2.6"/>
          <g className="rhythm-light" stroke="#fffef4">
            <use href="#landing-rhythm" strokeWidth="9" opacity=".26"/>
            <use href="#landing-rhythm" strokeWidth="4"/>
          </g>
        </svg>
      </div>
      <div className="landing-content">
        <h1 id="landing-title"><strong>{copy.heading}</strong><br/><em>{copy.emphasis}</em></h1>
        <p><Terms>{copy.intro}</Terms></p>
        <div className="landing-actions">
          <button type="button" className="landing-start" onClick={onStart}><Icon name="pulse"/>{copy.start}</button>
          <button type="button" className="landing-try" onClick={onExample}><Icon name="grid"/>{copy.try}</button>
        </div>
      </div>
    </section>
    <section className="landing-process" aria-labelledby="process-title">
      <div className="process-title"><p>{copy.process}</p><h2 id="process-title">{copy.detail}</h2></div>
      <ol className="process-steps">{copy.steps.map(([title, explanation],i) => <li key={title}><div className="step-mark" aria-hidden="true"><Icon name={i===0?"shield":i===1?"wave":"target"}/><span>0{i+1}</span></div><h3>{title}</h3><p><Terms>{explanation}</Terms></p></li>)}</ol>
      <p className="landing-privacy"><Icon name="lock"/> <span><strong>{copy.privacyTitle}</strong> {clinical ? copy.privacyClinical : copy.privacyPractice}</span></p>
    </section>
  </>
}
