# 겨울 붕어빵 마을 UI 에셋

## 설치
1. ZIP 압축을 풀고 `assets/ui/` 안의 PNG 파일을 게임 프로젝트의 에셋 폴더에 복사합니다. 기존 폴더 구조가 다르면 경로를 맞춰 주세요.
2. `CLAUDE_PROMPT.txt` 내용을 Claude Code에 입력합니다. 디자인 참고 파일도 프로젝트 안에 잠시 넣으면 비교하기 좋습니다.
3. `reference/`와 `preview.jpg`는 디자인 확인용이며 실제 게임에서 로드하지 않습니다.

## 파일 구성
| 파일 | 역할 |
|---|---|
| money_frame.png | 눈 장식 포함 화폐 표시 프레임 |
| quest_panel.png | 눈·열매 포함 받은 주문 패널 |
| detail_panel.png | 퀘스트 상세 팝업 |
| dialogue_panel.png | 화면 하단 가로 대화창 |
| name_tag.png | NPC 이름표 |
| money_frame_plain.png | 장식 없는 나무 프레임 |
| panel_horizontal_plain.png | 장식 없는 가로 패널 (하단 소나무 포함) |
| panel_detail_plain.png | 장식 없는 상세 패널 (하단 소나무 포함) |
| button_green.png | 수락·전달 버튼 |
| button_cream.png | 거절·닫기 버튼 |
| button_red.png | 퀘스트 포기 버튼 |
| badge_brown.png, badge_cream.png | 진행도 표시 배경 |
| coin.png, flag.png, bungeoppang.png, exclamation.png | 동전·깃발·붕어빵·느낌표 |
| snow_long.png, snow_small.png, snow_round.png | 눈 장식 3종 |
| holly.png, pine_pair.png, divider.png | 열매·소나무·구분선 |

총 23개의 개별 RGBA PNG. 원본 이미지에서 분리한 요소와 이를 재조합한 프레임이며, 상세 시안의 픽셀 단위 복제본은 아닙니다. 글씨가 포함된 원본은 reference에만 있습니다. 캐릭터 모델/초상화는 포함하지 않으므로 게임의 기존 NPC 이미지를 사용하세요.

## 구현 팁
- 투명 여백 및 그림자가 포함됩니다. 화면에서 `object-fit: contain` 또는 비율을 유지하는 배경 이미지 방식으로 배치하세요.
- 권장 표시 폭(데스크톱, CSS px 기준): 화폐 180~210, 주문 280~340, 상세 390~460, 대화창 화면의 85~92%. 실제 화면에 맞춰 조절하세요.
- 가변 높이 패널에는 장식 없는 프레임을 9-slice로 적용하고 눈·열매를 별도 오버레이로 사용하세요. 슬라이스는 원본 크기 기준 가로 프레임 좌우 약 115px, 상하 약 82px부터 시작해 검증하세요. 모서리와 소나무가 잘리지 않도록 조정합니다. 장식이 있는 완성형 PNG는 고정 비율용입니다.
- UI 글자 색: #684026 / 강조: #FFF2D4. 실제 텍스트와 버튼 이벤트를 별도로 배치하세요.
- PNG 파일 크기와 실제 디코딩 메모리는 다릅니다. 같은 이미지를 중복 로드하지 않고 참고 시안은 런타임 로딩에서 제외하세요.
