(() => {
  const { CATEGORIES } = window.APP_DATA;
  const { Places, Store, Weather, Social, PlaceMap } = window;
  const $ = (id) => document.getElementById(id);
  const ASPECTS = [["price", "가격", "sumPrice"], ["taste", "맛", "sumTaste"], ["service", "서비스", "sumService"]];
  const RADII = [[500, "500m"], [1000, "1km"], [2000, "2km"]];

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null));
    return node;
  }

  let pick = Weather.recommend(null); // 날씨를 받기 전에는 시간만으로 추천
  const state = { category: pick.menus[0], chosen: false, spot: null, radius: 1000, run: 0, open: null, places: [], top: [], summaries: new Map(), visited: new Set() };

  // ---------- 순위: 네이버 블로그 글 수를 100점 만점으로 ----------
  function topThree(places) {
    const top = [...places].sort((a, b) => (b.posts ?? -1) - (a.posts ?? -1) || (a.order ?? 99) - (b.order ?? 99) || a.distance - b.distance).slice(0, 3);
    const max = Math.max(0, ...top.map((p) => p.posts || 0));
    return top
      .map((p, i) => ({ ...p, rank: p.posts ? i + 1 : null, score: max ? Math.max(1, Math.round(((p.posts || 0) / max) * 100)) : 0 }))
      .sort((a, b) => a.distance - b.distance);
  }
  // 이 앱 사용자가 남긴 별점
  function withStars(p) {
    const s = state.summaries.get(p.id);
    return { ...p, reviewCount: s?.reviewCount || 0, avg: s?.reviewCount ? ASPECTS.map(([, , sum]) => s[sum] / s.reviewCount) : null };
  }

  // ---------- 화면 조각 ----------
  const distanceText = (m) => (m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`);
  const walkText = (m) => `걸어서 약 ${Math.max(1, Math.round(m / 67))}분`;

  function stars(value) {
    const s = el("span", { className: "stars" }, el("span", {}, "★★★★★"));
    s.setAttribute("role", "img");
    s.setAttribute("aria-label", `5점 만점에 ${value.toFixed(1)}점`);
    s.firstChild.style.width = `${(value / 5) * 100}%`;
    return s;
  }

  function visitButton(p) {
    const on = state.visited.has(p.id);
    const b = el("button", { type: "button", className: "visit", onclick: () => toggleVisit(p) }, on ? "✓ 가본 곳" : "가봤어요");
    b.setAttribute("aria-pressed", on);
    b.dataset.visit = p.id;
    return b;
  }

  function card(p, i) {
    const ratings = p.avg
      ? el("dl", { className: "ratings" }, ...ASPECTS.map(([, label], i) =>
          el("div", {}, el("dt", {}, label), el("dd", {}, stars(p.avg[i]), el("b", {}, p.avg[i].toFixed(1))))))
      : el("p", { className: "none" }, "아직 별점이 없어요. 먹어 봤다면 첫 별점을 남겨 주세요.");
    const reviewButton = el("button", { type: "button", onclick: () => openReviews(p) }, p.reviewCount ? `후기 ${p.reviewCount.toLocaleString()}개 보기` : "후기 쓰기");
    const naverMap = el("a", { href: `https://map.naver.com/p/search/${encodeURIComponent(`${p.area || p.address.split(" ").slice(1, 2).join("")} ${p.name}`.trim())}`, target: "_blank", rel: "noopener" }, "네이버지도 리뷰");
    const map = p.url ? el("a", { href: p.url, target: "_blank", rel: "noopener" }, "카카오맵") : null;
    return el("li", { id: `place-${p.id}` },
      el("p", { className: "stop" }, el("i", {}, String(i + 1)), el("b", {}, distanceText(p.distance)), walkText(p.distance)),
      el("article", { className: p.rank === 1 ? "card first" : "card" },
        el("div", { className: "card-head" },
          el("h3", {}, p.name),
          el("p", { className: "rank" }, p.rank ? `${p.rank}위` : "가까운 곳")),
        el("p", { className: "addr" }, p.address),
        ratings,
        p.rank ? el("p", { className: "score" }, el("b", {}, `${p.score}점`), `네이버 블로그 글 ${p.posts.toLocaleString()}개`) : null,
        el("div", { className: "actions" }, visitButton(p), reviewButton,
          el("button", { type: "button", onclick: () => openSocial(state.category, p) }, "블로그·인스타 리뷰"), naverMap, map)));
  }

  function renderMenu() {
    $("menu").replaceChildren(...CATEGORIES.map((c) => {
      const b = el("button", { type: "button", onclick: () => choose(c) },
        el("img", { src: `assets/eat-${c.id}.svg`, alt: "", width: 400, height: 320 }), el("span", {}, c.name));
      b.setAttribute("aria-pressed", c === state.category);
      if (c === pick.menus[0]) b.append(el("em", {}, "오늘"));
      return b;
    }));
    $("radius").replaceChildren(...RADII.map(([m, label]) => {
      const b = el("button", { type: "button", onclick: () => { state.radius = m; renderMenu(); refresh(); } }, label);
      b.setAttribute("aria-pressed", m === state.radius);
      return b;
    }));
  }

  function renderEating() {
    const c = state.category;
    const video = $("eat-video");
    if (!video.src.endsWith(`short-${c.id}.mp4`)) {
      video.poster = `assets/short-${c.id}.jpg`;
      video.src = `assets/short-${c.id}.mp4`;
      video.setAttribute("aria-label", `${c.alt} 영상, 소리 없음`);
      playWhenVisible();
    }
    $("eat-title").textContent = `${c.name}, 이렇게 먹으면 더 맛있어요`;
    $("eat-tips").replaceChildren(...c.tips.map((t) => el("li", {}, t)));
    $("eat-combo").textContent = c.combo;
    $("eat").hidden = false;
  }

  // 숏폼은 화면에 보일 때만 재생. 움직임 줄이기를 켠 사람에게는 직접 누를 때만 재생
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let videoVisible = false;
  function playWhenVisible() {
    if (videoVisible && !calm.matches) $("eat-video").play().catch(() => {});
  }
  new IntersectionObserver(([e]) => {
    videoVisible = e.isIntersecting;
    videoVisible ? playWhenVisible() : $("eat-video").pause();
  }, { threshold: 0.4 }).observe($("eat-video"));

  // ---------- 결과, 지도, 가본 곳 그리기 ----------
  function renderResults() {
    $("results").classList.remove("loading");
    const { places, visited, spot } = state;
    const top = state.top = topThree(places).map(withStars);
    $("results").replaceChildren(...top.map(card));
    const been = places.filter((p) => visited.has(p.id)).sort((a, b) => a.distance - b.distance);
    $("visited").hidden = !been.length;
    $("visited-list").replaceChildren(...been.map((p) => el("li", {},
      el("span", {}, el("b", {}, p.name), ` ${distanceText(p.distance)}`),
      el("button", { type: "button", onclick: () => openReviews(p) }, "후기 쓰기"))));
    $("eat").hidden = !top.length;
    $("map-wrap").hidden = !top.length;
    if (!top.length) return top;
    renderEating();
    const jump = (p) => () => {
      const li = $(`place-${p.id}`);
      li.scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "center" });
      li.querySelector("button").focus({ preventScroll: true });
    };
    const others = been.filter((p) => !top.some((t) => t.id === p.id));
    $("map-note").textContent = `번호는 가까운 순서예요.${others.length ? " 초록 ✓는 가본 곳이에요." : ""}`;
    PlaceMap.draw($("map"), spot, [
      ...others.map((p) => ({ place: p, text: "✓", className: "been", label: `${p.name}, 가본 곳`, onClick: () => openReviews(p) })),
      ...top.map((p, i) => ({ place: p, text: String(i + 1), className: visited.has(p.id) ? "been" : "", label: `${i + 1}. ${p.name}`, onClick: jump(p) })),
    ]).catch((e) => { console.error(e); $("map-wrap").hidden = true; });
    return top;
  }

  // ---------- 구글 로그인 ----------
  function loginMessage(e, fallback) {
    console.error(e);
    return {
      "auth/popup-closed-by-user": "구글로 로그인하면 가본 곳과 후기를 저장할 수 있어요.",
      "auth/cancelled-popup-request": "구글로 로그인하면 가본 곳과 후기를 저장할 수 있어요.",
      "auth/popup-blocked": "로그인 창이 막혔어요. 팝업을 허용하고 다시 눌러 주세요.",
      "auth/unauthorized-domain": "이 주소는 아직 로그인 허용 목록에 없어요. Firebase의 승인된 도메인에 추가해 주세요.",
      "auth/operation-not-allowed": "구글 로그인이 꺼져 있어요. Firebase에서 Google 로그인을 켜 주세요.",
    }[e.code] || fallback;
  }

  function renderAccount(user) {
    $("account").hidden = false;
    $("account-name").textContent = user?.name ? `${user.name}님` : "";
    $("account-button").textContent = user ? "로그아웃" : "구글 로그인";
    $("account-button").onclick = async () => {
      try { await (user ? Store.logout() : Store.login()); } catch (e) { $("status").textContent = loginMessage(e, "로그인하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요."); }
    };
  }

  async function toggleVisit(p) {
    const on = !state.visited.has(p.id);
    $("visit-status").textContent = "";
    try {
      const justLoggedIn = await Store.login(); // 이미 로그인했다면 그냥 넘어감
      await Store.setVisited(p.id, on);
      if (justLoggedIn) await refresh(); // 이 계정의 예전 기록까지 다시 불러오기
      on ? state.visited.add(p.id) : state.visited.delete(p.id);
      renderResults();
      if (!$("dialog").open) document.querySelector(`[data-visit="${p.id}"]`)?.focus({ preventScroll: true });
      return true;
    } catch (e) {
      $("status").textContent = $("visit-status").textContent = loginMessage(e, "가본 곳 표시를 저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.");
      return false;
    }
  }

  // ---------- 찾기 ----------
  async function refresh() {
    const run = ++state.run;
    const { category, spot, radius } = state;
    const status = $("status");
    $("result-title").textContent = spot ? `${spot.name} 근처 ${category.name}` : `${category.name} 맛집 3곳`;
    if (!spot) {
      $("eat").hidden = true;
      status.textContent = "위에서 현재 위치를 확인하거나 동네 이름을 넣으면, 가까운 맛집 3곳이 여기에 나와요.";
      return;
    }
    status.textContent = `${category.name} 맛집을 찾는 중이에요.`;
    $("results").classList.add("loading");
    try {
      const { places, failed } = await Places.search(category, spot, radius);
      if (run !== state.run) return;
      let summaries = new Map();
      let visited = new Set();
      let starsFailed = false;
      if (places.length) {
        try {
          [summaries, visited] = await Promise.all([Store.summaries(topThree(places).map((p) => p.id)), Store.visited()]);
        } catch (e) { console.error(e); starsFailed = true; }
      }
      if (run !== state.run) return; // 그사이 다른 메뉴를 눌렀다면 버림
      Object.assign(state, { places, summaries, visited });
      const top = renderResults();
      const label = RADII.find(([m]) => m === radius)[1];
      status.textContent = !top.length ? `${label} 안에는 ${category.name} 맛집이 없어요. ${radius < 2000 ? "거리를 넓혀 보세요." : "다른 메뉴를 골라 보세요."}`
        : (top.some((p) => p.rank) ? `${label} 안에서 네이버 블로그 글이 많은 ${top.length}곳을 가까운 순으로 보여 줘요.`
          : failed ? "네이버 리뷰 순위를 불러오지 못해서 가까운 순으로 골랐어요. 잠시 뒤 다시 찾아 주세요."
          : Places.naver ? "네이버에서 리뷰를 찾은 가게가 없어서 가까운 순으로 골랐어요."
          : "네이버 리뷰 순위가 아직 연결되지 않아서 가까운 순으로 골랐어요.")
          + (starsFailed ? " 별점은 불러오지 못했어요." : "");
    } catch (e) {
      if (run !== state.run) return;
      Object.assign(state, { places: [], summaries: new Map() });
      renderResults();
      status.textContent = e.message;
    }
  }

  function choose(category) {
    state.chosen = true;
    state.category = category;
    const focused = document.activeElement?.closest?.("#menu");
    renderMenu();
    if (focused) $("menu").children[CATEGORIES.indexOf(category)].focus({ preventScroll: true });
    refresh();
  }

  async function locate() {
    const button = $("locate");
    button.disabled = true;
    button.textContent = "위치 확인 중";
    try {
      const pos = await Places.currentPosition();
      state.spot = { ...pos, name: await Places.regionName(pos) };
      await updatePick();
      await refresh();
      if (pos.accuracy > 1000) $("status").textContent += ` 위치 오차가 ${distanceText(pos.accuracy)}쯤 돼요. 맞지 않으면 동네 이름으로 찾아 주세요.`;
    } catch (e) {
      $("status").textContent = e.message;
    } finally {
      button.disabled = false;
      button.textContent = "현재 위치로 찾기";
    }
  }

  // ---------- 추천 배너 ----------
  async function updatePick() {
    pick = Weather.recommend(await Weather.now(state.spot));
    if (!state.chosen) state.category = pick.menus[0];
    renderPick();
    renderMenu();
  }

  function renderPick() {
    $("pick").textContent = pick.menus[0].name;
    $("weather").textContent = $("banner-line").textContent = pick.line;
    $("banner-menus").replaceChildren(...pick.menus.map((c) => el("button", { type: "button", onclick: () => openSocial(c) },
      el("img", { src: `assets/eat-${c.id}.svg`, alt: "", width: 400, height: 320 }),
      el("span", {}, el("b", {}, c.name), pick.why(c)))));
  }

  // ---------- 블로그·인스타 리뷰 ----------
  let socialRun = 0;
  async function openSocial(category, place) {
    const run = ++socialRun;
    const area = state.spot && state.spot.name !== "현재 위치" ? `${state.spot.name} ` : "";
    const query = place ? `${place.area ? `${place.area} ` : area}${place.name}` : `${area}${category.name} 맛집`;
    const tag = place ? place.name : `${category.name.split("·")[0]}맛집`;
    $("social-title").textContent = `${place ? place.name : category.name} 리뷰`;
    $("blog-link").href = Social.blogUrl(query);
    $("blog-link").textContent = `네이버 블로그에서 "${query}" 보기`;
    $("insta-link").href = Social.instaUrl(tag);
    $("insta-link").textContent = `인스타그램에서 #${Social.instaTag(tag)} 보기`;
    $("social-go").textContent = `${category.name} 맛집 3곳 보기`;
    $("social-go").hidden = Boolean(place);
    $("social-go").onclick = () => {
      $("social").close();
      $("banner").close();
      choose(category);
      (state.spot ? $("result-title") : $("locate")).scrollIntoView({ block: "center" });
    };
    const box = $("posts");
    box.replaceChildren(el("p", {}, "블로그 글을 불러오는 중이에요."));
    if (!$("social").open) $("social").showModal();
    $("social").scrollTop = 0;
    try {
      const list = await Social.posts(query);
      if (run !== socialRun) return;
      box.replaceChildren(...(!list ? [] : !list.length ? [el("p", {}, "아직 찾은 블로그 글이 없어요.")] : list.map((p) => {
        const inner = [el("b", {}, p.title), el("span", {}, p.text), el("small", {}, [p.author, p.date].filter(Boolean).join(" · "))];
        return p.url ? el("a", { className: "post", href: p.url, target: "_blank", rel: "noopener nofollow" }, ...inner) : el("div", { className: "post" }, ...inner);
      })));
    } catch (e) {
      console.error(e);
      if (run === socialRun) box.replaceChildren(el("p", {}, "블로그 글을 불러오지 못했어요. 아래 버튼으로 네이버에서 바로 볼 수 있어요."));
    }
  }

  // ---------- 후기 ----------
  async function openReviews(place) {
    state.open = place;
    $("dialog-title").textContent = place.name;
    $("review-form").reset();
    $("form-status").textContent = $("visit-status").textContent = "";
    showForm();
    $("review-list").replaceChildren(el("p", {}, "후기를 불러오는 중이에요."));
    if (!$("dialog").open) $("dialog").showModal();
    await loadReviews(place);
  }

  // 가본 곳으로 표시한 곳에만 후기를 쓸 수 있음
  function showForm() {
    const been = state.visited.has(state.open.id);
    $("review-form").hidden = !been;
    $("visit-first").hidden = been;
  }
  $("visit-now").onclick = async () => { if (await toggleVisit(state.open)) showForm(); };

  async function loadReviews(place) {
    try {
      const reviews = (await Store.reviews(place.id)).sort((a, b) => b.views - a.views);
      if (state.open !== place) return;
      $("review-list").replaceChildren(...(reviews.length ? reviews.map((r) => reviewItem(place, r)) : [el("p", {}, "아직 후기가 없어요. 첫 후기를 남겨 주세요.")]));
    } catch (e) {
      console.error(e);
      if (state.open === place) $("review-list").replaceChildren(el("p", {}, "후기를 불러오지 못했어요. 창을 닫고 다시 열어 주세요."));
    }
  }

  function reviewItem(place, r) {
    const views = el("small", {}, `조회 ${r.views.toLocaleString()}`);
    const short = r.text.length > 16 ? `${r.text.slice(0, 16)}…` : r.text;
    const item = el("details", {},
      el("summary", {}, el("span", {}, (r.mine ? "내 후기: " : "") + short), views),
      el("p", {}, r.text),
      el("dl", { className: "ratings" }, ...ASPECTS.map(([k, label]) => el("div", {}, el("dt", {}, label), el("dd", {}, stars(r[k]))))));
    item.addEventListener("toggle", async () => {
      if (!item.open || item.dataset.counted) return;
      item.dataset.counted = "1";
      try { if (await Store.view(place.id, r.id)) views.textContent = `조회 ${(r.views + 1).toLocaleString()}`; } catch (e) { console.error(e); }
    });
    return item;
  }

  $("star-fields").append(...ASPECTS.map(([k, label]) =>
    el("fieldset", {}, el("legend", {}, label), ...[1, 2, 3, 4, 5].map((n) =>
      el("label", {}, el("input", { type: "radio", name: k, value: n, required: true }), el("span", { className: "sr" }, `${n}점`), "★")))));

  $("review-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget, place = state.open, button = form.querySelector("[type=submit]");
    const data = new FormData(form);
    const text = $("review-text").value.trim();
    if (!text) { $("form-status").textContent = "한 줄 후기를 적어 주세요."; return; }
    button.disabled = true;
    try {
      await Store.save(place.id, { price: +data.get("price"), taste: +data.get("taste"), service: +data.get("service"), text });
      form.reset();
      $("form-status").textContent = "후기를 올렸어요.";
      await loadReviews(place);
    } catch (err) {
      console.error(err);
      $("form-status").textContent = "후기를 올리지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";
    } finally { button.disabled = false; }
  });
  document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => {
    if (e.target === d || e.target.closest("[data-close]")) d.close(); // x 버튼이나 바깥을 누르면 닫기
  }));
  $("dialog").addEventListener("close", () => { state.open = null; refresh(); });

  // ---------- 시작 ----------
  $("today").textContent = `${new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "long", timeZone: "Asia/Seoul" }).format(new Date())},`;
  $("pick").onclick = () => openSocial(pick.menus[0]);
  $("locate").onclick = locate;
  $("spot-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("spot").value.trim();
    if (!q) return;
    $("status").textContent = `"${q}" 위치를 찾는 중이에요.`;
    try { state.spot = await Places.findSpot(q); await updatePick(); await refresh(); } catch (err) { $("status").textContent = err.message; }
  });
  const notice = [
    Places.live ? "" : "카카오 키가 없어서 맛집을 찾을 수 없어요. js/config.js에 JavaScript 키를 넣어 주세요.",
    Store.live ? "" : "후기와 가본 곳은 이 브라우저에만 저장돼요.",
  ].filter(Boolean).join(" ");
  $("mode").textContent = notice;
  $("mode").hidden = !notice;
  $("credit").append("장소 정보는 카카오맵, 리뷰 순위는 네이버 검색, 날씨는 ", el("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener" }, "Open-Meteo"), "에서 가져와요. 내 위치는 저장하지 않아요.");
  if (Store.live) {
    renderAccount(null);
    $("count-rule").hidden = false;
    Store.onUser((user) => { renderAccount(user); if (state.spot) refresh(); });
  }
  renderPick();
  renderMenu();
  refresh();
  updatePick().then(() => { if (!state.spot) refresh(); });
  $("banner").showModal();
  // 예전에 위치를 허용했다면 바로 찾기
  navigator.permissions?.query({ name: "geolocation" }).then((p) => { if (p.state === "granted" && !state.spot) locate(); }).catch(() => {});
})();
