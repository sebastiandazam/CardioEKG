import json,csv,glob
from pathlib import Path
out=Path('../../outputs')
kb=[json.load(open(f,encoding='utf8')) for f in glob.glob('src/ecg/knowledge/kb/*.json')]
refs={r['id']:r for b in kb for r in b['references']}
entities=[e for b in kb for e in b['entities']]
n=miss=0
with open(out/'Fuentes.csv','w',encoding='utf-8-sig',newline='') as file:
 w=csv.writer(file)
 w.writerow(['Hipótesis','Criterio','Papel','Texto','Referencia','Cita','Enlace','Nivel de revisión declarado'])
 for e in entities:
  for c in e['criteria']:
   n+=1
   r=refs.get(c.get('ref'),{})
   if not r:miss+=1
   w.writerow([e['name']['es'],c['id'],c['role'],c['text']['es'],c.get('ref',''),r.get('citation',''),r.get('url') or ('https://doi.org/'+r['doi'] if r.get('doi') else ''),r.get('verificationLevel','Registro previo' if r else 'Exclusión local sin referencia directa')])
print(len(entities),n,len(refs),miss)

