import { useContext, useState } from 'react'
import { useLanguage } from '../locale'
import { TermsEnabled } from './context'
import { searchTerms } from './lexicon'
import { Definition } from './TechnicalText'

export function GlossarySearch() {
  const { language } = useLanguage()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const enabled = useContext(TermsEnabled)
  if (!enabled) return null
  const es = language === 'es'
  const results = open ? searchTerms(query, language) : []
  return <details className="glossary-search" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{es ? 'Glosario del diagnóstico' : 'Diagnostic glossary'}</summary>
    {open && <>
      <p>{es ? 'Toca los términos subrayados en el informe o busca una sigla aquí.' : 'Tap underlined terms in the report or look up an abbreviation here.'}</p>
      <input type="search" autoComplete="off" maxLength={90} value={query} onChange={event => setQuery(event.target.value)}
        aria-label={es ? 'Buscar en el glosario' : 'Search glossary'} placeholder={es ? 'Ej. QRS, FA, Mobitz…' : 'E.g. QRS, AF, Mobitz…'}/>
      <p role="status">{results.length === 1 ? (es ? '1 entrada' : '1 entry') : results.length ? results.length + (es ? ' entradas' : ' entries') : (es ? 'Sin definición local. Consulta la literatura antes de interpretar este término.' : 'No local definition. Check the literature before interpreting this term.')}</p>
      <ul>{results.map(entry => <li key={entry.term}><Definition language={language} text={entry.term} entry={entry}/></li>)}</ul>
      {query.trim() && <p>{es ? 'Usa solo términos sin datos personales. Al abrir el enlace se envía la búsqueda a ' : 'Do not include personal data. Opening the link sends the search to '}
        <a href={'https://pubmed.ncbi.nlm.nih.gov/?term=' + encodeURIComponent(query.trim() + ' electrocardiography')} target="_blank" rel="noreferrer">PubMed ↗</a></p>}
    </>}
  </details>
}

