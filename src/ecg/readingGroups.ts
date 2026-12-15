import type {PresumptiveEntity, PresumptiveSummary} from './knowledge'

// Preserve the engine's resolution. One entity can be returned both as a
// competitor and a differential. Only display it once in the reading.
export function readingGroups(result?:PresumptiveSummary){
  const seen=new Set<string>()
  function take(items:(PresumptiveEntity|null|undefined)[]){
    return items.filter((item):item is PresumptiveEntity=>{
      if(!item||seen.has(item.id))return false
      seen.add(item.id)
      return true
    })
  }
  const undecided=result?.resolution==='insufficient-to-differentiate'
  const main=take(undecided?[result?.primary,...result?.competing??[]]:[result?.primary])
  const concurrent=take(result?.concurrent??[])
  const rhythm=take([result?.baseRhythm])
  const alternatives=take([...(result?.competing??[]),...(result?.differentials??[]).filter(d=>d.status==='met')])
  const possible=take((result?.differentials??[]).filter(d=>d.status==='possible'))
  const missing=take([...result?.cannotExclude??[],...(result?.differentials??[]).filter(d=>d.status==='not-evaluable')])
  return {undecided,main,concurrent,rhythm,alternatives,possible,missing}
}