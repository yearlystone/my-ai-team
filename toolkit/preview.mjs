import {constants} from "node:fs";
import {open} from "node:fs/promises";
const maxInputBytes=600_000;
class PreviewInputError extends Error {}
const sizeError=()=>new PreviewInputError("로컬 JSON 파일을 600,000바이트 이하로 줄여 주세요.");
async function readLocalJson(path){
 const file=await open(path,constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
 try {
  const info=await file.stat();
  if(!info.isFile())throw new PreviewInputError("일반 JSON 파일 하나를 선택해 주세요.");
  if(info.size>maxInputBytes)throw sizeError();
  // 처음 크기가 바뀌어도 한도를 넘는지 1바이트까지만 확인한다.
  const buffer=Buffer.alloc(maxInputBytes+1);
  let size=0;
  while(size<buffer.length){
   const {bytesRead}=await file.read(buffer,size,buffer.length-size,null);
   if(bytesRead===0)break;
   size+=bytesRead;
  }
  if(size>maxInputBytes)throw sizeError();
  try {return new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,size));}
  catch{throw new PreviewInputError("UTF-8로 저장한 JSON 파일을 선택해 주세요.");}
 } finally {await file.close();}
}
// 로컬 입력 검토만. TODO(사람 승인 필요): 실제 연결·발송·결제·삭제·예약 및 운영 서비스 수정.
const ok=(v)=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const asText=(x)=>typeof x==="string"?x.trim():"";
const date=(x)=>{
 const s=asText(x);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const epoch=Date.parse(s+"T00:00:00.000Z");
 return Number.isFinite(epoch)&&new Date(epoch).toISOString().slice(0,10)===s?s:null;
};
const instant=(v)=>{
 const s=asText(v);
 return date(s.slice(0,10))&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(s)?Date.parse(s):NaN;
};
// KST(UTC+9)로 바꿨다가 오전 6시를 빼서 영업일 경계를 명시한다.
const koreaBusinessDay=(ms)=>new Date(ms+3*3600000).toISOString().slice(0,10);
const dayDistance=(a,b)=>(Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000;
const label=(row)=>asText(row.name??row.id)||"이름 확인";
// 문서에 명시된 비교 조건만 받는다. 수치 변환, 세율 적용, 지급 판단은 하지 않는다.
const invoiceFields=[
 ["currency","통화",(v)=>["KRW","USD","JPY","EUR"].includes(v)],
 ["scale","표시 단위",(v)=>[1,1000,10000].includes(v)],
 ["tax","세금 포함 여부",(v)=>["included","excluded"].includes(v)],
 ["scope","당회/누계 범위",(v)=>["current","cumulative"].includes(v)],
 ["round","회차",(v)=>Number.isSafeInteger(v)&&v>0&&v<=1000],
];
function invoiceItem(row){
 const name=label(row),hold=(decision,checks)=>({name,decision,difference:null,...(checks?.length?{checks}:{})});
 const validAmount=(value)=>Number.isSafeInteger(value)&&value>=0;
 if(!validAmount(row.approved)||!validAmount(row.claimed))return hold("원자료 확인");
 const difference=row.claimed-row.approved;
 const compareBasis=Object.hasOwn(row,"approvedBasis")||Object.hasOwn(row,"claimedBasis");
 if(!compareBasis){
  // 예전 숫자 대조의 차이 표시는 유지하되, 0차이를 같은 기준으로 판단하지 않는다.
  return difference===0?hold("비교 기준 미제공",["승인·청구 기준 확인"]):{name,decision:"차이 확인",difference};
 }
 const pair=[row.approvedBasis,row.claimedBasis];
 const tags=["승인","청구"];
 const checks=[];
 for(const [i,basis] of pair.entries()){
  if(!basis||typeof basis!=="object"||Array.isArray(basis)){
   checks.push(tags[i]+" 기준 확인"); continue;
  }
  for(const [key,caption,valid] of invoiceFields){
   if(!valid(basis[key]))checks.push(tags[i]+" "+caption+" 확인");
  }
 }
 if(checks.length)return hold("비교 기준 미확인",checks);
 for(const [key,caption] of invoiceFields){
  if(pair[0][key]!==pair[1][key])checks.push(caption+" 다름");
 }
 if(checks.length)return hold("비교 기준 다름",checks);
 return {name,decision:difference===0?"금액 일치 · 지급 승인 아님":"차이 확인",difference};
}
function shiftPreview(rows){
 const missingTime=(v)=>v==null||(typeof v==="string"&&!v.trim());
 const intervals=new Map();
 const result=rows.map((r,index)=>{
  const start=instant(r.in),end=instant(r.out),span=end-start;
  const missingIn=missingTime(r.in),missingOut=missingTime(r.out);
  const invalid=(!missingIn&&!Number.isFinite(start))||(!missingOut&&!Number.isFinite(end));
  const warning=invalid?"시각 확인":missingIn&&missingOut?"출퇴근 미기록":missingIn?"출근 미기록":
   missingOut?"퇴근 미기록":span<0||span>16*3600000?"시각 확인":null;
  const id=typeof r.staffId==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(r.staffId)?r.staffId:null;
  if(id&&warning===null&&span>0){
   const items=intervals.get(id)??[];
   items.push({start,end,index});
   intervals.set(id,items);
  }
  return {name:label(r),workedMinutes:warning===null?Math.floor(span/60000):null,warning,
   ...(Object.hasOwn(r,"staffId")&&!id?{idWarning:"직원 ID 확인"}:{})};
 });
 const overlap=(index)=>{result[index].workedMinutes=null;result[index].warning="같은 직원의 근무 시간 겹침";};
 for(const items of intervals.values()){
  items.sort((a,b)=>a.start-b.start||a.end-b.end||a.index-b.index);
  let furthest=null;
  for(const current of items){
   if(furthest&&current.start<furthest.end){overlap(current.index);overlap(furthest.index);}
   if(!furthest||current.end>furthest.end)furthest=current;
  }
 }
 return {rows:result,warning:"급여 계산이나 출퇴근 기록 수정을 하지 않습니다."};
}
function followupPreview(rows,meta){
 const today=date(meta.today);
 if(!today)throw new PreviewInputError("기준 날짜 필요");
 if(Object.hasOwn(meta,"requireReplyEvidence")&&typeof meta.requireReplyEvidence!=="boolean")
  throw new PreviewInputError("답변 근거 확인 설정은 true 또는 false로 써 주세요.");
 const waiting=[],dueToday=[],undated=[],needsReview=[];
 const provided=v=>v!=null&&(typeof v!=="string"||!!v.trim());
 for(const [i,r] of rows.entries()){
  const name=label(r),status=asText(r.status).normalize("NFC").replace(/\s+/g," ");
  const reviewerChecks=[];
  if(status==="답변 완료"){
   const verifyRef=meta.requireReplyEvidence===true||Object.hasOwn(r,"replyRef");
   if(!verifyRef||/^reply-[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(asText(r.replyRef)))continue;
   reviewerChecks.push("답변 완료 근거 확인");
  }else if(provided(r.status)&&status!=="대기"){
   reviewerChecks.push("답변 상태 확인");
  }
  const due=date(r.due);
  if(due===null&&provided(r.due))reviewerChecks.push("기한 날짜 확인");
  if(reviewerChecks.length)needsReview.push({row:i+1,name,checks:reviewerChecks});
  if(!due)undated.push(name);
  else if(due===today)dueToday.push(name);
  else if(due<today)waiting.push({due,name});
 }
 const overdue=waiting.sort((a,b)=>a.due.localeCompare(b.due)).map(r=>r.name);
 return {overdue,undated,...(dueToday.length?{dueToday}:{}),...(needsReview.length?{needsReview}:{})};
}
function weeklyPreview(rows){
 const summary=rows.map(r=>[label(r),asText(r.status)||"미확인",asText(r.note)||"근거 확인"].join(" · "));
 const decisions=[],decisionRows=[],needsDecisionCheck=[];
 const next=rows.map(r=>asText(r.next)).filter(Boolean);
 // Summary notes and work statuses are not confirmation. Only explicitly declared evidence shapes are accepted.
 for(const [index,r] of rows.entries()){
  const row=index+1,name=label(r),explicit=Object.hasOwn(r,"decision"),proof=Object.hasOwn(r,"decisionEvidence");
  if((!explicit||r.decision===false)&&!proof)continue;
  if(r.decision!==true){
   needsDecisionCheck.push({row,name,reason:"결정 표시 확인"});continue;
  }
  const {decisionEvidence:e}=r;
  if(!e||typeof e!=="object"||Array.isArray(e)||e.status!=="확정"||
     !/^decision-[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(asText(e.ref))){
   needsDecisionCheck.push({row,name,reason:"확정 근거 확인"});continue;
  }
  decisions.push(name);decisionRows.push({row,name});
 }
 return {summary,decisions,next,...(decisionRows.length?{decisionRows}:{}),...(needsDecisionCheck.length?{needsDecisionCheck}:{})};
}

const operations={
 inventory(rows,input){
  const out={orderNeeded:[],pending:[],checkInput:[]};
  const count=new Map();
  const key=(r)=>asText(r.name??r.id).normalize("NFC").replace(/\s+/g," ").toLowerCase();
  for(const r of rows){const k=key(r);count.set(k,(count.get(k)??0)+1);}
  const reviewed=new Set();
  for(const [i,r] of rows.entries()){const name=label(r),k=key(r);
   if(!k||count.get(k)!==1){
    if(!reviewed.has(k))out.checkInput.push(name); reviewed.add(k);continue;
   }
   const status=asText(r.status).normalize("NFC").replace(/\s+/g," ");
   if(status==="주문 완료"){out.pending.push(name);continue;}
   const hasStatus=r.status!=null&&(typeof r.status!=="string"||status!=="");
   if(hasStatus&&!["주문 전","수령 완료"].includes(status)){
    out.checkInput.push(name);
    (out.orderStatusReview??=[]).push({row:i+1,name,reason:"주문 상태 확인"});
    continue;
   }
   if(!ok(r.current)||!ok(r.trigger)){out.checkInput.push(name);continue;}
   if(r.current<=r.trigger)out.orderNeeded.push({name,current:r.current,trigger:r.trigger});
  }
  // 완료 행은 점검 자체의 증빙이다. 품목에 적힌 배송 상태를 점검 완료로 쓰지 않는다.
  const hasBusinessDay=Object.hasOwn(input,"businessDay");
  let checkedForBusinessDay=false;
  if(Object.hasOwn(input,"checkedAt")){
   const timestamp=instant(input.checkedAt);
   if(Number.isFinite(timestamp)){
    const checkedAt=new Date(timestamp).toISOString(),day=koreaBusinessDay(timestamp),businessDay=date(input.businessDay);
    if(!hasBusinessDay)out.stockCheck={status:"점검 기록 있음",checkedAt};
    else{
     const days=businessDay?dayDistance(day,businessDay):null;
     checkedForBusinessDay=days===0;
     const status=days===null?"기준 영업일 확인":days<0?"미래 영업일 확인":
      checkedForBusinessDay?"해당 영업일 점검 기록":days>=3?"3영업일 이상 지남":"이전 영업일 점검 기록";
     out.stockCheck={status,checkedAt,checkedBusinessDay:day,businessDay};
    }
   }else out.stockCheck={status:input.checkedAt===null?"완료 미기록":"완료 시각 확인",checkedAt:null};
  } else if(hasBusinessDay){
   out.stockCheck={status:"완료 기록을 제공하지 않음",checkedAt:null};
  }
  if(hasBusinessDay&&!checkedForBusinessDay&&out.orderNeeded.length){
   out.stockRecheck=out.orderNeeded.map(item=>({...item,reason:"현재 재고 다시 확인"}));
   out.orderNeeded=[];
  }
  return out;
 },
 sales(rows){
  const daily={}, byId=new Map(), conflictIds=new Set(), anonymous=[], heldRows=new Map();
  let unknown=0,duplicateRows=0;
  for(const [i,r] of rows.entries()){
   const row=i+1,day=date(r.day),id=asText(r.eventId);
   if(!day||!Number.isSafeInteger(r.amount)||r.amount<0||!["paid","cancelled","refund"].includes(r.kind)){
    heldRows.set(row,day);
    unknown++;if(id)conflictIds.add(id);continue;
   }
   const event={row,day,kind:r.kind,amount:r.amount};
   if(!id){anonymous.push(event);continue;}
   const old=byId.get(id);
   if(!old)byId.set(id,event);
   else if(old.day===day&&old.kind===r.kind&&old.amount===r.amount)duplicateRows++;
   else conflictIds.add(id);
  }
  for(const [id,event] of byId)if(!conflictIds.has(id))anonymous.push(event);
  // 충돌한 ID의 어느 행도 합산하지 않는다. 확인 목록에는 ID 대신 행 번호와 확인 가능한 날짜만 남긴다.
  if(conflictIds.size){
   for(const [i,r] of rows.entries())if(conflictIds.has(asText(r.eventId)))heldRows.set(i+1,date(r.day));
  }
  for(const r of anonymous){
   const g=daily[r.day]??={sales:0,refunds:0,cancelled:0,net:0};
   if(r.kind==="cancelled"){g.cancelled++;continue;}
   const field=r.kind==="paid"?"sales":"refunds";
   if(!Number.isSafeInteger(g[field]+r.amount)){heldRows.set(r.row,r.day);unknown++;continue;}
   g[field]+=r.amount;g.net=g.sales-g.refunds;
  }
  const reviewRows=[...heldRows].sort(([a],[b])=>a-b).map(([row,day])=>({row,day}));
  for(const {day} of reviewRows){
   if(day&&Object.hasOwn(daily,day))daily[day].status="일부 행 제외 · 합계 잠정";
  }
  return {daily,unknown,...(duplicateRows?{duplicateRows}:{}),...(conflictIds.size?{conflictingEventIds:conflictIds.size}:{}),
   ...(reviewRows.length?{review:{status:"합계 잠정 · 원자료 확인",rows:reviewRows}}:{})};
 },
 actions(rows){
  const key=(v)=>asText(v).normalize("NFC").replace(/\s+/g," ").toLowerCase();
  const groups=new Map(),invalidDue=[];
  const items=rows.map((r,index)=>{
   const task=label(r),owner=asText(r.owner),due=date(r.due),title=key(r.name??r.id);
   if(!due&&r.due!=null&&(typeof r.due!=="string"||r.due.trim()))invalidDue.push(index+1);
   if(title){
    const group=groups.get(title)??{task,rows:[],owners:new Set(),dates:new Set()};
    group.rows.push(index+1);
    if(key(owner)&&owner!=="미정")group.owners.add(key(owner));
    if(due)group.dates.add(due);
    groups.set(title,group);
   }
   return {task,owner:owner||"미정",due:due??"미정",source:asText(r.note)||"근거 확인"};
  });
  const sameTitleReview=[];
  for(const group of groups.values()){
   const conflicts=[...(group.owners.size>1?["담당 다름"]:[]),...(group.dates.size>1?["기한 다름"]:[])];
   if(conflicts.length)sameTitleReview.push({task:group.task,sourceRows:group.rows,conflicts});
  }
  return {items,warning:"담당·기한은 명시된 값만 사용했습니다.",
   ...(sameTitleReview.length?{sameTitleReview}:{}),...(invalidDue.length?{invalidDueRows:invalidDue}:{})};
 },
 invoice(rows){return {items:rows.map(invoiceItem)};},
 weekly(rows){return weeklyPreview(rows);},
 followup(rows,meta){return followupPreview(rows,meta);},
 shift(rows){return shiftPreview(rows);},
 inbox(rows){
  const datesByKey=new Map(),grouped={},duplicates=[],ambiguousDue=[];
  const entries=rows.map(r=>{
   const title=label(r),area=["개인","회사","바","여행"].includes(r.area)?r.area:"분류 확인",due=date(r.due);
   const key=JSON.stringify([area,title.normalize("NFC").replace(/\s+/g,"").toLowerCase()]);
   const dates=datesByKey.get(key)??new Set();
   if(due)dates.add(due);
   datesByKey.set(key,dates);
   return {title,area,due,key};
  });
  const seen=new Map();
  for(const {title,area,due,key} of entries){
   const dates=datesByKey.get(key);
   // 날짜가 하나뿐일 때만 같은 제목·분류의 기한 없는 행을 거기에 합친다.
   const effectiveDue=due ?? (dates.size===1 ? dates.values().next().value : null);
   const prior=seen.get(key)??new Set();
   if(prior.has(effectiveDue)){duplicates.push(title);continue;}
   prior.add(effectiveDue);seen.set(key,prior);
   (grouped[area]??=[]).push({title,due:effectiveDue});
   if(effectiveDue===null&&dates.size>1)ambiguousDue.push({title,area,candidates:[...dates].sort()});
  }
  return {grouped,duplicates,...(ambiguousDue.length?{ambiguousDue}:{})};
 },
 quotes(rows){
  const groups=new Map(),checkUnit=[],review=[];
  for(const [i,r] of rows.entries()){
   const trade=asText(r.trade),unit=asText(r.unit);
   if(!trade||!unit||!ok(r.price)){
    const reasons=[...(!trade?["공종 미기재"]:[]),...(!unit?["단위 미기재"]:[]),...(!ok(r.price)?["단가 확인"]:[])];
    if(!unit)checkUnit.push(trade||"공종 확인");
    review.push({row:i+1,trade:trade||null,unit:unit||null,reasons});
    continue;
   }
   const key=JSON.stringify([trade,unit]);
   const g=groups.get(key)??{trade,unit,prices:[]};
   g.prices.push(r.price);groups.set(key,g);
  }
  return {comparison:[...groups.values()].map(({trade,unit,prices})=>{
    const single=prices.length===1;
    const scope=trade.includes(" / ")||unit.includes(" / ")?`공종: ${trade} · 단위: ${unit}`:trade+" / "+unit;
    return {scope,trade,unit,quotes:prices.length,
      min:single?null:Math.min(...prices),max:single?null:Math.max(...prices),
      ...(single?{observedPrice:prices[0],status:"단가 1건: 범위 비교 보류"}:{status:"입력 단가 범위"})};
   }),...(checkUnit.length?{checkUnit}:{}),...(review.length?{review}:{}),
   warning:"공종과 단위가 각각 같은 입력만 모았습니다. 공급사 수·작업 범위·부가세는 원본 확인."};
 },
 packing(rows){
  const essential=[],optional=[],importantReview=[],needsReview=[];
  for(const [i,r] of rows.entries()){
   const name=label(r),knownPriority=typeof r.required==="boolean",knownCompletion=typeof r.done==="boolean";
   if(knownPriority&&knownCompletion){
    if(!r.done)(r.required?essential:optional).push(name);
    continue;
   }
   const priority=knownPriority?(r.required?"필수":"선택"):"필수 여부 미확인";
   const completion=knownCompletion?(r.done?"준비 완료":"미완료"):"완료 여부 미확인";
   (r.required===true?importantReview:needsReview).push({row:i+1,name,priority,completion});
  }
  return {essential,optional,...(importantReview.length?{importantReview}:{}),...(needsReview.length?{needsReview}:{})};
 },
};
export async function run(id,defaultInput){
 try {
  const args=process.argv.slice(2), paths=args.filter(x=>!x.startsWith("-"));
  if(paths.length>1||args.some(x=>x.startsWith("-")&&x!=="--dry-run")||!Object.hasOwn(operations,id))throw new PreviewInputError("예시 JSON 경로 하나와 --dry-run만 지원합니다.");
  const input=JSON.parse(await readLocalJson(paths[0]??defaultInput));
  if(!input||!Array.isArray(input.rows)||input.rows.length>2500||input.rows.some(x=>!x||Array.isArray(x)||typeof x!=="object"))throw new PreviewInputError("rows 배열의 항목을 확인해 주세요.");
  const preview=operations[id](input.rows,input);
  console.log(JSON.stringify({status:"DRY_RUN",kind:id,source:paths.length===0?"예시":"로컬 입력",preview,externalActions:0},null,2));
 } catch(e){process.stderr.write("미리보기 실패: "+(e instanceof SyntaxError?"JSON 형식을 확인해 주세요.":e instanceof PreviewInputError?e.message:"입력 파일을 확인해 주세요.")+"\n");process.exitCode=1;}
}
