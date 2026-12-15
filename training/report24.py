import csv,json,glob,math,collections,statistics,os
from pathlib import Path
dest=Path('../../outputs')
def rows(name):
 return {r[0]:r for f in glob.glob('../'+name+'[0-9].jsonl') for r in (json.loads(l) for l in open(f))}
def interval(t,n):
 if not n:return ['NA']*3
 z=1.96;p=t/n;d=1+z*z/n;c=(p+z*z/2/n)/d;w=z*math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d
 return [round(x,4) for x in [p,c-w,c+w]]
def val(x,n):return interval(x,n)[0]
codes=[('FA','164889003','af-consider','atrial-fibrillation',''),('BCRD','713427006','rbbb-morphology','rbbb-complete','59118001'),('BCRI','733534002','lbbb-morphology','lbbb-complete-aha','164909002'),('BAV1','270492004','pr-long','first-degree-av-block','')]
table=csv.writer(open(dest/'Metricas.csv','w',encoding='utf-8-sig',newline=''))
table.writerow('Ruta Grupo Patron Tipo VP FP FN VN Sensibilidad Se_inf Se_sup Especificidad Sp_inf Sp_sup VPP VPN F1'.split())
raw=csv.writer(open(dest/'Comparacion.csv','w',encoding='utf-8-sig',newline=''))
raw.writerow(['Base','ID','Hipótesis previa','Resolución previa','Hipótesis actual','Resolución actual','Hallazgos previos','Hallazgos actuales','Prioridad primaria anterior','Prioridad primaria actual'])
for k in ['ptb','ext']:
 meta={r[0]:r for r in json.load(open('../'+k+'.json'))}
 old=rows('old'+k);new=rows('new'+k)
 assert len(new)==len(old)==len(meta)
 print(k,len(new),'errores',sum(not x[1] and x[1]==None for x in new.values()))
 print('cambios',sum(new[i][2:4]!=old[i][2:4] for i in meta))
 for i in meta:
  a=old[i];b=new[i]
  raw.writerow([k,i,*a[2:4],*b[2:4],' '.join(a[1] or []),' '.join(b[1] or []),a[-1],b[-1]])
 if k=='ptb':
  normal=[r for i,r in new.items() if 'NORM' in meta[i][3]]
  print('NORM',len(normal),collections.Counter(r[2] for r in normal).most_common(4))
  continue
 before=rows('pyresult');py=rows('consresult')
 for name,r in [('TS23',old),('TS24',new),('PythonInicial',before),('Python24',py),('PythonControl',rows('secondresult'))]:
  print(name,len(r),sum(z[1]==None for z in r.values()),collections.Counter(z[3] for z in r.values() if z[1]!=None))
  for group in ['todos','male','female','18-64','65+']:
   for label,ref,flag,main,ignore in codes:
    for mode in ['hallazgo','principal']:
     tp=fp=fn=tn=0
     for i,z in r.items():
      _,age,sex,dx,*_=meta[i]
      if group not in ['todos',sex,'65+' if age>=65 else '18-64'] or z[1]==None or (ignore in dx and ref not in dx):continue
      yes=ref in dx
      pred=flag in z[1] if mode=='hallazgo' else main==z[2] and z[3]!='insufficient-to-differentiate'
      if yes and pred:tp+=1
      elif yes:fn+=1
      elif pred:fp+=1
      else:tn+=1
     metrics=[tp,fp,fn,tn,*interval(tp,tp+fn),*interval(tn,tn+fp),val(tp,tp+fp),val(tn,tn+fn),val(2*tp,2*tp+fp+fn)]
     if group=='todos' and mode=='hallazgo':print(label,metrics[:5],metrics[7],metrics[-1])
     table.writerow([name,group,label,mode,*metrics])
 diff=csv.writer(open(dest/'Concordancia.csv','w',encoding='utf-8-sig',newline=''))
 diff.writerow(['Medición','Pares','Sesgo Python menos TS','MAE','Límite inferior','Límite superior'])
 for j,col in enumerate(['FC','PR','QRS','QT','Eje']):
  a=[v[5][j]-new[i][5][j] for i,v in py.items() if v[1]!=None and v[5][j]!=None and new[i][5][j]!=None]
  if j==4:a=[(x+180)%360-180 for x in a]
  if len(a)>1:
   m=statistics.mean(a);w=1.96*statistics.stdev(a)
   diff.writerow([col,len(a),*[round(x,2) for x in (m,statistics.mean(map(abs,a)),m-w,m+w)]])

