# 크레딧 / 출처

## 3D 모델: Kenney Holiday Kit
- 작가: Kenney (www.kenney.nl)
- 라이선스: CC0 1.0 (퍼블릭 도메인, 표기 의무 없음 — 감사의 뜻으로 기록)
- 링크: https://kenney.nl/assets/holiday-kit
- 위치: `winter-game/assets/holiday/`
- 사용: 나무, 눈사람, 눈더미, 선물, 사탕지팡이, 진저브레드, 호두까기 인형, 순록, 화환, 양말, 전구줄, 랜턴, 벤치, 울타리, 바닥 판, 썰매, 바위, 기차/선로 등
- 사용하지 않음: 건물/오두막(`cabin-*`, 울타리 `cabin-fence`만 사용). 집은 코드로 직접 만든 `house()`
- 모델은 마을 톤에 맞게 토온 셰이딩/외곽선/색 보정을 코드에서 입혀서 사용

## 코드로 만든 것 (외부 에셋 없음)
- 집, 캐릭터(2등신), 노점, 산, 하늘, 돌바닥 등은 three.js 코드와 Canvas 텍스처로 직접 생성
- 효과음/배경음은 WebAudio로 합성

## 라이브러리
- three.js r160 (MIT) — `winter-game/vendor/`

## UI·커서: Kenney UI Pack Adventure / Cursor Pack
- 작가: Kenney (www.kenney.nl), 라이선스: CC0 1.0
- 위치: `winter-game/assets/ui/` (퀘스트 창 패널 `panel_brown*.png`, 마우스 커서 `pointer_a`, `hand_point`, `hand_closed`)

## 캐릭터: Unity Asset Store (My Assets에서 받은 FBX/텍스처만 사용)
- RPG Tiny Hero Duo (히어로 2종, 무기·방패 제외), Little Ghost LP (유령 2종, 모자 색만 변경), Cozy Sheep (양, 눈 하이라이트 제거), Snow Girl (눈 소녀 2종)
- 위치: `winter-game/assets/characters/` — 사용 전 각 에셋의 라이선스 조건 확인 필요

## 셰이더·하늘: Unity Asset Store
- Cavitoon (DanilBond): 화면 굴곡(cavity) 아이디어를 three.js 후처리로 다시 구현 (`winter-game/main.js`의 `cavityPass`) — 에셋 파일 자체는 사용하지 않음
- FREE Skybox Extended Shader (BOXOPHOBIC): 포함된 Night Sky 큐브맵에서 별만 뽑아 작은 이미지 6장으로 변환 (`winter-game/assets/sky/star_*.png`)
