import json,sys,numpy as np
sys.path.insert(0,'server/measure')
from run_measure import measure_signals,LEADS
records=json.load(open('../ext.json'))
with open('../ext.bin','rb') as f, open('../'+(sys.argv[2] if len(sys.argv)>2 else 'consensus')+sys.argv[1]+'.jsonl','w') as out:
 for i in range(int(sys.argv[1])+(300 if len(sys.argv)>2 else 0),600 if len(sys.argv)>2 else 300,4):
  rid,age,sex,dx,n,off,g=records[i]
  f.seek(off)
  x=np.frombuffer(f.read(n*24),'<i2').reshape(-1,12)/g
  payload={'traces':{l:{'mv':x[:,k].tolist(),'seconds':10} for k,l in enumerate(LEADS)},'axisComparable':True,'simultaneous':True}
  try:res=measure_signals(payload)
  except Exception as e:res={'error':str(e)}
  print(json.dumps([rid,res],allow_nan=False),file=out,flush=True)
