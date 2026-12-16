// 맛집 위치 지도. 카카오맵이 연결되면 실제 지도, 아니면 거리와 방향만 보여 주는 약도
(() => {
  let map, overlays = [];

  function pin(text, className, label, onClick) {
    const b = document.createElement(onClick ? "button" : "span");
    b.className = `pin ${className}`;
    b.textContent = text;
    b.title = label;
    b.setAttribute("aria-label", label);
    if (onClick) { b.type = "button"; b.onclick = onClick; } else b.setAttribute("role", "img");
    return b;
  }

  // pins: [{ place, text, className, label, onClick }]
  async function draw(box, spot, radius, pins) {
    const all = pins.map((p) => ({ place: p.place, node: pin(p.text, p.className, p.label, p.onClick) }));
    const me = pin("나", "me", "찾은 위치");
    if (!window.Places.live) {
      box.classList.add("sketch");
      const ring = (f) => `<circle cx="50" cy="50" r="${46 * f}"/><text x="50" y="${50 - 46 * f + 4}">${Math.round(radius * f)}m</text>`;
      box.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${ring(1)}${ring(0.5)}</svg>`;
      all.forEach(({ place, node }) => {
        const r = (46 * place.distance) / radius;
        node.style.left = `${50 + r * Math.cos(place.angle)}%`;
        node.style.top = `${50 + r * Math.sin(place.angle)}%`;
        box.append(node);
      });
      me.style.left = me.style.top = "50%";
      box.append(me);
      return;
    }
    const maps = await window.Places.sdk();
    const center = new maps.LatLng(spot.lat, spot.lng);
    map ??= new maps.Map(box, { center, level: 5 });
    overlays.forEach((o) => o.setMap(null));
    const bounds = new maps.LatLngBounds();
    const put = (position, content, zIndex) => {
      bounds.extend(position);
      return new maps.CustomOverlay({ map, position, content, zIndex, clickable: true });
    };
    overlays = all.map(({ place, node }) => put(new maps.LatLng(place.lat, place.lng), node, 2));
    overlays.push(put(center, me, 1));
    map.relayout();
    map.setBounds(bounds, 44, 44, 44, 44);
  }

  window.PlaceMap = { draw };
})();
