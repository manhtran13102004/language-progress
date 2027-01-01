// Tra sẵn chinese.txt để gửi kèm từ sang Codex, cho Codex khỏi phải tự chạy lệnh tìm (6–13 giây).
// Theo đúng quy tắc trong AGENTS.md: chỉ phần TRƯỚC dòng ngày "Mốc hiện tại" mới tính là đã học.
const fs = require('fs');

const HAN = '\\u3400-\\u9fff\\u{20000}-\\u{2ffff}';
const ENTRY = new RegExp(`^\\s*([${HAN}]+)(?:/([${HAN}]+))?(?=[\\s:(]|$)`, 'u');
const DATE = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/;
const MARK = /Mốc hiện tại[^0-9\n]*(\d{1,2})\/(\d{1,2})\/(\d{4})/;
const MAX_HAN = 8; // dài hơn là câu: để Codex tự tra

const STROKE = /[丿乀丨丶亅乚乁乛𠃊𠃌𠄌𠃋]/u;

const day = m => `${+m[1]}/${+m[2]}/${m[3]}`;
// Một dòng gọn, bỏ các ký hiệu mà ô chat hiểu là lệnh hay định dạng.
const tidy = s => s.replace(/[@$#*_`<>[\]\\~|]/g, ' ').replace(/\s+/g, ' ').trim();
const reading = s => s.normalize('NFC').toLowerCase().replace(/[\s'’\-]/g, '');

// Phần đã học, hoặc null nếu không xác định được mốc.
function learnedLines(lines, agents) {
  const m = agents.match(MARK);
  if (!m) return null;
  const at = lines.findIndex(l => { const d = l.match(DATE); return d && day(d) === day(m); });
  return at < 0 ? null : lines.slice(0, at);
}

// Chữ thông dụng: có trong chinese.txt (kể cả chưa học) trước, rồi tới 3755 chữ thông dụng trong bảng.
function usualChars(common, lines) {
  const mine = lines.map(l => l.match(ENTRY)).filter(Boolean).flatMap(m => [...m[1]]);
  return [...new Set([...mine, ...common])];
}

function build(word, lines, agents, parts, forms) {
  const chars = [...word];
  if (!chars.length || chars.length > MAX_HAN) return '';
  const learned = learnedLines(lines, agents);
  if (!learned) return '';
  const index = new Map(); // chữ/từ (cả hai dạng) -> các dòng đã học
  const sounds = [];       // dòng chỉ có pinyin và nghĩa
  for (const l of learned) {
    const m = l.match(ENTRY);
    if (!m) { if (/^\s*[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü' ]+:/i.test(l)) sounds.push(l); continue; }
    for (const key of new Set([m[1], m[2]].filter(Boolean))) {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(tidy(l));
    }
  }
  // Có dòng nghĩa bình thường thì bỏ dòng "radical ..." của cùng chữ cho gọn.
  const say = key => {
    const rows = [...new Set(index.get(key) || [])];
    const main = rows.filter(l => !/: *radical/i.test(l));
    return (main.length ? main : rows).join('; ');
  };

  const own = new Set(lines.map(l => l.match(ENTRY)).filter(m => m && m[1] === word && m[2]).map(m => m[2]));
  const all = [...chars, ...[...own].flatMap(w => [...w]), ...chars.map(c => forms[c]).filter(Boolean)];
  // Cách tách ít mảnh nhất (AGENTS.md 7.2): chỉ tách MỘT tầng, mảng chưa học vẫn giữ nguyên để học luôn.
  // Chữ đã học thì không tách nữa.
  const usual = usualChars(parts[''] || '', lines);
  const splits = [], pieces = [];
  for (const c of new Set(all)) {
    if (index.has(c) || !parts[c]) continue;
    const row = [...parts[c]];
    // Bảng chỉ có nét lẻ hay quá vụn: không gợi ý, để Codex tự tách theo AGENTS.md.
    if (row.length < 2 || row.length > 3 || row.some(x => STROKE.test(x))) continue;
    splits.push(`${c} = ${row.join(' + ')}`);
    for (const x of row) if (!pieces.includes(x)) pieces.push(x);
  }
  // Mảng chưa học: dùng được ở chỗ khác thì giữ nguyên và học luôn. Ngoại lệ: không chữ thông dụng nào khác
  // chứa nó và bản thân nó cũng không phải chữ thông dụng => giữ hay tách nhỏ, cách nào dễ nhớ hơn thì chọn.
  const fresh = [], rare = [], inner = [];
  for (const x of pieces) {
    if (index.has(x) || all.includes(x)) continue;
    const others = usual.filter(c => !all.includes(c) && c !== x && (parts[c] || '').includes(x)).slice(0, 4);
    if (/[\u2e80-\u2eff]/.test(x)) continue; // biến thể bộ thủ như ⺀: không phải chữ để học
    const small = [...parts[x] || ''].filter(y => !STROKE.test(y));
    if (others.length) fresh.push(`${x} (còn có trong ${others.join(', ')})`);
    else if (usual.includes(x) || small.length < 2) fresh.push(x);
    else { rare.push(`${x} = ${small.join(' + ')}`); inner.push(...small); }
  }

  const out = [];
  let status = index.has(word) ? `đã học (${say(word)})` : 'chưa học';
  if (!index.has(word)) {
    const row = lines.find(l => { const m = l.match(ENTRY); return m && m[1] === word && l.includes(':'); });
    const pinyin = row && reading(row.slice(row.match(ENTRY)[0].length).split(':')[0]);
    const heard = pinyin && sounds.filter(l => reading(l.split(':')[0]) === pinyin);
    if (heard && heard.length) status += `, nhưng đã biết âm và nghĩa: ${tidy(heard.join('; '))}`;
  }
  out.push(`Từ này: ${status}.`);
  const known = [...new Set([...all, ...pieces, ...inner].filter(c => c !== word && index.has(c)).map(say))];
  if (known.length) out.push(`Chữ và mảng đã học: ${known.join('; ')}.`);
  if (splits.length) out.push(`Tách ít mảnh nhất: ${splits.join('; ')}.`);
  if (fresh.length) out.push(`Mảng chưa học, vẫn giữ nguyên để tách, giải thích ngắn âm và nghĩa rồi nhắc tôi học luôn: ${fresh.join('; ')}.`);
  if (rare.length) out.push(`Ngoại lệ, mảng hầu như chỉ có ở chữ này: ${rare.join('; ')}. So sánh giữ nguyên với tách nhỏ, chọn cách dễ nhớ hơn.`);
  const related = [...index.keys()].filter(w => w !== word && [...w].length > 1 && chars.some(c => w.includes(c)));
  const some = [...new Set(related.reverse().map(say))].slice(0, 6);
  if (some.length) out.push(`Từ ghép đã học có chữ này: ${some.join('; ')}.`);
  return `(Đã tra sẵn chinese.txt, không cần chạy lệnh tra lại. ${out.join(' ')} ${!splits.length ? 'Khi tách chữ, dùng ít mảnh nhất' : rare.length ? 'Các mảng khác không tách nhỏ hơn' : 'Không tách nhỏ hơn mức này'}.)`;
}

const loadParts = file => JSON.parse(fs.readFileSync(file, 'utf8'));

module.exports = { build, loadParts };
