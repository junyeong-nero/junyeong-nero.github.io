(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
  const plans = Array.from(document.querySelectorAll('.plans > li[data-start]'), node => ({
    start: node.dataset.start, end: node.dataset.end,
    url: node.querySelector('a').getAttribute('href'), title: node.querySelector('.t').textContent
  }));
  let days = [], loaded = false, loading = false;
  let map, world, markers = [], mapLoading, worldLoading, revision = 0;
  let footprints = [], scope = 'kakao';
  const esc = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const identity = (p, address) => p.mapId || `${p.provider}:${p.name}|${address}`.replace(/\s/g, '');
  const inPeriod = date => date.startsWith($('record-period').value);
  const link = day => day.plan.url + '#' + day.date;
  function regionOf(address, provider) {
    const parts = address.split(/\s+/);
    if (provider === 'google') {
      const city = parts.find(part => /^[^()]+[시군]$/.test(part));
      if (city) return city;
    }
    const regions = { '서울특별시': '서울', '경기도': '경기', '인천광역시': '인천', '부산광역시': '부산', '대구광역시': '대구', '경상북도': '경북' };
    // 주소가 아닌 '화서문(팔달구 장안동) ~ 장안문 …' 같은 구간은 세지 않는다.
    if (!parts[1] || /[()]/.test(parts[0]) || !/^[^()]+(시|군|구|도|현|부)$/.test(parts[1])) return '';
    return `${regions[parts[0]] || parts[0]} ${parts[1]}`;
  }
  const isDone = day => day.date <= today;
  const categories = [
    ['movie', '영화'], ['cafe', '카페'], ['board', '보드게임'], ['food', '맛집'],
    ['walk', '산책·나들이'], ['culture', '전시·공연'], ['escape', '방탈출·체험'],
    ['play', '만화·게임·노래방'], ['drink', '술·바'], ['stay', '숙박·휴식'], ['other', '기타']
  ];
  const cuisines = [['korean', '한식'], ['chinese', '중식'], ['japanese', '일식'],
    ['western', '양식'], ['asian', '동남아'], ['other', '기타 음식']];
  let selectedCategory = 'all', selectedCuisine = 'all';
  const weekday = date => '일월화수목금토'[new Date(date + 'T00:00:00Z').getUTCDay()];
  const dayLabel = date => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일 (${weekday(date)})`;
  const hasPoint = p => Array.isArray(p.point) && p.point.length === 2 && p.point.every(Number.isFinite);
  const km = (a, b) => {
    const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  };
  const median = values => {
    const s = [...values].sort((a, b) => a - b), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  async function load() {
    if (loaded || loading) return;
    loading = true; $('records-retry').hidden = true;
    $('record-status').textContent = '일정을 불러오고 있어요.';
    const classificationRequest = fetch('assets/classifications.json', { signal: AbortSignal.timeout(15000) })
      .then(response => { if (!response.ok) throw new Error('Classifications unavailable'); return response.json(); })
      .then(data => { if (data.version !== 1 || !data.plans || typeof data.plans !== 'object') throw new Error('Invalid classifications'); return data; })
      .catch(() => null);
    const results = await Promise.allSettled(plans.filter(plan => plan.start <= today).map(async plan => {
      const response = await fetch(plan.url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Plan unavailable');
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const places = new Map(Array.from(doc.querySelectorAll('[data-location]'), node => {
        const p = JSON.parse(node.dataset.location);
        const addressLabel = Array.from(node.querySelectorAll('dt')).find(dt => dt.textContent === '주소');
        const address = addressLabel?.nextElementSibling?.textContent.trim() || '';
        return [p.id, { ...p, key: identity(p, address), region: regionOf(address, p.provider) }];
      }));
      const slug = decodeURIComponent(plan.url.replace(/\/$/, ''));
      const record = (await classificationRequest)?.plans[slug];
      const classified = Array.isArray(record?.activities);
      return Array.from(doc.querySelectorAll('.day'), section => {
        const date = section.dataset.day || plan.start;
        const activities = classified ? record.activities.filter(a => a.date === date && a.url === plan.url &&
          typeof a.key === 'string' && typeof a.name === 'string' && typeof a.activity === 'string' &&
          categories.some(c => c[0] === a.category) &&
          (a.category === 'food' ? cuisines.some(c => c[0] === a.cuisine) : a.cuisine === null)) : [];
        // 분류가 비어 있는 체크아웃·짐 보관·집합은 빼고, 같은 날 실제 활동도 한 장소는 남긴다.
        const active = new Set(activities.map(a => a.name));
        const route = JSON.parse(section.querySelector('[data-route]')?.dataset.route || '[]');
        const unique = new Map();
        for (const stop of route) {
          const p = places.get(stop.placeId);
          // 역·공항 자체에서 식사해도 음식에는 반영하되 시설 전체를 새 장소로 세지는 않는다.
          if (p && active.has(p.name) && !/(역|터미널|정류장|공항|공항 국제선|공항 국내선)$/.test(p.name)) unique.set(p.key, p);
        }
        return { date, plan, places: [...unique.values()], activities, classified };
      });
    }));
    days = results.filter(r => r.status === 'fulfilled').flatMap(r => r.value).sort((a,b) => a.date.localeCompare(b.date));
    const classification = await classificationRequest;
    const failures = results.filter(r => r.status === 'rejected').length;
    loaded = failures === 0 && classification !== null; loading = false;
    $('record-status').textContent = failures ? `${failures}개 일정을 불러오지 못했어요. 불러온 일정만 집계했어요.`
      : !classification ? '장소와 활동 분류를 불러오지 못했어요. 함께한 날과 데이트 횟수만 보여 드려요.' : '';
    $('records-retry').hidden = !failures && classification !== null;
    const previous = $('record-period').value;
    const months = [...new Set(days.filter(isDone).map(d => d.date.slice(0,7)))].sort().reverse();
    if (!months.length) months.push(today.slice(0,7));
    const years = [...new Set(months.map(m => m.slice(0,4)))];
    $('record-period').innerHTML = years.map(year => `<option value="${year}">${year}년 전체</option>` + months.filter(m => m.startsWith(year)).map(m => `<option value="${m}">${year}년 ${Number(m.slice(5))}월</option>`).join('')).join('');
    const valid = [...years, ...months];
    $('record-period').value = valid.includes(previous) ? previous : years[0];
    render();
  }
  // 과거 기록도 시간순으로 훑되, 화면에는 선택한 기간만 담는다. 한 여행은 며칠이어도 한 번이다.
  function aggregate(complete) {
    const history = new Map(), trips = new Map(), places = new Map(), regions = new Set();
    let reunion = null;
    for (const day of complete) {
      const url = day.plan.url;
      const selected = inPeriod(day.date);
      if (selected && !trips.has(url)) trips.set(url, { day, dates: new Set(), keys: new Set(), fresh: 0 });
      const trip = trips.get(url);
      if (selected) trip.dates.add(day.date);
      for (const p of day.places) {
        const previous = history.get(p.key);
        history.set(p.key, day);
        if (!selected) continue;
        if (p.region) regions.add(p.region);
        if (trip.keys.has(p.key)) continue;
        trip.keys.add(p.key);
        if (!previous) trip.fresh++;
        if (!places.has(p.key)) places.set(p.key, { ...p, fresh: !previous, visits: 0, revisited: false });
        const place = places.get(p.key);
        place.visits++;
        place.href = link(day);
        if (!hasPoint(place) && hasPoint(p)) place.point = p.point;
        if (previous && previous.plan.url !== url) {
          place.revisited = true;
          const gap = (Date.parse(day.date) - Date.parse(previous.date)) / 86400000;
          if (gap > 0 && (!reunion || gap >= reunion.gap)) reunion = { day, p, gap, previous };
        }
      }
    }
    const dates = [...trips.values()], destinations = [...places.values()];
    const known = dates.filter(t => t.keys.size);
    const allNew = known.filter(t => t.fresh === t.keys.size).length;
    const percent = known.length ? Math.round(100 * allNew / known.length) : 0;
    return { trips: dates, places: destinations, regions: [...regions], reunion,
      known: known.length, allNew, percent, fresh: destinations.filter(p => p.fresh).length };
  }
  function render() {
    const complete = days.filter(isDone), current = complete.filter(d => inPeriod(d.date));
    const data = aggregate(complete);
    data.dayCount = new Set(current.map(d => d.date)).size;
    const pending = new Set(current.filter(day => !day.classified).map(day => day.plan.url)).size;
    const unclassified = pending > 0 && pending === data.trips.length;
    const cards = [
      ['함께한 날', data.dayCount + '일'],
      ['데이트 횟수', data.trips.length + '번'],
      ['다녀온 장소', unclassified ? '—' : data.places.length + '곳'],
      ['다녀온 지역', unclassified ? '—' : data.regions.length + '개']
    ];
    $('record-stats').innerHTML = cards.map(([label, value]) => `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`).join('');
    $('classification-status').textContent = pending && !$('record-status').textContent ? `분류가 없는 데이트 ${pending}번은 함께한 날과 횟수에만 포함했어요.` : '';
    renderDiscovery(data);
    renderFootprints(data);
    renderRecap(complete, current, data);
    const year = $('record-period').value.slice(0,4);
    $('timeline-heading').textContent = year + '년 월별 함께한 날';
    const counts = Array.from({length:12}, (_,i) => new Set(complete.filter(d => d.date.startsWith(year + '-' + String(i+1).padStart(2,'0'))).map(d => d.date)).size);
    // 아직 오지 않은 달은 0일이 아니라 모르는 값이라 선을 잇지 않는다.
    const thisYear = today.slice(0, 4);
    const lastMonth = year > thisYear ? 0 : year === thisYear ? Number(today.slice(5, 7)) : 12;
    const nowMonth = year === thisYear ? lastMonth - 1 : -1;
    const shown = counts.slice(0, lastMonth);
    const max = Math.max(2, ...shown);
    const x = i => 22 + i * 28.7;
    const y = n => 136 - n / max * 100;
    const description = shown.map((n, i) => `${i + 1}월 ${n}일`).join(', ') || '아직 지난 달이 없어요';
    const line = shown.map((n, i) => `${x(i)},${y(n)}`).join(' ');
    const trend = shown.length ? `<polygon points="${x(0)},${y(0)} ${line} ${x(shown.length - 1)},${y(0)}" class="chart-area"/><polyline points="${line}" class="chart-line"/>` : '';
    const dots = shown.map((n, i) => `<circle cx="${x(i)}" cy="${y(n)}" r="${i === nowMonth ? 4.5 : 3.5}" class="chart-dot${i === nowMonth ? ' is-current' : ''}"/>` +
      (n ? `<text x="${x(i)}" y="${y(n) - 11}" text-anchor="middle" class="chart-value">${n}</text>` : '')).join('');
    const labels = counts.map((n, i) => `<text x="${x(i)}" y="158" text-anchor="middle" class="chart-month${i === nowMonth ? ' is-current' : ''}">${i + 1}월</text>`).join('');
    $('record-timeline').innerHTML = `<svg class="month-chart" viewBox="0 0 360 164" role="img" aria-labelledby="month-chart-title month-chart-desc"><title id="month-chart-title">${year}년 월별 함께한 날</title><desc id="month-chart-desc">${description}. 가로축은 월, 세로축은 함께한 날 수예요.</desc>${trend}${dots}${labels}</svg>`;
    renderCategories(current);
    renderCuisines(current);
  }
  function renderDiscovery({ trips, places, known, allNew, percent, fresh }) {
    $('discovery').hidden = !known;
    if (!known) return;
    $('discovery-summary').textContent = allNew === known
      ? `데이트 ${known}번 모두 처음 가는 곳만 들렀어요`
      : allNew ? `데이트 ${known}번 중 ${allNew}번은 모든 장소가 처음이었어요` : '매번 익숙한 곳도 함께 들렀어요';
    $('discovery-percent').textContent = `${percent}%`;
    $('discovery-bar').style.width = `${percent}%`;
    const back = places.filter(p => p.revisited).length;
    $('discovery-note').textContent = `처음 기록한 장소는 ${fresh}곳이에요.` +
      (back ? ` ${fresh === places.length ? '그중 ' : ''}${back}곳은 다른 데이트에서 다시 찾았어요.` : '') +
      (known < trips.length ? ' 장소 기록이 있는 데이트만 비교했어요.' : '');
  }

  function renderFootprints({ places, regions }) {
    footprints = places;
    $('region-details').hidden = !regions.length;
    $('region-heading').textContent = `함께한 지역 ${regions.length}개 보기`;
    $('region-list').innerHTML = regions.map(r => `<li>${esc(r)}</li>`).join('');
    $('visited-places').innerHTML = places.map(p => `<a href="${esc(p.href)}">${esc(p.name)}` +
      (p.visits > 1 ? ` · ${p.visits}번` : '') + '</a>').join('');
    $('map-tabs').hidden = !places.length;
    const domestic = places.filter(p => p.provider !== 'google');
    const overseas = places.filter(p => p.provider === 'google');
    $('map-tabs').querySelector('[data-scope="kakao"]').disabled = !domestic.length;
    $('map-tabs').querySelector('[data-scope="google"]').disabled = !overseas.length;
    const homePins = domestic.filter(hasPoint).length, awayPins = overseas.filter(hasPoint).length;
    drawMap(awayPins > homePins ? 'google' : homePins ? 'kakao' : 'all');
  }

  function renderRecap(complete, records, data) {
    const cards = [];
    const best = data.trips.reduce((top, t) => t.fresh > (top?.fresh || 0) ? t : top, null);
    if (best && best.fresh >= 2) cards.push(['새로운 곳이 가장 많았던 데이트', `${best.fresh}곳`,
      `${dayLabel(best.day.date)}에 시작했어요`, link(best.day)]);
    const longest = data.trips.reduce((top, t) => t.dates.size > (top?.dates.size || 0) ? t : top, null);
    if (longest && longest.dates.size > 1) cards.push(['가장 오래 함께한 데이트', `${longest.dates.size}일`,
      longest.day.plan.title, link(longest.day)]);
    // '평소 다니던 곳'은 지금까지 다녀온 모든 장소 좌표의 중앙값이다. 평균은 먼 여행 한 번에 끌려간다.
    // 거리는 직선이고, 30km 안쪽이면 멀리 갔다고 하지 않는다.
    const points = complete.flatMap(day => day.places.filter(hasPoint).map(p => p.point));
    let far = null;
    if (points.length >= 3) {
      const home = [median(points.map(p => p[0])), median(points.map(p => p[1]))];
      records.forEach(day => day.places.filter(hasPoint).forEach(p => {
        const d = km(home, p.point);
        if (!far || d >= far.d) far = { d, day, p };
      }));
      if (far && far.d >= 30) cards.push(['가장 멀리 간 날', far.p.region || far.p.name,
        `${dayLabel(far.day.date)} · 평소 다니던 곳에서 직선 약 ${Math.round(far.d).toLocaleString('ko-KR')}km`, link(far.day)]);
    }
    const firstAbroad = complete.find(d => d.places.some(p => p.provider === 'google'));
    if (firstAbroad && inPeriod(firstAbroad.date)) cards.push(['첫 해외 기록', dayLabel(firstAbroad.date),
      firstAbroad.plan.title, link(firstAbroad)]);
    if (data.reunion) {
      const { day, p, gap } = data.reunion;
      cards.push(['다시 찾은 곳', p.name, `${dayLabel(day.date)} · ${gap}일 만에 다시 갔어요`, link(day)]);
    }
    prepareStory(records, data, far);
    $('recap').hidden = !cards.length;
    $('recap-highlights').innerHTML = cards.map(([label, value, note, href]) =>
      `<a class="recap-tile" href="${esc(href)}"><span class="recap-label">${esc(label)}</span>` +
      `<strong class="recap-value">${esc(value)}</strong><span class="recap-note">${esc(note)}</span></a>`).join('');
  }

  // 장소가 달라도 같은 날 함께 즐긴 활동 조합을 찾는다. 한 날짜는 한 표만 준다.
  function favoritePair(records) {
    const pairs = new Map();
    for (const day of records) {
      const ids = new Set(day.activities.map(a => a.category));
      const kinds = categories.filter(([id]) => ids.has(id) && id !== 'stay' && id !== 'other');
      kinds.forEach(([id, label], i) => {
        for (const [other, second] of kinds.slice(i + 1)) {
          const key = id + '+' + other;
          if (!pairs.has(key)) pairs.set(key, { label: `${label} + ${second}`, ids: [id, other], dates: new Set() });
          const pair = pairs.get(key);
          pair.dates.add(day.date);
          pair.day = day;
        }
      });
    }
    return [...pairs.values()].sort((a, b) => b.dates.size - a.dates.size)[0];
  }

  const story = $('date-story');
  let pages = [], pageIndex = 0;
  function prepareStory(records, data, far) {
    const scenes = records.filter(day => day.places.length);
    pages = [];
    $('story-open').hidden = !scenes.length;
    if (!scenes.length) return;
    const period = $('record-period').selectedOptions[0].textContent.replace(/ 전체$/, '');
    $('story-label').textContent = `${period} 리캡 보기`;
    $('story-period').textContent = `${period} 우리의 리캡`;
    const scene = (title, day, stops) => ({ title, day, value: dayLabel(day.date), text: day.plan.title,
      stops: stops.map(p => p.name) });
    pages.push({ title: '우리가 함께한 시간', value: `${data.dayCount}일`,
      text: `${data.trips.length}번의 데이트로 채웠어요.`,
      notes: [`다녀온 장소 ${data.places.length}곳`, `함께한 지역 ${data.regions.length}개`], cover: true });
    pages.push(scene(scenes.length === 1 ? '우리의 하루' : '첫 장면', scenes[0], scenes[0].places.slice(0, 3)));
    pages.push({ title: '처음 가는 곳만 고른 날들', value: `${data.percent}%`, percent: data.percent,
      text: data.allNew ? `장소를 기록한 데이트 ${data.known}번 중 ${data.allNew}번은 들른 곳이 모두 처음이었어요.`
        : '이번에는 데이트마다 전에 가 본 곳도 들렀어요.',
      notes: [`새로 발견한 장소 ${data.fresh}곳`] });
    const pair = favoritePair(records);
    if (pair && pair.dates.size >= 2) {
      const stops = pair.ids.map(id => pair.day.activities.find(a => a.category === id && pair.day.places.some(p => p.name === a.name))?.name);
      pages.push({ title: '우리가 자주 즐긴 조합', value: pair.label,
        text: `두 가지를 함께 즐긴 날이 ${pair.dates.size}일이에요. ${dayLabel(pair.day.date)}에도 그랬어요.`,
        stops: [...new Set(stops.filter(Boolean))], day: pair.day });
    }
    if (far && far.d >= 30) pages.push({ title: '가장 멀리 떠난 날', value: `${Math.round(far.d).toLocaleString('ko-KR')}km`,
      text: `${dayLabel(far.day.date)}, 평소 다니던 곳에서 직선으로 이만큼 떨어진 곳까지 갔어요.`,
      notes: [far.p.region, far.p.name].filter(Boolean), day: far.day });
    if (data.reunion) {
      const { day, previous, gap, p } = data.reunion;
      pages.push({ title: '다시 찾은 곳', value: p.name, text: `${gap}일 만에 다시 들렀어요.`,
        notes: [`${dayLabel(previous.date)} → ${dayLabel(day.date)}`], day });
    }
    const last = scenes.at(-1);
    if (scenes.length > 1) pages.push(scene('마지막 장면', last, last.places.slice(-3)));
  }

  function showPage(index) {
    if (index < 0 || index >= pages.length) return;
    pageIndex = index;
    const { title, value, text, stops, notes, day, cover, percent } = pages[index];
    $('story-progress').innerHTML = pages.map((_, i) => `<span class="${i <= index ? 'seen' : ''}"></span>`).join('');
    $('story-count').textContent = `${index + 1} / ${pages.length}`;
    $('story-prev').disabled = !index;
    $('story-next').textContent = index === pages.length - 1 ? '처음부터 다시 보기' : '다음';
    const ring = percent === undefined ? '' : `<svg viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="54" pathLength="100" stroke-dasharray="${percent} 100"/></svg>`;
    $('story-page').innerHTML = `<article class="story-scene${cover ? ' cover' : ''}">
      ${cover ? `<svg class="story-trail" viewBox="0 0 220 78" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="M18 56C52 56 52 20 83 23S126 69 104 69C77 69 115 20 154 35Q172 41 193 36" stroke-dasharray="2 6"/>
        <circle cx="14" cy="56" r="6"/><circle cx="14" cy="56" r="2" fill="currentColor"/>
        <path fill="currentColor" d="M193 34C167 18 178 0 193 13C208 0 219 18 193 34Z"/>
      </svg>` : ''}
      <h3><span class="sr-only">${index + 1} / ${pages.length} · </span>${esc(title)}</h3>
      <strong class="story-value${ring ? ' ring' : ''}">${ring}${esc(value)}</strong>
      <p>${esc(text)}</p>
      ${stops?.length ? `<ol>${stops.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${notes ? `<div class="story-notes">${notes.map(n => `<span>${esc(n)}</span>`).join('')}</div>` : ''}
      ${day ? `<a href="${esc(link(day))}">그날 일정 보기</a>` : ''}
    </article>`;
    $('story-page').scrollTop = 0;
  }
  $('story-open').addEventListener('click', () => { showPage(0); story.showModal(); });
  $('story-close').addEventListener('click', () => story.close());
  $('story-prev').addEventListener('click', () => showPage(pageIndex - 1));
  $('story-next').addEventListener('click', () => showPage((pageIndex + 1) % pages.length));
  story.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowRight') showPage(pageIndex + 1);
    if (event.key === 'ArrowLeft') showPage(pageIndex - 1);
  });
  let touchStart;
  story.addEventListener('touchstart', e => { touchStart = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
  story.addEventListener('touchend', e => {
    if (!touchStart) return;
    const dx = e.changedTouches[0].clientX - touchStart.clientX;
    const dy = e.changedTouches[0].clientY - touchStart.clientY;
    if (Math.abs(dx) > Math.max(50, Math.abs(dy))) showPage(pageIndex + (dx < 0 ? 1 : -1));
    touchStart = null;
  });

  function renderCategories(records) {
    const entries = [...new Map(records.flatMap(day => day.activities).map(a => [a.key, a])).values()]
      .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'ko'));
    const totals = new Map(categories.map(([id]) => [id, entries.filter(a => a.category === id).length]));
    const ranked = categories.filter(([id]) => totals.get(id) > 0)
      .sort((a, b) => totals.get(b[0]) - totals.get(a[0]));
    const more = $('category-more');
    more.hidden = ranked.length <= 3;
    const expanded = more.getAttribute('aria-expanded') === 'true';
    more.textContent = expanded ? '상위 3개만 보기' : `모든 종류 보기 · ${ranked.length}개`;
    const top = expanded ? ranked : ranked.slice(0, 3);
    if (!top.some(([id]) => id === selectedCategory)) selectedCategory = 'all';
    const largest = Math.max(1, ...totals.values());
    $('category-board').innerHTML = `<button type="button" class="category-all" data-category="all" aria-pressed="${selectedCategory === 'all'}" aria-controls="category-visits">전체 <strong>${entries.length}회</strong></button>` + top.map(category => {
      const id = category[0], count = totals.get(id);
      return `<button type="button" class="category-tile" data-category="${id}" aria-pressed="${selectedCategory === id}" aria-controls="category-visits"><span>${category[1]}</span><strong>${count}<small>회</small></strong><span class="category-track" aria-hidden="true"><span style="width:${count / largest * 100}%"></span></span></button>`;
    }).join('');
    const filtered = selectedCategory === 'all' ? entries : entries.filter(a => a.category === selectedCategory);
    const label = selectedCategory === 'all' ? '전체 활동' : categories.find(c => c[0] === selectedCategory)[1];
    $('category-result-heading').textContent = `${label} · ${filtered.length}회`;
    $('category-visits').innerHTML = filtered.map(a => `<li><a href="${esc(a.url + '#' + a.date)}"><span class="category-visit-title">${esc(a.name)}</span><span class="category-visit-meta">${esc(a.date)} · ${esc(a.activity || categories.find(c => c[0] === a.category)[1])}</span><span class="category-arrow" aria-hidden="true">↗</span></a></li>`).join('') || `<li class="empty-record">${records.some(d => !d.classified) ? '일정 분류가 준비되면 여기에 표시돼요.' : '이 기간에는 해당 종류의 데이트가 없어요.'}</li>`;
  }
  $('category-more').addEventListener('click', event => {
    const button = event.currentTarget;
    button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
    renderCategories(days.filter(day => isDone(day) && inPeriod(day.date)));
  });
  $('category-board').addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    selectedCategory = button.dataset.category;
    $('category-visits').closest('details').open = true;
    renderCategories(days.filter(day => isDone(day) && inPeriod(day.date)));
    $('category-board').querySelector(`[data-category="${selectedCategory}"]`).focus({ preventScroll: true });
  });
  function renderCuisines(records) {
    const entries = [...new Map(records.flatMap(day => day.activities).filter(a => a.category === 'food').map(a => [a.key, a])).values()]
      .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'ko'));
    const totals = new Map(cuisines.map(([id]) => [id, entries.filter(a => a.cuisine === id).length]));
    const top = cuisines.filter(([id]) => totals.get(id) > 0)
      .sort((a, b) => totals.get(b[0]) - totals.get(a[0])).slice(0, 3);
    if (!top.some(([id]) => id === selectedCuisine)) selectedCuisine = 'all';
    const largest = Math.max(1, ...totals.values());
    $('cuisine-board').innerHTML = `<button type="button" class="category-all" data-cuisine="all" aria-pressed="${selectedCuisine === 'all'}" aria-controls="cuisine-visits">음식 전체 <strong>${entries.length}회</strong></button>` + top.map(([id, label]) => {
      const count = totals.get(id);
      return `<button type="button" class="category-tile" data-cuisine="${id}" aria-pressed="${selectedCuisine === id}" aria-controls="cuisine-visits"><span>${label}</span><strong>${count}<small>회</small></strong><span class="category-track" aria-hidden="true"><span style="width:${count / largest * 100}%"></span></span></button>`;
    }).join('');
    const filtered = selectedCuisine === 'all' ? entries : entries.filter(a => a.cuisine === selectedCuisine);
    const label = selectedCuisine === 'all' ? '음식 전체' : cuisines.find(c => c[0] === selectedCuisine)[1];
    $('cuisine-result-heading').textContent = `${label} · ${filtered.length}회`;
    $('cuisine-visits').innerHTML = filtered.map(a => `<li><a href="${esc(a.url + '#' + a.date)}"><span class="category-visit-title">${esc(a.name)}</span><span class="category-visit-meta">${esc(a.date)} · ${cuisines.find(c => c[0] === a.cuisine)[1]} · ${esc(a.activity)}</span><span class="category-arrow" aria-hidden="true">↗</span></a></li>`).join('') || `<li class="empty-record">${records.some(d => !d.classified) ? '음식 분류가 준비되면 여기에 표시돼요.' : '이 기간에는 해당 음식의 방문 기록이 없어요.'}</li>`;
  }
  $('cuisine-board').addEventListener('click', event => {
    const button = event.target.closest('[data-cuisine]');
    if (!button) return;
    selectedCuisine = button.dataset.cuisine;
    renderCuisines(days.filter(day => isDone(day) && inPeriod(day.date)));
    $('cuisine-board').querySelector(`[data-cuisine="${selectedCuisine}"]`).focus({ preventScroll: true });
  });
  async function ensureMap() {
    if (window.kakao?.maps?.Map) return;
    const key = document.querySelector('meta[name="kakao-maps-js-key"]').content;
    if (!key) throw new Error('Map unavailable');
    if (!mapLoading) mapLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timer = setTimeout(fail, 12000);
      function fail() { clearTimeout(timer); script.remove(); reject(new Error('Map unavailable')); }
      script.onerror = fail;
      script.onload = () => {
        if (!window.kakao?.maps) { fail(); return; }
        window.kakao.maps.load(() => { clearTimeout(timer); resolve(); });
      };
      script.src = 'https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&appkey=' + encodeURIComponent(key);
      document.head.appendChild(script);
    }).catch(error => { mapLoading = null; throw error; });
    return mapLoading;
  }
  function pin(p) {
    const a = document.createElement('a');
    const fresh = p.fresh && !p.revisited;
    a.className = 'record-pin' + (fresh ? ' fresh' : '');
    a.href = p.href;
    a.title = p.name;
    a.setAttribute('aria-label', `${p.name}${fresh ? ' · 처음 간 곳' : ''} 데이트 일정 보기`);
    return a;
  }
  function drawDomestic(places) {
    const k = window.kakao.maps;
    if (!map) {
      map = new k.Map($('record-map'), { center: new k.LatLng(...places[0].point), level: 6 });
      map.addControl(new k.ZoomControl(), k.ControlPosition.RIGHT);
      new ResizeObserver(() => { if (!$('record-map').hidden) map.relayout(); }).observe($('record-map'));
    }
    map.relayout();
    const bounds = new k.LatLngBounds();
    places.forEach(p => {
      const position = new k.LatLng(...p.point);
      const marker = new k.CustomOverlay({ map, position, content: pin(p), clickable: true });
      markers.push(() => marker.setMap(null));
      bounds.extend(position);
    });
    if (places.length === 1) { map.setCenter(new k.LatLng(...places[0].point)); map.setLevel(5); }
    else map.setBounds(bounds);
  }
  // 구글맵 임베드에는 날짜 링크가 달린 핀을 놓을 수 없어 해외 요약만 브리핑과 같은 배경 지도를 쓴다.
  function ensureWorld() {
    if (!worldLoading) worldLoading = new Promise((resolve, reject) => {
      const root = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl';
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = root + '.css';
      const script = document.createElement('script');
      script.src = root + '.js';
      const timer = setTimeout(fail, 15000);
      function fail() {
        clearTimeout(timer);
        script.remove(); css.remove();
        world?.remove(); world = null;
        reject(new Error('Map unavailable'));
      }
      css.onerror = script.onerror = fail;
      script.onload = () => {
        const lib = window.maplibregl;
        const style = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'positron';
        try {
          world = new lib.Map({ container: 'world-map', style: 'https://tiles.openfreemap.org/styles/' + style,
            cooperativeGestures: true, attributionControl: false });
          world.addControl(new lib.AttributionControl({ compact: true }));
          world.addControl(new lib.NavigationControl({ showCompass: false }));
          world.once('load', () => { clearTimeout(timer); resolve(); });
        } catch { fail(); }
      };
      css.onload = () => document.head.append(script);
      document.head.append(css);
    }).catch(error => { worldLoading = null; throw error; });
    return worldLoading;
  }
  function drawOverseas(places) {
    const lib = window.maplibregl;
    world.resize();
    const bounds = new lib.LngLatBounds();
    places.forEach(p => {
      const point = [p.point[1], p.point[0]];
      const marker = new lib.Marker({ element: pin(p) }).setLngLat(point).addTo(world);
      markers.push(() => marker.remove());
      bounds.extend(point);
    });
    world.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 0 });
  }
  async function drawMap(next) {
    scope = next;
    const version = ++revision;
    markers.forEach(remove => remove()); markers = [];
    $('map-tabs').querySelectorAll('button').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
    });
    $('visited-places').scrollTop = 0;
    const places = scope === 'all' ? footprints : footprints.filter(p => p.provider === scope);
    const regions = [...new Set(places.map(p => p.region).filter(Boolean))];
    $('recap-hero').textContent = regions.slice(0, 3).join(' · ') + (regions.length > 3 ? ` 외 ${regions.length - 3}개 지역` : '');
    const located = places.filter(hasPoint);
    $('map-retry').hidden = true;
    $('record-map').hidden = scope !== 'kakao' || !located.length;
    $('world-map').hidden = scope !== 'google' || !located.length;
    $('visited-places').hidden = scope !== 'all' || !footprints.length;
    if (scope === 'all') {
      $('map-status').textContent = footprints.length ? `총 ${footprints.length}곳이에요. 장소를 누르면 그날의 일정이 열려요.` : '이 기간에는 기록한 장소가 없어요.';
      return;
    }
    if (!located.length) {
      $('map-status').textContent = '지도에 표시할 좌표가 없어요. 전체 장소에서 일정을 볼 수 있어요.';
      return;
    }
    $('map-status').textContent = '지도를 불러오고 있어요.';
    try {
      await (scope === 'google' ? ensureWorld() : ensureMap());
      if (version !== revision) return;
      if (scope === 'google') drawOverseas(located);
      else drawDomestic(located);
      const count = places.length === located.length ? `${places.length}곳` : `${places.length}곳 중 ${located.length}곳`;
      $('map-status').textContent = `${count}을 표시했어요. 파란 핀은 처음 간 곳이에요. 핀을 누르면 그날의 일정이 열려요.`;
    } catch {
      if (version !== revision) return;
      $('record-map').hidden = $('world-map').hidden = true;
      $('map-status').textContent = '지도를 연결하지 못했어요. 전체 장소에서 일정을 볼 수 있어요.';
      $('map-retry').hidden = false;
    }
  }
  $('map-tabs').addEventListener('click', event => {
    const button = event.target.closest('[data-scope]');
    if (button && button.dataset.scope !== scope) drawMap(button.dataset.scope);
  });
  function showView(view) {
    const records = view === 'records';
    if (!records && story.open) story.close();
    $('schedule-view').hidden = records; $('records-view').hidden = !records;
    document.querySelectorAll('[data-home-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.homeView === view)));
    if (records) { if (loaded) render(); else load(); }
  }
  document.querySelector('.home-switch').hidden = false;
  document.querySelectorAll('[data-home-view]').forEach(button => button.addEventListener('click', () => { location.hash = button.dataset.homeView; }));
  window.addEventListener('hashchange', () => showView(location.hash === '#records' ? 'records' : 'schedule'));
  $('record-period').addEventListener('change', render);
  $('records-retry').addEventListener('click', load);
  $('map-retry').addEventListener('click', () => drawMap(scope));
  showView(location.hash === '#records' ? 'records' : 'schedule');
})();
