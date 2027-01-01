const vscode = require('vscode');
const { spawn } = require('child_process');
const path = require('path');
const theme = require('./theme');
const fill = require('./fill');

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
  const codexGroup = () => groups().find(g => g.tabs.some(isLookupTab))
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

const codexFocused = () =>
  vscode.window.state.focused && isCodexTab(vscode.window.tabGroups.activeTabGroup.activeTab);

// Nhấn phím thật qua PowerShell. Khởi động chậm nên mở trước, rồi ra lệnh từng dòng
// để kịp kiểm tra focus sát lúc nhấn.
const KEY_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
'ready'
while ($true) {
  $c = [Console]::In.ReadLine()
  if ($c -eq 'enter') { [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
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
  ps.stdout.on('data', () => waiting && waiting.resolve());
  ps.stdin.on('error', () => {});
  ps.once('error', fail);
  ps.once('exit', () => fail(new Error('PowerShell dừng sớm')));
  const ready = reply();
  ready.catch(() => {});
  return {
    ready,
    press: name => { const r = reply(); ps.stdin.write(name + '\n'); return r; },
    close: () => ps.stdin.end('quit\n')
  };
}

// Trang Hanzii là một khung riêng của hệ điều hành: nó có thể giữ bàn phím dù VS Code
// coi tab khác là active. Trả bàn phím về cửa sổ VS Code, rồi về tab đang active.
async function takeKeyboard() {
  if (vscode.window.state.focused) await vscode.commands.executeCommand('workbench.action.focusWindow');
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
async function pasteWhenReady(text, keys, guard, focusCodex, again) {
  const squash = s => s.replace(/\s+/g, '');
  const MARK = 'tra-hanzii:cho';
  const deadline = Date.now() + 12000;
  let first = true, steals = 0;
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
    if (!vscode.window.state.focused) { await sleep(300); continue; } // đang ở ứng dụng khác: chờ quay lại
    const retry = !first;
    if (first) { first = false; await focusCodex(); }
    else await sleep(600);
    if (!isCodexTab(vscode.window.tabGroups.activeTabGroup.activeTab)) {
      // Hanzii tự giành con trỏ thì lấy lại. Người dùng đã sang tab khác thì thôi.
      if (vscode.window.tabGroups.activeTabGroup.viewColumn !== theme.hanziiColumn() || ++steals > 3) continue;
      log('Hanzii giành con trỏ, lấy lại');
      await focusCodex();
    }
    // Bàn phím có thể còn nằm ở trang Hanzii dù tab Codex đang active: lấy lại.
    // Phím chỉ được nhấn khi codexFocused().
    await takeKeyboard();
    if (!codexFocused()) continue;
    // Lần dán trước có thể đã vào mà chưa kịp thấy: xem trước để khỏi dán đôi.
    if (retry || again) {
      const there = await check();
      if (guard.leaked()) return false;
      if (there === 'ok') return true;
      if (!codexFocused()) continue;
      if (there === 'wrong') {
        // Bôi đen hết ô chat để lần dán sau đè lên, không nối thêm.
        await keys.press('all');
        await sleep(100);
        if (guard.leaked()) return false;
        if (!codexFocused()) continue;
      }
    }
    await paste(text);
    await sleep(200);
    if (guard.leaked()) return false; // phím rơi vào file: dừng lần này
    if (!codexFocused()) continue;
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

async function sendToCodex(text, viewColumn, editor) {
  const oldTabs = allTabs().filter(isLookupTab);
  const keys = openKeys();
  const uri = newCodexUri();
  log(`gửi "${text.slice(0, 20)}"`);
  const openCodex = preserveFocus => vscode.commands.executeCommand('vscode.openWith', uri, CODEX_VIEW,
    { viewColumn, preserveFocus, preview: false });
  let sent = false, guard, oldClipboard;
  try {
    // Codex tải ở nền khoảng 3 giây, con trỏ vẫn ở file.
    await openCodex(true);
    if (oldTabs.length) await vscode.window.tabGroups.close(oldTabs, true);
    await keys.ready;
    vscode.window.setStatusBarMessage('Codex đang tải…', 4000);
    await focusFile(editor);
    // Trong lúc chờ, người dùng có thể đã đi tiếp: nhớ chỗ mới nhất để trả về đúng đó.
    const track = vscode.window.onDidChangeActiveTextEditor(e => { if (e) editor = e; });
    try { await waitForComposer(editor); } finally { track.dispose(); }
    borrowing = true;
    await editing;
    guard = guardFile(editor);
    oldClipboard = await vscode.env.clipboard.readText();
    for (let again = false; ; again = true) {
      sent = await pasteWhenReady(text, keys, guard, () => openCodex(false), again) && codexFocused();
      // Con trỏ lệch về file: trả file về như cũ rồi thử lại một lần, trừ khi chính người dùng bấm chuột.
      if (sent || again || !guard.leaked() || guard.clicked()) break;
      log('thử lại lần hai');
      await guard.restore();
      guard.dispose();
      await sleep(300);
      guard = guardFile(editor);
    }
    log(sent ? 'đã gửi' : 'không gửi được');
    if (sent) {
      await keys.press('enter');
      lastSent = { text, mark: uri.fragment };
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
    else if (oldClipboard) await vscode.env.clipboard.writeText(oldClipboard);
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
  let before = document.getText(), leaked = false, clicked = false, undoing = false, pending = Promise.resolve();
  const inCodex = () => isCodexTab(vscode.window.tabGroups.activeTabGroup.activeTab);
  const subs = [
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document !== document || !e.contentChanges.length) return;
      if (undoing || !inCodex()) { before = document.getText(); return; }
      leaked = undoing = true;
      log('chữ rơi vào file, hoàn tác');
      const old = before;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), old);
      pending = Promise.resolve(vscode.workspace.applyEdit(edit)).then(() => { undoing = false; before = document.getText(); });
    }),
    vscode.window.onDidChangeTextEditorSelection(e => {
      if (e.textEditor.document !== document || !inCodex()) return;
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
    } else await sendToCodex(text, columns.codex, editor);
    await filling;
  } catch (e) {
    vscode.window.showErrorMessage('Không gửi được sang Codex: ' + (e && e.message || e));
  } finally {
    busy = false;
  }
}

exports.activate = (context) => {
  output = vscode.window.createOutputChannel('Tra Hanzii', { log: true });
  context.subscriptions.push(output);
  theme.activate(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('traHanzii.open', open),
    vscode.commands.registerCommand('traHanzii.lookup', lookup),
    vscode.commands.registerCommand('traHanzii.lookupBoth', lookupBoth)
  );
};
