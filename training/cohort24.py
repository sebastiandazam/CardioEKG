import csv,ast,zipfile,json,io,hashlib,sys,random,os,re
from pathlib import Path
old=json.load(open('training/clinical-run/cohort-manifest.json'))
ext=sys.argv[1]=='ext'
prefix='../'+sys.argv[1]
z=zipfile.ZipFile(prefix+'.zip')
names=z.namelist()
seen=set()
if ext:
 excluded={x['record'].split('/')[-1] for x in old['cohorts']['chapman']}
 items=sorted(x for x in names if x.endswith('.hea') and Path(x).stem not in excluded)
 random.Random(2410).shuffle(items)
else:
 csvname=next(x for x in names if x.endswith('ptbxl_database.csv'))
 items=list(csv.DictReader(io.StringIO(z.read(csvname).decode('utf-8-sig'))))
 excluded=set(old['excluded_ptb_patients'])
 previous={x['patient_id'] for x in old['cohorts']['ptb']}
 items.sort(key=lambda x:x['patient_id'] not in previous)
 patients=set()
print(len(items),flush=True)
rows=[];bank=[];guided=0;skip=0
out=open(prefix+'.bin','wb')
dest=Path('public/academy')
if not ext:dest.mkdir(exist_ok=True)
allowed=['AFIB','CLBBB','CRBBB','1AVB','LAFB','LVH','STACH','SBRAD','IMI','ASMI','NORM']
for item in items:
 try:
  if ext:
   h=item;rid=Path(h).stem;lines=z.read(h).decode().replace('\r','').splitlines()
   tags={ln.split(':')[0].strip('# '):ln.split(':',1)[1].strip() for ln in lines if ln.startswith('#') and ':' in ln}
   age=int(tags['Age']);sex=tags['Sex'].lower();codes=tags['Dx'].split(',')
  else:
   if item['patient_id'] in excluded or item['patient_id'] in patients:continue
   rid=item['ecg_id'];age=int(float(item['age']));sex=['male','female'][int(item['sex'])]
   codes=[k for k,v in ast.literal_eval(item['scp_codes']).items() if v>=80]
   h=csvname[:-len('ptbxl_database.csv')]+item['filename_lr']+'.hea';lines=z.read(h).decode().replace('\r','').splitlines()
  if age<18 or sex not in ['male','female']:continue
  keys=lines[0].split();n=int(keys[3]);gain=int(float(lines[1].split()[2].split('/')[0].split('(')[0]))
  assert int(keys[1])==12 and int(keys[2])*10==n and all(l.split()[1]==('16+24' if ext else '16') and int(float(l.split()[2].split('/')[0].split('(')[0]))==gain for l in lines[1:13])
  assert [l.split()[-1].lower() for l in lines[1:13]]=='i ii iii avr avl avf v1 v2 v3 v4 v5 v6'.split()
  data=z.read(h[:-3]+'mat')[24:] if ext else z.read(h[:-3]+'dat');assert len(data)==24*n
  digest=hashlib.sha256(data).digest()
  if digest in seen:continue
  seen.add(digest)
  if not ext:patients.add(item['patient_id'])
  if len(rows)<(15000 if ext else 5000):
   rows.append([rid,age,sex,codes,n,out.tell(),gain]);out.write(data)
  elif not ext:
   code=next((k for k in allowed if k in codes),None)
   if not code or gain!=1000 or n!=1000:continue
   if len(bank)%25==0:pack=open(dest/(str(len(bank)//25)+'.bin'),'wb')
   pack.write(data);bank.append([rid,min(age,90),sex,code,codes])
   if len(bank)==5000:break
  if ext and len(rows)==15000:break
 except Exception as e:
  if skip<3:print('skip',rid,repr(e),lines[:2],flush=True)
  skip+=1
out.close();json.dump(rows,open(prefix+'.json','w'))
print('count',len(rows),len(bank),skip,flush=True)
if bank:
 pack.close()
 from collections import Counter
 print(Counter(b[3] for b in bank))
 json.dump(bank,open(dest/'index.json','w'))
