import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { isPdf, pdfRenderScale } from './pdf';
import type { ResearchLanguage } from './locale';
import { usePhotoUrl } from './usePhotoUrl';
import { ACCEPTED_ECG_INPUT_ACCEPT, isDigitalEcgFile, normalizeImageFile } from './ecgFormats';

const MAX_PICKER_BYTES = 25 * 1024 * 1024;

export function DocumentPicker({ language, disabled, onPick, onPickFiles, label }: {
  language: ResearchLanguage;
  disabled: boolean;
  onPick: (file: File) => void | Promise<void>;
  onPickFiles?: (files: File[]) => void | Promise<void>;
  label: string;
}) {
  const es = language === 'es';
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [image, setImage] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const loaded = useRef<PDFDocumentProxy | null>(null);
  const rendering = useRef<RenderTask | null>(null);
  const loading = useRef<{ destroy: () => Promise<void> } | null>(null);
  const revision = useRef(0);
  const url = usePhotoUrl(image);
  useEffect(() => () => { revision.current++; rendering.current?.cancel(); void loading.current?.destroy(); }, []);

  function close() {
    revision.current++; rendering.current?.cancel(); void loading.current?.destroy();
    loaded.current = null; loading.current = null; setDocument(null); setImage(null); setError(''); setBusy(false);
  }

  async function render(doc: PDFDocumentProxy, number: number) {
    const id = ++revision.current;
    rendering.current?.cancel(); setBusy(true); setError(''); setImage(null);
    try {
      const pdfPage = await doc.getPage(number);
      if (id !== revision.current) return;
      const initial = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: pdfRenderScale(initial.width, initial.height) });
      const canvas = window.document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const task = pdfPage.render({ canvas, viewport, background: 'white' }); rendering.current = task;
      await task.promise;
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      pdfPage.cleanup();
      if (id !== revision.current) return;
      if (!blob) throw new Error('Cannot render page');
      setImage(new File([blob], `ecg-page-${number}.png`, { type: 'image/png' }));
    } catch {
      if (id === revision.current) setError(es ? 'No se pudo dibujar esta página. Prueba otra o exporta el ECG como imagen.' : 'Cannot render this page. Try another page or export the ECG as an image.');
    } finally { if (id === revision.current) setBusy(false); }
  }

  async function selectFiles(files: File[]) {
    if (!files.length) return;
    close();
    const id = ++revision.current;
    setBusy(true);
    try {
      if (files.some(isDigitalEcgFile)) {
        if (onPickFiles) {
          await onPickFiles(files);
        } else {
          await onPick(files[0]);
        }
        if (id === revision.current) setBusy(false);
        return;
      }

      const file = files[0];
      if (file.size > MAX_PICKER_BYTES || file.size < 12) {
        throw new Error(es ? 'El archivo debe pesar entre 12 bytes y 25 MB.' : 'The file must be between 12 bytes and 25 MB.');
      }
      if (!await isPdf(file)) {
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          throw new Error(es ? 'El archivo no contiene un PDF válido.' : 'The file is not a valid PDF.');
        }
        const normalized = await normalizeImageFile(file, language);
        if (id === revision.current) {
          setBusy(false);
          await onPick(normalized);
        }
        return;
      }
      const pdf = await import('./pdfLoader');
      if (id !== revision.current) return;
      const task = pdf.loadPdf(new Uint8Array(await file.arrayBuffer())); loading.current = task;
      const doc = await task.promise;
      if (id !== revision.current) { await task.destroy(); return; }
      if (doc.numPages > 200) { await task.destroy(); throw new Error(es ? 'Elige un PDF de hasta 200 páginas.' : 'Choose a PDF with up to 200 pages.'); }
      loaded.current = doc; setDocument(doc); setPage(1); await render(doc, 1);
    } catch (caught) {
      if (id === revision.current) {
        setBusy(false);
        setError(caught instanceof Error && caught.name === 'PasswordException'
          ? (es ? 'Este PDF está protegido con contraseña. Exporta una copia sin contraseña o una imagen del ECG.' : 'This PDF is password-protected. Export an unprotected copy or an ECG image.')
          : caught instanceof Error ? caught.message : (es ? 'No se pudo abrir el archivo.' : 'Cannot open file.'));
      }
    }
  }

  const latestSelect = useRef(selectFiles);
  latestSelect.current = selectFiles;

  useEffect(() => {
    function handleWindowPaste(event: ClipboardEvent) {
      if (disabled || busy) return;
      const dt = event.clipboardData;
      if (!dt) return;
      let pasted: File[] = Array.from(dt.files ?? []);
      if (!pasted.length && dt.items) {
        pasted = Array.from(dt.items)
          .filter(item => item.kind === 'file')
          .map(item => item.getAsFile())
          .filter((f): f is File => f !== null);
      }
      if (!pasted.length) return;
      event.preventDefault();
      void latestSelect.current(pasted);
    }
    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [disabled, busy]);

  async function pasteFromClipboard() {
    if (disabled || busy) return;
    setError('');
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setError(es
        ? 'Tu navegador no permite leer el portapapeles desde el botón. Pulsa Ctrl+V (o Cmd+V) directamente.'
        : 'Your browser does not allow clipboard reading via button. Press Ctrl+V (or Cmd+V) directly.');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      const collected: File[] = [];
      for (const item of items) {
        const imgType = item.types.find(type => type.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
          collected.push(new File([blob], `clipboard-ecg.${ext}`, { type: imgType }));
        }
      }
      if (!collected.length) {
        setError(es
          ? 'No se encontró ninguna imagen en el portapapeles.'
          : 'No image was found in the clipboard.');
        return;
      }
      await selectFiles(collected);
    } catch {
      setError(es
        ? 'No se pudo leer el portapapeles. Permite el acceso o pulsa Ctrl+V (Cmd+V) en la página.'
        : 'Could not read the clipboard. Grant permission or press Ctrl+V (Cmd+V) on the page.');
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (disabled || busy) return;
    event.preventDefault();
    if (!dragging) setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (disabled || busy) return;
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length) void selectFiles(dropped);
  }

  return <div className="ecg-document-picker">
    <div
      className={`ecg-dropzone ${dragging ? 'is-drag-over' : ''} ${disabled || busy ? 'is-disabled' : ''}`}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="ecg-r-actions">
        <label className={`ecg-r-upload ecg-r-secondary ${disabled || busy ? 'is-disabled' : ''}`}>{label}
          <input type="file" multiple accept={ACCEPTED_ECG_INPUT_ACCEPT} disabled={disabled || busy} onChange={e => {
            const picked = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (picked.length) void selectFiles(picked);
          }} />
        </label>
        <button type="button" className="ecg-r-secondary" disabled={disabled || busy} onClick={() => void pasteFromClipboard()}>
          {es ? 'Pegar imagen (Ctrl+V)' : 'Paste image (Ctrl+V)'}
        </button>
      </div>
      <p className="ecg-r-muted">
        {es
          ? 'Arrastra y suelta aquí (o pega con Ctrl+V): PNG, JPG, WebP, TIFF, GIF, BMP, SVG, AVIF, HEIC, PDF o digital (JSON, CSV/TSV, WFDB .hea + .dat, XML HL7/MUSE).'
          : 'Drag and drop here (or paste with Ctrl+V): PNG, JPG, WebP, TIFF, GIF, BMP, SVG, AVIF, HEIC, PDF, or digital ECG (JSON, CSV/TSV, WFDB .hea + .dat, HL7/MUSE XML).'}
      </p>
    </div>
    {document && <section className="ecg-pdf-preview" aria-label={es ? 'Elegir página del PDF' : 'Choose PDF page'}>
      <h3>{es ? 'Selecciona la página con el ECG' : 'Select the ECG page'}</h3>
      <p>{es ? 'El PDF se abre en este dispositivo. Revisa que la página elegida incluya las derivaciones del mismo registro, sus etiquetas y la calibración.' : 'The PDF opens on this device. Check that the chosen page includes leads from the same recording, their labels and calibration.'}</p>
      <label>{es ? 'Página' : 'Page'} {page} / {document.numPages}
        <select value={page} disabled={busy || disabled} onChange={e => { const next = Number(e.target.value); setPage(next); void render(document, next); }}>
          {Array.from({ length: document.numPages }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
        </select>
      </label>
      {url && <img src={url} alt={es ? `Vista previa de la página ${page}` : `Preview of page ${page}`} />}
      <div className="ecg-r-actions">
        <button type="button" className="ecg-r-primary" disabled={busy || disabled || !image} onClick={() => { if (image) { const selected = image; close(); void onPick(selected); } }}>{es ? 'Usar esta página' : 'Use this page'}</button>
        <button type="button" className="ecg-r-quiet" onClick={close}>{es ? 'Cancelar PDF' : 'Cancel PDF'}</button>
      </div>
    </section>}
    {busy && !document && <button type="button" className="ecg-r-quiet" onClick={close}>{es ? 'Cancelar archivo' : 'Cancel file'}</button>}
    {busy && <p role="status">{es ? 'Abriendo el archivo en el dispositivo…' : 'Opening the file on this device…'}</p>}
    {error && <p className="ecg-r-error" role="alert">{error}</p>}
  </div>;
}
