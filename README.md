# 붕어빵 마을

눈 내리는 밤 마을에서 주민의 주문을 받고, 노점에서 붕어빵을 구워 전달하는 3D 힐링 게임 (three.js + Electron).

## 새 컴퓨터에서 시작하기

필요한 것: [Git](https://git-scm.com/), [Node.js](https://nodejs.org/) 20 이상

```powershell
git clone https://github.com/soyeoung1/-BungeoppangVillage.git
cd -BungeoppangVillage/winter-game
npm install
```

## 실행

| 방법 | 명령 (`winter-game` 폴더에서) |
|---|---|
| 게임 앱으로 실행 | `npm start` (처음 한 번은 Electron을 내려받느라 조금 걸림) |
| 브라우저로 실행 | `python -m http.server 8080` → http://localhost:8080 |
| exe 만들기 | `npm run dist` → `winter-game/dist/WinterSnackShop.exe` (약 120MB, 몇 분 걸림) |

- 브라우저로 볼 때 수정한 내용이 안 보이면 **Ctrl+F5** (예전 파일이 캐시에 남아 있음)
- 주소 뒤에 `?nobloom`을 붙이면 빛 번짐 효과를 꺼서 가벼워짐

## 폴더 구성

- `winter-game/` 게임 소스 (`main.js` 게임 전체, `chars3d.js` 캐릭터, `village.js`·`decor.js`·`winter-art.js` 마을, `index.html` UI)
- `winter-game/assets/` 3D 모델·캐릭터·UI 이미지·폰트·하늘
- `winter-game/vendor/` three.js
- `기획서.*`, `마을배치도.html`, `인수인계.md`, `CREDITS.md` 문서

`node_modules/`와 `dist/`는 git에 올리지 않습니다. 새 환경에서는 `npm install`로 다시 만듭니다.
