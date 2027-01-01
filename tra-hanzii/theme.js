// Cho Hanzii trong trình duyệt tích hợp theo nền sáng/tối của VS Code.
// Dùng API thử nghiệm "browser" của VS Code, bật trong %USERPROFILE%/.vscode/argv.json:
//   "enable-proposed-api": ["local.tra-hanzii"]
// Không bật thì phần này tự tắt, tra từ vẫn chạy bình thường.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const isHanzii = tab => /^https:\/\/hanzii\.net(\/|$)/.test(tab.url);
// Tab trong khung có phải trang này không. VS Code cắt tên dài thành "abc…".
const isTab = (tab, page) => tab.label === page.title
  || (tab.label.endsWith('…') && tab.label.length > 8 && page.title.startsWith(tab.label.slice(0, -1)));
const scheme = () => {
  const k = vscode.window.activeColorTheme.kind;
  return k === vscode.ColorThemeKind.Dark || k === vscode.ColorThemeKind.HighContrast ? 'dark' : 'light';
};

// Kết nối vào một tab; trả về send(method, params).
async function connect(tab, onClose) {
  const session = await tab.startCDPSession();
  const waiting = new Map();
  let nextId = 0, sessionId;
  const drop = () => {
    for (const w of waiting.values()) w.reject(new Error('Tab đã đóng'));
    waiting.clear();
    if (onClose) onClose();
  };
  session.onDidClose(drop);
  session.onDidReceiveMessage(m => {
    const w = m && waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result);
  });
  const send = (method, params = {}, timeout = 15000) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ': quá lâu')); }, timeout);
    const end = f => v => { clearTimeout(timer); f(v); };
    waiting.set(id, { resolve: end(resolve), reject: end(reject) });
    session.sendMessage(sessionId ? { id, method, params, sessionId } : { id, method, params })
      .then(undefined, waiting.get(id).reject);
  });
  const { targetInfos } = await send('Target.getTargets');
  const page = targetInfos.find(t => t.type === 'page') || targetInfos[0];
  ({ sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true }));
  return { send, close: () => session.close() };
}

function pageScript(dir) {
  const read = f => fs.readFileSync(path.join(dir, 'hanzii', f), 'utf8');
  return `(() => {
  if (window !== top || location.hostname !== 'hanzii.net' || window.__traHanzii) return;
  window.__traHanzii = true;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(${JSON.stringify(read('mau.css'))});
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const before = localStorage.getItem('setting');
  ${read('content.js')}
  // Trang đã tải xong trước khi kết nối: phải tải lại mới nhận cài đặt mới.
  if (document.readyState !== 'loading' && localStorage.getItem('setting') !== before) location.reload();
  // Lần đầu dùng: Hanzii chưa lưu cài đặt nên content.js chưa làm gì. Chờ có rồi gọi lại nó.
  let tries = 0;
  const timer = setInterval(() => {
    if (localStorage.getItem('nenWindowsDaApDung') || ++tries > 40) return clearInterval(timer);
    if (localStorage.getItem('setting')) document.dispatchEvent(new Event('visibilitychange'));
  }, 300);
})();`;
}

const linked = new Map();
let relink = () => {};

function activate(context) {
  let tabs;
  try { tabs = vscode.window.browserTabs; } catch (e) { console.warn('[tra-hanzii] chưa bật API browser: ' + e.message); return; }
  if (!tabs) return;
  const source = pageScript(context.extensionPath);
  const media = c => c.send('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: scheme() }] });

  async function attach(tab) {
    if (!isHanzii(tab) || linked.has(tab)) return;
    linked.set(tab, undefined);
    try {
      let c;
      c = await connect(tab, () => { if (linked.get(tab) === c) linked.delete(tab); });
      linked.set(tab, c);
      await c.send('Page.enable');
      await media(c);
      await c.send('Page.addScriptToEvaluateOnNewDocument', { source });
      await c.send('Runtime.evaluate', { expression: source });
    } catch (e) {
      linked.delete(tab);
      console.warn('[tra-hanzii] không đổi được màu: ' + (e && e.message || e));
    }
  }

  // Kết nối bị treo: bỏ đi, nối lại.
  relink = tab => {
    const c = linked.get(tab);
    if (!c) return;
    linked.delete(tab);
    Promise.resolve(c.close()).catch(() => {});
    attach(tab);
  };
  tabs.forEach(attach);
  context.subscriptions.push(
    vscode.window.onDidOpenBrowserTab(attach),
    vscode.window.onDidChangeBrowserTabState(attach),
    vscode.window.onDidCloseBrowserTab(tab => linked.delete(tab)),
    vscode.window.onDidChangeActiveColorTheme(() => {
      for (const c of linked.values()) if (c) media(c).catch(() => {});
    })
  );
}

const hasTab = () => { try { return vscode.window.browserTabs.some(isHanzii); } catch (e) { return false; } };

// Từ đang mở trên Hanzii: { word, visible }, hoặc null.
function currentPage() {
  try {
    const tab = vscode.window.browserTabs.find(isHanzii);
    const m = tab && new URL(tab.url).pathname.match(/^\/search\/word\/([^/]+)/);
    if (!m) return null;
    const visible = vscode.window.tabGroups.all.some(g => g.activeTab && isTab(g.activeTab, tab));
    return { word: decodeURIComponent(m[1]), visible };
  } catch (e) {
    return null;
  }
}

// Mở địa chỉ trong Hanzii mà không giành bàn phím. Trả về false nếu không làm được.
let openedColumn; // tab vừa mở chưa có tên trang để nhận ra, nên nhớ khung của nó
async function openQuietly(url, column, preserveFocus = true) {
  try {
    const tab = vscode.window.browserTabs.find(isHanzii);
    if (!tab) {
      await vscode.window.openBrowserTab(url, { viewColumn: column, preserveFocus });
      openedColumn = column;
      return true;
    }
    const c = linked.get(tab);
    const visible = vscode.window.tabGroups.all.some(g => g.activeTab && isTab(g.activeTab, tab));
    if (!c || !visible || !preserveFocus) return false;
    // Đổi trang ngay trong Hanzii (không tải lại): nhanh hơn, và VS Code không kéo focus sang đó
    // như khi điều hướng thật.
    await c.send('Runtime.evaluate', { expression:
      `history.pushState(null, '', ${JSON.stringify(url)}); dispatchEvent(new PopStateEvent('popstate', { state: null }));` }, 2000);
    return true;
  } catch (e) {
    return false;
  }
}

// Chữ đang hiển thị trên trang Hanzii; done(text) trả về kết quả khi trang đã ra đúng từ.
async function readPage(done, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    await new Promise(r => setTimeout(r, 200));
    for (const [tab, c] of [...linked]) {
      if (!c) continue;
      try {
        const { result } = await c.send('Runtime.evaluate',
          { expression: "document.body ? document.body.innerText : ''", returnByValue: true }, 2000);
        const value = done(result.value || '');
        if (value) return value;
      } catch (e) {
        if (/quá lâu/.test(e.message)) relink(tab); // còn lại là trang đang tải: thử lại
      }
    }
  }
  return null;
}

// Khung (cột) đang chứa Hanzii, hoặc undefined.
function hanziiColumn() {
  try {
    const pages = vscode.window.browserTabs.filter(isHanzii);
    const group = vscode.window.tabGroups.all.find(g => g.tabs.some(t => pages.some(p => isTab(t, p))));
    if (group) return group.viewColumn;
    return pages.length ? openedColumn : undefined;
  } catch (e) {
    return undefined;
  }
}

module.exports = { activate, connect, openQuietly, hanziiColumn, readPage, currentPage, hasTab };
