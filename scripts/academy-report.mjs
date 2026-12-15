import fs from 'node:fs'
import assert from 'node:assert/strict'
import {names,legacyClass} from '../src/study/academyModel.ts'
const read=p=>fs.readFileSync(p,'utf8').trim()
const rows=p=>read('../'+p+'.jsonl').split('\n').map(JSON.parse)
const pred=rows('predicted'),old=rows('rules'),source=JSON.parse(read('../annotations.json'))
const a=JSON.parse(read('public/academy/index.json'))
for(const list of [a,pred,old,source])assert.equal(list.length,5000)
const all=a.map(([,age,sex,y,tags],i)=>{
 assert.equal(pred[i][0],i)
 assert.equal(old[i][0],i)
 const [,p,q]=pred[i],id=old[i][1],base=legacyClass(id)
 assert(names[y]&&names[p]&&source[i].includes(y))
 return {i,y,p,q,base,id,hit:y===p,also:source[i].includes(p),tags,sex,age}
})
const count=f=>all.filter(f).length
const pct=x=>(x*100).toFixed(2).replace('.',',')+' %'
const freq=l=>Object.entries(l.reduce((o,k)=>(o[k]=(o[k]||0)+1,o),{})).sort((a,b)=>b[1]-a[1])
const hit=count(r=>r.hit),also=count(r=>r.also),mapped=count(r=>r.base),prior=count(r=>r.base===r.y)
const metrics=Object.keys(names).map(c=>{
 const subset=all.filter(r=>r.y===c),n=subset.length,k=subset.filter(r=>r.hit).length,positive=count(r=>r.p===c)
 const confusion=freq(subset.filter(r=>!r.hit).map(r=>r.p)).slice(0,2).map(([x,m])=>x+' ('+m+')').join(', ')
 return {c,n,k,positive,confusion}
}).sort((a,b)=>b.n-a.n)
const macro=metrics.reduce((s,r)=>s+r.k/r.n,0)/metrics.length
const oldErrors=freq(all.filter(r=>r.y==='NORM'&&r.base!=='NORM').map(r=>r.id)).slice(0,5)
console.log({hit,also,mapped,prior,macro,oldErrors,errors:count(r=>r.id==='error')})
fs.writeFileSync('../evaluacion-5000.csv','\ufeffcaso;principal;codigos_ptbxl;regla_anterior;aproximacion_anterior;modelo;segunda;acierto_principal;presente_en_ptbxl\r\n'+all.map(r=>[r.i+1,r.y,source[r.i].join('|'),r.id,r.base,r.p,r.q,+r.hit,+r.also].join(';')).join('\r\n'))
fs.writeFileSync('public/academy-evaluation.html',`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Academia · Evaluación de 5.000 ECG</title>
<style>*{box-sizing:border-box}body{margin:auto;max-width:980px;padding:clamp(14px,4vw,48px);background:#fcf8f5;color:#381e29;font:16px/1.55 system-ui}header{padding:24px;border-radius:20px;background:linear-gradient(115deg,#3a1426,#961638);color:white;border-bottom:4px solid #f66b24}h1,h2{line-height:1.16}h1{font-size:clamp(26px,5vw,42px);margin:14px 0}h2{margin-top:32px}a,b{color:#971039}div{overflow:auto;border-radius:14px;background:white}table{border-collapse:collapse;width:100%;text-align:left;font-size:14px}td,th{padding:11px;border-bottom:1px solid #eddfdc;white-space:nowrap}th{background:#f4e4df}td:first-child,th:first-child{position:sticky;left:0;background:#fff5ef;max-width:220px;white-space:normal}small{display:block;color:#69525b}footer{border-top:1px solid #dbcac6;margin-top:26px;padding-top:14px}</style>
<header>CardioEKG · Academia / 1.30.0<h1>${hit} aciertos en 5.000 ECG</h1>${pct(hit/5000)} de coincidencia con la categoría principal · ${pct(macro)} de sensibilidad media dando el mismo peso a cada clase</header>
<p>El modelo eligió una de diez categorías para cada trazado. En ${5000-hit} casos difirió de la referencia principal de Academia. En ${also-hit} de esas discrepancias, la predicción figuraba entre los demás códigos del registro original, sin filtrar por certeza. Esas discrepancias siguen contando como errores.</p>
<h2>¿Qué se le escapó al modelo?</h2>
<p>Clasificó como NORM ${count(r=>r.p==='NORM'&&r.y!=='NORM')} de los 1.726 ECG de otras categorías. Entre ellos había ${count(r=>r.p==='NORM'&&['IMI','ASMI'].includes(r.y))} con patrón de infarto. Asignó otra categoría a ${count(r=>r.y==='NORM'&&!r.hit)} de los 3.274 NORM. Predecir siempre NORM acertaría el 65,48 %.</p>
<div tabindex="0" aria-label="Métricas por categoría"><table><tr><th>Referencia</th><th>Aciertos / casos</th><th>Sensibilidad</th><th>Precisión</th><th>Confusiones más frecuentes</th></tr>
${metrics.map(({c,n,k,positive,confusion})=>`<tr><td><b>${c}</b><small>${names[c][0]}</small></td><td>${k} / ${n}</td><td>${pct(k/n)}</td><td>${positive?pct(k/positive):'—'}</td><td>${confusion||'—'}</td></tr>`).join('')}</table></div>
<small>La sensibilidad divide los aciertos por los casos de referencia y la precisión por las predicciones de cada clase. Con ocho casos de AFIB y uno de STACH como etiqueta principal, sus sensibilidades son inestables.</small>
<h2>Qué explica las diferencias</h2>
<p><b>Ritmo y morfología coexisten.</b> De las 83 predicciones de AFIB, 69 tienen ese código en PTB-XL. Para STACH son 82 de 90. La clave docente elige una sola respuesta. Por eso la precisión frente a esa clave puede ser baja aunque el ritmo aparezca anotado.</p>
<p><b>Intervalos y patrones superpuestos.</b> En 1AVB, 19 resultados se inclinaron por LAFB. En IMI, 18 se confundieron con ASMI y otros 18 con NORM. El ciclo mediano reduce la influencia de latidos aislados, pero puede ocultar variaciones. La resolución de 10 ms por muestra limita la localización de los bordes. Son hipótesis para revisión del trazado, no causas demostradas.</p>
<h2>Comparación con el lector por criterios</h2>
<p>De 5.000 primeras hipótesis, ${mapped} admitían una correspondencia aproximada y ${prior} coincidían con la categoría principal (${pct(prior/mapped)} de las comparables). Quedaron ${5000-mapped} sin equivalencia, incluidos ${count(r=>r.id==='error')} fallos de ejecución. En ECG NORM destacaron estas salidas distintas de NORM.</p>
<ul>${oldErrors.map(([k,n])=>'<li>'+k+' · '+n+'</li>').join('')}</ul>
<p>El lector abierto prioriza hallazgos y alertas. El mapeo exploratorio agrupa ritmo sinusal con NORM e hipótesis de elevación de ST por territorio con IMI o ASMI, aunque no son equivalentes clínicos. No se puede interpretar la diferencia como ganancia de exactitud clínica. Se conservan las reglas y alertas por separado.</p>
<h2>Cómo se hizo la prueba</h2>
<p>Se cotejaron los bytes de los 5.000 ECG con PTB-XL y se excluyeron del entrenamiento sus 5.000 pacientes y señales idénticas. El lector previo usó las medidas de Python, edad y sexo disponibles. El clasificador solo recibió 12 señales digitales de 10 s a 100 Hz. Se comparó por código después de la predicción.</p>
<p>Se probaron dos conjuntos de características y tres configuraciones de XGBoost por conjunto. En 8.366 registros de desarrollo y 2.066 de validación se ponderaron los aciertos (45 %), la sensibilidad media (55 %) y una penalización de 0,20 por la fracción de anormales clasificados como NORM. La configuración elegida obtuvo 84,80 % de aciertos en validación. Se reajustó con los 10.432 registros antes de evaluar Academia.</p>
<p><b>Uso exclusivamente docente.</b> La evaluación es interna y comparte fuente con el entrenamiento. No valida la detección de urgencias, los ECG fotografiados, el OCR ni el rendimiento en otros centros. Una etiqueta de archivo no establece el diagnóstico clínico ni la antigüedad del hallazgo.</p>
<footer>14 de diciembre de 2026 · Señales reempaquetadas y análisis derivados de <a href="https://physionet.org/content/ptb-xl/1.0.3/">PTB-XL 1.0.3, Wagner et al.</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></footer></html>`)
