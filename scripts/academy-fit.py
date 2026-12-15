"""Fit only from training.bin produced by academy-cohort.py, never from the 5000 cases."""
import numpy as np,json,xgboost as xgb
rows=json.load(open('../training.json'))
X=np.fromfile('../features.bin',np.float32).reshape(len(rows),-1)
codes=['CLBBB','CRBBB','1AVB','LAFB','LVH','IMI','ASMI','AFIB','STACH','NORM']
good=np.isfinite(X).all(1)
fit=np.array([f<=8 for f,_ in rows])&good
val=~fit&good
y=np.array([codes.index(c[0]) for f,c in rows])
print('development',fit.sum(),'validation',val.sum(),'skipped',sum(~good),flush=True)
def train(mask,depth,power,rounds):
 w=(sum(mask)/np.bincount(y[mask]))**power
 weights=w[y[mask]]
 d=xgb.DMatrix(X[mask],label=y[mask],weight=weights/weights.mean(),nthread=3)
 return xgb.train(dict(objective='multi:softprob',num_class=len(codes),tree_method='hist',max_bin=64,nthread=3,max_depth=depth,eta=.14,min_child_weight=3,subsample=.88,colsample_bytree=.55,seed=29,base_score=.5),d,rounds)
def metric(prob):
 z=prob.argmax(1)
 correct=(z==y[val])
 balanced=np.mean([correct[y[val]==i].mean() for i in range(10)])
 false_normal=((z==9)&(y[val]!=9)).sum()/sum(y[val]!=9)
 return np.round([.45*correct.mean()+.55*balanced-.2*false_normal,correct.mean(),balanced,false_normal],5)
best=-1
for depth,power,rounds in [(4,.56,80),(5,.56,120),(4,.75,130)]:
 m=train(fit,depth,power,rounds)
 score=metric(m.inplace_predict(X[val]))
 print(depth,power,rounds,score,flush=True)
 if score[0]>best:best=score[0];params=(depth,power,rounds)
print('selected',params,flush=True)
model=train(good,*params)
def encode(n):
 if 'leaf' in n:return n['leaf']
 children={c['nodeid']:c for c in n['children']}
 return [int(n['split'][1:]),n['split_condition'],encode(children[n['yes']]),encode(children[n['no']])]
trees=[encode(json.loads(t)) for t in model.get_dump(dump_format='json')]
json.dump(dict(codes=codes,trees=trees),open('public/models/academy-v1.json','w'),separators=(',',':'))
np.save('../predict-check.npy',model.inplace_predict(X[good][:100]).argmax(1))
print('done')