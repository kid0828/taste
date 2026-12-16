// 네이버 검색 결과를 앱에 전달하는 작은 서버 (Cloudflare Workers)
// 네이버 키는 비밀이라 웹페이지에 넣을 수 없어서 이 서버가 대신 물어봅니다.
// Settings > Variables and Secrets에 넣을 값:
//   NAVER_ID, NAVER_SECRET  (Secret)  네이버 API HUB의 Client ID, Client Secret
//   ALLOWED                 (Text)    내 앱 주소. 예: https://내아이디.github.io  여러 개면 쉼표로 구분
const NAVER = "https://naverapihub.apigw.ntruss.com/search/v1";
const plain = (s = "") => s.replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
const short = (s, max) => typeof s === "string" && s.trim().length > 0 && s.length <= max;

async function naver(env, kind, params) {
  const res = await fetch(`${NAVER}/${kind}?${new URLSearchParams(params)}`, {
    headers: { "X-NCP-APIGW-API-KEY-ID": env.NAVER_ID, "X-NCP-APIGW-API-KEY": env.NAVER_SECRET },
  });
  if (!res.ok) throw new Error(`네이버 ${kind} 응답 ${res.status}`);
  return res.json();
}

// 네이버 좌표는 소수점 없이 1000만 배 한 정수로 오기도 합니다.
const degree = (v) => { const n = Number(v); return Math.abs(n) > 1000 ? n / 1e7 : n; };

// 동네마다 블로그·카페 리뷰가 많은 순으로 5곳씩
async function places(env, q) {
  const menu = q.get("menu"), areas = q.getAll("area");
  if (!short(menu, 20) || !areas.length || areas.length > 5 || !areas.every((a) => short(a, 40))) return null;
  const lists = await Promise.allSettled(areas.map((area) =>
    naver(env, "local", { query: `${area} ${menu}`, display: "5", sort: "comment" })
      .then((r) => (r.items || []).map((p, order) => ({
        name: plain(p.title), address: p.roadAddress || p.address, area, order, lat: degree(p.mapy), lng: degree(p.mapx),
      })))));
  const ok = lists.filter((l) => l.status === "fulfilled").map((l) => l.value); // 한 동네가 실패해도 나머지는 보여 주기
  if (!ok.length) throw lists[0].reason;
  return { items: ok.flat() };
}

// 가게 이름으로 찾은 블로그 글 수
async function counts(env, q) {
  const names = q.getAll("q");
  if (!names.length || names.length > 10 || !names.every((n) => short(n, 80))) return null;
  const out = new Array(names.length).fill(null);
  let next = 0;
  await Promise.all([0, 1, 2].map(async () => { // 한 번에 3개씩만 물어보기
    while (next < names.length) {
      const i = next++;
      try { out[i] = (await naver(env, "blog", { query: names[i], display: "1" })).total; } catch (e) { console.error(e.message); }
    }
  }));
  return { counts: out };
}

async function blog(env, q) {
  if (!short(q.get("q"), 80)) return null;
  const { items = [] } = await naver(env, "blog", { query: q.get("q"), display: "5", sort: "sim" });
  return { items: items.map((p) => ({ title: plain(p.title), text: plain(p.description), author: plain(p.bloggername), url: p.link, date: p.postdate })) };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin");
    const allowed = (env.ALLOWED || "").split(",").map((s) => s.trim().replace(/\/$/, ""));
    const reply = (status, body) => new Response(JSON.stringify(body), {
      status, headers: { "Content-Type": "application/json; charset=utf-8", Vary: "Origin", ...(allowed.includes(origin) && { "Access-Control-Allow-Origin": origin }) },
    });
    if (!origin || !allowed.includes(origin)) return reply(403, { error: "ALLOWED에 없는 주소예요." });
    const url = new URL(req.url);
    const route = { "/places": places, "/counts": counts, "/blog": blog }[url.pathname];
    if (req.method !== "GET" || !route) return reply(404, { error: "없는 주소예요." });
    try {
      const body = await route(env, url.searchParams);
      return body ? reply(200, body) : reply(400, { error: "검색어를 확인해 주세요." });
    } catch (e) {
      console.error(e.message);
      return reply(502, { error: "네이버 검색에 실패했어요." });
    }
  },
};
