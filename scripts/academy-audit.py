"""Audit source annotations after model selection. Not an input to training or inference."""
import json,csv,zipfile,io,ast,sys
with zipfile.ZipFile(sys.argv[1]) as z:
    with z.open(next(p for p in z.namelist() if p.endswith('/ptbxl_database.csv'))) as f:
        db={r['ecg_id']:ast.literal_eval(r['scp_codes']) for r in csv.DictReader(io.TextIOWrapper(f))}
rows=json.load(open('public/academy/index.json'))
assert all(x[3] in db[x[0]] for x in rows)
json.dump([list(db[x[0]]) for x in rows],open('../annotations.json','w'))