// 네이버 블로그 검색 결과를 앱에 전달하는 작은 서버 (Firebase Functions)
// 네이버 키는 비밀이라 웹페이지에 넣을 수 없어서 이 서버가 대신 물어봅니다.
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";

// 내 앱 주소로 바꾸세요. 여기 없는 주소에서 온 요청은 거절합니다.
const ALLOWED = ["https://내아이디.github.io", "http://localhost:8080"];

const NAVER_ID = defineSecret("NAVER_ID");
const NAVER_SECRET = defineSecret("NAVER_SECRET");

export const tasteBlog = onRequest(
  { region: "asia-northeast3", secrets: [NAVER_ID, NAVER_SECRET], cors: ALLOWED, maxInstances: 3 },
  async (req, res) => {
    if (!ALLOWED.includes(req.get("origin"))) return void res.status(403).json({ error: "허용되지 않은 주소" });
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q || q.length > 80) return void res.status(400).json({ error: "검색어는 1~80자" });
    try {
      const r = await fetch(
        `https://naverapihub.apigw.ntruss.com/search/v1/blog?display=5&sort=sim&query=${encodeURIComponent(q)}`,
        { headers: { "X-NCP-APIGW-API-KEY-ID": NAVER_ID.value(), "X-NCP-APIGW-API-KEY": NAVER_SECRET.value() }, signal: AbortSignal.timeout(6000) },
      );
      if (!r.ok) throw new Error(`네이버 응답 ${r.status}`);
      const { items = [] } = await r.json();
      res.json({ items: items.map(({ title, link, description, bloggername, postdate }) => ({ title, link, description, bloggername, postdate })) });
    } catch (e) {
      console.error(e);
      res.status(502).json({ error: "블로그 검색 실패" });
    }
  },
);
