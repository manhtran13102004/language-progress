const vscode = require('vscode');
const { spawn } = require('child_process');
const path = require('path');
const theme = require('./theme');
const fill = require('./fill');
const context = require('./context');
const fs = require('fs');

// Nhật ký để truy lỗi: Output > Tra Hanzii. Không ghi nội dung file hay clipboard.
let output;
const log = m => { if (output) output.info(m); };

const HOME = 'https://hanzii.net/';
const HAN = /[\p{Script=Han}]+/u;

// Bôi đen "沉/沈 chén" => "沉" (giản thể đứng trước). Không bôi đen => cụm Hán tự tại con trỏ.
function currentWord() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return '';
  const { document, selection } = editor;
  if (!selection.isEmpty) {
    const m = document.getText(selection).match(HAN);
    return m ? m[0] : '';
  }
  const range = document.getWordRangeAtPosition(selection.active, /[\p{Script=Han}]+/u);
  return range ? document.getText(range) : '';
}

let lastUrl = HOME;

// Dùng lại tab Hanzii đang mở; chưa có thì mở ở khung bên cạnh.
// Luôn phải kèm url: thiếu url mà không khớp tab nào thì VS Code mở trang trống.
async function show(url) {
  lastUrl = url;
  const exists = theme.hanziiColumn() !== undefined;
  if (!exists && await theme.openQuietly(url, vscode.window.tabGroups.activeTabGroup.viewColumn + 1, false)) return;
  try {
    // openToSide luôn tạo cột mới trước khi tìm tab cũ, nên chỉ dùng khi chưa có tab Hanzii;
    // nếu không sẽ thừa một cột trống.
    await vscode.commands.executeCommand('workbench.action.browser.open',
      { url, openToSide: !exists, reuseUrlFilter: 'https://hanzii.net/**' });
  } catch (e) {
    vscode.window.showErrorMessage('Không mở được Hanzii: ' + (e && e.message || e));
  }
}

// Chuyển tới tab Hanzii đang mở mà không tải lại. Chỉ gọi khi chắc chắn đã có tab,
// vì thiếu url mà không có tab thì VS Code mở trang trống.
const reveal = () => vscode.commands.executeCommand('workbench.action.browser.open',
  { reuseUrlFilter: 'https://hanzii.net/**' });

const wordUrl = word => `${HOME}search/word/${encodeURIComponent(word)}?hl=vi`;

// Mở từ trên Hanzii. Tab đã có thì đổi từ ngay trong trang, không tải lại; đúng từ rồi thì giữ nguyên.
// quiet: không cần con trỏ sang Hanzii.
async function openWord(word, quiet, column) {
  const url = wordUrl(word);
  const page = theme.currentPage();
  if (theme.hasTab()) {
    if (!quiet || !page || !page.visible) await reveal();
    if (!(page && page.word === word) && !await theme.openQuietly(url)) return show(url);
  } else if (!quiet || !await theme.openQuietly(url, column)) {
    return show(url);
  }
  lastUrl = url;
}

// Icon: mở lại từ vừa tra, chưa tra từ nào thì mở trang chủ.
const open = () => show(lastUrl);

const reportFill = e => vscode.window.showWarningMessage('Không tự điền được nghĩa: ' + (e && e.message || e));

function lookup() {
  const word = currentWord();
  if (!word) return open();
  const editor = vscode.window.activeTextEditor;
  return openWord(word)
    .then(() => fillEntry(editor, word)).catch(reportFill);
}

// ---- Gửi sang Codex ----
// Codex không có lệnh để extension khác gửi tin nhắn, nên làm như thao tác tay:
// chuyển tới tab Codex -> dán -> Enter -> trả con trỏ về file.
const CODEX_VIEW = 'chatgpt.conversationEditor';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isCodexTab = t => t && t.input instanceof vscode.TabInputCustom && t.input.viewType === CODEX_VIEW;

// Mỗi từ một session mới. Tab do phím tắt mở có dấu riêng ở fragment,
// nhờ vậy chỉ đóng đúng các tab đó, không đụng tới chat Codex người dùng tự mở.
const LOOKUP_MARK = 'tra-hanzii-';
const isLookupTab = t => isCodexTab(t) && t.input.uri.fragment.startsWith(LOOKUP_MARK);
const allTabs = () => vscode.window.tabGroups.all.flatMap(g => g.tabs);

// Chuẩn bị 3 cột đều nhau: file | Hanzii | Codex. Cột đang có tab khác (vd chat Claude) thì
// Codex mở thêm một tab trong cột đó, không đóng tab nào.
async function prepareColumns(editor) {
  const groups = () => vscode.window.tabGroups.all;
  const fileCol = editor.viewColumn || 1;
  const codexGroup = () => groups().find(g => g.viewColumn !== fileCol && g.tabs.some(isLookupTab))
    || groups().find(g => g.viewColumn !== fileCol && g.tabs.some(isCodexTab));
  let hanzii = theme.hanziiColumn();
  let codex = codexGroup() && codexGroup().viewColumn;
  if (!hanzii && groups().length === 2) {
    // Chen cột Hanzii ngay cạnh file, đẩy cột kia sang phải.
    await vscode.commands.executeCommand('workbench.action.newGroupRight');
    await vscode.window.showTextDocument(editor.document, { viewColumn: fileCol, preview: false });
    hanzii = fileCol + 1;
    codex = groups().map(g => g.viewColumn).find(c => c !== fileCol && c !== hanzii);
  }
  hanzii = hanzii || fileCol + 1;
  codex = codex || groups().map(g => g.viewColumn).reverse().find(c => c !== fileCol && c !== hanzii)
    || Math.max(fileCol, hanzii) + 1;
  await evenColumns(Math.max(groups().length, hanzii, codex));
  return { hanzii, codex };
}

// Đặt số cột và bề rộng trong một lần, để bề rộng không nhảy khi từng tab mở ra.
async function evenColumns(count) {
  const layout = await vscode.commands.executeCommand('vscode.getEditorLayout');
  const have = vscode.window.tabGroups.all.length;
  const now = (layout && layout.groups) || [];
  if (have > 1 && (layout.orientation !== 0 || now.length !== have || now.some(g => g.groups))) return;
  const total = now.reduce((a, g) => a + (g.size || 0), 0);
  if (have === count && now.every(g => Math.abs((g.size || 0) / total - 1 / count) < 0.01)) return;
  await vscode.commands.executeCommand('vscode.setEditorLayout',
    { orientation: 0, groups: Array.from({ length: count }, () => ({ size: 1 / count })) });
}

// Không dùng vscode.window.state.focused: khi trang Hanzii giữ bàn phím thì nó báo false
// dù cửa sổ VS Code vẫn đang ở trước. Hỏi thẳng Windows qua keys.front().
const codexActive = () => isCodexTab(vscode.window.tabGroups.activeTabGroup.activeTab);

// Nhấn phím thật qua PowerShell. Khởi động chậm nên mở trước, rồi ra lệnh từng dòng
// để kịp kiểm tra focus sát lúc nhấn.
const KEY_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace TraHanzii -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);'
$mine = [IntPtr]::Zero
# Cửa sổ VS Code này có đang ở trước không. Nhớ cửa sổ đầu tiên thấy, để không nhầm sang cửa sổ VS Code khác.
function Test-Front {
  $h = [TraHanzii.Win]::GetForegroundWindow()
  if ($h -eq [IntPtr]::Zero) { return $false }
  if ($script:mine -eq [IntPtr]::Zero) {
    $p = [uint32]0
    [void][TraHanzii.Win]::GetWindowThreadProcessId($h, [ref]$p)
    if ((Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName -notlike 'Code*') { return $false }
    $script:mine = $h
  }
  return $h -eq $script:mine
}
[void](Test-Front)
'ready'
while ($true) {
  $c = [Console]::In.ReadLine()
  if ($c -in 'front', 'enter', 'copy', 'all' -and -not (Test-Front)) { 'no'; continue }
  if ($c -eq 'front') { }
  elseif ($c -eq 'enter') { [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
  elseif ($c -eq 'copy') { [System.Windows.Forms.SendKeys]::SendWait('^a^c'); Start-Sleep -Milliseconds 80; [System.Windows.Forms.SendKeys]::SendWait('{END}') }
  elseif ($c -eq 'all') { [System.Windows.Forms.SendKeys]::SendWait('^a') }
  else { break }
  'ok'
}`;

function openKeys() {
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', KEY_SCRIPT], { windowsHide: true });
  let waiting, failed;
  const fail = e => { failed = failed || e; if (waiting) waiting.reject(failed); };
  const reply = () => new Promise((resolve, reject) => {
    if (failed) return reject(failed);
    const timer = setTimeout(() => fail(new Error('PowerShell không phản hồi')), 10000);
    const end = f => v => { clearTimeout(timer); waiting = undefined; f(v); };
    waiting = { resolve: end(resolve), reject: end(reject) };
  });
  let buffer = '';
  ps.stdout.on('data', d => {
    const lines = (buffer += d).split(/\r?\n/);
    buffer = lines.pop();
    for (const line of lines) if (line && waiting) waiting.resolve(line);
  });
  ps.stdin.on('error', () => {});
  ps.once('error', fail);
  ps.once('exit', () => fail(new Error('PowerShell dừng sớm')));
  const ready = reply();
  ready.catch(() => {});
  // true: đã làm. false: cửa sổ VS Code không ở trước nên không nhấn gì.
  const press = async name => { const r = reply(); ps.stdin.write(name + '\n'); return await r === 'ok'; };
  return {
    ready,
    press,
    front: () => press('front'),
    close: () => ps.stdin.end('quit\n')
  };
}

// Trang Hanzii là một khung riêng của hệ điều hành: nó có thể giữ bàn phím dù VS Code
// coi tab khác là active. Trả bàn phím về cửa sổ VS Code, rồi về tab đang active.
async function takeKeyboard() {
  await vscode.commands.executeCommand('workbench.action.focusWindow');
  await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
  await sleep(100);
}

async function paste(text) {
  await vscode.env.clipboard.writeText(text);
  await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
}

// Tab mới: không có tín hiệu báo ô nhập đã tải xong, nên dán rồi copy ngược lại để kiểm tra.
// Copy phải bằng phím thật: trang chat chặn lệnh copy không do người dùng bấm.
// Không copy được gì nghĩa là ô còn trống/chưa tải xong => dán lại.
async function pasteWhenReady(text, keys, guard, focusCodex, again, clip) {
  // Chỉ so chữ và số: ô chat có thể đổi khoảng trắng, dấu câu.
  const squash = s => s.normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');
  const MARK = 'trahanziicho';
  let deadline = Date.now() + 12000;
  let first = true, steals = 0, away = 0, why = '';
  const because = m => { if (m !== why) log(why = m); }; // ghi một lần cho mỗi lý do chờ
  const onCodex = async () => codexActive() && await keys.front();
  // Ô chat đang có gì: 'ok' (từ này, đúng một lần), 'empty' hoặc 'wrong'.
  const check = async () => {
    await vscode.env.clipboard.writeText(MARK);
    await keys.press('copy');
    await sleep(150);
    const got = squash(await vscode.env.clipboard.readText());
    if (got === MARK || !got) { log('ô chat còn trống'); return 'empty'; }
    // Phải có đúng MỘT lần: có lúc một lệnh dán lại ra hai lần. So cả độ dài, phòng khi copy nhầm trang khác.
    if (got.split(squash(text)).length === 2 && got.length <= squash(text).length + 10) return 'ok';
    log(`ô chat chưa đúng: ${got.length} ký tự`);
    return 'wrong';
  };
  while (Date.now() < deadline) {
    if (!await keys.front()) {
      // Đang ở ứng dụng khác: chờ quay lại (tối đa 1 phút), không tính vào 12 giây.
      because('cửa sổ VS Code không ở trước, chờ');
      if (away >= 60000) break;
      away += 300; deadline += 300;
      await sleep(300);
      // Trong lúc đó người dùng có thể đã copy thứ khác: nhớ cái mới để trả lại.
      const now = await vscode.env.clipboard.readText();
      if (now && now !== MARK && !squash(now).includes(squash(text))) clip.old = now;
      continue;
    }
    const retry = !first;
    if (first) { first = false; await focusCodex(); }
    else await sleep(600);
    if (!codexActive()) {
      // Hanzii giành con trỏ, hoặc con trỏ còn kẹt ở file, thì lấy lại.
      // Chính người dùng bấm/gõ trong file hay sang tab khác thì thôi.
      const hanzii = vscode.window.tabGroups.activeTabGroup.viewColumn === theme.hanziiColumn();
      if (!(hanzii || guard.idle()) || ++steals > 5) { because('đang ở tab khác, không giành lại'); continue; }
      log(hanzii ? 'Hanzii giành con trỏ, lấy lại' : 'con trỏ còn ở file, chuyển lại sang Codex');
      await focusCodex();
    }
    // Bàn phím có thể còn nằm ở trang Hanzii dù tab Codex đang active: lấy lại.
    await takeKeyboard();
    if (!await onCodex()) { because('chưa chuyển được sang Codex'); continue; }
    // Lần dán trước có thể đã vào mà chưa kịp thấy: xem trước để khỏi dán đôi.
    if (retry || again) {
      const there = await check();
      if (guard.leaked()) return false;
      if (there === 'ok') return true;
      if (!await onCodex()) continue;
      if (there === 'wrong') {
        // Bôi đen hết ô chat để lần dán sau đè lên, không nối thêm.
        await keys.press('all');
        await sleep(100);
        if (guard.leaked()) return false;
        if (!await onCodex()) continue;
      }
    }
    await paste(text);
    await sleep(200);
    if (guard.leaked()) return false; // phím rơi vào file: dừng lần này
    if (!await onCodex()) continue;
    const ok = await check();
    if (guard.leaked()) return false;
    if (ok === 'ok') return true;
  }
  log('hết giờ chờ ô chat');
  return false;
}

function newCodexUri() {
  return vscode.Uri.from({
    scheme: 'openai-codex', authority: 'route', path: '/extension/panel/new',
    fragment: LOOKUP_MARK + Date.now().toString(36)
  });
}

const focusFile = editor => vscode.window.showTextDocument(editor.document,
  { viewColumn: editor.viewColumn, preview: false });
const lookupActive = () => isLookupTab(vscode.window.tabGroups.activeTabGroup.activeTab);

// Ô chat tự nhận con trỏ khi tải xong: đó là tín hiệu sẵn sàng. Không thấy thì thôi chờ sau 4 giây.
async function waitForComposer(editor) {
  const start = Date.now();
  while (Date.now() - start < 4000) {
    await sleep(50);
    if (!lookupActive()) continue;
    if (Date.now() - start > 1200) return sleep(150);
    await focusFile(editor); // mới mở mà đã nhảy sang: chưa phải tín hiệu, trả con trỏ về file
  }
}

let lastSent; // { text, mark }: từ vừa gửi và dấu của tab Codex đang trả lời nó

// Tab Codex của đúng từ này còn mở thì chỉ cần cho nó hiện ra, không gửi lại.
async function reuseCodex(text, editor) {
  if (!lastSent || lastSent.text !== text) return false;
  for (const group of vscode.window.tabGroups.all) {
    const tab = group.tabs.find(t => isLookupTab(t) && t.input.uri.fragment === lastSent.mark);
    if (!tab) continue;
    if (group.activeTab !== tab && !tab.isActive) {
      await vscode.commands.executeCommand('vscode.openWith', tab.input.uri, CODEX_VIEW,
        { viewColumn: group.viewColumn, preserveFocus: true, preview: false });
      await focusFile(editor);
    }
    return true;
  }
  return false;
}

// ---- Tab chờ ----
// Codex mất 3–5 giây để tải một tab mới. Nên luôn để sẵn một tab trống, đã tải, nằm ẩn sau tab đang trả lời;
// lần tra sau dùng ngay tab đó.
const LOAD_TIME = 3500;
let spare; // { uri, at }

const tabOf = mark => allTabs().find(t => isLookupTab(t) && t.input.uri.fragment === mark);

// Lấy tab chờ ra dùng. Tab mà người dùng đã mở ra xem (có thể đã gõ gì đó) thì không dùng.
function takeSpare(viewColumn) {
  const s = spare;
  spare = undefined;
  const tab = s && !s.seen && tabOf(s.uri.fragment);
  return tab && tab.group.viewColumn === viewColumn ? s : undefined;
}

const openTab = (uri, viewColumn, preserveFocus) => vscode.commands.executeCommand('vscode.openWith', uri, CODEX_VIEW,
  { viewColumn, preserveFocus, preview: false });

// Mở tab chờ rồi cho tab front hiện lại ngay; tab chờ tự tải tiếp khi nằm ẩn.
async function openSpare(viewColumn, front) {
  const next = { uri: newCodexUri(), at: Date.now() };
  await openTab(next.uri, viewColumn, true);
  await openTab(front, viewColumn, true);
  spare = next;
}

// Lần đầu (chưa có tab chờ): tab chờ tải xong có thể kéo con trỏ sang cột Codex. Trả về file một lần.
async function keepFile(editor) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    await sleep(50);
    if (busy) return;
    if (!lookupActive()) continue;
    await focusFile(editor);
    return;
  }
}

function watchSpare() {
  return vscode.window.tabGroups.onDidChangeTabs(() => {
    if (busy || !spare || spare.seen) return;
    const tab = tabOf(spare.uri.fragment);
    if (tab && tab.isActive) spare.seen = true;
  });
}

// Từ kèm những gì đã học liên quan tới nó. Không tra sẵn được thì gửi mình từ đó, Codex tự tra như trước.
let parts;
async function withContext(text, word, editor) {
  try {
    const root = vscode.workspace.getWorkspaceFolder(editor.document.uri);
    if (!word || !root || (text.match(/\p{Script=Han}/gu) || []).length > 8) return text;
    const at = (...p) => path.join(root.uri.fsPath, ...p);
    const body = /[\\/]chinese\.txt$/i.test(editor.document.fileName) ? editor.document.getText()
      : await fs.promises.readFile(at('chinese', 'chinese.txt'), 'utf8');
    parts = parts || context.loadParts(path.join(__dirname, 'thanh-phan.json'));
    japanese = japanese || fill.loadJapanese(path.join(__dirname, 'nhat.json'));
    const more = context.build(word, body.split(/\r?\n/), await fs.promises.readFile(at('AGENTS.md'), 'utf8'), parts, japanese.form);
    if (!more) log('không tra sẵn được, gửi mình từ');
    return more ? `${text} ${more}` : text;
  } catch (e) {
    log('không tra sẵn được: ' + (e && e.message || e));
    return text;
  }
}

async function sendToCodex(text, message, viewColumn, editor) {
  const started = Date.now();
  const warm = takeSpare(viewColumn);
  const oldTabs = allTabs().filter(t => isLookupTab(t) && !(warm && t.input.uri.fragment === warm.uri.fragment));
  const keys = openKeys();
  const uri = warm ? warm.uri : newCodexUri();
  log(`gửi "${text.slice(0, 20)}"${warm ? ' (tab chờ)' : ''}`);
  const openCodex = preserveFocus => openTab(uri, viewColumn, preserveFocus);
  let sent = false, guard;
  const clip = { old: '' };
  try {
    // Codex tải ở nền khoảng 3 giây, con trỏ vẫn ở file.
    // Có tab chờ thì dùng luôn, và mở tab chờ cho lần sau ngay lúc này để không che câu trả lời.
    if (warm) await openSpare(viewColumn, uri); else await openCodex(true);
    if (oldTabs.length) await vscode.window.tabGroups.close(oldTabs, true);
    await keys.ready;
    vscode.window.setStatusBarMessage('Codex đang tải…', 4000);
    await focusFile(editor);
    // Trong lúc chờ, người dùng có thể đã đi tiếp: nhớ chỗ mới nhất để trả về đúng đó.
    const track = vscode.window.onDidChangeActiveTextEditor(e => { if (e) editor = e; });
    try {
      if (!warm) await waitForComposer(editor);
      else await sleep(Math.max(0, warm.at + LOAD_TIME - Date.now()));
    } finally { track.dispose(); }
    borrowing = true;
    await editing;
    guard = guardFile(editor);
    clip.old = await vscode.env.clipboard.readText();
    for (let again = false; ; again = true) {
      sent = await pasteWhenReady(message, keys, guard, () => openCodex(false), again, clip) && codexActive();
      // Con trỏ lệch về file: trả file về như cũ rồi thử lại một lần, trừ khi chính người dùng bấm chuột.
      if (sent || again || !guard.leaked() || guard.clicked()) break;
      log('thử lại lần hai');
      await guard.restore();
      guard.dispose();
      await sleep(300);
      guard = guardFile(editor);
    }
    sent = sent && await keys.press('enter');
    log(sent ? `đã gửi sau ${((Date.now() - started) / 1000).toFixed(1)} giây` : 'không gửi được');
    if (sent) {
      lastSent = { text, mark: uri.fragment };
      if (!warm) await openSpare(viewColumn, uri).catch(e => log('không mở được tab chờ: ' + (e && e.message || e)));
    }
  } catch (e) {
    sent = false;
    throw e;
  } finally {
    keys.close();
    await sleep(200);
    // Gửi hỏng thì để sẵn từ trong clipboard cho người dùng tự dán.
    if (sent || (guard && guard.leaked())) {
      await guard.restore();
      // Codex có thể giành con trỏ thêm một lần ngay sau khi gửi.
      for (let i = 0; i < 20; i++) {
        await sleep(50);
        if (lookupActive()) { await guard.restore(); break; }
      }
    }
    if (guard) guard.dispose();
    borrowing = false;
    if (!sent) await vscode.env.clipboard.writeText(text);
    else if (clip.old) await vscode.env.clipboard.writeText(clip.old);
  }
  if (!sent) vscode.window.showWarningMessage('Chưa gửi được sang Codex. Từ đã nằm trong clipboard: bấm vào ô chat, Ctrl+V rồi Enter.');
  return sent;
}

// Bảo vệ file đang mở: trong lúc tab Codex active, mọi thay đổi ở file chỉ có thể do
// phím/lệnh dán của mình rơi nhầm chỗ => hoàn tác ngay và dừng.
// ---- Tự điền nghĩa vào chinese.txt ----
let borrowing = false;           // đang mượn bàn phím cho Codex: không sửa file lúc này
let editing = Promise.resolve(); // lần sửa file gần nhất
let japanese, common;

async function fillEntry(editor, word) {
  const { document } = editor;
  if (!/[\\/]chinese\.txt$/i.test(document.fileName)) return;
  const at = editor.selection.active.line;
  const line = document.lineAt(at).text;
  const entry = fill.emptyEntry(line);
  if (!entry || entry.word !== word) return; // đã có nghĩa, hoặc chỉ tra một chữ trong từ
  const allLines = () => document.getText().split(/\r?\n/);
  const note = m => vscode.window.setStatusBarMessage(m, 12000);

  const page = await theme.readPage(t => {
    const p = fill.parsePage(t, word);
    return p && p.senses.length ? p : null;
  }, 10000);
  japanese = japanese || fill.loadJapanese(path.join(__dirname, 'nhat.json'));
  common = common || fill.loadCommon(path.join(__dirname, 'nghia.txt'));
  const made = fill.compose(entry, page, allLines(), at, japanese, common);
  if (!made) { note(`Chưa tự điền được "${word}": Hanzii không có đủ pinyin và nghĩa cho cách đọc này.`); return; }
  const { text } = made;
  let { info } = made;
  if (page && page.readings.length > 1) info += ` – từ này có nhiều âm (${page.readings.join(', ')}), kiểm tra lại`;
  while (borrowing) await sleep(50);

  // Trong lúc chờ, dòng có thể đã dời chỗ hoặc được tự tay điền.
  let row = at;
  if (at >= document.lineCount || document.lineAt(at).text !== line) {
    row = allLines().findIndex(l => l === line);
    if (row < 0) return;
  }
  let same = 0;
  while (same < line.length && line[same] === text[same]) same++;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(row, same, row, line.length), text.slice(same));
  const shown = vscode.window.visibleTextEditors.find(e => e.document === document);
  const selections = shown && shown.selections;
  editing = (async () => {
    if (!await vscode.workspace.applyEdit(edit)) return;
    if (shown && !sameSelections(shown.selections, selections)) shown.selections = selections;
    note(`Đã điền: ${text.trim()}${info}`);
  })();
  await editing;
}

const sameSelections = (a, b) => a.length === b.length && a.every((x, i) => x.isEqual(b[i]));

function guardFile(editor) {
  const { document } = editor;
  const selections = editor.selections;
  const visible = editor.visibleRanges[0];
  let before = document.getText(), leaked = false, clicked = false, moved = false, undoing = false, pending = Promise.resolve();
  const inCodex = () => isCodexTab(vscode.window.tabGroups.activeTabGroup.activeTab);
  const subs = [
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document !== document || !e.contentChanges.length) return;
      if (undoing || !inCodex()) { moved = moved || !undoing; before = document.getText(); return; }
      leaked = undoing = true;
      log('chữ rơi vào file, hoàn tác');
      const old = before;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), old);
      pending = Promise.resolve(vscode.workspace.applyEdit(edit)).then(() => { undoing = false; before = document.getText(); });
    }),
    vscode.window.onDidChangeTextEditorSelection(e => {
      if (e.textEditor.document !== document) return;
      if (!inCodex()) { moved = moved || e.kind !== undefined; return; }
      // Không do phím hay chuột, chỉ là con trỏ: báo trễ của lần đặt con trỏ trước đó.
      if (e.kind === undefined && e.selections.every(x => x.isSingleLine)) return;
      if (e.kind === vscode.TextEditorSelectionChangeKind.Mouse) clicked = true;
      leaked = true;
      log('con trỏ trong file thay đổi, kiểu ' + e.kind);
    })
  ];
  return {
    leaked: () => leaked,
    clicked: () => clicked,
    // Con trỏ đang ở file mà người dùng chưa bấm hay gõ gì ở đó.
    idle: () => !moved && !!vscode.window.activeTextEditor && vscode.window.activeTextEditor.document === document,
    // Về lại file. Không truyền selection vì như vậy VS Code sẽ cuộn; chỉ sửa khi thật sự bị lệch.
    async restore() {
      await pending;
      const ed = await vscode.window.showTextDocument(document, { viewColumn: editor.viewColumn, preview: false });
      if (!sameSelections(ed.selections, selections)) ed.selections = selections;
      if (!visible) return;
      await sleep(60);
      const top = () => ed.visibleRanges[0] ? ed.visibleRanges[0].start.line : visible.start.line;
      if (top() === visible.start.line) return;
      ed.revealRange(new vscode.Range(visible.start, visible.start), vscode.TextEditorRevealType.AtTop);
      await sleep(60);
      const off = top() - visible.start.line;
      if (off) await vscode.commands.executeCommand('editorScroll',
        { to: off > 0 ? 'up' : 'down', by: 'line', value: Math.abs(off), revealCursor: false });
    },
    dispose: () => subs.forEach(d => d.dispose())
  };
}

// Khung bị khoá không tự đóng khi hết tab, để lại một cột trống.
async function closeEmptyGroups() {
  const groups = vscode.window.tabGroups.all;
  const empty = groups.filter(g => !g.tabs.length);
  if (empty.length && empty.length < groups.length) await vscode.window.tabGroups.close(empty, true);
}

let busy = false;
async function lookupBoth() {
  const editor = vscode.window.activeTextEditor;
  const word = currentWord();
  if (!editor || busy) return;
  const text = editor.document.getText(editor.selection).trim() || word;
  if (!text) {
    vscode.window.setStatusBarMessage('Hãy bôi đen một từ trước.', 4000);
    return;
  }
  busy = true;
  const hadSpare = !!spare;
  let filling;
  try {
    await closeEmptyGroups();
    const columns = await prepareColumns(editor);
    if (word) {
      await openWord(word, true, columns.hanzii);
      if (!vscode.window.activeTextEditor) await focusFile(editor);
      filling = fillEntry(editor, word).catch(reportFill);
    }
    if (await reuseCodex(text, editor)) {
      // Hanzii có thể giành con trỏ trễ một chút: trả về file một lần.
      for (let i = 0; i < 10; i++) {
        await sleep(50);
        if (vscode.window.activeTextEditor) continue;
        await focusFile(editor);
        break;
      }
    } else await sendToCodex(text, await withContext(text, word, editor), columns.codex, editor);
    await filling;
  } catch (e) {
    vscode.window.showErrorMessage('Không gửi được sang Codex: ' + (e && e.message || e));
  } finally {
    busy = false;
  }
  if (spare && !hadSpare && vscode.window.activeTextEditor) keepFile(vscode.window.activeTextEditor).catch(() => {});
}

exports.activate = (ctx) => {
  output = vscode.window.createOutputChannel('Tra Hanzii', { log: true });
  ctx.subscriptions.push(output);
  theme.activate(ctx);
  ctx.subscriptions.push(
    watchSpare(),
    vscode.commands.registerCommand('traHanzii.open', open),
    vscode.commands.registerCommand('traHanzii.lookup', lookup),
    vscode.commands.registerCommand('traHanzii.lookupBoth', lookupBoth)
  );
};
