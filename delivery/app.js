// Delivery — apartment entrance password lookup.
// Data lives in Firebase Realtime DB at /main as a JSON-encoded string
// (same format the Android/Flutter app writes):
//   { [apt]: { [line]: { [number]: { apt, line, number, pwd } } } }

const DB_URL = 'https://delivery-5e51d-default-rtdb.firebaseio.com/main.json';
const SEARCH_STORAGE_KEY = 'delivery:search';
const DATA_STORAGE_KEY = 'delivery:data';
const PAGE_SIZE = 60;

const CHOSUNG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const CHOSUNG_SET = new Set(CHOSUNG);
const collator = new Intl.Collator('ko', { numeric: true });

const $ = (id) => document.getElementById(id);

let data = {};
let index = [];
let lastRawData = '';
let hasRendered = false;

function normalize(str) {
  return str.replace(/\s+/g, '').toLowerCase();
}

function toChosung(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out += code >= 0xac00 && code <= 0xd7a3
      ? CHOSUNG[Math.floor((code - 0xac00) / 588)]
      : str[i];
  }
  return out;
}

function matchIndex(norm, chosung, query, hasChosung) {
  if (!query) return 0;
  if (!hasChosung) return norm.indexOf(query);
  const limit = norm.length - query.length;
  for (let i = 0; i <= limit; i++) {
    let ok = true;
    for (let j = 0; j < query.length; j++) {
      const q = query[j];
      if ((CHOSUNG_SET.has(q) ? chosung[i + j] : norm[i + j]) !== q) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function rebuildIndex() {
  const out = [];
  for (const [a, lines] of Object.entries(data)) {
    if (!lines || typeof lines !== 'object') continue;
    const aptNorm = normalize(a);
    const aptChosung = toChosung(aptNorm);
    for (const [l, numbers] of Object.entries(lines)) {
      if (!numbers || typeof numbers !== 'object') continue;
      const lineNorm = normalize(l);
      for (const [n, item] of Object.entries(numbers)) {
        if (!item) continue;
        out.push({
          apt: a,
          line: l,
          number: n,
          pwd: item.pwd ?? '',
          aptNorm,
          aptChosung,
          lineNorm,
          numberNorm: normalize(n),
        });
      }
    }
  }
  out.sort((x, y) =>
    collator.compare(x.apt, y.apt)
    || collator.compare(x.line, y.line)
    || collator.compare(x.number, y.number)
  );
  index = out;
}

function saveCachedData(raw) {
  try {
    localStorage.setItem(DATA_STORAGE_KEY, raw);
  } catch {
    /* storage unavailable or quota exceeded */
  }
}

function loadCachedData() {
  try {
    const raw = localStorage.getItem(DATA_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return false;
    data = parsed;
    lastRawData = raw;
    rebuildIndex();
    return true;
  } catch {
    return false;
  }
}

async function load() {
  const res = await fetch(DB_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let value = await res.json();
  let raw = '';
  if (typeof value === 'string') {
    raw = value;
    value = JSON.parse(value);
  }
  const next = value && typeof value === 'object' ? value : {};
  if (!raw) raw = JSON.stringify(next);
  if (raw === lastRawData) return false;
  data = next;
  lastRawData = raw;
  rebuildIndex();
  saveCachedData(raw);
  return true;
}

async function save() {
  const raw = JSON.stringify(data);
  const res = await fetch(DB_URL, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(raw),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  lastRawData = raw;
  saveCachedData(raw);
}

// Space/case-insensitive + Korean chosung search on pre-sorted index; prefix matches come first.
function search(apt, line, number) {
  const aq = normalize(apt), lq = normalize(line), nq = normalize(number);
  if (!aq && !lq && !nq) return index;
  const hasChosung = [...aq].some((ch) => CHOSUNG_SET.has(ch));
  const exactPrefix = [], aptPrefix = [], rest = [];
  for (let i = 0; i < index.length; i++) {
    const item = index[i];
    const ap = matchIndex(item.aptNorm, item.aptChosung, aq, hasChosung);
    if (ap < 0) continue;
    const lp = lq ? item.lineNorm.indexOf(lq) : 0;
    if (lp < 0) continue;
    const np = nq ? item.numberNorm.indexOf(nq) : 0;
    if (np < 0) continue;
    if (ap === 0 && lp === 0 && np === 0) exactPrefix.push(item);
    else if (aq && ap === 0) aptPrefix.push(item);
    else rest.push(item);
  }
  return exactPrefix.concat(aptPrefix, rest);
}

function upsert(apt, line, number, pwd) {
  data[apt] ??= {};
  data[apt][line] ??= {};
  data[apt][line][number] = { apt, line, number, pwd };
  rebuildIndex();
}

function remove(apt, line, number) {
  const lines = data[apt];
  if (!lines?.[line]?.[number]) return;
  delete lines[line][number];
  if (!Object.keys(lines[line]).length) delete lines[line];
  if (!Object.keys(lines).length) delete data[apt];
  rebuildIndex();
}

// ---------- UI ----------

const ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ICON_DELETE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

const qApt = $('q-apt'), qLine = $('q-line'), qNumber = $('q-number');
const results = $('results'), status = $('status'), moreBtn = $('more-btn');

let lastItems = [];
let renderedCount = 0;

function setStatus(text) { status.textContent = text; }

let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
}

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function renderCard(item, idx) {
  const pwd = el('button', {
    type: 'button',
    className: item.pwd ? 'pwd' : 'pwd empty',
    textContent: item.pwd || '비밀번호 없음',
  });
  pwd.dataset.action = 'copy';

  const edit = el('button', { type: 'button', className: 'icon-btn', innerHTML: ICON_EDIT });
  edit.dataset.action = 'edit';
  edit.setAttribute('aria-label', '수정');

  const del = el('button', { type: 'button', className: 'icon-btn', innerHTML: ICON_DELETE });
  del.dataset.action = 'delete';
  del.setAttribute('aria-label', '삭제');

  const li = el('li', { className: 'card' }, [
    el('div', { className: 'info' }, [
      el('div', { className: 'apt', textContent: item.apt }),
      el('div', { className: 'unit', textContent: `${item.line}동 ${item.number}호` }),
      pwd,
    ]),
    edit,
    del,
  ]);
  li.dataset.idx = String(idx);
  return li;
}

function appendMore() {
  const end = Math.min(renderedCount + PAGE_SIZE, lastItems.length);
  if (end > renderedCount) {
    const frag = document.createDocumentFragment();
    for (let i = renderedCount; i < end; i++) {
      frag.append(renderCard(lastItems[i], i));
    }
    results.append(frag);
    renderedCount = end;
  }
  const remain = lastItems.length - renderedCount;
  moreBtn.hidden = remain <= 0;
  if (remain > 0) moreBtn.textContent = `더 보기 (${remain.toLocaleString('ko')}건 남음)`;
}

function render() {
  lastItems = search(qApt.value.trim(), qLine.value.trim(), qNumber.value.trim());
  renderedCount = 0;
  results.replaceChildren();
  appendMore();
  hasRendered = true;
  setStatus(lastItems.length
    ? `${lastItems.length.toLocaleString('ko')}건`
    : index.length ? '검색 결과가 없습니다.' : '등록된 항목이 없습니다. + 버튼으로 추가하세요.');
}

results.addEventListener('click', (e) => {
  const btn = e.target.closest?.('button[data-action]');
  const li = btn?.closest?.('li[data-idx]');
  if (!btn || !li) return;
  const item = lastItems[Number(li.dataset.idx)];
  if (!item) return;
  if (btn.dataset.action === 'copy') copy(item.pwd);
  else if (btn.dataset.action === 'edit') openEdit(item);
  else if (btn.dataset.action === 'delete') confirmDelete(item);
});

moreBtn.addEventListener('click', appendMore);
if ('IntersectionObserver' in window) {
  new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) appendMore();
  }, { rootMargin: '300px' }).observe(moreBtn);
}

async function copy(text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast('비밀번호를 복사했습니다');
  } catch {
    /* clipboard unavailable (e.g. non-secure context) */
  }
}

async function refresh({ background = false } = {}) {
  try {
    const changed = await load();
    if (changed || !hasRendered) render();
  } catch (err) {
    if (background && hasRendered) {
      toast('오프라인 상태입니다 (저장된 데이터 표시 중)');
    } else {
      setStatus('데이터를 불러오지 못했습니다. 네트워크를 확인해 주세요.');
    }
    console.error(err);
  }
}

function loadQuery() {
  try {
    const saved = JSON.parse(localStorage.getItem(SEARCH_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return;
    if (typeof saved.apt === 'string') qApt.value = saved.apt;
    if (typeof saved.line === 'string') qLine.value = saved.line;
    if (typeof saved.number === 'string') qNumber.value = saved.number;
  } catch {
    /* storage unavailable or corrupted */
  }
}

function saveQuery() {
  try {
    const apt = qApt.value, line = qLine.value, number = qNumber.value;
    if (!apt && !line && !number) {
      localStorage.removeItem(SEARCH_STORAGE_KEY);
    } else {
      localStorage.setItem(SEARCH_STORAGE_KEY, JSON.stringify({ apt, line, number }));
    }
  } catch {
    /* storage unavailable */
  }
}

// Search: re-fetch on submit, filter locally while typing.
$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveQuery();
  document.activeElement?.blur();
  render();
  refresh({ background: true });
});
for (const input of [qApt, qLine, qNumber]) {
  input.addEventListener('input', () => {
    saveQuery();
    render();
  });
}
window.addEventListener('pagehide', saveQuery);

// Add / edit sheet
const editDialog = $('edit-dialog');
const fApt = $('f-apt'), fLine = $('f-line'), fNumber = $('f-number'), fPwd = $('f-pwd');

function openEdit(item) {
  const existing = item && data[item.apt]?.[item.line]?.[item.number];
  $('edit-title').textContent = existing ? '비밀번호 수정' : '비밀번호 등록';
  fApt.value = item?.apt ?? '';
  fLine.value = item?.line ?? '';
  fNumber.value = item?.number ?? '';
  fPwd.value = existing?.pwd ?? '';
  editDialog.showModal();
  const firstEmpty = [fApt, fLine, fNumber, fPwd].find((i) => !i.value) ?? fPwd;
  firstEmpty.focus();
}

$('add-btn').addEventListener('click', () => openEdit({
  apt: qApt.value.trim(), line: qLine.value.trim(), number: qNumber.value.trim(),
}));

editDialog.querySelector('[data-close]').addEventListener('click', () => editDialog.close());
editDialog.addEventListener('click', (e) => { if (e.target === editDialog) editDialog.close(); });

let skipNextSelect = null;

for (const input of document.querySelectorAll('input')) {
  let selectOnUp = false;
  input.addEventListener('pointerdown', () => {
    selectOnUp = document.activeElement !== input;
  });
  input.addEventListener('focus', () => {
    if (skipNextSelect === input) {
      skipNextSelect = null;
      return;
    }
    if (!input.value) return;
    input.select();
    requestAnimationFrame(() => {
      if (document.activeElement === input && input.value) input.select();
    });
  });
  input.addEventListener('mouseup', (e) => {
    if (!selectOnUp) return;
    selectOnUp = false;
    if (input.value) e.preventDefault();
  });
  input.addEventListener('blur', () => { selectOnUp = false; });
}

for (const btn of editDialog.querySelectorAll('[data-insert]')) {
  // Keep focus (and the mobile keyboard) on the password field.
  btn.addEventListener('pointerdown', (e) => e.preventDefault());
  btn.addEventListener('click', () => {
    const text = btn.dataset.insert;
    const start = fPwd.selectionStart ?? fPwd.value.length;
    const end = fPwd.selectionEnd ?? fPwd.value.length;
    fPwd.setRangeText(text, start, end, 'end');
    if (document.activeElement !== fPwd) skipNextSelect = fPwd;
    fPwd.focus();
  });
}

$('edit-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const apt = fApt.value.trim(), line = fLine.value.trim(), number = fNumber.value.trim();
  if (!apt || !line || !number) return;
  editDialog.close();
  try {
    await load();
    upsert(apt, line, number, fPwd.value.trim());
    await save();
    toast('저장했습니다');
  } catch (err) {
    toast('저장하지 못했습니다');
    console.error(err);
  }
  render();
});

// Delete confirmation
const confirmDialog = $('confirm-dialog');
let pendingDelete = null;

function confirmDelete(item) {
  pendingDelete = item;
  $('confirm-text').textContent = `${item.apt} ${item.line}동 ${item.number}호 항목을 삭제하시겠습니까?`;
  confirmDialog.returnValue = '';
  confirmDialog.showModal();
}

confirmDialog.addEventListener('click', (e) => { if (e.target === confirmDialog) confirmDialog.close(); });
confirmDialog.addEventListener('close', async () => {
  const item = pendingDelete;
  pendingDelete = null;
  if (confirmDialog.returnValue !== 'yes' || !item) return;
  try {
    await load();
    remove(item.apt, item.line, item.number);
    await save();
    toast('삭제했습니다');
  } catch (err) {
    toast('삭제하지 못했습니다');
    console.error(err);
  }
  render();
});

// Remove the service worker left over from the previous Flutter build.
navigator.serviceWorker?.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));

loadQuery();
if (loadCachedData()) {
  render();
} else {
  setStatus('불러오는 중...');
}
refresh({ background: hasRendered });
