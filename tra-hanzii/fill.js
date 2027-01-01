// Tự điền "pinyin: hán việt, nghĩa" cho từ mới trong chinese.txt khi tra từ.
// Chỉ điền dòng CHƯA có nghĩa; không bao giờ sửa dòng đã có.
const HAN = '\\u3400-\\u9fff';
const ENTRY = new RegExp(`^([${HAN}]+)(?:/([${HAN}]+))?(?=[\\s:(]|$)`);
const EMPTY = new RegExp(`^(\\s*)([${HAN}]+)(?:/([${HAN}]+))?\\s*([^:${HAN}]*?)\\s*:?\\s*$`);
const DATE = /^\s*\d{1,2}\/\d{1,2}\/\d{4}\s*$/;
const POS = /^(Danh từ|Động từ|Tính từ|Phó từ|Trạng từ|Đại từ|Lượng từ|Số từ|Liên từ|Giới từ|Trợ từ|Trợ động từ|Thán từ|Từ tượng thanh|Thành ngữ|Cụm từ|Quán dụng ngữ|Tiền tố|Hậu tố|Danh từ riêng|[^\d\[\]:]{2,30})$/;
const UI = /^(Ôn tập|MỚI|Tùy chỉnh|Mở khóa|Phát âm|Video|Tin tức|Ý kiến và tranh luận|AI)$/;

// Dòng trống nghĩa? Trả về { indent, word, jp, pinyin } hoặc null.
function emptyEntry(line) {
  const m = line.match(EMPTY);
  if (!m || /[()+]/.test(m[4])) return null;
  return { indent: m[1], word: m[2], jp: m[3] || '', pinyin: m[4] };
}

// Đọc chữ hiển thị trên trang Hanzii. Trả về { pinyin, hanviet, senses, readings } hoặc null.
function parsePage(text, word) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  let head = -1, m;
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i].replace(/【.*】$/, '').trim() !== word) continue;
    m = lines[i + 1].match(/^\[([^\]]+)\]\s*(?:\[([^\]]*)\])?$/);
    if (m) { head = i; break; }
  }
  if (head < 0) return null;
  const readings = [];
  for (let i = head - 1; i >= 0 && readings.length < 8; i--) {
    if (lines[i] === 'AI') continue;
    if (!/^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü' ]{1,20}$/i.test(lines[i]) || /^(cn|vi)$/.test(lines[i])) break;
    readings.unshift(lines[i]);
  }
  const han = new RegExp(`[${HAN}]`);
  const senses = [];
  for (let i = head + 2; i + 2 < lines.length; i++) {
    if (/^(Từ ghép|Từ cận nghĩa|Từ trái nghĩa|Bính âm|Các từ gợi ý)/.test(lines[i])) break;
    if (/^Lưu ý$/.test(lines[i]) || !POS.test(lines[i]) || !/^\d+$/.test(lines[i + 1]) || UI.test(lines[i])) continue;
    const count = +lines[i + 1];
    let j = i + 2;
    for (let n = 1; n <= count && j < lines.length; j++) {
      const num = lines[j].match(/^(\d+)\.\s*(.+)$/);
      if (count > 1 && !num) { if (/^\d+$/.test(lines[j + 1] || '') && POS.test(lines[j])) break; continue; }
      if (UI.test(lines[j]) || han.test(lines[j])) { if (count === 1 && han.test(lines[j])) break; if (!num) continue; }
      senses.push(num ? num[2] : lines[j]);
      n++;
    }
  }
  const trad = (lines[head].match(/【(.*)】$/) || [])[1] || '';
  return { trad, pinyin: m[1].replace(/\/\//g, '').trim(), hanviet: (m[2] || '').split(/[,;/]/)[0].trim().toLowerCase(), senses, readings };
}

// ---- Chọn MỘT nghĩa: phổ biến nhất mà chưa có trong chinese.txt ----
const split = s => s.split(/[;,](?![^(]*\))/).map(x => x.trim().replace(/[.。]$/, '')).filter(Boolean);
// Bỏ phần trong ngoặc, để "gọi (điện thoại)" so được với "gọi".
const plain = s => s.normalize('NFC').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
const within = (big, small) => !!small && ` ${big} `.includes(` ${small} `);
const alike = (a, b) => { a = plain(a); b = plain(b); return within(a, b) || within(b, a); };

// Cùng cách đọc? Chữ đơn xét cả thanh điệu (好 hǎo/hào); từ ghép chỉ xét chữ cái (qǐlai/qǐlái).
function sameReading(a, b, word) {
  const tidy = s => s.normalize('NFC').toLowerCase().replace(/[\s'’\-]/g, '');
  const bare = s => tidy(s).normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC');
  return word.length === 1 ? tidy(a) === tidy(b) : bare(a) === bare(b);
}

// Các dòng đã có nghĩa của chính từ này, cũ trước mới sau. pinyin trống thì lấy mọi cách đọc.
function oldEntries(word, lines, at, pinyin) {
  const found = [];
  lines.forEach((l, i) => {
    const m = i !== at && l.match(ENTRY);
    const rest = m && m[1] === word && l.slice(m[0].length).match(/^\s*([^:]*?)\s*:\s*(\S.*)$/);
    if (!rest || /\+/.test(rest[1]) || (pinyin && rest[1] && !sameReading(rest[1], pinyin, word))) return;
    found.push({ line: i, jp: m[2] || '', pinyin: rest[1], parts: split(rest[2]) });
  });
  return found;
}

// Nghĩa Hanzii khớp bao nhiêu với các từ ghép đã học (备: 准备 "chuẩn bị" => chọn "chuẩn bị").
function support(terms, word, lines) {
  let score = 0;
  for (const l of lines) {
    const m = l.match(ENTRY);
    if (!m || m[1].length <= word.length || !m[1].includes(word) || !l.includes(':')) continue;
    const meaning = plain(l.slice(l.indexOf(':') + 1).replace(/,/g, ' '));
    score += Math.max(0, ...terms.map(t => within(meaning, plain(t)) ? plain(t).split(' ').length : 0));
  }
  return score;
}

// Các nghĩa xếp từ phổ biến nhất: [{ show, terms, sure }].
// sure: chắc là nghĩa thông dụng, đáng học thêm khi từ này đã có một nghĩa khác.
function ranked(word, pinyin, senses, lines, common) {
  const row = (common[word] || []).find(r => sameReading(r.pinyin, pinyin, word));
  if (row) return row.groups.map(terms => ({ show: terms[0], terms, sure: true }));
  return senses.map(split).filter(t => t.length && !/^họ /i.test(t[0]) && !/\(cổ|văn cổ/i.test(t[0]))
    .map((terms, i) => {
      // "được; đạt được" => "đạt được": rõ nghĩa hơn mà vẫn ngắn.
      const clear = terms.find(t => t !== terms[0] && plain(t).split(' ').length === 2 && within(plain(t), plain(terms[0])));
      const show = (!plain(terms[0]).includes(' ') && clear) || terms[0];
      const score = support(terms, word, lines);
      return { show, terms, score, i, sure: score > 0 };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i);
}

// Dạng sau "/" theo quy tắc trong CLAUDE.md; '' nếu không cần ghi.
function slashForm(word, lines, at, jp, trad) {
  let start = at, end = at + 1;
  while (start > 0 && !DATE.test(lines[start])) start--;
  while (end < lines.length && !DATE.test(lines[end])) end++;
  const form = {}, today = new Set(), before = new Set();
  lines.forEach((l, i) => {
    const m = l.match(ENTRY);
    if (!m || m[1].length !== 1 || i === at) return;
    if (m[2] && m[2].length === 1) form[m[1]] = m[2];
    if (i < start) before.add(m[1]); else if (i < end) today.add(m[1]);
  });
  const conv = c => form[c] || jp.form[c] || c; // ưu tiên dạng người dùng từng ghi
  const chars = [...word];
  const byChar = chars.map(conv).join('');
  // Phồn thể trên Hanzii, đổi sang dạng chữ Nhật (vd 準備): bù cho chữ bảng trên không có.
  const byTrad = [...(trad || '')].map(c => jp.form[c] || c).join('');
  if (chars.length === 1) {
    if (byChar !== word) return byChar;
    return byTrad && byTrad !== word && jp.kanji.has(byTrad) && !jp.kanji.has(word) ? byTrad : '';
  }
  const result = [byChar, byTrad].find(x => x && x !== word && jp.wordSet.has(x));
  if (!result) return ''; // tiếng Nhật không có / hiếm từ ghép này
  if (!chars.some(c => today.has(c) && !before.has(c))) return ''; // mọi từ đơn đã học từ ngày trước
  return result;
}

// Dòng hoàn chỉnh với đúng MỘT nghĩa: { text, info }, hoặc null nếu thiếu pinyin/nghĩa.
function compose(entry, page, lines, at, jp, common) {
  const { word } = entry;
  const pinyin = entry.pinyin || (page && page.pinyin) || '';
  const old = oldEntries(word, lines, at, pinyin);
  const last = old[old.length - 1];
  // Hanzii đang hiện cách đọc khác với cách đọc đã ghi sẵn: nghĩa và âm Hán Việt của nó không dùng được.
  if (page && (!page.pinyin || !sameReading(page.pinyin, pinyin, word))) page = null;
  if (!page && !last) return null;

  // Âm Hán Việt: ưu tiên cách đã ghi ở dòng cũ.
  let hanviet = page ? page.hanviet : '';
  const isHanviet = p => plain(p) === plain(hanviet) || plain(p).split(' ').length === word.length;
  const known = old.flatMap(o => o.parts.length > 1 && isHanviet(o.parts[0]) ? o.parts.slice(1) : o.parts);
  if (last && isHanviet(last.parts[0])) hanviet = last.parts[0];

  const choices = page ? ranked(word, pinyin, page.senses, lines, common) : [];
  const fresh = choices.find(c => (c.sure || !last) && !c.terms.some(t => known.some(k => alike(k, t))));
  let meaning, info = '';
  if (fresh) {
    meaning = fresh.show;
    if (last) info = ` (nghĩa mới; đã học: ${known.join(', ')})`;
  } else if (last) {
    meaning = last.parts.length > 1 && isHanviet(last.parts[0]) ? last.parts[1] : last.parts[0];
    info = ` (nghĩa đã học ở dòng ${last.line + 1})`;
  } else return null;

  const right = hanviet && plain(hanviet) !== plain(meaning) ? `${hanviet}, ${meaning}` : meaning;
  const alt = entry.jp || (last && last.jp) || slashForm(word, lines, at, jp, page ? page.trad : '');
  return { text: `${entry.indent}${word}${alt ? '/' + alt : ''} ${pinyin || last.pinyin}: ${right}`, info };
}

// Bảng nghĩa thông dụng: { từ: [{ pinyin, groups: [[nghĩa, từ đồng nghĩa...]] }] }.
function loadCommon(file) {
  const table = Object.create(null);
  for (const l of require('fs').readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^([^#\s]+) ([^=]+?) = (.+)$/);
    if (!m) continue;
    const groups = m[3].split(' | ').map(g => {
      const [show, more] = g.split(' ~ ');
      return [show.trim(), ...(more ? split(more) : [])];
    });
    (table[m[1]] = table[m[1]] || []).push({ pinyin: m[2], groups });
  }
  return table;
}

function loadJapanese(file) {
  const d = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  return { form: d.form, wordSet: new Set(d.words.split(' ')), kanji: new Set(d.words) };
}

module.exports = { emptyEntry, parsePage, compose, loadJapanese, loadCommon, slashForm };
