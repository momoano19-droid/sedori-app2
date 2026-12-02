'use strict';

window.sedoriListingRemovals = (() => {
  const setupKey = 'sedori_sheets_connection_v1';
  const queueKey = workbook => 'sedori_sheet_listing_deletions_v1_' + workbook;
  const load = (key,fallback) => JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  const blank = value => value == null || value === '';
  const unsold = row => blank(row[1]) && blank(row[5]);

  function stage(product) {
    if (product.status !== '出品中' || product.sale) return;
    const {book} = load(setupKey,{});
    if (!book) return;
    const {listedRows = []} = load(setupKey+'_'+book,{});
    const known = listedRows.find(row=>row.id===product.id);
    if (!known) return;
    const key=queueKey(book), queue=load(key,[]);
    localStorage.setItem(key,JSON.stringify([...queue.filter(row=>row.id!==product.id),known]));
  }

  async function reconcile({api,core,workbook,previous,local,links,typed,layouts}) {
    const issues=[], reset=[], dropped=[];
    const linkedIds=new Set(links.map(link=>link.metadataValue));
    const typedIds=new Set(typed.map(row=>row.id).filter(Boolean));
    const byId=new Map(local.map(product=>[product.id,product]));
    const key=queueKey(workbook), queue=load(key,[]);
    const held=new Set();
    for (const target of queue) {
      if (byId.has(target.id)) continue;
      try {
        const matches=links.filter(link=>link.metadataValue===target.id);
        if (!matches.length && !typedIds.has(target.id) && layouts.get(target.sheetId)?.idColumn!=null) {
          dropped.push(target.id); continue;
        }
        const match=matches[0], range=match?.location?.dimensionRange;
        const layout=layouts.get(range?.sheetId);
        if (matches.length!==1 || match.metadataId!==target.metadataId || range?.sheetId!==target.sheetId ||
            range.endIndex!==range.startIndex+1 || range.startIndex<3 || layout?.idColumn==null ||
            typed.filter(row=>row.id===target.id).length!==1) throw Error('紐付け先を確認してください。');
        const liveLinks=await api.linkRows();
        const current=liveLinks.find(link=>link.metadataId===target.metadataId);
        const location=current?.location?.dimensionRange;
        const values=await api.lookup([target.metadataId],'UNFORMATTED_VALUE');
        const row=core.sheetRecord(values.get(target.metadataId) || [],layout);
        if (current?.metadataValue!==target.id || location?.sheetId!==range.sheetId ||
            location?.startIndex!==range.startIndex || location?.endIndex!==range.endIndex ||
            liveLinks.filter(link=>link.metadataValue===target.id ||
              (link.location?.dimensionRange?.sheetId===range.sheetId &&
               link.location?.dimensionRange?.startIndex===range.startIndex)).length!==1 ||
            row[core.productIdSlot]!==target.id || core.normalize(row[4])!==target.name || !unsold(row)) {
          throw Error('行の状態が変わったか、販売情報があるため削除を保留しました。');
        }
        await api.removeListedRow(range.sheetId,range.startIndex);
        dropped.push(target.id);
      } catch (error) {
        if (error.status===401) throw error;
        held.add(target.id);
        issues.push(target.name+'／管理表の削除を保留しました。'+error.message);
      }
    }
    if (dropped.length) {
      const done=new Set(dropped);
      localStorage.setItem(key,JSON.stringify(load(key,[]).filter(row=>!done.has(row.id))));
    }
    for (const row of previous) {
      const product=byId.get(row.id);
      if (!product || product.status!=='出品中' || product.sale ||
          linkedIds.has(row.id) || typedIds.has(row.id) || layouts.get(row.sheetId)?.idColumn==null ||
          core.normalize(product.name)!==row.name || product.listedDate!==row.listedDate) continue;
      reset.push(product);
    }
    const resetIds=await core.markRemovedListings(reset,workbook);
    return {resetIds,dropped,held,issues};
  }

  return {stage,reconcile,unsold};
})();
