// 블로그와 인스타그램 리뷰 찾기
(() => {
  const enc = encodeURIComponent;

  // 블로그 글 5개. 네이버 서버가 연결되지 않았으면 null
  async function posts(query) {
    if (!window.Places.naver) return null;
    const { items } = await window.Places.ask("/blog", [["q", query.slice(0, 80)]]);
    return items.filter((p) => /^https?:\/\//.test(p.url))
      .map((p) => ({ ...p, date: /^\d{8}$/.test(p.date) ? `${p.date.slice(0, 4)}.${p.date.slice(4, 6)}.${p.date.slice(6)}` : "" }));
  }
  const blogUrl = (query) => `https://search.naver.com/search.naver?ssc=tab.blog.all&query=${enc(query)}`;
  const instaTag = (text) => text.replace(/[^\p{L}\p{N}_]/gu, "");
  const instaUrl = (text) => `https://www.instagram.com/explore/tags/${enc(instaTag(text))}/`;

  window.Social = { posts, blogUrl, instaUrl, instaTag };
})();
