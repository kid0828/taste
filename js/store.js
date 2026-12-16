// 후기, 별점, 조회수, 가본 곳 저장소. Firebase 설정이 있으면 Firestore, 없으면 이 브라우저에만 저장합니다.
// 다른 앱과 같은 Firebase 프로젝트를 써도 섞이지 않게 모두 taste 컬렉션 아래에 둡니다.
//   taste/app/places/{카카오 장소 ID}                      viewTotal, reviewCount, sumPrice, sumTaste, sumService
//   taste/app/places/{id}/reviews/{작성자 uid}             price, taste, service, text, views, createdAt
//   taste/app/places/{id}/reviews/{작성자}/viewers/{uid}   한 사람이 같은 후기를 여러 번 열어도 조회수 1회
//   taste/app/users/{uid}/visited/{카카오 장소 ID}         가본 곳 표시 (본인만 볼 수 있음)
(() => {
  const cfg = window.APP_CONFIG.firebase;
  const live = Boolean(cfg.apiKey && cfg.projectId);
  const VERSION = "13.5.1";
  const ROOT = ["taste", "app"];
  const EMPTY = { viewTotal: 0, reviewCount: 0, sumPrice: 0, sumTaste: 0, sumService: 0 };

  // ---------- 브라우저 저장 ----------
  const KEY = "hagutgil-matjip";
  let memory = { reviews: {}, seen: {}, visited: {} };
  try { memory = { ...memory, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* 저장소를 못 쓰면 메모리만 사용 */ }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* 무시 */ } };
  const samples = new Map(window.Places.live ? [] : window.APP_DATA.DEMO.flat().map((p) => [p.id, p.reviews]));
  const localReviews = (placeId) => {
    const mine = memory.reviews[placeId];
    return [...(mine ? [{ ...mine, id: "me", views: 0, mine: true }] : []),
      ...(samples.get(placeId) || []).map((r) => ({ ...r, views: r.views + (memory.seen[`${placeId}/${r.id}`] ? 1 : 0) }))];
  };
  const local = {
    async login() { return false; },
    async summaries(ids) {
      return new Map(ids.map((id) => [id, localReviews(id).reduce((s, r) => ({
        viewTotal: s.viewTotal + r.views, reviewCount: s.reviewCount + 1,
        sumPrice: s.sumPrice + r.price, sumTaste: s.sumTaste + r.taste, sumService: s.sumService + r.service,
      }), EMPTY)]));
    },
    async reviews(placeId) { return localReviews(placeId); },
    async save(placeId, review) { memory.reviews[placeId] = review; persist(); },
    async view(placeId, reviewId) {
      const k = `${placeId}/${reviewId}`;
      if (reviewId === "me" || memory.seen[k]) return false;
      memory.seen[k] = 1; persist(); return true;
    },
    async visited() { return new Set(Object.keys(memory.visited)); },
    async setVisited(placeId, on) {
      if (on) memory.visited[placeId] = 1; else delete memory.visited[placeId];
      persist();
    },
  };

  // ---------- Firebase ----------
  let ready;
  const listeners = [];
  const connect = () => (ready ??= (async () => {
    // getDocsFromServer: 연결이 끊겼을 때 "후기 없음"으로 잘못 보이지 않게 합니다.
    const load = (n) => import(`https://www.gstatic.com/firebasejs/${VERSION}/firebase-${n}.js`);
    const [app, auth, fs] = await Promise.all(["app", "auth", "firestore"].map(load));
    // 앱 이름을 따로 주면 같은 주소에서 열리는 다른 앱(외출증 등)의 로그인과 섞이지 않습니다.
    const instance = app.initializeApp(cfg, "taste");
    const session = auth.getAuth(instance);
    session.languageCode = "ko";
    await session.authStateReady();
    auth.onAuthStateChanged(session, (user) => listeners.forEach((f) => f(user ? { name: user.displayName || "" } : null)));
    return { auth, fs, session, db: fs.getFirestore(instance) };
  })().catch((e) => { ready = undefined; throw e; }));

  // 구글 로그인 창은 버튼을 눌렀을 때만 띄웁니다.
  async function login() {
    const { auth, session } = await connect();
    if (session.currentUser) return false;
    const google = new auth.GoogleAuthProvider();
    google.setCustomParameters({ prompt: "select_account" }); // 여럿이 쓰는 기기에서 계정을 고를 수 있게
    await auth.signInWithPopup(session, google);
    return true;
  }
  async function member() {
    const c = await connect();
    if (!c.session.currentUser) throw new Error("로그인이 필요해요.");
    return { ...c, uid: c.session.currentUser.uid };
  }
  const cloud = {
    login,
    async logout() { const { auth, session } = await connect(); await auth.signOut(session); },
    onUser(f) { listeners.push(f); connect().catch((e) => console.error(e)); },
    async summaries(ids) {
      const { fs, db } = await connect();
      const out = new Map(ids.map((id) => [id, EMPTY]));
      const chunks = [];
      for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
      const snaps = await Promise.all(chunks.map((c) => fs.getDocsFromServer(fs.query(fs.collection(db, ...ROOT, "places"), fs.where(fs.documentId(), "in", c)))));
      snaps.forEach((s) => s.forEach((d) => out.set(d.id, { ...EMPTY, ...d.data() })));
      return out;
    },
    async reviews(placeId) {
      const { fs, db, session } = await connect();
      const snap = await fs.getDocsFromServer(fs.query(fs.collection(db, ...ROOT, "places", placeId, "reviews"), fs.orderBy("views", "desc"), fs.limit(20)));
      return snap.docs.map((d) => ({ ...d.data(), id: d.id, mine: d.id === session.currentUser?.uid }));
    },
    async save(placeId, { price, taste, service, text }) {
      const { fs, db, uid } = await member();
      const placeRef = fs.doc(db, ...ROOT, "places", placeId);
      const reviewRef = fs.doc(placeRef, "reviews", uid);
      await fs.runTransaction(db, async (tx) => {
        const [place, old] = [await tx.get(placeRef), await tx.get(reviewRef)];
        const p = { ...EMPTY, lastReview: "", ...place.data() };
        const o = old.data() || { price: 0, taste: 0, service: 0, views: 0 };
        tx.set(reviewRef, { price, taste, service, text, views: o.views, createdAt: fs.serverTimestamp() });
        tx.set(placeRef, { ...p, reviewCount: p.reviewCount + (old.exists() ? 0 : 1),
          sumPrice: p.sumPrice + price - o.price, sumTaste: p.sumTaste + taste - o.taste, sumService: p.sumService + service - o.service });
      });
    },
    async view(placeId, reviewId) {
      const { fs, db, uid } = await connect().then((c) => ({ ...c, uid: c.session.currentUser?.uid }));
      if (!uid || uid === reviewId) return false; // 로그인한 사람의 조회만 셈
      const placeRef = fs.doc(db, ...ROOT, "places", placeId);
      const reviewRef = fs.doc(placeRef, "reviews", reviewId);
      const viewerRef = fs.doc(reviewRef, "viewers", uid);
      return fs.runTransaction(db, async (tx) => {
        const [seen, place, review] = [await tx.get(viewerRef), await tx.get(placeRef), await tx.get(reviewRef)];
        if (seen.exists() || !place.exists() || !review.exists()) return false;
        tx.set(viewerRef, { at: fs.serverTimestamp() });
        tx.update(reviewRef, { views: review.data().views + 1 });
        tx.update(placeRef, { viewTotal: place.data().viewTotal + 1, lastReview: reviewId });
        return true;
      });
    },
    async visited() {
      const { fs, db, session } = await connect();
      if (!session.currentUser) return new Set(); // 아직 아무것도 남기지 않은 사람
      const snap = await fs.getDocsFromServer(fs.collection(db, ...ROOT, "users", session.currentUser.uid, "visited"));
      return new Set(snap.docs.map((d) => d.id));
    },
    async setVisited(placeId, on) {
      const { fs, db, uid } = await member();
      const ref = fs.doc(db, ...ROOT, "users", uid, "visited", placeId);
      await (on ? fs.setDoc(ref, { at: fs.serverTimestamp() }) : fs.deleteDoc(ref));
    },
  };

  window.Store = { live, ...(live ? cloud : local) };
})();
