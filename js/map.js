// 맛집 위치 지도 (카카오맵)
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
  async function draw(box, spot, pins) {
    const all = pins.map((p) => ({ place: p.place, node: pin(p.text, p.className, p.label, p.onClick) }));
    const me = pin("나", "me", "찾은 위치");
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
