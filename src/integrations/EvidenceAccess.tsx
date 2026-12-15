import {useState} from 'react'
import {rememberOfficial} from './evidenceSession'

export function EvidenceAccess({es,official,onChange}:{es:boolean;official:boolean;onChange:(value:boolean)=>void}){
  const [temporary,setTemporary]=useState(false)
  return <div className="oe-access">
    <label>
      <input type="checkbox" checked={official} onChange={e=>{
        const enabled=e.target.checked
        setTemporary(!rememberOfficial(enabled))
        onChange(enabled)
      }}/>
      <span>{es?'Preferir la pestaña oficial de OpenEvidence':'Prefer the official OpenEvidence tab'}</span>
    </label>
    {temporary&&<small role="status">{es?'Este navegador no pudo guardar la preferencia. Solo se aplicará a esta revisión.':'This browser could not save your preference. It applies to this review only.'}</small>}
    <details>
      <summary>{es?'¿Se repite la verificación o te pide cookies?':'Repeated verification or cookie warning?'}</summary>
      <p>{es?'Si ves «¿Por qué esta verificación?», es un control antibots. Puede estar relacionado con JavaScript bloqueado o una red compartida. Abre el sitio oficial y completa allí la verificación. Si persiste, proporciona el ID del aviso al soporte de OpenEvidence.':'“Why this verification?” is an anti-bot check. Blocked JavaScript or a shared network can trigger it. Complete verification on the official site. If it persists, share the verification ID with OpenEvidence support.'}</p>
      <p>{es?'Si el aviso menciona cookies, inicia sesión en el sitio oficial. Si el navegador permite el acceso a la sesión desde este panel, vuelve y pulsa Recargar una vez. Si falla, continúa en la pestaña oficial.':'For a cookie warning, sign in on the official site. If your browser allows embedded session access, return and reload once. Otherwise stay in the official tab.'}</p>
      <p>{es?'Minimizar conserva los paneles de este caso. Cerrar paneles o volver al modo local los desconecta. Solo se guarda tu preferencia de apertura.':'Minimizing retains panels for this case. Closing panels or returning to local mode disconnects them. Only your opening preference is saved.'}</p>
    </details>
  </div>
}
