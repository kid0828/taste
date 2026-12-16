// 위치 확인과 주변 맛집 검색 (카카오맵 또는 예시 데이터)
(() => {
  const { CATEGORIES, DEMO, DEMO_SPOTS } = window.APP_DATA;
  const key = window.APP_CONFIG.kakaoJsKey.trim();
  const live = Boolean(key);
  let sdk;

  function loadKakao() {
    sdk ??= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      const fail = () => { sdk = undefined; s.remove(); reject(new Error("카카오맵에 연결하지 못했어요. JavaScript 키, 등록한 도메인, 카카오맵 사용 설정을 확인해 주세요.")); };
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

  async function regionName({ lat, lng }) {
    if (!live) return "현재 위치";
    const maps = await loadKakao();
    return new Promise((resolve) => new maps.services.Geocoder().coord2RegionCode(lng, lat, (rows, status) => {
      const row = status === maps.services.Status.OK && (rows.find((r) => r.region_type === "H") || rows[0]);
      resolve(row ? `${row.region_2depth_name} ${row.region_3depth_name}`.trim() : "현재 위치");
    }));
  }

  async function findSpot(query) {
    if (!live) {
      const name = Object.keys(DEMO_SPOTS).find((n) => n.replace(/\s/g, "").includes(query.replace(/\s/g, "")));
      if (!name) throw new Error(`예시 모드에서는 ${Object.keys(DEMO_SPOTS).join(", ")}만 찾을 수 있어요.`);
      return { lat: DEMO_SPOTS[name][0], lng: DEMO_SPOTS[name][1], name };
    }
    const maps = await loadKakao();
    return new Promise((resolve, reject) => new maps.services.Places().keywordSearch(query, (rows, status) => {
      if (status === maps.services.Status.OK) resolve({ lat: +rows[0].y, lng: +rows[0].x, name: rows[0].place_name });
      else if (status === maps.services.Status.ZERO_RESULT) reject(new Error(`"${query}"을(를) 찾지 못했어요. 역이나 동 이름으로 다시 찾아 주세요.`));
      else reject(new Error("장소 검색이 잠시 안 돼요. 조금 뒤에 다시 해 주세요."));
    }, { size: 1 }));
  }

  // 카카오 정책상 검색 결과(이름, 주소, 좌표)는 저장하지 않습니다. 화면을 닫으면 사라지는 임시 보관만 합니다.
  const session = new Map();
  async function search(category, spot, radius) {
    if (!live) {
      return DEMO[CATEGORIES.indexOf(category)].filter((p) => p.meters <= radius).map((p) => ({
        id: p.id, name: p.name, address: "실제 가게가 아닌 예시예요", distance: p.meters, angle: p.angle, url: "",
      }));
    }
    const cacheKey = [category.id, spot.lat, spot.lng, radius].join();
    if (session.has(cacheKey)) return session.get(cacheKey);
    const maps = await loadKakao();
    const found = await new Promise((resolve, reject) => {
      const all = [];
      new maps.services.Places().keywordSearch(category.keyword, (rows, status, pagination) => {
        const S = maps.services.Status;
        if (status === S.ERROR) return all.length ? resolve(all) : reject(new Error("맛집 검색이 잠시 안 돼요. 조금 뒤에 다시 해 주세요."));
        if (status === S.ZERO_RESULT) return resolve(all);
        all.push(...rows);
        pagination.hasNextPage ? pagination.nextPage() : resolve(all); // 최대 45곳
      }, { location: new maps.LatLng(spot.lat, spot.lng), radius, category_group_code: category.group });
    });
    const list = [...new Map(found.map((r) => [r.id, {
      id: r.id, name: r.place_name, address: r.road_address_name || r.address_name,
      distance: Number(r.distance), lat: Number(r.y), lng: Number(r.x), url: `https://place.map.kakao.com/${encodeURIComponent(r.id)}`,
    }])).values()];
    session.set(cacheKey, list);
    return list;
  }

  window.Places = { live, sdk: loadKakao, currentPosition, regionName, findSpot, search };
})();
