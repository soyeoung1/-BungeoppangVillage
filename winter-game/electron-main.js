const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

function createWindow() {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280, height: 720, title: '겨울 간식 가게',
    autoHideMenuBar: true,
    fullscreen: true,   // 작업표시줄·창 테두리 없이 전체화면으로 시작 (F11로 창 모드 전환, Alt+F4로 종료)
    webPreferences: { contextIsolation: true }
  });
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  win.loadFile(path.join(__dirname, 'index.html'));
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
