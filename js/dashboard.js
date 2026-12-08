'use strict';

function dashboardStock(rows) {
  const review = window.sedoriInventoryReview;
  const month = review.cutoff();
  return rows.filter(product => !product.sale && product.status !== '販売済' && !review.isExcluded(product) && !review.needsReview(product, month));
}
(()=>{
const $=id=>document.getElementById(id), today=()=>new Date(Date.now()+32400000).toISOString().slice(0,10), yen=n=>n==null?'未入力':n.toLocaleString('ja-JP')+'円', pct=(a,b)=>a!==null&&b?(a/b*100).toFixed(1)+'%':'—';
const el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e;};
const num=n=>Number.isFinite(n)?n:0, sum=(a,f)=>a.reduce((s,p)=>s+f(p),0), shift=(m,n)=>{const [y,k]=m.split('-').map(Number);const d=new Date(Date.UTC(y,k-1+n,1));return d.toISOString().slice(0,7);}, days=m=>{const [y,k]=m.split('-').map(Number);return new Date(Date.UTC(y,k,0)).getUTCDate();};
const profit=p=>p.sale.price-p.cost-p.sale.fee-p.sale.shipping-p.sale.packing;
let products=[],db,ready=false;
const sales=()=>products.filter(p=>p.sale&&typeof p.sale.date==='string');
const monthSales=m=>sales().filter(p=>p.sale.date.slice(0,7)===m);
const purchaseDaily = window.sedoriPurchaseDaily;
let purchaseLedger;

function renderPurchaseDays(month) {
  const picker = $('purchaseDay');
  const previous = picker.value;
  const defaultDate = today().startsWith(month) ? today() : month + '-01';
  const dates = Array.from({ length: days(month) }, (_, index) =>
    month + '-' + String(index + 1).padStart(2, '0'));
  picker.replaceChildren(...dates.map((date, index) => {
    const option = el('option', (index + 1) + '日');
    option.value = date;
    return option;
  }));
  const chart = $('purchaseChart');
  const info = dates.map(date => purchaseLedger.day(date));
  const maxAmount = Math.max(1, ...info.map(day => day.amount));
  const buttons = dates.map((date, index) => {
    const day = info[index];
    const summary = date + ' ' + purchaseDaily.label(day);
    const button = el('button');
    button.type = 'button';
    button.setAttribute('aria-label', summary);
    button.title = summary;
    const bar = el('span');
    bar.className = 'purchaseChartBar';
    if (day.amount > 0) bar.style.height = Math.max(2, day.amount / maxAmount * 90) + 'px';
    const number = index + 1;
    const tick = el('span', number === 1 || number % 5 === 0 ? String(number) : '');
    tick.className = 'purchaseChartTick';
    button.append(bar, tick);
    button.onclick = () => selectDay(index);
    return button;
  });
  function selectDay(index) {
    picker.value = dates[index];
    buttons.forEach((button, buttonIndex) => button.setAttribute('aria-pressed', String(index === buttonIndex)));
    purchaseDaily.renderDetail($('purchaseDayDetail'), dates[index], info[index]);
  }
  chart.replaceChildren(...buttons);
  picker.onchange = () => selectDay(picker.selectedIndex);
  selectDay(dates.indexOf(dates.includes(previous) ? previous : defaultDate));
}

function stats(a){const revenue=sum(a,p=>p.sale.price),cost=sum(a,p=>p.cost),fee=sum(a,p=>p.sale.fee),shipping=sum(a,p=>p.sale.shipping),packing=sum(a,p=>p.sale.packing);return {revenue,cost,fee,shipping,packing,expense:cost+fee+shipping+packing,net:a.some(p=>p.cost==null||p.sale.fee==null)?null:revenue-cost-fee-shipping-packing,count:a.length};}
function metrics(id,rows){const root=$(id);root.replaceChildren();for(const [label,value,color] of rows){const d=el('div');d.className='dashMetric';const v=el('strong',value);if(color)v.className=color;d.append(el('small',label),v);root.append(d);}}
const color=n=>n===null?'':n<0?'dashNegative':'dashPositive';
function breakdown(id,a,key){const root=$(id);root.replaceChildren();const groups=new Map();for(const p of a){const k=key(p)||'未設定';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p);}if(!groups.size)root.append(el('p','販売記録なし'));for(const [k,v] of [...groups].sort((a,b)=>stats(b[1]).revenue-stats(a[1]).revenue)){const s=stats(v),r=el('div');r.className='dashRow';r.append(el('span',k+' / '+s.count+'点'),el('span','売上 '+yen(s.revenue)+' ／ 利益 '+yen(s.net)));root.append(r);}}
const goalKey='sedori_dashboard_monthly_goals_v1';
const goalFields=[['revenue','売上','goalRevenue','#3976f6'],['net','実利益','goalNet','#16865b'],['purchase','仕入金額','goalPurchase','#b98b41'],['count','販売個数','goalCount','#3976f6']];
let goalEditingMonth=null;
function readGoals(){const raw=localStorage.getItem(goalKey);const data=raw===null?{}:JSON.parse(raw);if(!data||typeof data!=='object'||Array.isArray(data))throw Error('invalid goals');return data;}
function closeGoalForm(){goalEditingMonth=null;$('goalForm').hidden=true;}
function renderGoals(m,s,purchase){
 if(goalEditingMonth!==m)closeGoalForm();
 $('goalMonth').textContent=m.replace('-','年')+'月';
 const root=$('goalRows');root.replaceChildren();let goals={};
 try{goals=readGoals()[m]||{};$('goalEdit').disabled=false;}catch(e){$('goalEdit').disabled=true;$('goalNotice').textContent='目標データを読み込めません。';}
 const actual={revenue:s.revenue,net:s.net,purchase,count:s.count};
 for(const [key,label,id,c] of goalFields){const format=key==='count'?n=>n.toLocaleString('ja-JP')+'点':yen;const a=actual[key],g=goals[key],valid=Number.isSafeInteger(g)&&g>0;const row=el('div');row.className='dashGoalRow';const head=el('div');head.className='dashGoalLine';head.append(el('b',label),el('span',valid?pct(a,g):'未設定'));const line=el('div');line.className='dashGoalLine';const value=el('strong',format(a));value.style.color=a<0?'#b42318':c;line.append(value,el('span',valid?'／ '+format(g):'目標未設定'));row.append(head,line);if(valid&&a!==null){const track=el('div'),fill=el('div');track.className='dashGoalTrack';fill.className='dashGoalFill';fill.style.width=Math.max(0,Math.min(100,a/g*100))+'%';fill.style.background=c;track.append(fill);row.append(track,el('small',a>=g?'目標達成':'目標まで残り '+format(g-a)));}if(key==='purchase'){const note=el('p','仕入計画額に対する進捗（支出の推奨ではありません）');note.className='dashNote';row.append(note);}root.append(row);}
 const now=today(),current=now.slice(0,7),elapsed=Number(now.slice(-2));
 if(m===current){const d=stats(monthSales(m).filter(p=>p.sale.date<=now));const forecast=n=>n===null?null:Math.round(n*days(m)/elapsed);metrics('goalForecast',[['予測売上',yen(forecast(d.revenue))],['予測実利益',yen(forecast(d.net)),color(d.net)]]);$('goalForecastNote').textContent=elapsed+'日経過時点の販売実績ペースによる参考値（当日を含む）。';}
 else if(m<current){metrics('goalForecast',[['確定月の売上',yen(s.revenue)],['確定月の実利益',yen(s.net),color(s.net)]]);$('goalForecastNote').textContent='過去月は予測ではなく登録済み実績を表示します。';}
 else{metrics('goalForecast',[['予測売上','—'],['予測実利益','—']]);$('goalForecastNote').textContent='未来月の予測はありません。';}
}
$('goalEdit').onclick=()=>{try{const m=$('month').value,g=readGoals()[m]||{};for(const [key,,id] of goalFields)$(id).value=Number.isSafeInteger(g[key])&&g[key]>0?g[key]:'';goalEditingMonth=m;$('goalForm').hidden=false;$('goalNotice').textContent='';}catch(e){$('goalNotice').textContent='目標を読み込めません。';}};
$('goalCancel').onclick=closeGoalForm;
$('goalForm').onsubmit=e=>{e.preventDefault();if(goalEditingMonth!==$('month').value)return;try{const data=readGoals(),g={};for(const [key,,id] of goalFields){const raw=$(id).value;if(raw==='')continue;const n=Number(raw);if(!Number.isSafeInteger(n)||n<1||n>999999999999)throw Error('invalid');g[key]=n;}if(Object.keys(g).length)data[goalEditingMonth]=g;else delete data[goalEditingMonth];localStorage.setItem(goalKey,JSON.stringify(data));closeGoalForm();render();$('goalNotice').textContent='目標を保存しました。';}catch(e){$('goalNotice').textContent='目標を保存できません。入力値や端末の保存設定を確認してください。';}};
function dayValue(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;const t=Date.parse(v);return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v?t/86400000:null;}
function efficiencyData(all,m,now){
 const endToday=dayValue(now),start=dayValue(m+'-01'),end=dayValue(shift(m,1)+'-01')-1,cut=Math.min(end,endToday);
 const active=dashboardStock(all);
 const sold=all.filter(p=>p.sale&&String(p.sale.date).slice(0,7)===m&&dayValue(p.sale.date)!==null&&dayValue(p.sale.date)<=endToday);
 const bought=all.filter(p=>String(p.date).slice(0,7)===m&&dayValue(p.date)!==null&&dayValue(p.date)<=endToday);
 const ages=active.map(p=>{const d=dayValue(p.date);return d===null||d>endToday?null:endToday-d;});
 const durations=sold.map(p=>{const a=dayValue(p.date),b=dayValue(p.sale.date);return a===null||b<a?null:b-a;});
 const avg=a=>a.length&&a.every(Number.isFinite)?sum(a,x=>x)/a.length:null;
 const validCost=p=>Number.isFinite(p.cost)&&p.cost>=0;
 let turnover=null;
 // Reconstructed from retained product records only; no historical snapshots exist.
 if(cut>=start&&all.length&&all.every(p=>{const d=dayValue(p.date),v=p.sale?dayValue(p.sale.date):null;return validCost(p)&&d!==null&&d<=endToday&&(p.sale?v!==null&&v>=d&&v<=endToday:p.status!=='販売済');})){
 const opening=sum(all.filter(p=>dayValue(p.date)<start&&(!p.sale||dayValue(p.sale.date)>=start)),p=>p.cost);
 const closing=sum(all.filter(p=>dayValue(p.date)<=cut&&(!p.sale||dayValue(p.sale.date)>cut)),p=>p.cost);
 const base=(opening+closing)/2;if(base>0)turnover=sum(sold,p=>p.cost)/base;
 }
 const buckets=[0,0,0,0,0,0];for(const a of ages)buckets[a===null?5:a<15?0:a<30?1:a<60?2:a<90?3:4]++;
 return {turnover,avgSale:avg(durations),avgAge:avg(ages),oldRate:active.length&&ages.every(Number.isFinite)?buckets.slice(2,5).reduce((a,b)=>a+b,0)/active.length*100:null,avgCost:avg(bought.map(p=>validCost(p)?p.cost:null)),avgProfit:avg(sold.map(p=>[p.cost,p.sale.price,p.sale.fee,p.sale.shipping,p.sale.packing].every(Number.isFinite)?profit(p):null)),buckets,total:active.length};
}
function renderEfficiency(m){const d=efficiencyData(products,m,today()),fmt=(v,u,n=1)=>v===null?'算出不可':v.toFixed(n)+u,money=v=>v===null?'算出不可':yen(Math.round(v));$('effMonth').textContent=m.replace('-','年')+'月の実績';metrics('effMonthly',[['月間在庫回転率（参考）',fmt(d.turnover,'回',2)],['平均販売日数',fmt(d.avgSale,'日')],['平均仕入単価',money(d.avgCost)],['平均実利益／商品',money(d.avgProfit),d.avgProfit===null?'':color(d.avgProfit)]]);$('turnoverNote').textContent='回転率＝売上原価 ÷ 月初・月末（当月は本日）の平均在庫原価。現存する商品記録からの復元値です。削除済み商品や過去の変更は反映できません。平均在庫原価が0円の場合は算出不可。';metrics('effCurrent',[['平均在庫日数',fmt(d.avgAge,'日')],['長期在庫率（30日以上）',fmt(d.oldRate,'%')]]);const root=$('ageRows');root.replaceChildren();const labels=['0〜14日','15〜29日','30〜59日','60〜89日','90日以上','日付不明'],colors=['#3976f6','#16865b','#d4a14c','#d97706','#b42318','#94a3b8'];d.buckets.forEach((n,i)=>{if(i===5&&!n)return;const row=el('div'),head=el('div'),track=el('div'),fill=el('div');row.className='dashAgeRow';head.className='dashAgeHead';track.className='dashAgeTrack';fill.className='dashAgeFill';head.append(el('span',labels[i]),el('b',n+'点'));fill.style.width=(d.total?n/d.total*100:0)+'%';fill.style.background=colors[i];track.append(fill);row.append(head,track);root.append(row);});$('ageNote').textContent='在庫合計：'+d.total+'点。対象月にかかわらず現在の在庫を集計します。';}

const expenseKey='sedori_other_expenses_v1';
const expenseCategories=['ガソリン代','高速道路料金','駐車場代','梱包資材費（未計上分）','送料（未計上分）','消耗品費','Amazon月額利用料','AI・ツール利用料','通信費','その他'];
let expenseEditing=null,expenseFormMonth=null;
for(const c of expenseCategories){const o=el('option',c);o.value=c;$('expenseCategory').append(o);}
function readExpenses(){const raw=localStorage.getItem(expenseKey),a=raw===null?[]:JSON.parse(raw);if(!Array.isArray(a)||a.some(x=>!x||typeof x.id!=='string'||dayValue(x.date)===null||!Number.isSafeInteger(x.amount)||x.amount<=0||typeof x.category!=='string'))throw Error('invalid expenses');return a;}
function closeExpense(){expenseEditing=null;expenseFormMonth=null;$('expenseForm').hidden=true;}
function openExpense(x){const m=$('month').value;expenseEditing=x?x.id:null;expenseFormMonth=m;$('expenseDate').value=x?x.date:m===today().slice(0,7)?today():m+'-01';$('expenseCategory').value=x?x.category:expenseCategories[0];$('expenseAmount').value=x?x.amount:'';$('expensePayment').value=x?x.payment:'未設定';$('expenseMemo').value=x?x.memo:'';$('expenseForm').hidden=false;$('expenseNotice').textContent='';}
function renderExpenses(m,s){if(expenseFormMonth!==m)closeExpense();$('expenseMonth').textContent=m.replace('-','年')+'月';const list=$('expenseList'),groups=$('expenseGroups');list.replaceChildren();groups.replaceChildren();try{const a=readExpenses().filter(x=>x.date.slice(0,7)===m).sort((a,b)=>b.date.localeCompare(a.date));const total=sum(a,x=>x.amount),net=s.net===null?null:s.net-total;metrics('expenseMetrics',[['その他経費',yen(total)],['商品販売利益',yen(s.net),color(s.net)],['経費控除後利益',yen(net),color(net)],['経費控除後利益率',pct(net,s.revenue),color(net)]]);$('expenseAdd').disabled=false;const g=new Map();for(const x of a){g.set(x.category,(g.get(x.category)||0)+x.amount);const row=el('div');row.className='dashGoalRow';const head=el('div');head.className='dashGoalLine';head.append(el('b',x.category),el('strong',yen(x.amount)));row.append(head,el('p',x.date+' ／ '+(x.payment||'未設定')),el('p',x.memo||''));const actions=el('div');actions.className='dashGoalActions';const edit=el('button','編集'),del=el('button','削除');edit.type=del.type='button';edit.onclick=()=>openExpense(x);del.onclick=()=>{if(!confirm('この経費を削除しますか？'))return;try{localStorage.setItem(expenseKey,JSON.stringify(readExpenses().filter(y=>y.id!==x.id)));closeExpense();render();$('expenseNotice').textContent='削除しました。';}catch(e){$('expenseNotice').textContent='削除できません。';}};actions.append(edit,del);row.append(actions);list.append(row);}for(const [k,v] of [...g].sort((a,b)=>b[1]-a[1])){const row=el('div');row.className='dashRow';row.append(el('span',k),el('span',yen(v)));groups.append(row);}if(!a.length){list.append(el('p','経費登録なし'));groups.append(el('p','経費登録なし'));}}catch(e){$('expenseAdd').disabled=true;metrics('expenseMetrics',[['その他経費','算出不可'],['経費控除後利益','算出不可']]);$('expenseNotice').textContent='経費データを読み込めません。';}}
$('expenseAdd').onclick=()=>openExpense(null);$('expenseCancel').onclick=closeExpense;
$('expenseForm').onsubmit=e=>{e.preventDefault();if(expenseFormMonth!==$('month').value)return;try{const date=$('expenseDate').value,amount=Number($('expenseAmount').value),category=$('expenseCategory').value;if(dayValue(date)===null||!Number.isSafeInteger(amount)||amount<1||amount>999999999||!expenseCategories.includes(category))throw Error('invalid');const a=readExpenses(),id=expenseEditing|| (globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());const x={id,date,amount,category,payment:$('expensePayment').value,memo:$('expenseMemo').value.trim()};const i=a.findIndex(y=>y.id===id);if(expenseEditing&&i<0)throw Error('missing');if(i<0)a.push(x);else a[i]=x;localStorage.setItem(expenseKey,JSON.stringify(a));closeExpense();$('month').value=date.slice(0,7);render();$('expenseNotice').textContent='保存しました。';}catch(e){$('expenseNotice').textContent='保存できません。入力値や端末の保存設定を確認してください。';}};

function renderStoreProducts(m){const root=$('storeProductStats');root.replaceChildren();let visits=[];try{const v=JSON.parse(localStorage.getItem('store_dwell_history_v1')||'[]');if(Array.isArray(v))visits=v;}catch{}const groups=new Map();for(const p of products){if(p.method!=='店舗'||!p.storeId)continue;const k=String(p.storeId);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p);}if(!groups.size)root.append(el('p','登録店舗に紐付く商品なし'));for(const [id,ps] of groups){const sold=ps.filter(p=>p.sale?.date?.slice(0,7)===m),stock=ps.filter(p=>!p.sale&&p.status!=='販売済'),s=stats(sold),known=sold.filter(p=>[p.price,p.cost,p.fee,p.shipping].every(Number.isFinite)),avg=sold.map(p=>(Date.parse(p.sale.date)-Date.parse(p.date))/86400000).filter(n=>Number.isFinite(n)&&n>=0);const linked=new Map();for(const p of sold){if(!p.visitId)continue;const v=visits.find(v=>String(v.id)===String(p.visitId)&&String(v.storeId)===id&&Number(v.durationMinutes)>=3&&Number.isFinite(Number(v.durationMinutes)));if(v)linked.set(String(v.id),v);}const linkedSold=sold.filter(p=>linked.has(String(p.visitId))),minutes=sum([...linked.values()],v=>Number(v.durationMinutes));const d=el('details');d.style.margin='12px 0';const h=el('summary', (ps.find(p=>p.storeName)?.storeName||'登録店舗')+' ／ 実利益 '+yen(s.net));d.append(h);for(const [k,v] of [['販売数・売上',s.count+'点 ／ '+yen(s.revenue)],['実利益',yen(s.net)],['予定利益／実利益（同じ商品 '+known.length+'点）',known.length?yen(sum(known,p=>p.price-p.cost-p.fee-p.shipping))+' ／ '+yen(stats(known).net):'—'],['平均販売日数',avg.length?(sum(avg,n=>n)/avg.length).toFixed(1)+'日':'—'],['現在庫・原価',stock.length+'点 ／ '+yen(sum(stock,p=>num(p.cost)))],['訪問紐付け済み販売',linkedSold.length+'点 ／ '+linked.size+'訪問'],['実利益時給（参考）',minutes&&stats(linkedSold).net!==null?yen(Math.round(stats(linkedSold).net*60/minutes))+'/h':'—']]){const row=el('div');row.className='dashRow';row.append(el('span',k),el('span',v));d.append(row);}d.append(el('p','時給は対象月に売れた紐付け済み商品と、その訪問の滞在時間（3分以上・訪問ごとに1回計上）による参考値。未販売商品・移動時間は含みません。'));root.append(d);}}
const managementKey='sedori_management_ai_v1';
let managementBusy=false,managementMonth='';
const managementSections=['経営総評','目標達成分析','在庫・資金効率分析','店舗別仕入戦略','カテゴリ・販売先分析','優先改善アクション','翌月の行動計画'];
function managementPayload(m){
 const now=today(), a=monthSales(m).filter(p=>p.sale.date<=now), s=stats(a), stock=dashboardStock(products), purchaseTotals=purchaseLedger.month(m,now), purchase=purchaseTotals.amount;
 const expenses=readExpenses().filter(x=>x.date.slice(0,7)===m&&x.date<=now), other=sum(expenses,x=>x.amount), goals=readGoals()[m]||{}, eff=efficiencyData(products,m,now);
 const group=(arr,key,fn)=>{const g=new Map();for(const p of arr){const k=String(key(p)||'未設定');if(!g.has(k))g.set(k,[]);g.get(k).push(p);}return [...g].map(([name,items])=>({name,...fn(items)}));};
 const visits=JSON.parse(localStorage.getItem('store_dwell_history_v1')||'[]');if(!Array.isArray(visits))throw Error('訪問記録の形式が不正です');
 const storeRows=group(products.filter(p=>p.method==='店舗'&&p.storeId),p=>p.storeId,ps=>{const sold=ps.filter(p=>a.includes(p)), inv=ps.filter(p=>stock.includes(p)), linked=new Map();for(const p of sold){const v=visits.find(v=>p.visitId&&String(v.id)===String(p.visitId)&&String(v.storeId)===String(p.storeId)&&Number.isFinite(Number(v.durationMinutes))&&Number(v.durationMinutes)>=3);if(v)linked.set(String(v.id),v);}const valid=sold.filter(p=>linked.has(String(p.visitId))),minutes=sum([...linked.values()],v=>Number(v.durationMinutes));return {storeName:ps.find(p=>p.storeName)?.storeName||'登録店舗',sales:stats(sold),stockCount:inv.length,stockCost:sum(inv,p=>num(p.cost)),eligibleLinkedSales:valid.length,eligibleVisits:linked.size,eligibleMinutes:minutes,referenceProfitPerHour:minutes?Math.round(stats(valid).net*60/minutes):null};}).map(({name,...rest})=>rest);
 const readArray=keys=>{for(const k of keys){const raw=localStorage.getItem(k);if(raw!==null){const x=JSON.parse(raw);if(!Array.isArray(x))throw Error('店舗データの形式が不正です');return x;}}return [];};
 const stores=readArray(['stores','sedori_stores_v2','sedori_stores_v1','sedori_stores_v3','sedori_stores']), logs=readArray(['logs','sedori_logs_v2','sedori_logs_v1','sedori_logs_v3','sedori_logs']);
 const oldLogs=logs.filter(l=>String(l.date).slice(0,7)===m&&String(l.date).slice(0,10)<=now);
 const legacy=group(oldLogs,l=>l.storeId,ls=>({storeName:stores.find(st=>String(st.id)===String(ls[0].storeId))?.name||'不明店舗',visits:sum(ls.filter(l=>l.type==='visit'),l=>Number(l.delta)||0),success:sum(ls.filter(l=>l.type==='success'),l=>Number(l.delta)||0),items:sum(ls.filter(l=>l.type==='items'),l=>Number(l.delta)||0),expectedProfit:sum(ls.filter(l=>['profit','profit_adjust'].includes(l.type)),l=>Number(l.delta)||0)})).map(({name,...rest})=>rest);
 const age=p=>{const d=dayValue(p.date);return d===null?null:dayValue(now)-d;};
 const actual={revenue:s.revenue,net:s.net,purchase,count:s.count};const goalProgress=Object.fromEntries(Object.entries(actual).map(([k,v])=>[k,{actual:v,target:Number.isSafeInteger(goals[k])&&goals[k]>0?goals[k]:null}]));
 const elapsed=Number(now.slice(-2)),forecast=m===now.slice(0,7)?{elapsedDays:elapsed,monthDays:days(m),revenue:Math.round(s.revenue*days(m)/elapsed),net:s.net===null?null:Math.round(s.net*days(m)/elapsed)}:null;
 return {targetMonth:m,asOf:now,sales:s,profitMargin:s.revenue&&s.net!==null?s.net/s.revenue*100:null,otherExpenses:other,expenseAdjustedProfit:s.net===null?null:s.net-other,expenseAdjustedMargin:s.revenue&&s.net!==null?(s.net-other)/s.revenue*100:null,expenseCategories:group(expenses,x=>x.category,x=>({amount:sum(x,y=>y.amount)})),purchase:purchaseTotals,goals:goalProgress,forecast,previousMonth:stats(monthSales(shift(m,-1))),priorYear:stats(monthSales(shift(m,-12))),efficiency:eff,currentStock:{count:stock.length,cost:sum(stock,p=>num(p.cost)),unlisted:stock.filter(p=>p.status==='未出品').length,oldCost30:sum(stock.filter(p=>age(p)!==null&&age(p)>=30),p=>num(p.cost)),oldCost60:sum(stock.filter(p=>age(p)!==null&&age(p)>=60),p=>num(p.cost)),byCategory:group(stock,p=>p.category,x=>({count:x.length,cost:sum(x,p=>num(p.cost))}))},platforms:group(a,p=>p.sale.platform,stats),categories:group(a,p=>p.category,stats),storeProductResults:storeRows,legacyExpectedSourcingResults:legacy,limitations:'在庫は現在値。回転率は現存記録から復元。旧店舗期待利益と商品実利益は別指標で合算禁止。時給は3分以上の販売紐付け訪問のみ、移動・未販売除外。現金残高・入金日・税額は不明。'};
}
function managementCache(){const x=JSON.parse(localStorage.getItem(managementKey)||'{}');if(!x||typeof x!=='object'||Array.isArray(x))throw Error('保存データ形式不正');return x;}
function renderManagement(m){managementMonth=m;$('managementMonth').textContent=m.replace('-','年')+'月';$('managementRun').disabled=managementBusy||m>today().slice(0,7);const root=$('managementResult');root.replaceChildren();$('managementStatus').textContent=managementBusy?'分析実行中…':m>today().slice(0,7)?'未来月は分析できません。':'';try{const saved=managementCache()[m];if(!saved){root.append(el('p','保存済みの分析はありません。'));return;}const note=el('p','保存日時：'+new Date(saved.at).toLocaleString('ja-JP')+'（実行時点の集計）');note.className='dashNote';root.append(note);let current;try{current=JSON.stringify(managementPayload(m));}catch{}if(current!==saved.snapshot)root.append(el('p','集計データが変わった可能性があります。必要に応じて再分析してください。'));const sections=Array.isArray(saved.sections)?saved.sections:[];for(const x of sections){const d=el('details');d.open=x.title==='経営総評'||x.title==='優先改善アクション';d.append(el('summary',x.title));const p=el('p',x.text);p.style.whiteSpace='pre-wrap';p.style.overflowWrap='anywhere';d.append(p);root.append(d);}}catch(e){$('managementStatus').textContent='保存済み分析を読み込めません。';}}
function parseManagement(text){const lines=text.split(/\r?\n/),out=[];let part=null;for(const line of lines){const clean=line.replace(/^[\s#*]+|[\s*：:]+$/g,'');const title=managementSections.find(t=>clean===t||clean==='【'+t+'】');if(title){part={title,text:''};out.push(part);}else{if(!part){part={title:'経営総評',text:''};out.push(part);}part.text+=(part.text?'\n':'')+line;}}return out.filter(x=>x.text.trim());}
$('managementRun').onclick=async()=>{if(managementBusy||!ready)return;const m=$('month').value;if(m>today().slice(0,7))return;let payload,snapshot;try{payload=managementPayload(m);snapshot=JSON.stringify(payload);if(snapshot.length>42000)throw Error('集計データが送信上限を超えています。');if(!payload.sales.count&&!payload.purchase.count&&!payload.currentStock.count&&!payload.legacyExpectedSourcingResults.length&&!payload.otherExpenses)throw Error('分析に必要な記録がありません。');}catch(e){$('managementStatus').textContent=String(e.message||e);return;}if(!confirm('対象月の集計データ（店舗名・カテゴリ別集計を含む）をAIに送信します。API利用料金が発生する場合があります。実行しますか？'))return;managementBusy=true;renderManagement(m);const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);try{const res=await fetch('https://sedori-gps-ai.momo-ano19.workers.dev',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({mode:'ai_chat',periodLabel:m,analysisData:payload,analysis:'初回経営分析。元のAI評価はありません。集計データのみを根拠としてください。',question:'事業全体を分析してください。次の見出しを各行に【見出し】形式で出し、その下に日本語で具体的な根拠と改善策を記載：'+managementSections.join('、')+'。期待利益と実利益を合算しない。目標未設定・少数サンプル・不明値は明記し、採点しない。仕入計画は支出推奨ではない。現在庫と対象月を区別し、現金残高や税額は推測しない。改善策は優先順位と実行可能な行動を示す。',history:[]})});const data=await res.json();if(!res.ok||!data.ok||typeof data.analysis!=='string'||!data.analysis.trim())throw Error(data.error||'AI応答エラー');const sections=parseManagement(data.analysis);const cache=managementCache();cache[m]={at:new Date().toISOString(),snapshot,sections};localStorage.setItem(managementKey,JSON.stringify(cache));managementBusy=false;renderManagement($('month').value);$('managementStatus').textContent='分析を保存しました（'+m+'）。';}catch(e){managementBusy=false;renderManagement($('month').value);$('managementStatus').textContent='分析または保存に失敗しました：'+String(e.message||e);}finally{clearTimeout(timer);}};

function render(){if(!ready)return;const m=$('month').value;if(!/^\d{4}-\d{2}$/.test(m))return;const a=monthSales(m),s=stats(a),purchases=purchaseLedger.month(m),prev=stats(monthSales(shift(m,-1))),year=stats(monthSales(shift(m,-12)));let monthly=null;try{monthly=window.sedoriMonthlyExpenses.profit(m,a.map(p=>p.sale),purchases.amount);}catch{}
const monthlyProfit=monthly?.net??null;
const missingDates=purchases.unassigned;
const missingCosts=purchases.count-purchases.known;
const purchaseNotes=[];
if(missingCosts) purchaseNotes.push('対象月の仕入値未入力 '+missingCosts+'点');
if(purchases.unlinkedDays) purchaseNotes.push('金額を集計できない店舗記録 '+purchases.unlinkedDays+'日分');
if(missingDates) purchaseNotes.push('仕入月を特定できない商品 '+missingDates+'点（全期間）');
$('monthlyProfitNote').textContent=['純利益は当月売上から月間仕入金額・販売手数料・送料・梱包費・月別経費を引いた金額です。',...purchaseNotes].join(' ');
metrics('monthly',[['売上',yen(s.revenue)],['純利益',yen(monthlyProfit),color(monthlyProfit)],['純利益率',pct(monthlyProfit,s.revenue),color(monthlyProfit)],['販売数',s.count+'点'],['販売分の仕入値',yen(s.cost)],['販売手数料',yen(s.fee)],['送料・梱包費',yen(s.shipping+s.packing)],['総経費（仕入値含む）',yen(monthly?.totalCosts??null)],['月間仕入金額',yen(purchases.amount)],['月間仕入数',purchases.count+'点']]);$('compare').textContent='前月売上比：'+(prev.revenue?pct(s.revenue-prev.revenue,prev.revenue):'—')+' ／ 前年同月売上比：'+(year.revenue?pct(s.revenue-year.revenue,year.revenue):'—')+'（月全体比較）';const d=stats(sales().filter(p=>p.sale.date===today()));metrics('daily',[['売上',yen(d.revenue)],['実利益',yen(d.net),color(d.net)],['販売数',d.count+'点'],['実利益率',pct(d.net,d.revenue)]]);const active=dashboardStock(products),known=active.filter(p=>[p.price,p.cost,p.fee,p.shipping].every(Number.isFinite)),unlisted=active.filter(p=>p.status==='未出品').length,listed=active.filter(p=>p.status==='出品中').length,old=active.filter(p=>(Date.parse(today())-Date.parse(p.date))/86400000>=30).length;metrics('inventory',[['在庫数',active.length+'点'],['在庫仕入総額',yen(sum(active,p=>num(p.cost)))],['販売予定総額',yen(sum(active,p=>num(p.price)))],['見込み利益（'+known.length+'点）',yen(sum(known,p=>p.price-p.cost-p.fee-p.shipping))],['未出品 / 出品中',unlisted+' / '+listed+'点'],['長期在庫（30日以上）',old+'点']]);const root=$('stockBar');root.replaceChildren();const wrap=el('div');wrap.className='dashStockWrap';const donut=el('div');donut.className='dashDonut';const total=active.length,other=total-unlisted-listed;const a1=total?unlisted/total*100:0,a2=total?(unlisted+listed)/total*100:0;donut.style.background=total?`conic-gradient(#94a3b8 0% ${a1}%,#3976f6 ${a1}% ${a2}%,#d4a14c ${a2}% 100%)`:'#e5e7eb';const center=el('div',total+'点');center.className='dashDonutCenter';donut.append(center);const key=el('div');key.className='dashStockLegend';for(const [label,n,c] of [['未出品',unlisted,'#94a3b8'],['出品中',listed,'#3976f6'],['その他',other,'#d4a14c']]){const row=el('div'),dot=el('i');dot.style.background=c;row.append(dot,el('span',label),el('b',n+'点'));key.append(row);}wrap.append(donut,key);root.append(wrap);breakdown('platform',a,p=>p.sale.platform);breakdown('category',a,p=>p.category);renderStoreProducts(m);chart(m);renderEfficiency(m);renderExpenses(m,s);renderPurchaseDays(m);renderGoals(m,s,purchases.amount);renderManagement(m);}
function chart(m){const daily=$('chartMode').value==='daily',colors=['#3976f6','#d97706','#16865b'];let labels,series;if(daily){labels=Array.from({length:days(m)},(_,i)=>String(i+1));series=[m,shift(m,-1),shift(m,-12)].map((k,i)=>({name:['対象月','前月','前年同月'][i],values:labels.map((_,j)=>j>=days(k)||(k===today().slice(0,7)&&j+1>Number(today().slice(-2)))||k>today().slice(0,7)?null:sum(monthSales(k).filter(p=>Number(p.sale.date.slice(-2))<=j+1),p=>p.sale.price))}));}else{const months=Array.from({length:12},(_,i)=>shift(m,i-11));labels=months.map(k=>k.slice(2).replace('-','/'));const ss=months.map(k=>stats(monthSales(k)));series=[['売上','revenue'],['総経費','expense'],['実利益','net']].map(([name,key])=>({name,values:ss.map(s=>s[key])}));}const vals=series.flatMap(s=>s.values).filter(Number.isFinite),rawLo=Math.min(0,...vals),rawHi=Math.max(0,...vals),step=Math.max(1,Math.pow(10,Math.floor(Math.log10(Math.max(1,(rawHi-rawLo)/4))))),lo=Math.floor(rawLo/step)*step,hi=Math.max(lo+4*step,Math.ceil(rawHi/step)*step),W=340,H=205,L=65,R=12,T=12,B=32,x=i=>L+(W-L-R)*i/Math.max(1,labels.length-1),y=v=>T+(H-T-B)*(hi-v)/(hi-lo);const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');svg.setAttribute('aria-label',series.map(s=>s.name).join('・')+'の推移');function node(tag,attrs,t){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(t!==undefined)e.textContent=t;svg.append(e);}for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4;node('line',{x1:L,x2:W-R,y1:y(v),y2:y(v),stroke:'#dce1e9'});node('text',{x:L-5,y:y(v)+3,'text-anchor':'end','font-size':9,fill:'#687184'},Number(v.toFixed(2)).toLocaleString('ja-JP'));}labels.forEach((v,i)=>{if(i===0||i===labels.length-1||(i%(daily?7:3)===0&&labels.length-1-i>=(daily?4:2)))node('text',{x:x(i),y:H-10,'text-anchor':'middle','font-size':9,fill:'#687184'},v);});const legend=$('legend');legend.replaceChildren();series.forEach((s,j)=>{const c=colors[j],pts=s.values.map((v,i)=>v===null?null:[x(i),y(v)]).filter(Boolean);if(pts.length)node('polyline',{points:pts.map(p=>p.join(',')).join(' '),fill:'none',stroke:c,'stroke-width':2.2,'stroke-linejoin':'round'});if(pts.length===1)node('circle',{cx:pts[0][0],cy:pts[0][1],r:3,fill:c});const label=el('span'),i=el('i');i.style.background=c;label.append(i,document.createTextNode(s.name));legend.append(label);});$('chart').replaceChildren(svg);$('chartNote').textContent=daily?'販売日基準・累計売上（円）。当月の未来日は表示しません。':'対象月までの12か月・円。総経費は売上原価と販売経費の合計。';}
$('month').value=today().slice(0,7);$('month').onchange=render;$('chartMode').onchange=render;for(const [id,n] of [['prev',-1],['next',1]])$(id).onclick=()=>{if($('month').value){$('month').value=shift($('month').value,n);render();}};
function renderPendingPurchases(){
 const rows=window.sedoriPendingPurchaseLinks(products), count=rows.length;
 $('pendingCount').textContent=count+'件';
 $('pendingStock').textContent=dashboardStock(products).length+'点';
 $('pendingNote').textContent=count?'店舗で仕入れた商品の詳細情報を登録しましょう。':'すべて登録済み（連携対象の仕入れ記録）';
 $('pendingGo').textContent=count?'商品登録へ進む →':'仕入・在庫を開く →';
 $('pendingGo').href=count?'./inventory.html?pending=1':'./inventory.html';
}
function refresh(){if(!db)return;const t=db.transaction('products','readonly'),r=t.objectStore('products').getAll();t.oncomplete=()=>{products=r.result;purchaseLedger=purchaseDaily.build(products);ready=true;$('notice').textContent='';renderPendingPurchases();render();};t.onerror=t.onabort=()=>{$('notice').textContent='データを読み込めません。';$('pendingCount').textContent=$('pendingStock').textContent='確認不可';$('pendingNote').textContent='データを読み込めません。';};}
const req=indexedDB.open('sedori_products_v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('products',{keyPath:'id'});req.onerror=()=>{$('notice').textContent='商品データを開けません。';};req.onsuccess=()=>{db=req.result;refresh();};window.addEventListener('pageshow',refresh);window.addEventListener('storage',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
})();
