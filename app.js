const $ = (s) => document.querySelector(s);
const PRESET_TAGS = ["흑백요리사", "천하제빵", "착한가격업소", "생활의달인", "백년가게"];
// 메뉴별 가성비 선(원, 이하). 사용자가 정한 값. 이름이 딱 그 메뉴일 때만 판정(세트·곱빼기 제외)
const MENU_LIMITS = [
  [/^(아이스|따뜻한|핫|ICE|HOT)?아메리카노$/i, 1500],
  [/^(짜장|자장)면?$/, 6000],
  [/^(원조|야채|기본)?김밥$/, 2500],
  [/^(잔치|멸치|온|물)?국수$/, 5000],
  [/^(바지락|손|해물|들깨)?칼국수$/, 6000],
  [/^짬뽕$/, 6000], [/^비빔밥$/, 6000], [/^(돼지)?김치찌개$/, 6000], [/^된장찌개$/, 6000], [/^(가정식)?백반$/, 6000],
  [/^(돼지|순대|소머리|콩나물)?국밥$/, 6000], [/^(물|비빔)?냉면$/, 6000], [/^(수제|왕|등심)?(돈까스|돈가스)$/, 6000],
];
// 삼겹살은 100g당 6,000원 이하만. 그램 수가 없는 곳은 판정하지 않는다
const goodPork = (i) => {
  const g = i.name.match(/(\d{2,4})\s*(?:g|그램|그람)/i);
  const plain = i.name.replace(/\([^)]*\)|\d+\s*(?:g|그램|그람)|1인분?|\s/gi, "");
  return !!g && +g[1] >= 80 && /^(생|냉동|대패|국내산|한돈)*삼겹살?$/.test(plain) && (i.price / +g[1]) * 100 <= 6000;
};
const goodItem = (i) => i.price != null && (goodPork(i) || MENU_LIMITS.some(([re, max]) => re.test(i.name.replace(/\([^)]*\)|\s/g, "")) && i.price <= max));
const isMenuValue = (p) => p.items.some(goodItem);
const isCheap = (p) => p.price != null && p.price <= 10000;
const isValue = (p) => !!p.value && !isCheap(p);
// 속 색: 초록=만원 이하, 파랑=만원 초과나 가격 모름
const isPick = (p) => !!p.visited; // 주황 테두리: 갓푸드가 다녀온 곳
let pick = "all"; // 지도 위 색 버튼: all | cheap | good | visit
const pickOk = (p) => {
  if (pick === "all") return true;
  if (pick === "visit") return !!p.visited;
  if (pick === "good") return p.tags.includes("착한가격업소");
  const v = p.hit ?? p.price;
  return v != null && v <= 10000;
};

const FOODS = ["한식", "중식", "일식", "양식", "분식", "고기", "뷔페", "카페·빵", "퓨전", "편의점", "기타"];
const FOOD_ICONS = {
  "한식": "🍚",
  "중식": "🥟",
  "일식": "🍣",
  "양식": "🍝",
  "분식": "🍢",
  "고기": "🥩",
  "뷔페": "🍽️",
  "카페·빵": "☕",
  "퓨전": "🍳",
  "편의점": "🏪",
  "기타": "🍴",
};
const foodIcon = (p) => FOOD_ICONS[p.foods?.[0]] || "🍴";
let data, map, filter = "전체", editing = null;
let myPos = null; // 내 위치 (이 화면에서만 쓰고 저장하거나 보내지 않는다)
const meters = (p) => p.lat == null || !myPos ? Infinity : Math.hypot((p.lat - myPos.lat) * 111000, (p.lng - myPos.lng) * 111000 * Math.cos((myPos.lat * Math.PI) / 180));
const farText = (m) => m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`;
// 검색창 아래 버튼: 메뉴 하나 + 얼마 이하
const QUICK_MENUS = ["짜장면", "짬뽕", "탕수육", "김치찌개", "된장찌개", "국밥", "칼국수", "비빔밥", "김밥", "돈까스", "냉면", "삼겹살", "아메리카노", "뷔페"];
const QUICK_CAPS = [3000, 4000, 5000, 6000, 10000];
let quickMenu = "";
// 가격 버튼과 위쪽 금액 막대는 같은 값을 쓴다 (0 = 제한 없음)
const capValue = () => (+$("#price").value >= +$("#price").max ? 0 : +$("#price").value);
let cachedChips = [], cachedSidoOptions = "", currentState = null;
// 수천 곳이라 목록은 앞쪽만, 지도는 보이는 범위만 그린다
const LIST_MAX = 200, PIN_MAX = 300;
// 멀리서 볼 때는 화면에서 가까운 가게(약 80px 칸)를 개수 동그라미 하나로 묶는다. 15단계부터는 낱개
function group(list, zoom) {
  if (zoom >= 15) return stacks(list.slice(0, PIN_MAX), zoom);
  const w = (360 / (256 * 2 ** zoom)) * 80, h = w * 0.8;
  const cells = new Map();
  for (const p of list) {
    const key = `${Math.floor(p.lat / h)},${Math.floor(p.lng / w)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)).push(p);
  }
  return [...cells.values()].map((c) => c.length === 1 ? { p: c[0] } : {
    n: c.length,
    visited: c.filter(isPick).length,
    lat: c.reduce((s, p) => s + p.lat, 0) / c.length,
    lng: c.reduce((s, p) => s + p.lng, 0) / c.length,
  });
}
// 가까이 볼 때: 가격표가 화면에서 겹치는 가게는 한 묶음으로 만들어, 누르면 목록에서 고른다
function stacks(list, zoom) {
  const scale = (256 * 2 ** zoom) / 360;
  const out = [];
  for (const p of list) {
    const x = p.lng * scale, y = (p.lat * scale) / Math.cos((p.lat * Math.PI) / 180);
    const near = out.find((s) => Math.abs(s.x - x) < 66 && Math.abs(s.y - y) < 26);
    if (near) near.stack.push(p);
    else out.push({ x, y, lat: p.lat, lng: p.lng, stack: [p] });
  }
  return out.map((s) => (s.stack.length === 1 ? { p: s.stack[0] } : s));
}
const stackHtml = (g) => pinHtml(g.stack[0]).replace(/<\/div>$/, `<span class="more">+${g.stack.length - 1}</span></div>`);
const stackPop = (list) => `<div class="pop"><b class="title">여기 ${list.length}곳</b>${list.map((p) => {
  const v = p.hit ?? p.price;
  return `<button class="pick" data-open="${esc(p.id)}">${foodIcon(p)} ${esc(p.name)}<b>${v == null ? "" : ` ${v.toLocaleString()}원`}</b></button>`;
}).join("")}</div>`;
// 묶음 전체를 다녀온 것처럼 보이지 않게, 다녀온 곳은 그 수만 주황 숫자로 붙인다
const clusterHtml = (g) => `<div class="pin group" title="${g.n}곳${g.visited ? ` 중 갓푸드가 다녀온 곳 ${g.visited}곳` : ""}">${g.n.toLocaleString()}${g.visited ? `<span class="went">${g.visited}</span>` : ""}</div>`;
// 가격이 있으면 분야 아이콘 + 가격표, 없으면 점
const pinHtml = (p) => {
  const v = p.hit ?? p.price;
  return `<div class="pin ${v != null && v <= 10000 ? "cheap" : ""} ${isPick(p) ? "value" : ""} ${v == null ? "dot" : ""}" title="${esc(tip(p))}">${v == null ? "" : `${foodIcon(p)} ${v.toLocaleString()}`}</div>`;
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const load = (src) => new Promise((ok, no) => {
  const s = document.createElement("script");
  s.src = src; s.onload = ok; s.onerror = no;
  document.head.append(s);
});

// 네이버 지도 키가 있으면 네이버, 없으면 OpenStreetMap(Leaflet)
// 마지막으로 보던 위치 기억 (이 브라우저에만 저장)
function lastView() {
  try {
    const v = JSON.parse(localStorage.getItem("view"));
    if (Number.isFinite(v?.lat) && Number.isFinite(v?.lng) && Number.isFinite(v?.zoom)) return v;
  } catch {}
  return { lat: 36.5, lng: 127.8, zoom: 7 };
}
const saveView = (lat, lng, zoom) => {
  try { localStorage.setItem("view", JSON.stringify({ lat, lng, zoom })); } catch {}
};

async function makeMap() {
  const start = lastView();
  if (CONFIG.naverClientId) {
    await load("https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=" + encodeURIComponent(CONFIG.naverClientId));
    const m = new naver.maps.Map("map", { center: new naver.maps.LatLng(start.lat, start.lng), zoom: start.zoom });
    const info = new naver.maps.InfoWindow({ content: "", pixelOffset: new naver.maps.Point(0, -14) });
    let marks = [];
    let all = [];
    const paint = () => {
        const view = m.getBounds();
        marks.forEach((x) => x.setMap(null));
        const inView = all.filter((p) => view.hasLatLng(new naver.maps.LatLng(p.lat, p.lng)));
        marks = group(inView, m.getZoom()).map((g) => {
          const at = g.p ?? g;
          const html = g.p ? pinHtml(g.p) : g.stack ? stackHtml(g) : clusterHtml(g);
          const k = new naver.maps.Marker({ map: m, position: new naver.maps.LatLng(at.lat, at.lng), title: g.p ? tip(g.p) : "", icon: { content: `<div class="pin-at">${html}</div>`, size: new naver.maps.Size(0, 0), anchor: new naver.maps.Point(0, 0) } });
          k.id = g.p?.id;
          naver.maps.Event.addListener(k, "click", () => {
            if (g.p) return select(g.p.id, false);
            if (!g.stack) return m.morph(k.getPosition(), m.getZoom() + 2);
            info.setContent(`<div style="padding:8px">${stackPop(g.stack)}</div>`);
            info.open(m, k);
          });
          return k;
        });
    };
    naver.maps.Event.addListener(m, "idle", () => {
      saveView(m.getCenter().lat(), m.getCenter().lng(), m.getZoom());
      paint();
      noneNote();
    });
    return {
      draw(list) { all = list; info.close(); paint(); },
      sees(p) { return m.getBounds().hasLatLng(new naver.maps.LatLng(p.lat, p.lng)); },
      me(lat, lng) {
        const at = new naver.maps.LatLng(lat, lng);
        this.my?.setMap(null);
        this.my = new naver.maps.Marker({ map: m, position: at, icon: { content: `<div class="pin me"></div>`, anchor: new naver.maps.Point(0, 0) } });
        m.setZoom(15); m.setCenter(at);
      },
      fit(list) {
        if (!list.length) return;
        if (list.length === 1) { m.setZoom(15); return m.setCenter(new naver.maps.LatLng(list[0].lat, list[0].lng)); }
        const b = new naver.maps.LatLngBounds();
        list.forEach((p) => b.extend(new naver.maps.LatLng(p.lat, p.lng)));
        m.fitBounds(b, { top: 40, right: 40, bottom: 40, left: 40 });
      },
      focus(p, html, pan = true) {
        const at = new naver.maps.LatLng(p.lat, p.lng);
        if (pan && !m.getBounds().hasLatLng(at)) m.panTo(at);
        info.setContent(`<div style="padding:8px">${html}</div>`);
        const k = marks.find((x) => x.id === p.id);
        info.open(m, k || at);
      },
    };
  }
  const css = document.createElement("link");
  css.rel = "stylesheet"; css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
  document.head.append(css);
  await load("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js");
  const m = L.map("map").setView([start.lat, start.lng], start.zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
  const layer = L.layerGroup().addTo(m);
  const marks = new Map();
  let all = [];
  const paint = () => {
      const view = m.getBounds();
      layer.clearLayers(); marks.clear();
      for (const g of group(all.filter((x) => view.contains([x.lat, x.lng])), m.getZoom())) {
        const p = g.p;
        if (g.stack) {
          L.marker([g.lat, g.lng], { icon: L.divIcon({ html: stackHtml(g), iconSize: [0, 0] }) })
            .bindPopup(stackPop(g.stack))
            .addTo(layer);
          continue;
        }
        if (!p) {
          L.marker([g.lat, g.lng], { icon: L.divIcon({ html: clusterHtml(g), iconSize: [0, 0] }) })
            .on("click", () => m.setView([g.lat, g.lng], m.getZoom() + 2))
            .addTo(layer);
          continue;
        }
        const k = L.marker([p.lat, p.lng], { icon: L.divIcon({ html: pinHtml(p), iconSize: [0, 0] }) })
          .bindPopup(popup(p))
          .on("click", () => select(p.id, false))
          .addTo(layer);
        marks.set(p.id, k);
      }
  };
  m.on("moveend", () => {
    saveView(m.getCenter().lat, m.getCenter().lng, m.getZoom());
    paint();
    noneNote();
  });
  return {
    draw(list) { all = list; paint(); },
    sees(p) { return m.getBounds().contains([p.lat, p.lng]); },
    me(lat, lng) {
      this.my?.remove();
      this.my = L.marker([lat, lng], { icon: L.divIcon({ html: `<div class="pin me"></div>`, iconSize: [0, 0] }) }).addTo(m);
      m.setView([lat, lng], 15);
    },
    fit(list) { if (list.length) m.fitBounds(list.map((p) => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 15 }); },
    focus(p, html, pan = true) {
      if (pan && !m.getBounds().contains([p.lat, p.lng])) m.panTo([p.lat, p.lng]);
      const k = marks.get(p.id);
      if (k) k.openPopup();
      else L.popup().setLatLng([p.lat, p.lng]).setContent(html || popup(p)).openOn(m);
    },
  };
}

function chipNames() {
  // 위쪽 버튼(전체·만원 이하·착한가격업소·다녀온 곳)과 겹치지 않는 것만, 해당 가게가 있을 때만
  const has = (t) => data.places.some((p) => !p.hidden && p.tags.includes(t));
  return ["역세권", "메뉴 가성비", "만원 넘어도 가성비", ...["흑백요리사", "천하제빵", "생활의달인", "백년가게", "무한리필"].filter(has), ...(data.admin ? ["숨김"] : [])];
}

// "부산 짜장면 4000원 이하" → 낱말 [부산, 짜장면], 가격 4000, 이하
function parseQuery(q) {
  q = q.toLowerCase().replace(/(\d),(?=\d{3})/g, "$1");
  let price = null, below = false;
  q = q.replace(/(?:(\d+)\s*만\s*)?(?:(\d+)\s*천\s*)?(\d+)?\s*원(?:대)?(\s*(?:이하|미만|까지))?/, (all, man, chun, won, cap) => {
    if (!man && !chun && !won) return all;
    price = (+man || 0) * 10000 + (+chun || 0) * 1000 + (+won || 0);
    below = !!cap;
    return " ";
  });
  // "원" 없이 쓴 1000 이상의 숫자도 가격으로 본다
  if (price == null) q = q.replace(/(^|\s)(\d{4,6})(\s*(?:이하|미만|까지))?(?=\s|$)/, (all, sp, n, cap) => {
    price = +n;
    below = !!cap;
    return " ";
  });
  return { words: q.split(/\s+/).filter(Boolean), price, below };
}
const priceOk = (v, f) => v != null && (f.below ? v <= f.price : v === f.price);
// 검색에 맞으면 true. 가격을 넣었으면 맞은 메뉴의 가격을 p.hit 에 담는다
// 사람마다 다르게 쓰는 말 맞추기
const same = (s) => s.toLowerCase().replace(/자장/g, "짜장").replace(/돈가스/g, "돈까스").replace(/자장면|짜장면/g, "짜장").replace(/(특별자치시|특별자치도|특별시|광역시)/g, "");
// "칼국수"를 찾을 때 "칼국수라면"은 라면이므로 빼고 본다
const noCup = (s, w) => (w.includes("칼국수") && !w.includes("라면") ? s.replace(/칼국수\s*라면/g, "") : s);
function search(p, f) {
  p.hit = null;
  p.text ??= same([p.name, p.address, p.sido, p.gun, ...p.menus, ...p.tags, ...p.items.map((i) => i.name)].join(" "));
  // "서울시", "경기도", "부산" 처럼 시·도를 부르는 말은 지역으로 본다
  const found = (w) => noCup(p.text, w).includes(same(w)) || (/(시|도)$/.test(w) && w.slice(0, -1) === p.sido);
  if (!f.words.every(found)) return false;
  // 메뉴 낱말이 있으면 그 메뉴의 가격, 지역·가게명만 있으면 아무 메뉴
  // 메뉴 버튼을 눌렀으면 그 메뉴의 가격만 본다
  const named = p.items.filter((i) => (f.menu ? [f.menu] : f.words).some((w) => noCup(same(i.name), w).includes(same(w))));
  // 싼 순 정렬에 쓰는 가격: 찾은 메뉴의 가장 싼 값, 메뉴를 안 찾았으면 대표 가격
  const prices = named.map((i) => i.price).filter((v) => v != null);
  p.sortPrice = prices.length ? Math.min(...prices) : p.price;
  if (f.price == null) {
    if (prices.length) p.hit = p.sortPrice; // 핀에도 그 메뉴 가격을 보여준다
    return true;
  }
  const hit = (named.length || f.menu ? named : p.items).find((i) => priceOk(i.price, f));
  if (hit) p.hit = hit.price;
  else if (!f.menu && !p.items.length && priceOk(p.price, f)) p.hit = p.price;
  return p.hit != null;
}

function makeState() {
  const q = parseQuery($("#q").value);
  if (quickMenu) { q.words.push(quickMenu); q.menu = quickMenu; }
  if (capValue() && quickMenu) { q.price = capValue(); q.below = true; }
  return {
    q,
    high: +$("#price").value >= +$("#price").max ? Infinity : +$("#price").value,
    food: $("#food").value,
    sido: $("#sido").value,
    gun: $("#gun").value,
  };
}

function match(p, st = currentState || makeState()) {
  if (!!p.hidden !== (filter === "숨김")) return false;
  if (st.food && !p.foods.includes(st.food)) return false;
  if (st.sido && p.sido !== st.sido) return false;
  if (st.gun && p.gun !== st.gun) return false;
  if (!search(p, st.q)) return false;
  // 막대로 정한 최대 금액. 끝까지 밀면 제한 없음
  const cost = p.hit ?? p.sortPrice ?? p.price;
  if (st.high < Infinity && (cost == null || cost > st.high)) return false;
  if (!pickOk(p)) return false;
  if (filter === "전체" || filter === "숨김") return true;
  if (filter === "만원 이하") return isCheap(p);
  if (filter === "메뉴 가성비") return isMenuValue(p);
  if (filter === "역세권") return !!p.station;
  if (filter === "다녀온 곳") return !!p.visited;
  if (filter === "만원 넘어도 가성비") return isValue(p);
  if (filter === "폐업 의심") return !!data.closure?.suspect?.[p.id];
  if (filter === "가격 미입력") return p.price == null;
  if (filter === "위치 확인 필요") return p.lat == null || p.approx;
  return p.tags.includes(filter);
}

// 가게 번호 주소를 넣어 둔 곳은 그대로, 없으면 검색 주소
// 검색어는 가게 이름만. 같은 이름이 여러 곳일 때만 시·군·구를 붙인다
const searchName = (n) => n.replace(/\([^)]*\)/g, "").replace(/[^가-힣a-zA-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
let nameCount = {};
const naverLink = (p) => /^https:\/\/(map\.naver\.com|naver\.me)\//.test(p.naver)
  ? esc(p.naver)
  : "https://map.naver.com/p/search/" + encodeURIComponent((nameCount[searchName(p.name)] > 1 ? `${p.gun || p.sido || ""} ` : "") + searchName(p.name));

// 가격이 언제 것인지: 영상 제목에서 온 것은 방문 당시 가격, 블로그 API 스니펫은 언급 기준
const asOfText = (p) => {
  if (!p.asOf || p.priceEdited) return "";
  if (p.fromBlog) return ` <i>(${esc(p.asOf)} 블로그 언급 기준)</i>`;
  return ` <i>(${esc(p.asOf)} ${p.fromVideo ? "영상 당시 가격" : "자료"})</i>`;
};

const hoursHtml = (p) => p.hours ? `<div class="sub">🕒 ${esc(p.hours)} <i>(${esc(p.hoursAt)} ${p.hoursBlog ? "블로그 언급 기준" : "영상 당시"})</i></div>` : "";
// 마우스를 올렸을 때 뜨는 글
const tip = (p) => p.hours ? `${p.name}\n${p.hours.replace(/ · /g, "\n")}\n(${p.hoursAt} ${p.hoursBlog ? "블로그 언급 기준" : "영상 당시"})` : p.name;

function card(p) {
  const tags = [
    isMenuValue(p) ? `<span class="tag value">메뉴 가성비</span>` : "",
    isCheap(p) ? `<span class="tag cheap">만원 이하</span>` : "",
    p.visited ? `<span class="tag value">갓푸드가 다녀온 곳</span>` : "",
    ...p.tags.map((t) => `<span class="tag">${esc(t)}</span>`),
    p.lat == null ? `<span class="tag">위치 없음</span>` : p.approx ? `<span class="tag">대략 위치</span>` : "",
  ].join("");
  return `<li data-id="${esc(p.id)}"><b>${esc(p.name)}</b>${(p.hit ?? p.price) != null ? ` <span class="sub">${(p.hit ?? p.price).toLocaleString()}원</span>` : ""}
    <div class="sub">${esc(p.address)}</div>
    ${myPos && p.lat != null ? `<div class="sub">📍 내 위치에서 ${farText(meters(p))}</div>` : ""}
    ${p.menus.length ? `<div class="sub">${esc(p.menus.join(" / "))}</div>` : ""}
    ${p.closed ? `<div class="sub">⛔ 폐업 ${esc(p.closed)}</div>` : ""}
    ${data.closure?.suspect?.[p.id] ? `<div class="sub">❓ ${esc(data.closure.suspect[p.id])}</div>` : ""}
    ${p.items.length ? `<div class="sub">${p.items.map((i) => `${esc(i.name)} ${i.price == null ? "" : i.price.toLocaleString() + "원"}`).join(" · ")}${asOfText(p)}</div>` : ""}
    ${hoursHtml(p)}
    ${p.warn ? `<div class="sub">⚠️ ${esc(p.warn)}</div>` : ""}
    ${p.reason ? `<div class="sub">💡 ${esc(p.reason)}</div>` : ""}
    ${p.station ? `<div class="sub">🚇 ${esc(p.station.name)}역 ${p.station.m}m</div>` : ""}
    ${p.dates.length ? `<div class="sub">방문 ${esc([...new Set(p.dates.map((d) => String(d).slice(0, 7)))].join(", "))}</div>` : ""}
    <div>${tags}</div>
    <div class="links"><a href="${naverLink(p)}" target="_blank" rel="noopener">네이버지도</a>
    ${/^https?:\/\//.test(p.video) ? `<button data-video="${esc(p.video)}">▶ 영상 보기</button>` : ""}
    ${data.admin ? `<button data-edit="${esc(p.id)}">수정</button>` : ""}</div></li>`;
}

// 지역 선택 목록: 업소가 있는 곳만, 개수와 함께
function options(el, label, values) {
  const n = {};
  for (const v of values) if (v) n[v] = (n[v] || 0) + 1;
  const now = el.value;
  el.innerHTML = `<option value="">${label}</option>` + Object.keys(n).sort((a, b) => a.localeCompare(b, "ko")).map((v) => `<option value="${esc(v)}">${esc(v)} (${n[v]})</option>`).join("");
  el.value = now;
}
function buildStaticFilters() {
  const shown = data.places.filter((p) => !p.hidden);
  const n = {};
  for (const p of shown) if (p.sido) n[p.sido] = (n[p.sido] || 0) + 1;
  cachedSidoOptions = `<option value="">시·도 전체</option>` + Object.keys(n).sort((a, b) => a.localeCompare(b, "ko")).map((v) => `<option value="${esc(v)}">${esc(v)} (${n[v]})</option>`).join("");
  const now = $("#sido").value;
  $("#sido").innerHTML = cachedSidoOptions;
  $("#sido").value = now;
  cachedChips = chipNames();
  regions();
}

function regions() {
  const sido = $("#sido").value;
  const shown = sido ? data.places.filter((p) => !p.hidden && p.sido === sido) : [];
  options($("#gun"), "시·군·구 전체", shown.map((p) => p.gun));
  $("#gun").disabled = !sido;
}

function render() {
  $("#menus").innerHTML = QUICK_MENUS.map((n) => `<button data-v="${n}" class="${n === quickMenu ? "on" : ""}">${n}</button>`).join("");
  $("#caps").innerHTML = QUICK_CAPS.map((n) => `<button data-v="${n}" class="${n === capValue() ? "on" : ""}">${n.toLocaleString()}원↓</button>`).join("");
  $("#chips").innerHTML = cachedChips.map((c) => `<button class="${c === filter ? "on" : ""}">${esc(c)}</button>`).join("");
  if (filter === "정보 없는 촬영") {
    $("#count").textContent = `${data.missing.length}개 폴더`;
    $("#list").innerHTML = data.missing.map((m) => `<li><b>${esc(m.folder)}</b><div class="sub">${esc(m.date)}</div></li>`).join("");
    map?.draw([]);
    return;
  }
  currentState = makeState();
  const list = data.places.filter((p) => match(p, currentState));
  const order = $("#sort").value;
  if (order === "") list.sort((a, b) => (b.videoDate || "").localeCompare(a.videoDate || ""));
  if (order === "cheap") list.sort((a, b) => (a.hit ?? a.sortPrice ?? 1e9) - (b.hit ?? b.sortPrice ?? 1e9));
  if (order === "views") list.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  if (order === "near" && myPos) list.sort((a, b) => meters(a) - meters(b));
  $("#count").textContent = `${list.length.toLocaleString()}곳` + (list.length > LIST_MAX ? ` (목록은 ${LIST_MAX}곳, 지역·검색으로 좁혀 보세요)` : "");
  $("#list").innerHTML = list.slice(0, LIST_MAX).map(card).join("");
  map?.draw(list.filter((p) => p.lat != null));
  noneNote();
}

// 핀을 눌렀을 때 뜨는 창
function popup(p) {
  const menu = p.items.length
    ? p.items.map((i) => `<div>${esc(i.name)} <b>${i.price == null ? "" : i.price.toLocaleString() + "원"}</b>${goodItem(i) ? `<span class="tag value">가성비</span>` : ""}</div>`).join("")
    : p.menus.length ? `<div>${esc(p.menus[0])}</div>` : p.price != null ? `<div>${p.price.toLocaleString()}원</div>` : "";
  return `<div class="pop"><b class="title">${esc(p.name)}</b><div class="sub">${esc(p.address)}</div>
    ${p.station ? `<div class="sub">🚇 ${esc(p.station.name)}역 ${p.station.m}m</div>` : ""}${hoursHtml(p)}${menu}${menu && p.items.length ? `<div class="sub">${asOfText(p)}</div>` : ""}${p.warn ? `<div class="sub">⚠️ ${esc(p.warn)}</div>` : ""}${p.reason ? `<div class="sub">💡 ${esc(p.reason)}</div>` : ""}
    <div class="links">${/^https?:\/\//.test(p.video) ? `<button data-video="${esc(p.video)}">▶ 영상 보기</button>` : ""}
    <a href="${naverLink(p)}" target="_blank" rel="noopener">영업시간·리뷰 (네이버)</a>
    <a href="https://map.naver.com/p/search/${encodeURIComponent(p.address.replace(/\([^)]*\)/g, "").split(",")[0].trim())}" target="_blank" rel="noopener">주소로 찾기</a></div></div>`;
}

function select(id, pan = true) {
  const p = data.places.find((x) => x.id === id);
  document.querySelectorAll("#list li").forEach((li) => li.classList.toggle("on", li.dataset.id === id));
  document.querySelector(`#list li[data-id="${id}"]`)?.scrollIntoView({ block: "nearest" });
  if (p.lat != null) map?.focus(p, popup(p), pan);
}

function openEditor(p) {
  editing = p;
  const f = $("#editor form");
  for (const k of ["name", "address", "price", "reason", "naver", "video", "note"]) f.elements[k].value = p?.[k] ?? "";
  f.elements.tags.value = p?.tags?.join(", ") ?? "";
  f.elements.food.value = p?.food ?? "";
  f.elements.items.value = (p?.items ?? []).map((i) => `${i.name} ${i.price ?? ""}`.trim()).join("\n");
  f.elements.value.checked = !!p?.value;
  f.elements.hidden.checked = !!p?.hidden;
  $("#editor").returnValue = "";
  $("#editor").showModal();
}

// 자막 자동 표시 끄기: 재생이 처음 시작될 때 한 번만 끈다 (이후 보는 사람이 CC 로 켤 수 있음)
let ytApi;
async function noCaptions(frame) {
  ytApi ??= new Promise((ok) => {
    window.onYouTubeIframeAPIReady = ok;
    load("https://www.youtube.com/iframe_api").catch(() => {});
  });
  await ytApi;
  if (!frame.isConnected) return;
  let done = false;
  new YT.Player(frame, {
    events: {
      onStateChange: (e) => {
        if (done || e.data !== YT.PlayerState.PLAYING) return;
        done = true;
        e.target.unloadModule("captions");
      },
    },
  });
}

// 지도 안에서 바로 재생. 유튜브 주소가 아니면 새 창
function play(url) {
  const id = url.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/)?.[1];
  if (!id) return window.open(url, "_blank", "noopener");
  $("#screen").innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  noCaptions($("#screen iframe"));
  $("#yt").href = url;
  if (!$("#player").open) $("#player").show(); // 작은 창: 지도를 계속 쓸 수 있다
}
$("#player button").addEventListener("click", () => $("#player").close());
$("#player").addEventListener("close", () => ($("#screen").innerHTML = ""));

async function refresh() {
  const r = await fetch("api/places");
  data = r.ok ? await r.json() : await (await fetch("places.json")).json(); // 호스팅(정적)에서는 places.json
  nameCount = {};
  for (const p of data.places) if (!p.hidden) nameCount[searchName(p.name)] = (nameCount[searchName(p.name)] || 0) + 1;
  $("#add").hidden = !data.admin;
  buildStaticFilters();
  render();
}

$("#editor").addEventListener("close", async () => {
  if ($("#editor").returnValue !== "save") return;
  const f = $("#editor form").elements;
  const fields = {
    name: f.name.value.trim(), address: f.address.value.trim(),
    price: f.price.value === "" ? null : +f.price.value,
    value: f.value.checked ? "가성비" : "",
    items: f.items.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.replace(/,/g, "").match(/^(.*?)\s*(\d+)\s*원?$/);
      return m && m[1] ? { name: m[1], price: +m[2] } : { name: l, price: null };
    }), food: f.food.value, reason: f.reason.value.trim(),
    tags: f.tags.value.split(",").map((s) => s.trim()).filter(Boolean),
    naver: f.naver.value.trim(), video: f.video.value.trim(), note: f.note.value.trim(), hidden: f.hidden.checked,
  };
  const r = await fetch("api/edit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: editing?.id, fields }) });
  if (!r.ok) return alert("저장하지 못했습니다");
  await refresh();
});

// 네이버 지도 창은 클릭 전달을 막으므로 먼저(capture) 받는다
$("#map").addEventListener("click", (e) => {
  if (e.target.dataset?.video) return play(e.target.dataset.video);
  const open = e.target.closest?.("[data-open]");
  if (open) { e.stopPropagation(); return select(open.dataset.open, false); }
  const a = e.target.closest?.(".pop a");
  if (!a) return;
  e.preventDefault();
  e.stopPropagation();
  openLink(a.href);
}, true);
// 새 창을 열고, 막히는 환경이면 지금 창에서 이동 (뒤로 가기로 돌아온다)
function openLink(url) {
  const w = window.open(url, "_blank");
  if (w) w.opener = null;
  else location.href = url;
}
$("#list").addEventListener("click", (e) => {
  const link = e.target.closest("a");
  if (link) { e.preventDefault(); return openLink(link.href); }
  if (e.target.dataset.video) return play(e.target.dataset.video);
  const id = e.target.dataset.edit;
  if (id) return openEditor(data.places.find((p) => p.id === id));
  const li = e.target.closest("li[data-id]");
  if (li) select(li.dataset.id);
});
// 다시 누르면 해제. 옆으로 밀어 둔 위치는 그대로 둔다
for (const id of ["#menus", "#caps"])
  $(id).addEventListener("click", (e) => {
    const v = e.target.dataset.v;
    if (!v) return;
    if (id === "#menus") quickMenu = quickMenu === v ? "" : v;
    else {
      $("#price").value = capValue() === +v ? $("#price").max : v;
      priceLabel();
    }
    const left = $(id).scrollLeft;
    $("#list").scrollTop = 0;
    render();
    $(id).scrollLeft = left;
  });
$("#chips").addEventListener("click", (e) => {
  if (e.target.tagName !== "BUTTON") return;
  filter = filter === e.target.textContent ? "전체" : e.target.textContent; // 다시 누르면 해제
  render();
});
const results = () => {
  const st = currentState || makeState();
  return data.places.filter((p) => p.lat != null && match(p, st));
};
// 버튼을 눌러도 지도는 그대로 둔다. 지금 화면에 하나도 없으면 알려 주고, 누를 때만 이동
function noneNote() {
  const list = results();
  const none = list.length > 0 && !!map && !list.some((p) => map.sees(p));
  $("#none").hidden = !none;
  if (none) $("#none").textContent = `이 화면에는 없어요 · 전체 ${list.length.toLocaleString()}곳 위치 보기`;
}
$("#none").addEventListener("click", () => map?.fit(results()));
// 치는 대로 목록·핀만 좁혀지고(150ms 디바운스), 현재 보던 지도 위치는 유지한다.
// Enter 를 눌렀을 때만 현재 화면에 결과가 하나도 없을 경우 결과 위치로 이동한다.
let qTimer;
const show = () => {
  clearTimeout(qTimer);
  render();
  if (!$("#q").value.trim() || !map) return;
  const list = results();
  if (list.length && !list.some((p) => map.sees(p))) map.fit(list);
};
$("#q").addEventListener("input", () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(render, 150);
});
$("#q").addEventListener("keydown", (e) => { if (e.key === "Enter") show(); });
$("#food").innerHTML = `<option value="">음식 종류 전체</option>` + FOODS.map((n) => `<option value="${n}">${FOOD_ICONS[n] || ""} ${n}</option>`).join("");
$("#editor [name=food]").innerHTML = `<option value="">자동</option>` + FOODS.map((n) => `<option value="${n}">${FOOD_ICONS[n] || ""} ${n}</option>`).join("");
$("#food").addEventListener("change", render);
// 막대는 '까지' 칸과 맞물린다. 끝까지 밀면 제한 없음. 입력을 잠깐 멈추면 갱신
// 내 위치를 한 번 조회해서 가까운 순으로 보여 준다
// quiet: 처음 들어왔을 때. 거절해도 알림 없이 최신 영상순 그대로
let sortTouched = false;
function locate(quiet) {
  quiet = quiet === true;
  const back = () => { if (!quiet) { $("#sort").value = ""; render(); } };
  const fail = (text) => { if (!quiet) alert(text); back(); };
  if (!map || !navigator.geolocation) return fail("위치를 사용할 수 없습니다");
  navigator.geolocation.getCurrentPosition(
    (g) => {
      if (quiet && sortTouched) return; // 그사이 다른 정렬을 골랐으면 그대로 둔다
      myPos = { lat: g.coords.latitude, lng: g.coords.longitude };
      $("#sort").value = "near";
      $("#list").scrollTop = 0;
      map.me(myPos.lat, myPos.lng);
      render();
    },
    () => fail("위치를 가져오지 못했습니다. 브라우저의 위치 권한을 확인해 주세요"),
    { timeout: 10000 }
  );
}
$("#sort").addEventListener("change", () => {
  sortTouched = true;
  $("#list").scrollTop = 0;
  if ($("#sort").value === "near") return locate();
  render();
});
// 막대 옆에 지금 가리키는 금액을 보여 준다. 입력을 잠깐 멈추면 목록 갱신
function priceLabel() {
  const v = +$("#price").value;
  $("#priceText").textContent = v >= +$("#price").max ? "제한 없음" : `~ ${v.toLocaleString()}원`;
  const open = $("#legend").classList.contains("price-open");
  $("#priceToggle").textContent = `${v >= +$("#price").max ? "금액" : "~" + v.toLocaleString()} ${open ? "▴" : "▾"}`;
}
let priceTimer;
$("#price").addEventListener("input", () => {
  priceLabel();
  clearTimeout(priceTimer);
  priceTimer = setTimeout(render, 250);
});
// 휴대폰에서는 금액 막대를 접어 두고 누를 때만 편다
$("#priceToggle").addEventListener("click", () => {
  $("#priceToggle").setAttribute("aria-expanded", $("#legend").classList.toggle("price-open"));
  priceLabel();
});
$("#legend").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b?.dataset.pick) return;
  pick = b.dataset.pick;
  // 전체: 필터·검색까지 모두 해제
  if (pick === "all") { quickMenu = ""; filter = "전체"; $("#q").value = ""; $("#sido").value = ""; $("#gun").value = ""; $("#food").value = ""; $("#price").value = $("#price").max; priceLabel(); }
  document.querySelectorAll("#legend button[data-pick]").forEach((x) => x.classList.toggle("on", x === b));
  render();
});
for (const id of ["#sido", "#gun"])
  $(id).addEventListener("change", () => {
    if (id === "#sido") {
      $("#gun").value = "";
      regions();
    }
    render();
    map?.fit(results());
  });
$("#here").addEventListener("click", locate);
$("#add").addEventListener("click", () => openEditor(null));

(async () => {
  await refresh();
  $("#tagList").innerHTML = PRESET_TAGS.map((t) => `<option value="${t}">`).join("");
  try {
    map = await makeMap();
    render();
    locate(true); // 허용하면 내 위치부터, 아니면 최신 영상순
  } catch {
    $("#map").textContent = "지도를 불러오지 못했습니다";
  }
})();
