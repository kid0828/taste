// 위치 확인과 주변 맛집 찾기. 가게 위치는 카카오맵, 리뷰 순위는 네이버 검색을 씁니다.
(() => {
  const key = (window.APP_CONFIG?.kakaoJsKey || "").trim();
  const naverApi = (window.APP_CONFIG?.naverApi || "").trim().replace(/\/$/, "");
  const live = Boolean(key);
  let sdk;

  function loadKakao() {
    if (!live) return Promise.reject(new Error("카카오 키가 아직 없어서 맛집을 찾을 수 없어요. js/config.js에 JavaScript 키를 넣어 주세요."));
    sdk ??= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      const fail = () => {
        sdk = undefined; s.remove();
        reject(new Error(location.protocol === "file:"
          ? "파일을 더블클릭해서 열면 카카오맵을 쓸 수 없어요. GitHub 주소로 열어 주세요."
          : `카카오맵에 연결하지 못했어요. JavaScript 키와 카카오맵 사용 설정, 그리고 도메인에 ${location.origin} 이(가) 등록됐는지 확인해 주세요.`));
      };
      s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
      s.onload = () => (window.kakao?.maps ? kakao.maps.load(() => resolve(kakao.maps)) : fail());
      s.onerror = fail;
      document.head.append(s);
    });
    return sdk;
  }

  function currentPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("이 브라우저는 위치 확인을 지원하지 않아요. 동네나 역 이름으로 찾아 주세요."));
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
        (e) => reject(new Error(e.code === 1
          ? "위치 권한이 꺼져 있어요. 주소창 옆 설정에서 허용하거나, 동네나 역 이름으로 찾아 주세요."
          : "지금 위치를 확인하지 못했어요. 다시 누르거나, 동네나 역 이름으로 찾아 주세요.")),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
    });
  }

  // 좌표가 속한 "마포구 서교동" 같은 동네 이름
  function dong(maps, lat, lng, type) {
    return new Promise((resolve) => new maps.services.Geocoder().coord2RegionCode(lng, lat, (rows, status) => {
      const row = status === maps.services.Status.OK && (rows.find((r) => r.region_type === type) || rows[0]);
      resolve(row ? `${row.region_2depth_name} ${row.region_3depth_name}`.trim() : "");
    }));
  }
  async function regionName({ lat, lng }) {
    return (await dong(await loadKakao(), lat, lng, "H")) || "현재 위치";
  }

  function kakaoSearch(maps, query, options, allPages) {
    return new Promise((resolve, reject) => {
      const all = [];
      new maps.services.Places().keywordSearch(query, (rows, status, pagination) => {
        const S = maps.services.Status;
        if (status === S.ERROR) return all.length ? resolve(all) : reject(new Error("장소 검색이 잠시 안 돼요. 조금 뒤에 다시 해 주세요."));
        if (status === S.ZERO_RESULT) return resolve(all);
        all.push(...rows);
        allPages && pagination.hasNextPage ? pagination.nextPage() : resolve(all); // 최대 45곳
      }, options);
    });
  }

  async function findSpot(query) {
    const [row] = await kakaoSearch(await loadKakao(), query, { size: 1 });
    if (!row) throw new Error(`"${query}"을(를) 찾지 못했어요. 역이나 동 이름으로 다시 찾아 주세요.`);
    return { lat: +row.y, lng: +row.x, name: row.place_name };
  }

  // 두 지점 사이 거리(m). 동네 거리에서는 이 정도 근사로 충분합니다.
  function metersBetween(a, b) {
    const y = (a.lat - b.lat) * 111320, x = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
    return Math.hypot(x, y);
  }
  const fromKakao = (r, spot) => {
    const at = { lat: Number(r.y), lng: Number(r.x) };
    return { id: r.id, name: r.place_name, address: r.road_address_name || r.address_name, ...at, distance: metersBetween(spot, at), url: `https://place.map.kakao.com/${encodeURIComponent(r.id)}` };
  };
  const simple = (name) => name.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  const sameShop = (a, b, meters) => {
    const [x, y] = [simple(a.name), simple(b.name)];
    return metersBetween(a, b) <= meters && (x.includes(y) || y.includes(x));
  };
  // 카카오맵에 없는 가게는 이름과 위치로 숫자 ID를 만듦 (Firebase 규칙이 숫자 ID만 받음)
  function madeId(p) {
    const text = `${simple(p.name)}|${p.lat.toFixed(4)}|${p.lng.toFixed(4)}`;
    const hash = (seed) => { let h = seed; for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return String(h).padStart(10, "0"); };
    return `9${hash(2166136261)}${hash(40389).slice(1)}`;
  }

  async function ask(path, params) {
    const res = await fetch(`${naverApi}${path}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`네이버 서버 ${res.status}`);
    return res.json();
  }

  // 네이버에서 리뷰가 많은 가게를 동네별로 모은 뒤, 블로그 글 수를 세어 붙임
  async function naverRanked(maps, category, spot, radius, nearby) {
    // 내가 있는 동과 동서남북 이웃 동. 정확한 좌표는 네이버 서버로 보내지 않습니다.
    const d = (radius * 0.6) / 111320, w = d / Math.cos((spot.lat * Math.PI) / 180);
    const points = [[0, 0], [d, 0], [-d, 0], [0, w], [0, -w]];
    const areas = [...new Set(await Promise.all(points.map(([y, x]) => dong(maps, spot.lat + y, spot.lng + x, "B"))))].filter(Boolean);
    if (!areas.length) return [];
    const { items } = await ask("/places", [["menu", category.keyword], ...areas.map((a) => ["area", a])]);
    const shops = [];
    items.sort((a, b) => a.order - b.order).forEach((p) => {
      if (!p.name || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
      p.distance = metersBetween(spot, p);
      if (p.distance <= radius && !shops.some((s) => sameShop(s, p, 60))) shops.push(p);
    });
    const picked = shops.slice(0, 10);
    if (!picked.length) return [];
    const { counts } = await ask("/counts", picked.map((p) => ["q", `${p.area.split(" ").pop()} "${p.name}"`]));
    return Promise.all(picked.map(async (p, i) => {
      let match = nearby.find((k) => sameShop(k, p, 120));
      if (!match) {
        const rows = await kakaoSearch(maps, p.name, { location: new maps.LatLng(p.lat, p.lng), radius: 200, size: 5 }).catch(() => []);
        match = rows.map((r) => fromKakao(r, spot)).find((k) => sameShop(k, p, 200));
      }
      return { id: match?.id || madeId(p), name: p.name, address: p.address, area: p.area, lat: p.lat, lng: p.lng, distance: p.distance,
        url: match?.url || "", posts: Number.isFinite(counts[i]) ? counts[i] : null, order: i };
    }));
  }

  // 검색 결과(이름, 주소, 좌표)는 저장하지 않습니다. 화면을 닫으면 사라지는 임시 보관만 합니다.
  const session = new Map();
  async function search(category, spot, radius) {
    const cacheKey = [category.id, spot.lat, spot.lng, radius].join();
    if (session.has(cacheKey)) return session.get(cacheKey);
    const maps = await loadKakao();
    const rows = await kakaoSearch(maps, category.keyword, { location: new maps.LatLng(spot.lat, spot.lng), radius, category_group_code: category.group }, true);
    const nearby = [...new Map(rows.map((r) => [r.id, fromKakao(r, spot)])).values()];
    let ranked = [], failed = false;
    if (naverApi) {
      try { ranked = await naverRanked(maps, category, spot, radius, nearby); } catch (e) { console.error(e); failed = true; }
    }
    const ids = new Set(ranked.map((p) => p.id));
    const result = { places: [...ranked, ...nearby.filter((p) => !ids.has(p.id))], failed };
    if (!failed) session.set(cacheKey, result);
    return result;
  }

  window.Places = { live, naver: Boolean(naverApi), ask, sdk: loadKakao, currentPosition, regionName, findSpot, search };
})();
