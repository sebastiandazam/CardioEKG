"""From repository root: python scripts/academy-measure.py ../academy-measures.jsonl"""
import json,sys,os
from pathlib import Path
from multiprocessing import Pool
os.environ['OPENBLAS_NUM_THREADS']='1'
sys.path.insert(0,str(Path('server/measure').resolve()))
import numpy as np
from run_measure import measure_signals
def run(i):
    data=np.fromfile('public/academy/%d.bin'%(i//25),dtype='<i2',count=12000,offset=i%25*24000).reshape(1000,12)/1000
    traces={l:dict(mv=data[:,k].tolist(),seconds=10,recordingCalibration=dict(speed=25,gain=10,gainSource='digital')) for k,l in enumerate('I II III aVR aVL aVF V1 V2 V3 V4 V5 V6'.split())}
    try:
        value=measure_signals(dict(traces=traces,rhythmLead='II',axisComparable=True,simultaneous=True))
        return json.dumps([i,value],allow_nan=False,separators=(',',':'))
    except Exception as e:
        return json.dumps([i,{'error':repr(e)}])
if __name__=='__main__':
    start=0
    if Path(sys.argv[1]).exists():
        with open(sys.argv[1],'r+b') as prev:
            while row:=prev.readline():
                if not row.endswith(b'\n'):
                    prev.truncate(prev.tell()-len(row))
                    break
                assert json.loads(row)[0]==start
                start+=1
    with open(sys.argv[1],'a',encoding='utf8') as f, Pool(8) as p:
        for n,row in enumerate(p.imap(run,range(start,5000),2)):
            f.write(row+'\n')
            if n%25==0: f.flush()
