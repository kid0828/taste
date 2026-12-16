// 지금 날씨와 시간에 맞는 추천 메뉴 고르기
(() => {
  const { CATEGORIES } = window.APP_DATA;
  const SEOUL = { lat: 37.57, lng: 126.98, name: "서울" };

  // 숫자가 클수록 그 상황에 잘 어울리는 메뉴. 취향대로 바꿔도 됩니다.
  const BY_WEATHER = {
    rain: { tteokbokki: 2, ramen: 2, malatang: 1, donkatsu: 1 },
    snow: { ramen: 2, malatang: 2, tteokbokki: 2 },
    cold: { ramen: 2, malatang: 2, tteokbokki: 1, donkatsu: 1 },
    hot: { dessert: 2, burger: 1, pizza: 1, donkatsu: 1 },
    mild: { chicken: 2, burger: 2, pizza: 2, dessert: 1, tteokbokki: 1, donkatsu: 1 },
  };
  const BY_TIME = {
    아침: { burger: 2, ramen: 1, dessert: 1 },
    점심: { donkatsu: 2, ramen: 2, burger: 1, malatang: 1, pizza: 1 },
    하굣길: { tteokbokki: 2, dessert: 2, burger: 1, chicken: 1 },
    저녁: { malatang: 2, donkatsu: 2, pizza: 2, chicken: 1, ramen: 1, tteokbokki: 1 },
    밤: { chicken: 2, tteokbokki: 2, ramen: 1, pizza: 1 },
  };
  const FEEL = { rain: "비 오는", snow: "눈 오는", cold: "쌀쌀한", hot: "더운", mild: "포근한" };
  const WHY = {
    tteokbokki: "매콤달콤하게 기분 전환", malatang: "얼얼한 국물로 몸 데우기", chicken: "친구랑 나눠 먹기 딱",
    burger: "빠르고 든든하게", pizza: "여럿이 한 판 나누기", donkatsu: "바삭하고 든든한 한 끼",
    ramen: "뜨끈한 국물 한 그릇", dessert: "달콤하게 쉬어 가기",
  };

  const korea = () => new Date(Date.now() + 9 * 3600e3); // UTC 함수로 읽으면 한국 시각
  function timeName(h = korea().getUTCHours()) {
    if (h >= 5 && h < 11) return "아침";
    if (h >= 11 && h < 14) return "점심";
    if (h >= 14 && h < 18) return "하굣길";
    if (h >= 18 && h < 21) return "저녁";
    return "밤";
  }
  function kindOf(code, feels) {
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
    if (code >= 51) return "rain";
    return feels >= 27 ? "hot" : feels <= 10 ? "cold" : "mild";
  }

  // 위치는 소수 첫째 자리(약 10km)로 뭉뚱그려 보냅니다.
  async function now(spot) {
    const at = spot || SEOUL;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${at.lat.toFixed(1)}&longitude=${at.lng.toFixed(1)}&current=temperature_2m,apparent_temperature,weather_code`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) return null;
      const c = (await res.json()).current;
      return { kind: kindOf(c.weather_code, c.apparent_temperature), temp: Math.round(c.temperature_2m), place: at.name };
    } catch { return null; } // 날씨를 못 받으면 시간만으로 추천
  }

  // 어울리는 메뉴 상위 3개를 뽑고, 그중 대표는 날마다 바꿈
  function recommend(weather, time = timeName(), day = Math.floor(korea() / 864e5)) {
    const score = (c) => 2 * ((weather && BY_WEATHER[weather.kind][c.id]) || 0) + (BY_TIME[time][c.id] || 0);
    const top = CATEGORIES.map((c, i) => ({ c, s: score(c), tie: i }))
      .sort((a, b) => b.s - a.s || a.tie - b.tie).slice(0, 3).map((x) => x.c);
    const main = top[day % 3];
    const moment = time;
    return {
      menus: [main, ...top.filter((c) => c !== main)],
      why: (c) => WHY[c.id],
      line: weather
        ? `${weather.place} ${weather.temp < 0 ? `영하 ${-weather.temp}` : weather.temp}도, ${FEEL[weather.kind]} ${moment}에 어울려요`
        : `${moment}에 어울리는 메뉴예요`,
    };
  }

  window.Weather = { now, recommend };
})();
