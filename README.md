무엇을 만들었나: 회사·바·개인 업무 지도, 우선순위 10개, 예시로 실제 실행한 읽기 전용 자동화와 팀 설계입니다.
어떻게 열어 보나: GitHub에서 map/top10.md를 읽고 맥 터미널에서 cd automations/01-inventory → node script/run.mjs 를 실행합니다.
확인 못 한 것: 실제 회사/매장 정보, POS/Notion/n8n 커넥터 및 실제 절약 시간. 외부 작업은 TODO(사람 승인 필요).

## 이번 주에 켜 볼 만한 1개

**재고 부족 검토를 예시로 한 번 실행**하는 쪽이 좋아요. 수령 완료는 새 부족을 가리지 않고, 진행 중인 주문은 분리합니다. 실제 재고에서는 새 시스템이나 발주 연결 없이 기존 기록 한 차례를 수기로 대조하고, 누락과 중복 두 가지만 확인하세요. 다음 단계는 [디코이 노션 재고 읽기 전용 연결 안내](automations/01-inventory/NOTION-READONLY.md)에 정리했습니다. 아직 연결하거나 실행하지 않았습니다.

[업무 지도](map/tasks.csv) · [상위 10개](map/top10.md) · [팀 구성](TEAM.md) · [스크립트](automations/)

직접 준비한 자료를 미리 볼 때는 일반 UTF-8 JSON 파일 하나(최대 600,000바이트, 행 2,500개)를 넣으세요. 한글 한 자는 여러 바이트일 수 있어요. 초과하면 파일을 작게 나눠 주세요. 읽기 오류 메시지에 파일 경로나 원문을 넣지 않습니다. 경로를 생략하면 저장소의 기본 예시를 읽고 `source`에 `예시`로 표시합니다. 경로를 직접 지정하면 같은 예시 파일이라도 `로컬 입력`으로 표시합니다. 실제 운영 데이터인지 판단하는 표시는 아닙니다.

## 예시 10개를 한 번에 확인

맥 터미널 또는 Windows PowerShell에서 이 저장소의 맨 위 폴더를 열고, **Node.js 24**에서 `node toolkit/check-samples.mjs`를 실행하세요. 별도 설치·가입·API 키 없이 예시를 실제로 하나씩 실행하고, 아래 링크의 저장 결과와 비교합니다. `외부 작업 0`은 가상 입력 실행에서 확인한 값으로, 운영 환경에 연결한 적은 없습니다.

| 미리보기 | 예시 입력으로 실제 확인한 출력 |
|---|---|
| [01 재고](automations/01-inventory/samples/output/result.json) | 수령 완료 탄산수도 새로 부족하면 표시, 주문된 주스와 입력이 빈 얼음은 분리 |
| [02 매출](automations/02-sales/samples/output/result.json) | 가상 결제 12,000원, 환불 1,000원, 순액 11,000원, 취소 1건 |
| [03 회의 할 일](automations/03-actions/samples/output/result.json) | 도면 확인에는 가상 담당자, 승인 요청에는 미정 표기 |
| [04 기성·청구](automations/04-invoice/samples/output/result.json) | 가상 차액 100, 청구액 미기재는 원자료 확인(승인 아님) |
| [05 회신 대기](automations/05-followup/samples/output/result.json) | 기한 초과 1건과 기한 미설정 1건 분리, 실제 알림 없음 |
| [06 주간 리포트](automations/06-weekly/samples/output/result.json) | 철거 완료, 전기 결정 대기, 다음 설비 확인 |
| [07 출퇴근 검토](automations/07-shift/samples/output/result.json) | 자정 넘긴 가상 근무 390분, 타 행은 퇴근 미기록 |
| [08 준비물](automations/08-packing/samples/output/result.json) | 신분증 필수, 보조 케이블 선택, 준비한 티켓 제외 |
| [09 할 일 분류](automations/09-inbox/samples/output/result.json) | 개인 택배 수령을 중복 묶고 분류 불명을 따로 표시 |
| [10 견적](automations/10-quotes/samples/output/result.json) | ㎡ 단가 가상 100~160, 식 단가 220은 따로 표시 |

추가 검증: 존재하지 않는 날짜는 합계에서 뺍니다. 시간대 없는 출퇴근은 확인 대상입니다. 제목이 같아도 분류나 명시된 날짜가 다르면 지우지 않습니다. 단위 없는 견적은 가격 비교에서 보류합니다. 실제 커넥터, 운영 시간 절감과 운영 데이터 정확도는 아직 확인하지 않았습니다.
