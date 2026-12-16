// 블로그와 인스타그램 리뷰 찾기
(() => {
  const api = (window.APP_CONFIG.blogApi || "").trim();
  const plain = (html) => new DOMParser().parseFromString(html, "text/html").body.textContent;
  const enc = encodeURIComponent;

  const SAMPLES = (word) => [
    { title: `${word} 먹고 온 날`, text: "이 자리에 블로그 글 앞부분이 두세 줄 정도 나와요. 누르면 원래 글이 새 창에서 열려요.", author: "예시 블로그 1", date: "", url: "" },
    { title: `시험 끝나고 ${word}`, text: "지금 보이는 글은 화면을 보여 주려고 지어낸 예시예요.", author: "예시 블로그 2", date: "", url: "" },
  ];

  // 미리보기 글 목록. 미리보기가 연결되지 않았으면 null
  async function posts(query, word) {
    if (!api) return window.Places.live ? null : SAMPLES(word);
    const res = await fetch(`${api}?q=${enc(query)}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`blog ${res.status}`);
    return (await res.json()).items
      .filter((p) => /^https?:\/\//.test(p.link))
      .map((p) => ({ title: plain(p.title), text: plain(p.description), author: plain(p.bloggername), url: p.link,
        date: /^\d{8}$/.test(p.postdate) ? `${p.postdate.slice(0, 4)}.${p.postdate.slice(4, 6)}.${p.postdate.slice(6)}` : "" }));
  }
  const blogUrl = (query) => `https://search.naver.com/search.naver?ssc=tab.blog.all&query=${enc(query)}`;
  const instaTag = (text) => text.replace(/[^\p{L}\p{N}_]/gu, "");
  const instaUrl = (text) => `https://www.instagram.com/explore/tags/${enc(instaTag(text))}/`;

  window.Social = { posts, blogUrl, instaUrl, instaTag };
})();
