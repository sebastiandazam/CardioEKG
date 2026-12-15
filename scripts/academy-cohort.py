"""Create a patient-disjoint training cohort, with no evaluation labels in model features."""
from pathlib import Path
import json,zipfile,io,ast,csv,sys,collections,hashlib
z=zipfile.ZipFile(sys.argv[1])
p=next(p for p in z.namelist() if p.endswith('/ptbxl_database.csv'))
db={r['ecg_id']:r for r in csv.DictReader(io.TextIOWrapper(z.open(p)))}
a=json.load(open('public/academy/index.json'))
patients={db[i]['patient_id'] for i,*_ in a}
assert len(patients)==len(a)==5000
codes=['CLBBB','CRBBB','1AVB','LAFB','LVH','IMI','ASMI','AFIB','STACH','NORM']
def signal(r):
    name=p.split('ptbxl_database')[0]+r['filename_lr']
    header=z.read(name+'.hea').decode().splitlines()[1:13]
    assert [x.split()[-1] for x in header]==['I','II','III','AVR','AVL','AVF','V1','V2','V3','V4','V5','V6']
    assert all(float(x.split()[2].split('(')[0])==1000 for x in header)
    b=z.read(name+'.dat')
    assert len(b)==24000
    return b
hashes=set()
for n,(i,*_) in enumerate(a):
    b=signal(db[i])
    assert b==Path('public/academy/%d.bin'%(n//25)).read_bytes()[(n%25)*24000:(n%25+1)*24000]
    hashes.add(hashlib.sha256(b).digest())
rows=[]
with open('../training.bin','wb') as f:
    for i,r in db.items():
        if r['patient_id'] in patients:continue
        labels=ast.literal_eval(r['scp_codes'])
        matching=[k for k in codes if labels.get(k,0)>=80]
        if not matching:matching=[k for k in ['AFIB','STACH'] if k in labels]
        if not matching:continue
        b=signal(r)
        if hashlib.sha256(b).digest() in hashes:continue
        f.write(b)
        rows.append([int(r['strat_fold']),matching])
print('Verified 5000 recordings. Training pool',len(rows),collections.Counter(k for _,ks in rows for k in ks))
json.dump(rows,open('../training.json','w'))

