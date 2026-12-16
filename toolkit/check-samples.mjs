// 로컬 가상 자료만 읽어 10개 미리보기와 경계 조건을 재검증한다.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo=fileURLToPath(new URL("../",import.meta.url));
const root=join(repo,"automations");
const dirs=readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&/^\d{2}-/.test(entry.name)).map(entry=>entry.name).sort();
assert.equal(dirs.length,10);
const temp=mkdtempSync(join(tmpdir(),"ai-team-fixtures-"));
const networkGuard="data:text/javascript,"+encodeURIComponent("globalThis.fetch=async()=>{throw Error('검증 중 통신 금지')};");
function invoke(dir,fixture){
 const base=join(root,dir);
 const script=join(base,"script","run.mjs");
 return spawnSync(process.execPath,["--permission","--allow-fs-read="+repo,"--allow-fs-read="+temp,
  "--import",networkGuard,script,...(fixture?[fixture]:[])],{cwd:base,encoding:"utf8",timeout:5000});
}
function run(dir,fixture){
 const result=invoke(dir,fixture);
 assert.equal(result.status,0,JSON.stringify({dir,stderr:result.stderr,error:result.error?.message}));
 const output=JSON.parse(result.stdout);
 assert.equal(output.status,"DRY_RUN");assert.equal(output.source,fixture===undefined?"예시":"로컬 입력");assert.equal(output.externalActions,0);
 return output;
}
function edge(dir,rows,meta={}){
 const file=join(temp,dir+".json");writeFileSync(file,JSON.stringify({sample:true,rows,...meta}));
 return run(dir,file).preview;
}
try{
 for(const dir of dirs){
  const output=run(dir);
  assert.deepEqual(output,JSON.parse(readFileSync(join(root,dir,"samples","output","result.json"),"utf8")),dir+" 저장 결과와 달라짐");
  console.log(dir+" · 예시 출력 일치 · 외부 작업 0");
 }
 const packingDir="08-packing", chosen=join(temp,"직접-선택.json");
 const shipped=join(root,packingDir,"samples","input.json");
 const defaultPacking=run(packingDir);
 assert.deepEqual(run(packingDir,shipped),{...defaultPacking,source:"로컬 입력"});
 for(const sampleFlag of [true,false,undefined]){
  const input=JSON.parse(readFileSync(shipped,"utf8"));
  writeFileSync(chosen,JSON.stringify({...input,sample:sampleFlag}));
  assert.deepEqual(run(packingDir,chosen),{...defaultPacking,source:"로컬 입력"});
 }
 console.log("입력 출처 통과 · 내장 기본 예시와 직접 지정한 파일을 구분");
 const sample='{"sample":true,"rows":[],"unused":"'+"가".repeat(199900)+'"}';
 const exact=sample+" ".repeat(600000-Buffer.byteLength(sample));
 assert.equal(Buffer.byteLength(exact),600000);
 const file=join(temp,"가상-입력.json"), dir="01-inventory";
 writeFileSync(file,exact);run(dir,file);
 assert.ok((exact+" ").length<600000);
 const reject=(data,message)=>{
  writeFileSync(file,data);
  const result=invoke(dir,file);
  assert.equal(result.status,1);assert.equal(result.stdout,"");
  assert.equal(result.stderr,"미리보기 실패: "+message+"\n");
 };
 reject(exact+" ","로컬 JSON 파일을 600,000바이트 이하로 줄여 주세요.");
 reject(Buffer.from([0xc3]),"UTF-8로 저장한 JSON 파일을 선택해 주세요.");
 reject('{"가상-원문-비노출"',"JSON 형식을 확인해 주세요.");
 writeFileSync(file,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from('{"sample":true,"rows":[]}')]));run(dir,file);
 const notFile=invoke(dir,temp);assert.equal(notFile.status,1);assert.equal(notFile.stdout,"");
 console.log("입력 경계 통과 · 한글 600,000바이트, 초과, UTF-8, JSON, 디렉터리, BOM");
 const sales=edge("02-sales",[{day:"2027-02-29",amount:300,kind:"paid"},{day:"2028-02-29",amount:500,kind:"paid"}]);
 assert.equal(sales.unknown,1);assert.equal(sales.daily["2028-02-29"].net,500);
 const shift=edge("07-shift",[{name:"예시 A",in:"2027-01-03T19:30:00",out:"2027-01-04T02:00:00"},{name:"예시 B",in:"2027-01-03T19:30:00+09:00",out:"2027-01-04T02:00:00+09:00"}]).rows;
 assert.equal(shift[0].warning,"시각 확인");assert.equal(shift[1].workedMinutes,390);
 const baseShift={name:"가상 동명이인",in:"2027-01-03T19:30:00+09:00",out:"2027-01-04T02:00:00+09:00"};
 const longer={...baseShift,staffId:"demo-A"};
 const inside={...longer,name:"가상 별칭",in:"2027-01-03T15:00:00Z",out:"2027-01-03T16:00:00Z"};
 const insideAgain={...longer,in:"2027-01-04T01:10:00+09:00",out:"2027-01-04T01:20:00+09:00"};
 const validShiftInputs=[
  inside, {...baseShift,staffId:"demo-B"}, insideAgain, longer,
  {...longer,in:"2027-01-04T02:00:00+09:00",out:"2027-01-04T03:00:00+09:00"},
  baseShift, {...baseShift,staffId:"가상 비공개 값"},
  {...longer,in:inside.in,out:inside.in}
 ];
 const conflict="같은 직원의 근무 시간 겹침";
 const validShiftExpected=[[null,conflict],[390,null],[null,conflict],[null,conflict],[60,null],[390,null],[390,null],[0,null]];
 for(const [input,expected] of [[validShiftInputs,validShiftExpected],[[...validShiftInputs].reverse(),[...validShiftExpected].reverse()]]){
  const preview=edge("07-shift",input).rows;
  assert.deepEqual(preview.map(r=>[r.workedMinutes,r.warning]),expected);
  assert.deepEqual(preview.filter(r=>r.idWarning).map(r=>r.idWarning),["직원 ID 확인"]);
  assert.ok(!JSON.stringify(preview).match(/demo-[AB]|가상 비공개 값/));
 }
 const duplicate=edge("07-shift",[longer,longer]).rows;
 assert.equal(duplicate.length,2);assert.ok(duplicate.every(r=>r.warning===conflict&&r.workedMinutes===null));
 const invalidShifts=edge("07-shift",[
  {...longer,in:undefined}, {...longer,out:null}, {...longer,in:"",out:" "},
  {...longer,in:0,out:null}, {...longer,out:"2027-01-03T17:00:00"},
  {...longer,out:"2027-01-03T19:29:59+09:00"}, {...longer,out:"2027-01-04T11:30:01+09:00"},
 ]).rows;
 assert.deepEqual(invalidShifts.map(r=>r.warning),["출근 미기록","퇴근 미기록","출퇴근 미기록","시각 확인","시각 확인","시각 확인","시각 확인"]);
 assert.ok(invalidShifts.every(r=>r.workedMinutes===null));
 console.log("출퇴근 경계 통과 · 시간대/자정, 미기록·잘못된 시각, 같은 직원 시간 겹침·중복, 접점·다른 ID");
 const followRows=[
  {name:"가상 오늘",due:" 2027-01-04 ",status:" 대기 "},
  {name:"가상 미래",due:"   2027-01-05",status:"대기"},
  {name:"가상 어제",due:"2027-01-03",status:"대기"},
  {name:"가상 그제",due:" 2027-01-02",status:"대기"},
  {name:"가상 근거 있는 완료",due:"2027-01-03",status:" 답변\t완료 ".normalize("NFD"),replyRef:" reply-fixture_1 "},
  {name:"가상 확인 두 번",due:"2027-01-04",status:"답변 완료"},
  {name:"가상 다른 완료 주장",due:"2027-01-04",status:"완료",replyRef:"reply-fixture_2"},
  {name:"가상 정상 미정"},
  {name:"가상 확인 두 번",due:"2027-02-29",status:"답변 완료",replyRef:"임의-가상-메모"},
  {name:"가상 형식 오류",due:20270104,status:0},
 ];
 const followup=edge("05-followup",followRows,{today:"2027-01-04",requireReplyEvidence:true});
 assert.deepEqual(followup,{
  overdue:["가상 그제","가상 어제"],
  undated:["가상 정상 미정","가상 확인 두 번","가상 형식 오류"],
  dueToday:["가상 오늘","가상 확인 두 번","가상 다른 완료 주장"],
  needsReview:[
   {row:6,name:"가상 확인 두 번",checks:["답변 완료 근거 확인"]},
   {row:7,name:"가상 다른 완료 주장",checks:["답변 상태 확인"]},
   {row:9,name:"가상 확인 두 번",checks:["답변 완료 근거 확인","기한 날짜 확인"]},
   {row:10,name:"가상 형식 오류",checks:["답변 상태 확인","기한 날짜 확인"]},
  ],
 });
 assert.ok(!JSON.stringify(followup).match(/reply-fixture|임의-가상-메모/));
 const legacyFollow=edge("05-followup",[
  {name:"가상 예전 완료",due:"2027-01-03",status:" 답변  완료 "},
  {name:"가상 선언한 근거 누락",due:"2027-01-04",status:"답변 완료",replyRef:null},
 ],{today:"2027-01-04"});
 assert.deepEqual(legacyFollow,{
  overdue:[],undated:[],dueToday:["가상 선언한 근거 누락"],
  needsReview:[{row:2,name:"가상 선언한 근거 누락",checks:["답변 완료 근거 확인"]}],
 });
 console.log("회신 경계 통과 · 오늘·지난 기한·형식 오류, 완료 표시와 답변 근거를 분리");
 const annotation="회의에서 비슷한 말이 여러 번 나옴. ".repeat(160);
 const duplicated="예시 같은 안건", evidence={status:"확정",ref:"decision-demo-01"};
 const weekly=edge("06-weekly",[
  {name:duplicated,status:"확정",decision:true,note:annotation,next:"예시 후속 1"},
  {name:duplicated,status:"보류",decision:true,decisionEvidence:evidence,next:"예시 후속 1"},
  {name:duplicated,decision:true,decisionEvidence:{...evidence,ref:" decision-demo-02 "}},
  {name:"예시 구두만",status:"완료",decision:true,decisionEvidence:{...evidence,status:"논의"}},
  {name:"예시 잘못된 근거",status:"완료",decision:true,decisionEvidence:{...evidence,ref:"가상 메모만"}},
  {name:"예시 근거만",decisionEvidence:evidence},
  {name:"예시 문자열 플래그",decision:"true",decisionEvidence:evidence},
  {name:"예시 결정 아님",decision:false,note:"가상 완료 말만 있음"},
  {name:"예시 긴 참조",decision:true,decisionEvidence:{...evidence,ref:"decision-"+"x".repeat(50)}},
  {name:"예시 배열 근거",decision:true,decisionEvidence:[evidence]},
 ]);
 assert.deepEqual(weekly.decisions,[duplicated,duplicated]);
 assert.deepEqual(weekly.decisionRows,[{row:2,name:duplicated},{row:3,name:duplicated}]);
 assert.deepEqual(weekly.needsDecisionCheck,[
  {row:1,name:duplicated,reason:"확정 근거 확인"},
  {row:4,name:"예시 구두만",reason:"확정 근거 확인"},
  {row:5,name:"예시 잘못된 근거",reason:"확정 근거 확인"},
  {row:6,name:"예시 근거만",reason:"결정 표시 확인"},
  {row:7,name:"예시 문자열 플래그",reason:"결정 표시 확인"},
  {row:9,name:"예시 긴 참조",reason:"확정 근거 확인"},
  {row:10,name:"예시 배열 근거",reason:"확정 근거 확인"},
 ]);
 assert.deepEqual(weekly.next,["예시 후속 1","예시 후속 1"]);
 assert.equal(weekly.summary[0],duplicated+" · 확정 · "+annotation.trim());
 assert.ok(!JSON.stringify(weekly).match(/decision-demo|가상 메모만/));
 console.log("주간 보고 경계 통과 · 명시적 확정과 근거 없음, 같은 제목·긴 메모·근거 식별자 보호");
 const inbox=edge("09-inbox",[{name:"예시 확인",area:"바",due:"2027-01-05"},{name:"예시 확인",area:"회사",due:"2027-01-05"},
 {name:"예시 확인",area:"회사",due:"2027-01-06"},{name:"예시 확인",area:"회사",due:"2027-01-05"}]);
 assert.equal(inbox.grouped.바.length,1);assert.equal(inbox.grouped.회사.length,2);assert.equal(inbox.duplicates.length,1);
 const title="예시 계약서 확인";
 const multi=[
  {name:title,area:"회사"},
  {name:title,area:"회사",due:"2027-01-06"},
  {name:" 예시  계약서확인 ".normalize("NFD"),area:"회사",due:"2027-01-05"},
  {name:title,area:"회사",due:"2027-01-06"},
  {name:title,area:"회사",due:"2027-02-29"},
  {name:title,area:"바",due:"2027-01-07"},
  {name:title,area:"바"},
  {name:"예시 별도",area:"회사"}
 ];
 for(const rows of [multi,[...multi].reverse()]){
  const preview=edge("09-inbox",rows);
  const sameTask=preview.grouped.회사.filter(r=>r.title!=="예시 별도");
  assert.equal(sameTask.length,3);
  assert.equal(sameTask.filter(r=>r.due===null).length,1);
  assert.deepEqual(sameTask.map(r=>r.due).filter(Boolean).sort(),["2027-01-05","2027-01-06"]);
  assert.deepEqual(preview.grouped.바,[{title,due:"2027-01-07"}]);
  assert.deepEqual(preview.ambiguousDue,[{title,area:"회사",candidates:["2027-01-05","2027-01-06"]}]);
  assert.deepEqual(preview.duplicates,[title,title,title]);
 }
 const undated=edge("09-inbox",[{name:"예시 KEY",area:"여행"},{name:"예시 key",area:"여행"}]);
 assert.deepEqual(undated.grouped.여행,[{title:"예시 KEY",due:null}]);
 assert.deepEqual(undated.duplicates,["예시 key"]);
 assert.ok(!Object.hasOwn(undated,"ambiguousDue"));
 assert.ok(!Object.hasOwn(inbox,"ambiguousDue")); // 두 날짜만 있고 기한 미정 행은 없다.
 const packing=edge("08-packing",[
  {name:"가상 중복 이름",done:false},
  {name:"가상 필수 완료 미기재",required:true},
  {name:"가상 필수 완료 문자열",required:true,done:"가상 입력 문자열"},
  {name:"가상 완료 분류 미기재",done:true},
  {name:"가상 중복 이름",required:"true",done:false},
  {name:"가상 둘 다 미확인",required:null,done:0},
  {name:"가상 선택 완료 미기재",required:false,done:null},
  {name:"가상 필수 미완료",required:true,done:false},
  {name:"가상 선택 미완료",required:false,done:false},
  {name:"가상 확인한 필수 완료",required:true,done:true},
  {name:"가상 확인한 선택 완료",required:false,done:true},
 ]);
 const packingRow=(row,name,priority,completion)=>({row,name,priority,completion});
 assert.deepEqual(packing,{
  essential:["가상 필수 미완료"],
  optional:["가상 선택 미완료"],
  importantReview:[
   packingRow(2,"가상 필수 완료 미기재","필수","완료 여부 미확인"),
   packingRow(3,"가상 필수 완료 문자열","필수","완료 여부 미확인"),
  ],
  needsReview:[
   packingRow(1,"가상 중복 이름","필수 여부 미확인","미완료"),
   packingRow(4,"가상 완료 분류 미기재","필수 여부 미확인","준비 완료"),
   packingRow(5,"가상 중복 이름","필수 여부 미확인","미완료"),
   packingRow(6,"가상 둘 다 미확인","필수 여부 미확인","완료 여부 미확인"),
   packingRow(7,"가상 선택 완료 미기재","선택","완료 여부 미확인"),
  ],
 });
 assert.ok(!JSON.stringify(packing).includes("가상 입력 문자열"));
 assert.deepEqual(edge("08-packing",[]),{essential:[],optional:[]});
 console.log("준비물 경계 통과 · 필수·선택과 완료 미확인 분리, 원본 행 번호, 같은 이름 유지");
 const quotes=edge("10-quotes",[{trade:"예시 철거",price:5},{trade:"예시 철거",unit:"㎡",price:20}]);
 assert.deepEqual(quotes.checkUnit,["예시 철거"]);
 assert.equal(quotes.comparison[0].min,null);assert.equal(quotes.comparison[0].observedPrice,20);
 const checkActions=edge("03-actions",[
  {name:"가상 도면 확인",owner:"가상 담당 A",due:"2027-01-05",note:"회의 A 2행"},
  {name:"가상  도면 확인".normalize("NFD"),owner:"가상 담당 B",due:"2027-01-06",note:"회의 B 4행"},
  {name:"가상 도면 확인",note:"회의 C 1행"},
  {name:"가상 다른 조치",due:"2027-02-29"},
  {name:"가상 제출",owner:"가상 담당 A",due:"2027-01-10"},
  {name:"가상 제출",owner:"가상 담당 A",due:"2027-01-10"},
  {name:"가상 보류",due:" "},
 ]);
 assert.equal(checkActions.items.length,7);
 assert.deepEqual(checkActions.items.slice(0,3).map(x=>[x.owner,x.due,x.source]),[
  ["가상 담당 A","2027-01-05","회의 A 2행"],["가상 담당 B","2027-01-06","회의 B 4행"],["미정","미정","회의 C 1행"],
 ]);
 assert.deepEqual(checkActions.sameTitleReview,[{task:"가상 도면 확인",sourceRows:[1,2,3],conflicts:["담당 다름","기한 다름"]}]);
 assert.deepEqual(checkActions.invalidDueRows,[4]);
 console.log("회의 할 일 경계 통과 · 제목 후보, 담당/기한 충돌, 원본 보존, 날짜 누락과 오류");
 const quoteBoundary=edge("10-quotes",[
  {trade:"가상 A / B",unit:"C",price:100},{trade:"가상 A",unit:"B / C",price:250},
  {trade:"가상 A / B",unit:"C",price:0},{trade:"가상 확인",unit:"식",price:"미기재"},
  {unit:"식",price:30},{trade:"가상 A / B",price:10},{trade:"가상 A / B",unit:"C",price:-20},
 ]);
 assert.deepEqual(quoteBoundary.comparison.map(x=>[x.trade,x.unit,x.quotes,x.min,x.max,x.observedPrice??null]),[
  ["가상 A / B","C",2,0,100,null],["가상 A","B / C",1,null,null,250],
 ]);
 assert.deepEqual(quoteBoundary.review.map(x=>[x.row,...x.reasons]),[
  [4,"단가 확인"],[5,"공종 미기재"],[6,"단위 미기재"],[7,"단가 확인"],
 ]);
 assert.deepEqual(quoteBoundary.checkUnit,["가상 A / B"]);
 assert.notEqual(quoteBoundary.comparison[0].scope,quoteBoundary.comparison[1].scope);
 console.log("견적 경계 통과 · 구분자 충돌, 한 건 보류, 0원 구분, 미기재 원본 행");
 console.log("경계 4종 통과 · 없는 날짜/시간대 누락/동명 할 일/단위 미기재");
 console.log("할 일 경계 통과 · 정순/역순, 기한 후보 충돌과 분류 분리, 중복과 기한 미정");
 const stock=[
  {name:"예시 탄산수",current:2,trigger:8,status:"수령 완료"},
  {name:"예시 음료",current:1,trigger:3,status:"주문 완료"},
  {name:"예시  음료",current:1,trigger:3,status:"수령 완료"}
 ];
 const unknown=edge("01-inventory",stock);
 assert.deepEqual(unknown.orderNeeded.map(r=>r.name),["예시 탄산수"]);
 assert.deepEqual(unknown.pending,[]);
 assert.deepEqual(unknown.checkInput,["예시 음료"]);
 assert.ok(!Object.hasOwn(unknown,"stockCheck"));
 assert.deepEqual(edge("01-inventory",stock,{checkedAt:null}).stockCheck,{status:"완료 미기록",checkedAt:null});
 assert.equal(edge("01-inventory",stock,{checkedAt:"2027-01-03T20:10:00"}).stockCheck.status,"완료 시각 확인");
 assert.equal(edge("01-inventory",stock,{checkedAt:"2027-01-03T20:10:00+09:00"}).stockCheck.checkedAt,"2027-01-03T11:10:00.000Z");
 const nightCheck="2027-01-04T02:10:00+09:00";
 const sameDay=edge("01-inventory",stock,{checkedAt:nightCheck,businessDay:"2027-01-03"});
 assert.equal(sameDay.stockCheck.status,"해당 영업일 점검 기록");
 assert.deepEqual(sameDay.orderNeeded,unknown.orderNeeded);
 assert.ok(!Object.hasOwn(sameDay,"stockRecheck"));
 const cutoff=edge("01-inventory",stock,{checkedAt:"2027-01-04T06:00:00+09:00",businessDay:"2027-01-04"});
 assert.equal(cutoff.stockCheck.status,"해당 영업일 점검 기록");
 assert.deepEqual(cutoff.orderNeeded,unknown.orderNeeded);
 const withoutTarget=edge("01-inventory",stock,{checkedAt:nightCheck});
 assert.equal(withoutTarget.stockCheck.status,"점검 기록 있음");
 assert.deepEqual(withoutTarget.orderNeeded,unknown.orderNeeded);
 assert.ok(!Object.hasOwn(withoutTarget,"stockRecheck"));
 const candidates=[...stock,{name:"예시 수령 대기",current:1,trigger:2,status:"주문 완료"}];
 for(const [input,status] of [
  [{checkedAt:"2027-01-04T06:00:00+09:00",businessDay:"2027-01-03"},"미래 영업일 확인"],
  [{checkedAt:nightCheck,businessDay:"2027-01-06"},"3영업일 이상 지남"],
  [{checkedAt:nightCheck,businessDay:"2027-01-04"},"이전 영업일 점검 기록"],
  [{checkedAt:nightCheck,businessDay:"2027-02-30"},"기준 영업일 확인"],
  [{checkedAt:null,businessDay:"2027-01-04"},"완료 미기록"],
  [{checkedAt:"2027-01-04T02:10:00",businessDay:"2027-01-04"},"완료 시각 확인"],
  [{businessDay:"2027-01-04"},"완료 기록을 제공하지 않음"],
 ]){
  const preview=edge("01-inventory",candidates,input);
  assert.equal(preview.stockCheck.status,status);
  assert.deepEqual(preview.orderNeeded,[]);
  assert.deepEqual(preview.stockRecheck,[{...unknown.orderNeeded[0],reason:"현재 재고 다시 확인"}]);
  assert.deepEqual(preview.pending,["예시 수령 대기"]);
  assert.deepEqual(preview.checkInput,unknown.checkInput);
 }
 const sufficient=edge("01-inventory",[{name:"예시 수량 충분",current:9,trigger:8}],{
  checkedAt:nightCheck,businessDay:"2027-01-06"
 });
 assert.deepEqual(sufficient.orderNeeded,[]);
 assert.ok(!Object.hasOwn(sufficient,"stockRecheck"));
 console.log("재고 영업일 경계 통과 · 당일·기준일 없음은 기존 미리보기, 이전·미확인 재고는 재점검으로 분리");
 const handoffRows=[
  {name:"예시 주문 완료 공백",current:2,trigger:8,status:" 주문  완료 "},
  {name:"예시 주문 완료 한글 표기",current:1,trigger:3,status:"주문 완료".normalize("NFD")},
  {name:"예시 수령 뒤 새 부족",current:1,trigger:3,status:" 수령 완료 "},
  {name:"예시 주문 전",current:1,trigger:3,status:"주문 전"},
  {name:"예시 상태 미입력",current:1,trigger:3},
  {name:"예시 상태가 빈 칸",current:1,trigger:3,status:"   "},
  {name:"예시 상태 확인",current:1,trigger:3,status:"가상 입력 주석"},
  {name:"예시 상태 숫자",current:1,trigger:3,status:3},
 ];
 const handoff=edge("01-inventory",handoffRows,{checkedAt:nightCheck,businessDay:"2027-01-03"});
 assert.deepEqual(handoff.pending,["예시 주문 완료 공백","예시 주문 완료 한글 표기"]);
 assert.deepEqual(handoff.orderNeeded.map(item=>item.name),[
  "예시 수령 뒤 새 부족","예시 주문 전","예시 상태 미입력","예시 상태가 빈 칸",
 ]);
 assert.deepEqual(handoff.checkInput,["예시 상태 확인","예시 상태 숫자"]);
 assert.deepEqual(handoff.orderStatusReview,[
  {row:7,name:"예시 상태 확인",reason:"주문 상태 확인"},
  {row:8,name:"예시 상태 숫자",reason:"주문 상태 확인"},
 ]);
 assert.ok(!JSON.stringify(handoff).includes("가상 입력 주석"));
 const priorHandoff=edge("01-inventory",handoffRows,{checkedAt:nightCheck,businessDay:"2027-01-04"});
 assert.deepEqual(priorHandoff.pending,handoff.pending);
 assert.deepEqual(priorHandoff.orderNeeded,[]);
 assert.deepEqual(priorHandoff.stockRecheck.map(item=>item.name),handoff.orderNeeded.map(item=>item.name));
 assert.deepEqual(priorHandoff.orderStatusReview,handoff.orderStatusReview);
 console.log("재고 경계 통과 · 주문 완료 공백·한글 정리, 상태 미확인 입력 분리, 수령 뒤 새 부족 및 점검 기준 유지");
 const day="2027-01-06", paid={day,kind:"paid",amount:12000,eventId:"가상-결제"};
 const partial={day,kind:"refund",amount:1000,receiptId:"가상-영수증 A",eventId:"가상-환불1"};
 const audit=edge("02-sales",[paid,paid,partial,partial,{...partial,eventId:"가상-환불2"},
  {day,kind:"paid",amount:9000,eventId:"가상-충돌"},{day,kind:"paid",amount:1000,eventId:"가상-충돌"},
  {day,kind:"paid",amount:1.5},{day,kind:"paid",amount:9007199254740992}]);
 assert.equal(audit.daily[day].net,10000);
 assert.equal(audit.daily[day].refunds,2000);
 assert.equal(audit.duplicateRows,2);
 assert.equal(audit.conflictingEventIds,1);
 assert.equal(audit.unknown,2);
 assert.ok(!JSON.stringify(audit).includes("가상-영수증"));
 const invalid=edge("02-sales",[paid,{...paid,day:"2027-02-29"}]);
 assert.deepEqual(invalid.daily,{});
 assert.equal(invalid.conflictingEventIds,1);
 assert.deepEqual(invalid.review.rows,[{row:1,day},{row:2,day:null}]);
 const nextDay="2027-01-07",unaffectedDay="2027-01-08";
 const collision={...paid,eventId:"demo-private-event-ref",receiptId:"demo-private-receipt-ref"};
 const provisional=edge("02-sales",[
  {day,kind:"paid",amount:12000},
  collision, {...collision,day:nextDay,amount:1000},
  {day,kind:"refund",amount:1.5},
  {day:nextDay,kind:"paid",amount:5000},
  {day:unaffectedDay,kind:"paid",amount:6000},
  collision,
 ]);
 assert.deepEqual(provisional.daily,{
  [day]:{sales:12000,refunds:0,cancelled:0,net:12000,status:"일부 행 제외 · 합계 잠정"},
  [nextDay]:{sales:5000,refunds:0,cancelled:0,net:5000,status:"일부 행 제외 · 합계 잠정"},
  [unaffectedDay]:{sales:6000,refunds:0,cancelled:0,net:6000},
 });
 assert.deepEqual(provisional.review,{
  status:"합계 잠정 · 원자료 확인",rows:[{row:2,day},{row:3,day:nextDay},{row:4,day},{row:7,day}],
 });
 assert.equal(provisional.unknown,1);
 assert.equal(provisional.conflictingEventIds,1);
 assert.equal(provisional.duplicateRows,1);
 assert.ok(!JSON.stringify(provisional).match(/demo-private-event-ref|demo-private-receipt-ref/));
 const overflow=edge("02-sales",[
  {day,kind:"paid",amount:Number.MAX_SAFE_INTEGER},
  {day,kind:"paid",amount:1},
  {day:nextDay,kind:"paid",amount:-1},
 ]);
 assert.equal(overflow.daily[day].net,Number.MAX_SAFE_INTEGER);
 assert.equal(overflow.daily[day].status,"일부 행 제외 · 합계 잠정");
 assert.ok(!Object.hasOwn(overflow.daily,nextDay));
 assert.deepEqual(overflow.review.rows,[{row:2,day},{row:3,day:nextDay}]);
 assert.equal(overflow.unknown,2);
 console.log("매출 경계 통과 · 동일 이벤트, 부분 환불, 충돌 보류, 정수 범위, 잠정 합계에 원본 행 표시");
 const base={currency:"KRW",scale:1,tax:"excluded",scope:"current",round:3};
 const invoiceName="가상 기성";
 const complete={name:invoiceName,approved:1200,claimed:1200,approvedBasis:base,claimedBasis:base};
 const invoice=edge("04-invoice",[
  {name:invoiceName,approved:1200,claimed:1200},
  {...complete,claimed:1160},
  complete,
  {...complete,approved:0,claimed:0},
  {...complete,claimedBasis:{...base,currency:"JPY",scale:1000}},
  {...complete,claimedBasis:{...base,tax:"included",scope:"cumulative",round:4}},
  {...complete,claimedBasis:{currency:"KRW",round:3}},
  {...complete,claimedBasis:null},
  {...complete,approvedBasis:{...base,currency:"가상-비공개-문구"}},
  {...complete,claimed:1.25},
  {...complete,claimed:9007199254740992},
 ]).items;
 const item=(decision,difference,checks)=>({name:invoiceName,decision,difference,...(checks?{checks}:{})});
 assert.deepEqual(invoice,[
  item("비교 기준 미제공",null,["승인·청구 기준 확인"]),
  item("차이 확인",-40),
  item("금액 일치 · 지급 승인 아님",0),
  item("금액 일치 · 지급 승인 아님",0),
  item("비교 기준 다름",null,["통화 다름","표시 단위 다름"]),
  item("비교 기준 다름",null,["세금 포함 여부 다름","당회/누계 범위 다름","회차 다름"]),
  item("비교 기준 미확인",null,["청구 표시 단위 확인","청구 세금 포함 여부 확인","청구 당회/누계 범위 확인"]),
  item("비교 기준 미확인",null,["청구 기준 확인"]),
  item("비교 기준 미확인",null,["승인 통화 확인"]),
  item("원자료 확인",null),
  item("원자료 확인",null),
 ]);
 assert.ok(!JSON.stringify(invoice).includes("가상-비공개-문구"));
 console.log("기성 경계 통과 · 금액 일치/승인 구분, 양쪽 기준 비교·누락, 원자료 확인");
} finally{rmSync(temp,{recursive:true,force:true});}
