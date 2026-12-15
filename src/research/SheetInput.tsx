import { DocumentPicker } from './DocumentPicker';
import { useEffect, useRef, useState } from 'react';
import { validatePhoto, fingerprintPhoto } from './photo';
import { detectSheet, toPaperLocal } from './sheet';
import { cropsFromStructure } from './layoutDetect';
import type { LayoutChoice, LeadSource, SheetStructure } from './layoutDetect';
import { recallLayout } from './layoutMemory';
import { mapPaperCrop } from './paper';
import type { CaptureLead, Crop, Lead } from './digitize';
import { applyLeadLabels } from './labels';
import type { LabelEvidence } from './labels';
import { recognizeLeadLabels } from './labelOcr';
import type { SheetCrops, SheetLayout } from './sheet';
import { ResearchError, researchMessage } from './locale';
import type { ResearchLanguage } from './locale';
import type { ViewerCase } from '../cases';
import { isDigitalEcgFile, normalizeImageFile, parseDigitalEcgFiles } from './ecgFormats';

export interface SheetSource {
  file: File; preview: Blob; paperPreview: Blob; imageWidth: number; imageHeight: number; paper: Crop | null; regionsLocated: boolean; manualTemplate: boolean; fingerprint: string; crops: SheetCrops; revision: number;
  confirmed: Partial<Record<CaptureLead, boolean>>; evidence: LabelEvidence;
  disabledLeads?: Partial<Record<CaptureLead, boolean>>;
  rhythmCandidates?: Partial<Record<Lead, Crop>>;
  gridReference?: Crop;
  automaticGrid?: Crop;
  /** Where a large grid square was seen; only positions the manual calibration box. */
  gridHint?: Crop;
  layoutAmbiguous?: boolean;
  /** Tilt corrected at load, in degrees (0 when none). */
  skewDegrees?: number;
  calibrationByLead?: Partial<Record<CaptureLead, { speed: 25 | 50; gain: 5 | 10 | 20 }>>;
  speed: 25 | 50; gain: 5 | 10 | 20; layout?: SheetLayout;
  /** Tracing bands read from the sheet (paper-local percent); used after OCR and to learn corrections. */
  structure?: SheetStructure | null;
  /** How each region was placed: printed label, learned correction, tracing ink or template. */
  sources?: Record<CaptureLead, LeadSource>;
  layoutInferred?: boolean;
  /** Speed and gain read from the printed text by OCR, if any. */
  printedCalibration?: import('./labels').PrintedCalibration;
  visualOnly?: boolean;
  speedEdited?: boolean;
  gainEdited?: boolean;
  includeLong: boolean;
  stage: 'regions' | 'capture'; ocrStatus: 'working' | 'ready' | 'failed'; ocrProgress: number;
}

type OptionalRhythmCandidates = { rhythmCandidates?: Partial<Record<Lead, Crop>> };

export function SheetInput({ language, source, onChange, initialDocument, onDigitalCase }: {
  initialDocument?: File;
  language: ResearchLanguage;
  source: SheetSource | null;
  onChange: (source: SheetSource | null) => void;
  onDigitalCase?: (viewerCase: ViewerCase) => void;
}) {
  const es = language === 'es';
  const seeded = useRef<File | null>(null);
  const [layout, setLayout] = useState<LayoutChoice>('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const revision = useRef(0);
  const currentSource = useRef(source); currentSource.current = source;
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => { controller.current?.abort(); }, []);
  const change = useRef(onChange); change.current = onChange;
  function emit(next: SheetSource) { currentSource.current = next; change.current(next); }

  useEffect(() => {
    if (initialDocument && !source && seeded.current !== initialDocument) {
      seeded.current = initialDocument;
      if (isDigitalEcgFile(initialDocument)) {
        void loadDigital([initialDocument]);
      } else {
        void load(initialDocument, layout);
      }
    }
  }, [initialDocument]);

  async function loadDigital(files: File[]) {
    controller.current?.abort();
    setBusy(true);
    setError('');
    try {
      const viewerCase = await parseDigitalEcgFiles(files, { language });
      onDigitalCase?.(viewerCase);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : es
            ? 'No se pudo leer el archivo digital de ECG.'
            : 'Could not parse the digital ECG file.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function load(rawFile: File, format: LayoutChoice) {
    controller.current?.abort();
    const control = new AbortController(); controller.current = control;
    setBusy(true); setError('');
    try {
      const normalized = await normalizeImageFile(rawFile, language);
      let file = normalized;
      await validatePhoto(file);
      const fingerprint = await fingerprintPhoto(file);
      const detection = await detectSheet(file, format, (structure, chosen) => recallLayout(structure, chosen));
      const crops = detection.crops;
      const initialRhythmCandidates = (detection as typeof detection & OptionalRhythmCandidates).rhythmCandidates;
      // From here on work on the straightened image; the fingerprint still identifies the original upload.
      if (detection.straightened) file = detection.straightened;
      if (control.signal.aborted) return;
      const previous = currentSource.current?.fingerprint === fingerprint ? currentSource.current : null;
      const initial: SheetSource = {
        file, preview: detection.preview, paperPreview: detection.paperPreview, imageWidth: detection.imageWidth, imageHeight: detection.imageHeight,
        paper: detection.paper, regionsLocated: detection.rowsDetected, manualTemplate: false, fingerprint, crops,
        layout: detection.layout, structure: detection.structure, sources: detection.sources, layoutInferred: detection.layoutInferred,
        rhythmCandidates: initialRhythmCandidates,
        revision: ++revision.current, confirmed: {}, evidence: {},
        speed: previous?.speed ?? 25, gain: previous?.gain ?? 10,
        gridReference: previous?.gridReference, automaticGrid: previous?.automaticGrid, gridHint: detection.gridHint,
        skewDegrees: detection.skewDegrees, layoutAmbiguous: detection.layoutAmbiguous, includeLong: detection.rhythmDetected,
        stage: 'regions', ocrStatus: 'working', ocrProgress: 0,
      };
      emit(initial);
      setBusy(false);
      const scanArea = detection.paper ?? {left:0,top:0,right:100,bottom:100};
      try {
        const { hits, calibration, visualOnly } = await recognizeLeadLabels(file, control.signal, progress => {
          if (!control.signal.aborted && currentSource.current?.fingerprint === fingerprint && currentSource.current.ocrStatus === 'working') emit({ ...currentSource.current, ocrProgress: progress });
        }, scanArea);
        if (control.signal.aborted || currentSource.current?.fingerprint !== fingerprint || currentSource.current.ocrStatus !== 'working') return;
        // Labels re-anchor the regions on the bands read from the sheet; without bands, only identities are swapped.
        const paper = scanArea;
        const structured = detection.structure && detection.structure.bands.length
          ? cropsFromStructure(detection.structure, format, hits.map(hit => ({ ...hit, ...toPaperLocal(hit, paper) })), recallLayout(detection.structure, format === 'auto' ? detection.layout : format))
          : null;
        const structuredRhythmRaw = (structured as (typeof structured & OptionalRhythmCandidates) | null)?.rhythmCandidates;
        const structuredRhythmMapped = structuredRhythmRaw
          ? (Object.fromEntries(
              Object.entries(structuredRhythmRaw)
                .filter(([, c]) => Boolean(c))
                .map(([lead, c]) => [lead, mapPaperCrop(c!, paper)]),
            ) as Partial<Record<Lead, Crop>>)
          : undefined;
        const refined = structured
          ? {
              crops: Object.fromEntries(Object.entries(structured.crops).map(([lead, crop]) => [lead, mapPaperCrop(crop, paper)])) as SheetCrops,
              evidence: structured.evidence,
              layout: structured.layout,
              sources: structured.sources,
              regionsLocated: true,
              layoutAmbiguous: structured.layoutAmbiguous,
              layoutInferred: format === 'auto' && !structured.layoutAmbiguous,
              ...(structuredRhythmMapped ? { rhythmCandidates: structuredRhythmMapped } : {}),
            }
          : applyLeadLabels(crops, hits);
        // Printed "25 mm/s, 10 mm/mV" sets speed and gain unless the user already chose them for this file.
        emit({ ...currentSource.current, ...refined, ...(calibration.speed && !previous && !currentSource.current.speedEdited ? { speed: calibration.speed } : {}), ...(calibration.gain && !previous && !currentSource.current.gainEdited ? { gain: calibration.gain } : {}), printedCalibration: calibration, visualOnly, confirmed: {}, ocrStatus: 'ready', ocrProgress: 1, revision: ++revision.current });
      } catch {
        if (!control.signal.aborted && currentSource.current?.fingerprint === fingerprint && currentSource.current.ocrStatus === 'working') emit({ ...currentSource.current, ocrStatus: 'failed' });
      }
    } catch (caught) {
      if (control.signal.aborted) return;
      setError(
        caught instanceof ResearchError
          ? researchMessage(caught.code, language)
          : caught instanceof Error && caught.message
            ? caught.message
            : es
              ? 'No se pudo abrir la imagen. Prueba con PNG, JPG o WebP.'
              : 'Cannot open image. Try PNG, JPG or WebP.',
      );
    } finally { if (controller.current === control) setBusy(false); }
  }

  return <section className="ecg-r-photo">
    <h2>{es ? 'Subir el ECG completo' : 'Upload the full ECG'}</h2>
    <p>{es ? 'Sube una imagen, elige una página PDF o carga un ECG digital (JSON, CSV/TSV, WFDB o XML). La app procesa todo en tu dispositivo sin enviar archivos fuera.' : 'Upload an image, choose a PDF page, or load a digital ECG (JSON, CSV/TSV, WFDB, or XML). All processing runs locally on your device.'}</p>
    <p className="ecg-r-muted" role="note">
      {es
        ? 'Aviso de privacidad: oculta o recorta nombres, identificaciones y fechas antes de compartir o exportar.'
        : 'Privacy reminder: cover or crop out names, identifiers, and dates before sharing or exporting.'}
    </p>
    <div className="ecg-r-fields"><label>{es ? 'Distribución de las derivaciones' : 'Lead layout'}
      <select value={layout} disabled={busy} onChange={e => {
        const next = e.target.value as LayoutChoice; setLayout(next);
        if (source) void load(source.file, next);
      }}>
        <option value="auto">{es ? 'Detectar automáticamente' : 'Detect automatically'}</option>
        <option value="4x3">{es ? '4 columnas × 3 filas' : '4 columns × 3 rows'} · I / aVR / V1 / V4</option>
        <option value="2x6">{es ? '2 columnas × 6 filas' : '2 columns × 6 rows'} · I / V1</option>
      </select>
    </label></div>
    <div className="ecg-r-actions">
      <DocumentPicker
        language={language}
        disabled={busy}
        onPick={file => load(file, layout)}
        onPickFiles={files => loadDigital(files)}
        label={source ? (es ? 'Cambiar archivo del ECG' : 'Replace ECG file') : (es ? 'Elegir archivo del ECG' : 'Choose ECG file')}
      />
      {source && <button type="button" className="ecg-r-secondary" disabled={busy} onClick={() => { controller.current?.abort(); currentSource.current = null; onChange(null); }}>{es ? 'Usar fotos individuales' : 'Use individual photos'}</button>}
    </div>
    {source?.ocrStatus === 'working' && <button type="button" className="ecg-r-quiet" onClick={() => {
      controller.current?.abort(); emit({ ...source, ocrStatus: 'failed' });
    }}>{es ? 'Continuar con las zonas por posición' : 'Continue with positional regions'}</button>}
    {busy && <p role="status">{es ? 'Procesando archivo en el dispositivo…' : 'Processing file on your device…'}</p>}
    {error && <p role="alert" className="ecg-r-error">{error}</p>}
  </section>;
}
