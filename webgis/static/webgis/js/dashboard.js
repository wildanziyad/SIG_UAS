/* =====================================================================
   Public User Dashboard Script (Read-Only WebGIS)
   Wilayah: Kota Jakarta Selatan (10 Kecamatan, 65 Kelurahan) & Kota Bekasi (11 Kecamatan UMKM)
   Sorotan Default: Kecamatan Pasar Minggu · Kelurahan Jati Padang
   ===================================================================== */
(function () {
  'use strict';

  const DEFAULT_KECAMATAN = 'Pasar Minggu';
  const DEFAULT_KELURAHAN = 'Jati Padang';

  const state = {
    boundaries: null,
    data: null,
    kota: 'Jakarta Selatan',
    level: 'kelurahan',          // Default: Kelurahan Jati Padang
    kecamatan: DEFAULT_KECAMATAN,
    kelurahan: DEFAULT_KELURAHAN,
    q: '',
    kategori: '',
    tipe_pos: '',
    mapMode: 'combined',
    tableLayer: 'coffeeshop',
    activeBasemap: 'esri_street',
    pickingCoords: false,
    deleteTarget: null,
  };

  function isBekasi() {
    return state.kota === 'Kota Bekasi';
  }

  let map, basemaps;
  let boundaryGroup, choroGroup, bufferGroup, nearestGroup, coffeeGroup, fireGroup;
  let coffeeMarkers = {}, fireMarkers = {};
  let chartRegion = null, chartDistance = null;

  function getCsrf() {
    const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function showToast(msg, type = 'success') {
    const w = document.getElementById('toastWrap');
    if (!w) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    w.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function initMap() {
    map = L.map('map', { center: [-6.289, 106.832], zoom: 14 });
    basemaps = {
      esri_street: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri', maxZoom: 19 }),
      esri_topo: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri', maxZoom: 19 }),
      esri_gray: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri', maxZoom: 19 }),
      satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri', maxZoom: 19 }),
    };
    basemaps.esri_street.addTo(map);

    boundaryGroup = L.layerGroup().addTo(map);
    choroGroup = L.layerGroup().addTo(map);
    bufferGroup = L.layerGroup().addTo(map);
    nearestGroup = L.layerGroup().addTo(map);
    coffeeGroup = L.layerGroup().addTo(map);
    fireGroup = L.layerGroup().addTo(map);

    map.on('mousemove', (e) => {
      document.getElementById('statusCoords').textContent =
        `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`;
    });

    map.on('click', async (e) => {
      if (!state.pickingCoords) return;
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      stopPicker();
      document.getElementById('formLat').value = lat;
      document.getElementById('formLng').value = lng;
      try {
        const res = await fetch(`/api/locate-region/?lat=${lat}&lng=${lng}`);
        const info = await res.json();
        if (info.kecamatan) document.getElementById('formKecamatan').value = info.kecamatan;
        if (info.kelurahan) document.getElementById('formKelurahan').value = info.kelurahan;
      } catch (_) {}
      showToast(`Koordinat dipilih (${lat}, ${lng})`);
      document.getElementById('crudModal').classList.add('open');
    });
  }

  function coffeeIcon(kat) {
    let cls = 'pin-coffee';
    if (kat === 'Specialty / Roastery') cls = 'pin-coffee-specialty';
    else if (kat === 'Jaringan / Franchise') cls = 'pin-coffee-chain';
    else if (kat === 'Kedai Kopi Lokal') cls = 'pin-coffee-local';
    return L.divIcon({
      className: '',
      html: `<div class="custom-pin ${cls}" style="width:28px;height:28px;">☕</div>`,
      iconSize: [28, 28], iconAnchor: [14, 14], popupAnchor: [0, -14],
    });
  }

  function fireIcon(tipe) {
    let cls = 'pin-fire', sz = 30;
    if (tipe === 'Kantor Suku Dinas') { cls = 'pin-fire-sudin'; sz = 35; }
    else if (tipe === 'Kantor Sektor') { cls = 'pin-fire-sektor'; sz = 33; }
    return L.divIcon({
      className: '',
      html: `<div class="custom-pin ${cls}" style="width:${sz}px;height:${sz}px;">🚒</div>`,
      iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2], popupAnchor: [0, -sz / 2],
    });
  }

  async function loadBoundaries() {
    const res = await fetch('/api/boundaries/?kota=' + encodeURIComponent(state.kota));
    state.boundaries = await res.json();
    populateKecamatanOptions();
    populateKelurahanOptions(state.kecamatan);
    syncRegionControls();
  }

  function populateKecamatanOptions() {
    const sel = document.getElementById('filterKecamatan');
    if (!sel || !state.boundaries || !state.boundaries.regions_tree) return;
    const names = Object.keys(state.boundaries.regions_tree).sort((a, b) => a.localeCompare(b, 'id'));
    sel.innerHTML = `<option value="">Semua Kecamatan (${names.length})</option>` +
      names.map((n) => `<option value="${esc(n)}">Kec. ${esc(n)}</option>`).join('');
    sel.value = state.kecamatan || '';
  }

  function populateKelurahanOptions(kecName) {
    const sel = document.getElementById('filterKelurahan');
    if (!sel || !state.boundaries || !state.boundaries.regions_tree) return;
    const tree = state.boundaries.regions_tree;
    if (!kecName || !tree[kecName]) {
      const totalKel = Object.values(tree).reduce((sum, list) => sum + list.length, 0);
      sel.innerHTML = `<option value="">Semua Kelurahan${kecName ? '' : ` (${totalKel})`}</option>`;
      sel.value = '';
      sel.disabled = !kecName;
      return;
    }
    const list = tree[kecName];
    sel.disabled = false;
    sel.innerHTML = `<option value="">Semua Kelurahan (${list.length})</option>` +
      list.map((item) => {
        const cnt = (item.coffee_count || 0) + (item.fire_count || 0);
        const suffix = cnt > 0 ? ` (${cnt})` : '';
        return `<option value="${esc(item.name)}">Kel. ${esc(item.name)}${suffix}</option>`;
      }).join('');
    sel.value = state.kelurahan || '';
  }

  function syncRegionControls() {
    const kotaSel = document.getElementById('filterKota');
    const kecSel = document.getElementById('filterKecamatan');
    const kelSel = document.getElementById('filterKelurahan');
    if (kotaSel) kotaSel.value = state.kota;
    if (kecSel) kecSel.value = state.kecamatan || '';
    if (kelSel) {
      kelSel.value = state.kelurahan || '';
      kelSel.style.display = isBekasi() ? 'none' : '';
    }

    const tipePosSel = document.getElementById('filterTipePos');
    if (tipePosSel) tipePosSel.style.display = isBekasi() ? 'none' : '';
    const regionTabs = document.querySelector('.region-tabs');
    if (regionTabs) regionTabs.style.display = isBekasi() ? 'none' : '';

    const addFireHero = document.getElementById('btnAddFireHero');
    const addFireTbl = document.getElementById('btnAddFireTable');
    if (addFireHero) addFireHero.style.display = isBekasi() ? 'none' : '';
    if (addFireTbl) addFireTbl.style.display = isBekasi() ? 'none' : '';
    const miniTabFire = document.getElementById('miniTabFire');
    const fullTabFire = document.getElementById('fullTabFire');
    if (miniTabFire) miniTabFire.style.display = isBekasi() ? 'none' : '';
    if (fullTabFire) fullTabFire.style.display = isBekasi() ? 'none' : '';

    const heroSel = document.getElementById('heroRegionSelect');
    const isDefaultKota = !isBekasi() && !state.kecamatan && !state.kelurahan;
    const isDefaultKec = !isBekasi() && state.kecamatan === DEFAULT_KECAMATAN && !state.kelurahan;
    const isDefaultKel = !isBekasi() && state.kecamatan === DEFAULT_KECAMATAN && state.kelurahan === DEFAULT_KELURAHAN;
    if (heroSel) {
      heroSel.style.display = isBekasi() ? 'none' : '';
      if (isDefaultKota) heroSel.value = 'kota';
      else if (isDefaultKec) heroSel.value = 'kecamatan';
      else if (isDefaultKel) heroSel.value = 'kelurahan';
    }
    document.querySelectorAll('.region-tab-btn').forEach((b) => {
      const lvl = b.dataset.level;
      const active = (lvl === 'kota' && isDefaultKota) ||
        (lvl === 'kecamatan' && isDefaultKec) ||
        (lvl === 'kelurahan' && isDefaultKel);
      b.classList.toggle('active', active);
    });
  }

  async function loadData(shouldZoom = false) {
    const params = new URLSearchParams({ kota: state.kota, level: state.level });
    if (state.kecamatan) params.set('kecamatan', state.kecamatan);
    if (!isBekasi() && state.kelurahan) params.set('kelurahan', state.kelurahan);
    if (state.kategori) params.set('kategori', state.kategori);
    if (!isBekasi() && state.tipe_pos) params.set('tipe_pos', state.tipe_pos);
    if (state.q) params.set('q', state.q);

    const res = await fetch('/api/dashboard-data/?' + params.toString());
    state.data = await res.json();

    renderKPIs();
    renderBoundaries();
    renderMarkers();
    renderCharts();
    renderTables();
    updateStatusAndLegend();
    if (shouldZoom) zoomToLevel();
  }

  function renderKPIs() {
    const k = state.data.analytics.kpi;
    if (isBekasi()) {
      document.getElementById('kpiTotalCoffee').textContent = k.total_coffee;
      document.getElementById('kpiSubCoffee').textContent =
        `UMKM Bekasi · 11 Kecamatan (${k.bekasi_total} total terverifikasi)`;
      document.getElementById('kpiTotalFire').textContent = k.order_online_count ?? '—';
      document.getElementById('kpiSubFire').textContent =
        `UMKM mendukung Order Online (dari ${k.total_coffee} lokasi)`;
      document.getElementById('kpiAvgDist').textContent = k.franchise_count ?? '—';
      document.getElementById('kpiSubDist').textContent =
        `Jaringan / Franchise (${k.total_coffee - (k.franchise_count || 0)} independen)`;
      document.getElementById('kpiAvgRating').textContent = k.avg_rating ? `${k.avg_rating} ★` : '—';
      document.getElementById('kpiSubRating').textContent = k.rated_count
        ? `Dari ${k.rated_count} UMKM Bekasi berating`
        : 'Survei UMKM Bekasi';
      document.getElementById('vividRegionLabel').textContent = state.kecamatan ? `Kec. ${state.kecamatan}` : 'Kota Bekasi';
      document.getElementById('miniCntCoffee').textContent = k.total_coffee;
      document.getElementById('miniCntFire').textContent = 0;
      document.getElementById('fullCntCoffee').textContent = k.total_coffee;
      document.getElementById('fullCntFire').textContent = 0;
      return;
    }

    document.getElementById('kpiTotalCoffee').textContent = k.total_coffee;
    document.getElementById('kpiSubCoffee').textContent =
      `Jakarta Selatan: ${k.kota_coffee} · Pasar Minggu: ${k.pasarminggu_coffee} · Jati Padang: ${k.jatipadang_coffee}`;

    document.getElementById('kpiTotalFire').textContent = k.total_fire;
    document.getElementById('kpiSubFire').textContent =
      `Jakarta Selatan: ${k.kota_fire} · Pasar Minggu: ${k.pasarminggu_fire} · Jati Padang: ${k.jatipadang_fire}`;

    document.getElementById('kpiAvgDist').textContent = k.total_coffee ? `${k.avg_nearest_km} km` : '—';
    document.getElementById('kpiSubDist').textContent = k.total_coffee
      ? `${k.pct_within_1500m}% dalam radius ≤ 1.5 km · ${k.pct_within_3km}% ≤ 3 km`
      : 'Tidak ada data pada filter ini';

    document.getElementById('kpiAvgRating').textContent = k.avg_rating ? `${k.avg_rating} ★` : '—';
    document.getElementById('kpiSubRating').textContent = k.rated_count
      ? `Dari ${k.rated_count} lokasi terverifikasi rating Google Maps`
      : 'Data OpenStreetMap';

    let vividLabel = 'Kota Jakarta Selatan';
    if (state.kelurahan) vividLabel = `Kel. ${state.kelurahan}`;
    else if (state.kecamatan) vividLabel = `Kec. ${state.kecamatan}`;
    document.getElementById('vividRegionLabel').textContent = vividLabel;

    document.getElementById('cntKota').textContent = k.kota_coffee + k.kota_fire;
    document.getElementById('cntKec').textContent = k.pasarminggu_coffee + k.pasarminggu_fire;
    document.getElementById('cntKel').textContent = k.jatipadang_coffee + k.jatipadang_fire;

    document.getElementById('miniCntCoffee').textContent = k.total_coffee;
    document.getElementById('miniCntFire').textContent = k.total_fire;
    document.getElementById('fullCntCoffee').textContent = k.total_coffee;
    document.getElementById('fullCntFire').textContent = k.total_fire;
  }

  function getChoroColor(total) {
    if (total >= 30) return '#9a3412';
    if (total >= 15) return '#c2410c';
    if (total >= 8) return '#ea580c';
    if (total >= 3) return '#fb923c';
    if (total >= 1) return '#fdba74';
    return '#ffedd5';
  }

  function renderBoundaries() {
    boundaryGroup.clearLayers();
    choroGroup.clearLayers();
    if (!state.boundaries) return;

    const showB = document.getElementById('toggleBoundaries').checked;
    const isChoro = state.mapMode === 'choropleth';
    const selKec = (state.kecamatan || '').toLowerCase();
    const selKel = (state.kelurahan || '').toLowerCase();

    if (isChoro) {
      const targetLayer = state.kecamatan ? state.boundaries.kelurahan : state.boundaries.kecamatan;
      const targetLabel = state.kecamatan ? 'Kelurahan' : 'Kecamatan';
      L.geoJSON(targetLayer, {
        style: (feat) => {
          const p = feat.properties || {};
          const total = p.total_count ?? ((p.coffee_count || 0) + (p.fire_count || 0));
          const isSelected = (state.kecamatan && (p.name || '').toLowerCase() === selKel) ||
            (!state.kecamatan && (p.name || '').toLowerCase() === selKec);
          const inSelectedKec = !state.kecamatan || (p.kecamatan || '').toLowerCase() === selKec;
          return {
            fillColor: getChoroColor(total),
            fillOpacity: inSelectedKec ? (isSelected ? 0.68 : 0.45) : 0.14,
            color: isSelected ? '#431407' : '#ffffff',
            weight: isSelected ? 2.6 : 1.3,
          };
        },
        onEachFeature: (feat, layer) => {
          const p = feat.properties;
          layer.bindTooltip(
            `<strong>${targetLabel} ${esc(p.name)}</strong>${p.kecamatan && targetLabel === 'Kelurahan' ? `<br><span style="font-size:0.75rem;color:#475569">Kec. ${esc(p.kecamatan)}</span>` : ''}<br>☕ Coffee Shop: <b>${p.coffee_count || 0}</b><br>🚒 Pos Damkar: <b>${p.fire_count || 0}</b>`,
            { sticky: true }
          );
          layer.on('click', () => {
            if (targetLabel === 'Kecamatan') {
              state.kecamatan = p.name;
              state.kelurahan = '';
              state.level = 'kecamatan';
              populateKelurahanOptions(p.name);
              syncRegionControls();
              loadData(true);
            } else {
              state.kecamatan = p.kecamatan || state.kecamatan;
              state.kelurahan = p.name;
              state.level = 'kelurahan';
              populateKelurahanOptions(state.kecamatan);
              syncRegionControls();
              loadData(true);
            }
          });
        },
      }).addTo(choroGroup);
    }

    if (!showB) return;

    // 1. Kota Jakarta Selatan
    L.geoJSON(state.boundaries.kota, {
      interactive: false,
      style: {
        color: (!selKec && !selKel) ? '#ea580c' : '#a8a29e',
        weight: (!selKec && !selKel) ? 2.8 : 1.5,
        dashArray: (!selKec && !selKel) ? '' : '6, 4',
        fillColor: '#f97316',
        fillOpacity: isChoro ? 0 : ((!selKec && !selKel) ? 0.05 : 0.01),
      },
    }).addTo(boundaryGroup);

    // 2. Seluruh Kecamatan Jakarta Selatan (sorotan aktif & default Pasar Minggu)
    L.geoJSON(state.boundaries.kecamatan, {
      interactive: false,
      style: (feat) => {
        const name = (feat.properties?.name || '').toLowerCase();
        const isSel = selKec && name === selKec;
        const isFocus = feat.properties?.is_focus;
        return {
          color: isSel ? '#ea580c' : (isFocus ? '#f97316' : '#cbd5e1'),
          weight: isSel ? 3 : (isFocus ? 2 : 1.1),
          fillColor: isSel ? '#fb923c' : '#fdba74',
          fillOpacity: isChoro ? 0 : (isSel && !selKel ? 0.09 : (isFocus ? 0.025 : 0)),
        };
      },
    }).addTo(boundaryGroup);

    // 3. Kelurahan aktif (atau seluruh kelurahan di dalam kecamatan terpilih / sorotan Jati Padang)
    L.geoJSON(state.boundaries.kelurahan, {
      interactive: false,
      filter: (feat) => {
        const p = feat.properties || {};
        if (selKel) return (p.name || '').toLowerCase() === selKel && (!selKec || (p.kecamatan || '').toLowerCase() === selKec);
        if (selKec) return (p.kecamatan || '').toLowerCase() === selKec;
        return Boolean(p.is_focus);
      },
      style: (feat) => {
        const p = feat.properties || {};
        const isSel = selKel && (p.name || '').toLowerCase() === selKel;
        return {
          color: isSel || p.is_focus ? '#9a3412' : '#c2410c',
          weight: isSel ? 3.2 : (p.is_focus ? 2.2 : 1.4),
          fillColor: '#ea580c',
          fillOpacity: isChoro ? 0 : (isSel ? 0.14 : (p.is_focus ? 0.06 : 0.03)),
        };
      },
    }).addTo(boundaryGroup);
  }

  function renderMarkers() {
    coffeeGroup.clearLayers();
    fireGroup.clearLayers();
    bufferGroup.clearLayers();
    coffeeMarkers = {};
    fireMarkers = {};

    const showCoffee = state.mapMode !== 'fire';
    const showFire = state.mapMode !== 'coffee';
    const showBuf = document.getElementById('toggleBuffer').checked || state.mapMode === 'fire';

    if (showFire && showBuf) {
      state.data.firestations.features.forEach((f) => {
        const [lng, lat] = f.geometry.coordinates;
        L.circle([lat, lng], {
          radius: 1500, color: '#ef4444', weight: 1.3, dashArray: '4,4',
          fillColor: '#ef4444', fillOpacity: 0.09, interactive: false,
        }).addTo(bufferGroup);
      });
    }

    if (showCoffee) {
      state.data.coffeeshops.features.forEach((f) => {
        const p = f.properties;
        const [lng, lat] = f.geometry.coordinates;
        const m = L.marker([lat, lng], { icon: coffeeIcon(p.kategori) });
        m.bindPopup(buildCoffeePopup(p), { maxWidth: 310 });
        m.addTo(coffeeGroup);
        coffeeMarkers[p.id] = m;
      });
    }

    if (showFire) {
      state.data.firestations.features.forEach((f) => {
        const p = f.properties;
        const [lng, lat] = f.geometry.coordinates;
        const m = L.marker([lat, lng], { icon: fireIcon(p.tipe_pos), zIndexOffset: 300 });
        m.bindPopup(buildFirePopup(p), { maxWidth: 310 });
        m.addTo(fireGroup);
        fireMarkers[p.id] = m;
      });
    }
  }

  function buildCoffeePopup(p) {
    if (p.layer === 'umkm_bekasi') {
      const ratingTxt = p.rating ? `<strong>⭐ ${p.rating}</strong> (${p.jumlah_ulasan} ulasan)` : 'Belum ada rating';
      const safeName = esc(p.nama).replace(/'/g, "\\'");
      return `
        <div>
          <div class="popup-head coffee">
            <div class="popup-badge">☕ ${esc(p.afiliasi_franchise || p.kategori)}</div>
            <div class="popup-title">${esc(p.nama)}</div>
          </div>
          <div class="popup-body">
            <div>⭐ ${ratingTxt}</div>
            <div>🏘️ Kec. <b>${esc(p.kecamatan)}</b>, Kota Bekasi</div>
            ${p.range_harga ? `<div>💰 ${esc(p.range_harga)}</div>` : ''}
            ${p.jenis_jalan ? `<div>🛣️ ${esc(p.jenis_jalan)}</div>` : ''}
            <div>🛵 Order Online: <b>${esc(p.order_online || '-')}</b></div>
            <div class="mono" style="font-size:0.75rem;color:#64748b">${p.latitude}, ${p.longitude}</div>
          </div>
        </div>`;
    }
    const nf = p.nearest_fire;
    const ratingTxt = p.rating ? `<strong>⭐ ${p.rating}</strong> (${p.jumlah_ulasan} ulasan)` : 'Belum ada rating';
    const spatial = nf ? `
      <div class="popup-spatial">
        <strong>🚒 Pos Damkar Terdekat:</strong><br>
        ${esc(nf.nama)}<br>
        Jarak: <b>${nf.distance_km} km</b> (${nf.distance_m} m) · Est. ~<b>${nf.est_minutes} mnt</b>
        <div style="margin-top:0.35rem;">
          <button class="btn btn-vivid btn-sm" onclick="window.__drawNearest(${p.latitude},${p.longitude},${nf.latitude},${nf.longitude},'${esc(p.nama).replace(/'/g,"\\'")}','${esc(nf.nama).replace(/'/g,"\\'")}',${nf.distance_km})">
            📐 Tampilkan Garis Jarak
          </button>
        </div>
      </div>` : '';
    return `
      <div>
        <div class="popup-head coffee">
          <div class="popup-badge">☕ ${esc(p.kategori)}</div>
          <div class="popup-title">${esc(p.nama)}</div>
        </div>
        <div class="popup-body">
          <div>⭐ ${ratingTxt}</div>
          <div>📍 ${esc(p.alamat)}</div>
          <div>🏘️ Kel. <b>${esc(p.kelurahan)}</b>, Kec. <b>${esc(p.kecamatan)}</b></div>
          <div>🕒 ${esc(p.jam_operasional || '-')}</div>
          <div class="mono" style="font-size:0.75rem;color:#64748b">${p.latitude}, ${p.longitude}</div>
          ${spatial}
        </div>
      </div>`;
  }

  function buildFirePopup(p) {
    return `
      <div>
        <div class="popup-head fire">
          <div class="popup-badge">🚒 ${esc(p.tipe_pos)}</div>
          <div class="popup-title">${esc(p.nama)}</div>
        </div>
        <div class="popup-body">
          <div>🏛️ <b>${esc(p.sektor)}</b></div>
          <div>📍 ${esc(p.alamat)}</div>
          <div>🏘️ Kel. <b>${esc(p.kelurahan)}</b>, Kec. <b>${esc(p.kecamatan)}</b></div>
          <div>📞 Darurat: <b>${esc(p.nomor_darurat)}</b> · Telp: ${esc(p.call_center)}</div>
          <div>🕒 ${esc(p.jam_operasional)}</div>
          <div class="popup-spatial fire-box">
            <strong>📊 Cakupan Layanan:</strong><br>
            ☕ <b>${p.coffee_within_1500m}</b> Coffee Shop dalam ≤ 1.5 km<br>
            ☕ <b>${p.coffee_within_3000m}</b> Coffee Shop dalam ≤ 3.0 km
          </div>
          <div style="font-size:0.74rem;color:#64748b">📚 ${esc(p.sumber_data)}</div>
        </div>
      </div>`;
  }

  window.__drawNearest = function (lat1, lng1, lat2, lng2, cName, fName, dKm) {
    nearestGroup.clearLayers();
    const line = L.polyline([[lat1, lng1], [lat2, lng2]], {
      color: '#4f46e5', weight: 3.5, dashArray: '8, 6',
    }).addTo(nearestGroup);
    line.bindTooltip(`📐 ${cName} → ${fName}: ${dKm} km`, { permanent: true, direction: 'center' });
    map.fitBounds(line.getBounds().pad(0.35));
    document.getElementById('btnClearNearestLine').style.display = 'inline-flex';
  };

  function zoomToLevel() {
    if (!state.boundaries) return;
    let feat = null;
    const selKec = (state.kecamatan || '').toLowerCase();
    const selKel = (state.kelurahan || '').toLowerCase();

    if (selKel) {
      feat = state.boundaries.kelurahan.features.find(
        (f) => (f.properties?.name || '').toLowerCase() === selKel &&
          (!selKec || (f.properties?.kecamatan || '').toLowerCase() === selKec)
      );
    } else if (selKec) {
      feat = state.boundaries.kecamatan.features.find(
        (f) => (f.properties?.name || '').toLowerCase() === selKec
      );
    }
    if (!feat) feat = state.boundaries.kota.features[0];

    if (feat && feat.properties.bbox) {
      const [minLng, minLat, maxLng, maxLat] = feat.properties.bbox;
      map.fitBounds([[minLat, minLng], [maxLat, maxLng]], {
        padding: [26, 26],
        maxZoom: selKel ? 15 : (selKec ? 13 : 12),
      });
    }
  }

  function updateStatusAndLegend() {
    let statusHtml = isBekasi()
      ? 'Wilayah Aktif: <strong>Kota Bekasi (11 Kecamatan · UMKM)</strong>'
      : 'Wilayah Aktif: <strong>Kota Administrasi Jakarta Selatan</strong>';
    if (isBekasi() && state.kecamatan) {
      statusHtml = `Wilayah Aktif: <strong>Kecamatan ${esc(state.kecamatan)} · Kota Bekasi (UMKM)</strong>`;
    } else if (!isBekasi() && state.kelurahan) {
      statusHtml = `Wilayah Aktif: <strong>Kelurahan ${esc(state.kelurahan)} · Kecamatan ${esc(state.kecamatan)} · Kota Jakarta Selatan</strong>`;
    } else if (!isBekasi() && state.kecamatan) {
      statusHtml = `Wilayah Aktif: <strong>Kecamatan ${esc(state.kecamatan)} · Kota Jakarta Selatan</strong>`;
    }
    document.getElementById('statusRegionText').innerHTML = statusHtml;

    const leg = document.getElementById('mapLegend');
    if (state.mapMode === 'choropleth') {
      const choroTitle = isBekasi()
        ? 'Legenda Choropleth (11 Kecamatan Bekasi)'
        : `Legenda Choropleth (${state.kecamatan ? 'Kelurahan' : 'Kecamatan'})`;
      leg.innerHTML = `
        <h4>${choroTitle}</h4>
        <div class="legend-row"><span class="swatch" style="background:#9a3412;border-radius:3px"></span> ≥ 30 Lokasi</div>
        <div class="legend-row"><span class="swatch" style="background:#c2410c;border-radius:3px"></span> 15 - 29 Lokasi</div>
        <div class="legend-row"><span class="swatch" style="background:#ea580c;border-radius:3px"></span> 8 - 14 Lokasi</div>
        <div class="legend-row"><span class="swatch" style="background:#fb923c;border-radius:3px"></span> 3 - 7 Lokasi</div>
        <div class="legend-row"><span class="swatch" style="background:#fdba74;border-radius:3px"></span> 1 - 2 Lokasi</div>
        <div class="legend-row"><span class="swatch" style="background:#ffedd5;border:1px solid #fed7aa;border-radius:3px"></span> 0 Lokasi</div>
      `;
    } else if (isBekasi()) {
      leg.innerHTML = `
        <h4>Legenda Peta (UMKM Bekasi)</h4>
        <div class="legend-row"><span class="swatch" style="background:#d97706"></span> Kafe Independen / Lokal</div>
        <div class="legend-row"><span class="swatch" style="background:#0284c7"></span> Jaringan / Franchise</div>
        <div class="legend-row"><span class="swatch" style="background:#7c3aed"></span> Specialty / Roastery</div>
        <div class="legend-row"><span class="swatch" style="background:rgba(234,88,12,0.16);border:2px solid #9a3412;border-radius:3px"></span> Batas Kecamatan Bekasi</div>
      `;
    } else if (state.mapMode === 'fire') {
      leg.innerHTML = `
        <h4>Legenda Pos Damkar</h4>
        <div class="legend-row"><span class="swatch" style="background:#b91c1c;border:2px solid #facc15;width:12px;height:12px"></span> Kantor Sudin / Sektor</div>
        <div class="legend-row"><span class="swatch" style="background:#ef4444"></span> Pos Pemadam Kebakaran</div>
        <div class="legend-row"><span class="swatch" style="background:rgba(239,68,68,0.2);border:1px dashed #ef4444"></span> Radius Respons 1.5 km</div>
      `;
    } else {
      leg.innerHTML = `
        <h4>Legenda Peta</h4>
        <div class="legend-row"><span class="swatch" style="background:#d97706"></span> Coffee Shop (Kafe / Franchise)</div>
        <div class="legend-row"><span class="swatch" style="background:#7c3aed"></span> Specialty / Roastery</div>
        <div class="legend-row"><span class="swatch" style="background:#dc2626;border:2px solid #facc15;width:12px;height:12px"></span> Kantor Sudin / Sektor Damkar</div>
        <div class="legend-row"><span class="swatch" style="background:#ef4444"></span> Pos Pemadam Kebakaran</div>
        <div class="legend-row"><span class="swatch" style="background:rgba(79,70,229,0.2);border:2px solid #312e81;border-radius:3px"></span> Batas Wilayah Administrasi</div>
      `;
    }
  }

  function renderCharts() {
    const a = state.data.analytics;
    const regTitleEl = document.getElementById('chartRegionTitle');
    const distTitleEl = document.getElementById('chartDistanceTitle');
    if (regTitleEl) {
      regTitleEl.textContent = isBekasi()
        ? 'Perbandingan 11 Kecamatan (Kota Bekasi)'
        : 'Perbandingan 3 Tingkat Wilayah';
    }
    if (distTitleEl) {
      distTitleEl.textContent = isBekasi()
        ? 'Top Afiliasi Franchise UMKM Bekasi'
        : 'Jarak Coffee Shop ke Pos Damkar Terdekat';
    }
    const regionDatasets = isBekasi()
      ? [{ label: 'UMKM Bekasi', data: a.by_region.map((r) => r.coffee_count), backgroundColor: '#ea580c', borderRadius: 6 }]
      : [
          { label: 'Coffee Shop', data: a.by_region.map((r) => r.coffee_count), backgroundColor: '#ea580c', borderRadius: 6 },
          { label: 'Pos Damkar', data: a.by_region.map((r) => r.fire_count), backgroundColor: '#dc2626', borderRadius: 6 },
        ];
    if (chartRegion) chartRegion.destroy();
    chartRegion = new Chart(document.getElementById('chartRegion'), {
      type: 'bar',
      data: {
        labels: a.by_region.map((r) => r.name),
        datasets: regionDatasets,
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11, weight: '600' } } } },
        scales: { x: { grid: { display: false }, ticks: { font: { size: 10.5 } } }, y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });

    const dEntries = Object.entries(a.distance_buckets);
    if (chartDistance) chartDistance.destroy();
    chartDistance = new Chart(document.getElementById('chartDistance'), {
      type: 'bar',
      data: {
        labels: dEntries.map((e) => e[0]),
        datasets: [{
          label: isBekasi() ? 'Jumlah UMKM' : 'Coffee Shop',
          data: dEntries.map((e) => e[1]),
          backgroundColor: ['#10b981', '#f59e0b', '#ea580c', '#dc2626', '#7c3aed', '#0ea5e9'],
          borderRadius: 6,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { grid: { display: false }, ticks: { font: { size: 10.5 } } }, y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  }

  function buildTableRows(layer, queryStr) {
    const q = (queryStr || '').trim().toLowerCase();
    if (layer === 'coffeeshop') {
      if (isBekasi()) {
        const rows = state.data.coffeeshops.features.map((f) => f.properties)
          .filter((p) => !q || `${p.nama} ${p.afiliasi_franchise} ${p.kecamatan} ${p.range_harga} ${p.jenis_jalan}`.toLowerCase().includes(q));
        const head = `<tr><th>Nama UMKM</th><th>Kecamatan</th><th>Franchise / Kategori</th><th>Order Online</th><th>Rating</th><th>FOKUS PETA</th></tr>`;
        const body = rows.length ? rows.map((p) => `
          <tr>
            <td onclick="window.__focusOnMap('coffeeshop', ${p.id})"><strong>${esc(p.nama)}</strong><br><span style="font-size:0.78rem;color:#64748b">${esc(p.range_harga || p.alamat).slice(0, 62)}</span></td>
            <td>${esc(p.kecamatan)}<br><span style="font-size:0.75rem;color:#64748b">Kota Bekasi</span></td>
            <td><span class="pastel-pill pastel-indigo">${esc(p.afiliasi_franchise || p.kategori)}</span></td>
            <td><span class="pastel-pill ${(p.order_online || '').toLowerCase() === 'ya' ? 'pastel-mint' : 'pastel-pink'}">${esc(p.order_online || '-')}</span></td>
            <td>${p.rating ? `<strong>⭐ ${p.rating}</strong>` : '—'}</td>
            <td>
              <div class="action-cell">
                <button class="btn btn-soft btn-sm" onclick="window.__focusOnMap('coffeeshop', ${p.id})" title="Lihat di Peta">📍 Fokus</button>
              </div>
            </td>
          </tr>`).join('')
          : '<tr><td colspan="6" style="text-align:center;padding:1.8rem;color:#64748b">Tidak ada data UMKM Bekasi ditemukan.</td></tr>';
        return { head, body };
      }
      const rows = state.data.coffeeshops.features.map((f) => f.properties)
        .filter((p) => !q || `${p.nama} ${p.kelurahan} ${p.kecamatan} ${p.alamat} ${p.kategori}`.toLowerCase().includes(q));
      const head = `<tr><th>Nama Coffee Shop</th><th>Wilayah</th><th>Kategori</th><th>Damkar Terdekat</th><th>Rating</th><th>FOKUS PETA</th></tr>`;
      const body = rows.length ? rows.map((p) => `
        <tr>
          <td onclick="window.__focusOnMap('coffeeshop', ${p.id})"><strong>${esc(p.nama)}</strong><br><span style="font-size:0.8rem;color:#64748b">${esc(p.alamat).slice(0, 62)}</span></td>
          <td>${esc(p.kelurahan)}<br><span style="font-size:0.78rem;color:#64748b">${esc(p.kecamatan)}</span></td>
          <td><span class="pastel-pill pastel-indigo">${esc(p.kategori)}</span></td>
          <td>${p.nearest_fire ? `<span class="pastel-pill ${p.nearest_fire.distance_km <= 1.5 ? 'pastel-mint' : 'pastel-pink'}">${p.nearest_fire.distance_km} km</span>` : '—'}</td>
          <td>${p.rating ? `<strong>⭐ ${p.rating}</strong>` : '—'}</td>
          <td>
            <div class="action-cell">
              <button class="btn btn-soft btn-sm" onclick="window.__focusOnMap('coffeeshop', ${p.id})" title="Lihat di Peta">📍 Fokus</button>
            </div>
          </td>
        </tr>`).join('')
        : '<tr><td colspan="6" style="text-align:center;padding:1.8rem;color:#64748b">Tidak ada data ditemukan.</td></tr>';
      return { head, body };
    } else {
      const rows = state.data.firestations.features.map((f) => f.properties)
        .filter((p) => !q || `${p.nama} ${p.sektor} ${p.kelurahan} ${p.kecamatan} ${p.alamat}`.toLowerCase().includes(q));
      const head = `<tr><th>Nama Pos / Sektor</th><th>Wilayah</th><th>Tipe Pos</th><th>Cakupan ≤1.5 km</th><th>Darurat</th><th>FOKUS PETA</th></tr>`;
      const body = rows.length ? rows.map((p) => `
        <tr>
          <td onclick="window.__focusOnMap('firestation', ${p.id})"><strong>${esc(p.nama)}</strong><br><span style="font-size:0.8rem;color:#64748b">${esc(p.alamat).slice(0, 62)}</span></td>
          <td>${esc(p.kelurahan)}<br><span style="font-size:0.78rem;color:#64748b">${esc(p.kecamatan)}</span></td>
          <td><span class="pastel-pill pastel-red">${esc(p.tipe_pos)}</span></td>
          <td><span class="pastel-pill pastel-mint">${p.coffee_within_1500m} kafe</span></td>
          <td><span class="pastel-pill pastel-pink">${esc(p.nomor_darurat)}</span></td>
          <td>
            <div class="action-cell">
              <button class="btn btn-soft btn-sm" onclick="window.__focusOnMap('firestation', ${p.id})" title="Lihat di Peta">📍 Fokus</button>
            </div>
          </td>
        </tr>`).join('')
        : '<tr><td colspan="6" style="text-align:center;padding:1.8rem;color:#64748b">Tidak ada data ditemukan.</td></tr>';
      return { head, body };
    }
  }

  // ==================== DASHBOARD CRUD FUNCTIONS ====================
  function openCreateModal(layer) {
    const actualLayer = (layer === 'coffeeshop' && isBekasi()) ? 'umkm_bekasi' : layer;
    document.getElementById('crudForm').reset();
    document.getElementById('formLayer').value = actualLayer;
    document.getElementById('formId').value = '';
    const isU = actualLayer === 'umkm_bekasi';
    const isC = actualLayer === 'coffeeshop' || isU;
    document.getElementById('crudModalTitle').textContent = isU
      ? '☕ Tambah UMKM Bekasi Baru'
      : (actualLayer === 'coffeeshop' ? '☕ Tambah Coffee Shop Baru' : '🚒 Tambah Pos Pemadam Kebakaran Baru');
    document.getElementById('coffeeFields').style.display = isC ? 'grid' : 'none';
    const umkmEl = document.getElementById('umkmFields');
    if (umkmEl) umkmEl.style.display = isU ? 'grid' : 'none';
    document.getElementById('fireFields').style.display = isC ? 'none' : 'grid';
    document.getElementById('formLat').value = isU ? -6.261500 : -6.288500;
    document.getElementById('formLng').value = isU ? 106.989600 : 106.831500;
    document.getElementById('formKecamatan').value = state.kecamatan || (isU ? 'Bekasi Selatan' : DEFAULT_KECAMATAN);
    document.getElementById('formKelurahan').value = isU ? '' : (state.kelurahan || DEFAULT_KELURAHAN);
    document.getElementById('formSumber').value = isU
      ? 'Input Dashboard UMKM Bekasi'
      : (actualLayer === 'coffeeshop' ? 'Google Maps / Input Dashboard' : 'pemadam.jakarta.go.id (Sudin Gulkarmat Jakarta Selatan)');
    if (isC) document.getElementById('formJam').value = '08.00 - 22.00';
    else {
      document.getElementById('formSektor').value = 'Sektor Pasar Minggu';
      document.getElementById('formCallCenter').value = '021-7694519';
      document.getElementById('formDarurat').value = '112';
    }
    document.getElementById('crudModal').classList.add('open');
  }

  window.__openEdit = async function (layer, id) {
    const url = layer === 'umkm_bekasi'
      ? `/api/umkm-bekasi/${id}/`
      : (layer === 'coffeeshop' ? `/api/coffeeshops/${id}/` : `/api/firestations/${id}/`);
    try {
      const res = await fetch(url);
      const { data: d } = await res.json();
      const isU = layer === 'umkm_bekasi';
      const isC = layer === 'coffeeshop' || isU;
      document.getElementById('formLayer').value = layer;
      document.getElementById('formId').value = d.id;
      document.getElementById('crudModalTitle').textContent = isU
        ? `✏️ Edit UMKM Bekasi: ${d.nama}`
        : (layer === 'coffeeshop' ? `✏️ Edit Coffee Shop: ${d.nama}` : `✏️ Edit Pos Damkar: ${d.nama}`);
      document.getElementById('coffeeFields').style.display = isC ? 'grid' : 'none';
      const umkmEl = document.getElementById('umkmFields');
      if (umkmEl) umkmEl.style.display = isU ? 'grid' : 'none';
      document.getElementById('fireFields').style.display = isC ? 'none' : 'grid';
      document.getElementById('formNama').value = d.nama;
      document.getElementById('formLat').value = d.latitude;
      document.getElementById('formLng').value = d.longitude;
      document.getElementById('formKecamatan').value = d.kecamatan;
      document.getElementById('formKelurahan').value = d.kelurahan || '';
      document.getElementById('formAlamat').value = d.alamat || '';
      document.getElementById('formSumber').value = d.sumber_data || '';
      if (isC) {
        document.getElementById('formKategori').value = d.kategori;
        document.getElementById('formRating').value = d.rating ?? '';
        document.getElementById('formUlasan').value = d.jumlah_ulasan ?? 0;
        document.getElementById('formJam').value = d.jam_operasional || '';
        if (isU) {
          document.getElementById('formFranchise').value = d.afiliasi_franchise || '';
          document.getElementById('formHarga').value = d.range_harga || '';
          document.getElementById('formJenisJalan').value = d.jenis_jalan || '';
          document.getElementById('formOrderOnline').value = d.order_online || 'Ya';
        }
      } else {
        document.getElementById('formTipePos').value = d.tipe_pos;
        document.getElementById('formSektor').value = d.sektor;
        document.getElementById('formCallCenter').value = d.call_center || '021-7694519';
        document.getElementById('formDarurat').value = d.nomor_darurat || '112';
      }
      document.getElementById('crudModal').classList.add('open');
    } catch (_) {
      showToast('Gagal memuat detail data.', 'error');
    }
  };

  window.__openDelete = function (layer, id, nama) {
    state.deleteTarget = { layer, id, nama };
    document.getElementById('deleteName').textContent = nama;
    document.getElementById('deleteModal').classList.add('open');
  };

  async function saveCrudForm(e) {
    e.preventDefault();
    const layer = document.getElementById('formLayer').value;
    const id = document.getElementById('formId').value;
    const isU = layer === 'umkm_bekasi';
    const isC = layer === 'coffeeshop' || isU;

    const payload = {
      nama: document.getElementById('formNama').value.trim(),
      latitude: parseFloat(document.getElementById('formLat').value),
      longitude: parseFloat(document.getElementById('formLng').value),
      kecamatan: document.getElementById('formKecamatan').value.trim(),
      kelurahan: document.getElementById('formKelurahan').value.trim(),
      alamat: document.getElementById('formAlamat').value.trim(),
      sumber_data: document.getElementById('formSumber').value.trim(),
    };
    if (isC) {
      payload.kategori = document.getElementById('formKategori').value;
      const rv = document.getElementById('formRating').value;
      payload.rating = rv === '' ? null : parseFloat(rv);
      payload.jumlah_ulasan = parseInt(document.getElementById('formUlasan').value || '0', 10);
      payload.jam_operasional = document.getElementById('formJam').value.trim();
      if (isU) {
        payload.afiliasi_franchise = document.getElementById('formFranchise').value.trim();
        payload.range_harga = document.getElementById('formHarga').value.trim();
        payload.jenis_jalan = document.getElementById('formJenisJalan').value.trim();
        payload.order_online = document.getElementById('formOrderOnline').value;
      }
    } else {
      payload.tipe_pos = document.getElementById('formTipePos').value;
      payload.sektor = document.getElementById('formSektor').value.trim();
      payload.call_center = document.getElementById('formCallCenter').value.trim();
      payload.nomor_darurat = document.getElementById('formDarurat').value.trim();
    }

    const base = isU ? '/api/umkm-bekasi/' : (layer === 'coffeeshop' ? '/api/coffeeshops/' : '/api/firestations/');
    const res = await fetch(id ? `${base}${id}/` : base, {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': getCsrf() },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) { showToast(json.error || 'Gagal menyimpan data.', 'error'); return; }
    document.getElementById('crudModal').classList.remove('open');
    showToast(json.message || 'Data berhasil disimpan!');
    await loadBoundaries();
    await loadData(false);
  }

  async function confirmDeleteData() {
    if (!state.deleteTarget) return;
    const { layer, id } = state.deleteTarget;
    const url = layer === 'umkm_bekasi'
      ? `/api/umkm-bekasi/${id}/`
      : (layer === 'coffeeshop' ? `/api/coffeeshops/${id}/` : `/api/firestations/${id}/`);
    const res = await fetch(url, { method: 'DELETE', headers: { 'X-CSRFToken': getCsrf() } });
    const json = await res.json();
    if (!res.ok) { showToast(json.error || 'Gagal menghapus data.', 'error'); return; }
    document.getElementById('deleteModal').classList.remove('open');
    state.deleteTarget = null;
    showToast(json.message || 'Data berhasil dihapus.');
    await loadBoundaries();
    await loadData(false);
  }

  function startPicker() {
    state.pickingCoords = true;
    document.getElementById('crudModal').classList.remove('open');
    switchView('view-dashboard');
    document.getElementById('pickBanner').classList.add('visible');
    document.getElementById('map').style.cursor = 'crosshair';
    document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function stopPicker() {
    state.pickingCoords = false;
    document.getElementById('pickBanner').classList.remove('visible');
    document.getElementById('map').style.cursor = '';
  }

  function renderTables() {
    const mini = buildTableRows(state.tableLayer, '');
    document.getElementById('miniThead').innerHTML = mini.head;
    document.getElementById('miniTbody').innerHTML = mini.body;

    const fullQ = document.getElementById('fullTableSearch').value || '';
    const full = buildTableRows(state.tableLayer, fullQ);
    document.getElementById('fullThead').innerHTML = full.head;
    document.getElementById('fullTbody').innerHTML = full.body;
  }

  window.__focusOnMap = function (layer, id) {
    switchView('view-dashboard');
    setTimeout(() => {
      map.invalidateSize();
      const m = layer === 'coffeeshop' ? coffeeMarkers[id] : fireMarkers[id];
      if (m) {
        map.setView(m.getLatLng(), 16, { animate: true });
        m.openPopup();
        document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
  };

  function switchView(id) {
    document.querySelectorAll('.section-view').forEach((s) => s.classList.remove('active'));
    document.getElementById(id).classList.add('active');
    document.querySelectorAll('.nav-pill').forEach((p) => p.classList.toggle('active', p.dataset.view === id));
    if (id === 'view-dashboard') setTimeout(() => map.invalidateSize(), 80);
  }

  function setLevel(lvl) {
    state.level = lvl;
    if (lvl === 'kota') {
      state.kecamatan = '';
      state.kelurahan = '';
    } else if (lvl === 'kecamatan') {
      state.kecamatan = DEFAULT_KECAMATAN;
      state.kelurahan = '';
    } else {
      state.kecamatan = DEFAULT_KECAMATAN;
      state.kelurahan = DEFAULT_KELURAHAN;
    }
    populateKelurahanOptions(state.kecamatan);
    syncRegionControls();
    loadData(true);
  }

  function setTableLayer(layer) {
    state.tableLayer = layer;
    const isC = layer === 'coffeeshop';
    document.getElementById('miniTabCoffee').classList.toggle('active', isC);
    document.getElementById('miniTabFire').classList.toggle('active', !isC);
    document.getElementById('fullTabCoffee').classList.toggle('active', isC);
    document.getElementById('fullTabFire').classList.toggle('active', !isC);
    renderTables();
  }

  function bindEvents() {
    document.querySelectorAll('.nav-pill').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    document.getElementById('btnJumpAllData').addEventListener('click', () => switchView('view-data'));
    document.getElementById('btnJumpInfo').addEventListener('click', () => switchView('view-info'));

    document.getElementById('heroRegionSelect').addEventListener('change', (e) => setLevel(e.target.value));
    document.querySelectorAll('.region-tab-btn').forEach((b) => b.addEventListener('click', () => setLevel(b.dataset.level)));

    document.getElementById('filterKota')?.addEventListener('change', async (e) => {
      state.kota = e.target.value;
      if (isBekasi()) {
        state.kecamatan = '';
        state.kelurahan = '';
        state.level = 'kota';
        state.tableLayer = 'coffeeshop';
        state.tipe_pos = '';
        if (state.mapMode === 'fire') state.mapMode = 'combined';
      } else {
        state.kecamatan = DEFAULT_KECAMATAN;
        state.kelurahan = DEFAULT_KELURAHAN;
        state.level = 'kelurahan';
      }
      await loadBoundaries();
      await loadData(true);
    });

    document.getElementById('filterKecamatan')?.addEventListener('change', (e) => {
      state.kecamatan = e.target.value;
      state.kelurahan = '';
      state.level = state.kecamatan ? 'kecamatan' : 'kota';
      populateKelurahanOptions(state.kecamatan);
      syncRegionControls();
      loadData(true);
    });
    document.getElementById('filterKelurahan')?.addEventListener('change', (e) => {
      state.kelurahan = e.target.value;
      state.level = state.kelurahan ? 'kelurahan' : (state.kecamatan ? 'kecamatan' : 'kota');
      syncRegionControls();
      loadData(true);
    });

    let t = null;
    document.getElementById('filterSearch').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => { state.q = e.target.value.trim(); loadData(false); }, 220);
    });
    document.getElementById('filterKategori').addEventListener('change', (e) => { state.kategori = e.target.value; loadData(false); });
    document.getElementById('filterTipePos').addEventListener('change', (e) => { state.tipe_pos = e.target.value; loadData(false); });

    document.querySelectorAll('.mode-pill[data-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        state.mapMode = b.dataset.mode;
        document.querySelectorAll('.mode-pill[data-mode]').forEach((x) => x.classList.toggle('active', x === b));
        if (state.mapMode === 'fire') document.getElementById('toggleBuffer').checked = true;
        renderBoundaries();
        renderMarkers();
        updateStatusAndLegend();
      });
    });

    document.getElementById('toggleBuffer').addEventListener('change', renderMarkers);
    document.getElementById('toggleBoundaries').addEventListener('change', renderBoundaries);
    document.getElementById('btnZoomFitTop').addEventListener('click', zoomToLevel);
    document.getElementById('btnClearNearestLine').addEventListener('click', () => {
      nearestGroup.clearLayers();
      document.getElementById('btnClearNearestLine').style.display = 'none';
    });

    document.querySelectorAll('.bm-chip').forEach((b) => {
      b.addEventListener('click', () => {
        const k = b.dataset.basemap;
        if (k === state.activeBasemap) return;
        map.removeLayer(basemaps[state.activeBasemap]);
        basemaps[k].addTo(map);
        state.activeBasemap = k;
        document.querySelectorAll('.bm-chip').forEach((x) => x.classList.toggle('active', x === b));
      });
    });

    document.getElementById('miniTabCoffee').addEventListener('click', () => setTableLayer('coffeeshop'));
    document.getElementById('miniTabFire').addEventListener('click', () => setTableLayer('firestation'));
    document.getElementById('fullTabCoffee').addEventListener('click', () => setTableLayer('coffeeshop'));
    document.getElementById('fullTabFire').addEventListener('click', () => setTableLayer('firestation'));
    document.getElementById('fullTableSearch').addEventListener('input', renderTables);

    document.getElementById('btnExportGeoJSON').addEventListener('click', () => {
      const p = new URLSearchParams({
        kota: state.kota,
        layer: isBekasi() ? 'umkm_bekasi' : 'all',
      });
      if (state.kecamatan) p.set('kecamatan', state.kecamatan);
      if (!isBekasi() && state.kelurahan) p.set('kelurahan', state.kelurahan);
      window.location.href = '/api/export/geojson/?' + p.toString();
    });
    document.getElementById('btnExportCSV').addEventListener('click', () => {
      const p = new URLSearchParams({
        kota: state.kota,
        layer: isBekasi() ? 'umkm_bekasi' : state.tableLayer,
      });
      if (state.kecamatan) p.set('kecamatan', state.kecamatan);
      if (!isBekasi() && state.kelurahan) p.set('kelurahan', state.kelurahan);
      window.location.href = '/api/export/csv/?' + p.toString();
    });

    // Public Dashboard is Read-Only — CRUD actions live inside /panel-admin/
    document.getElementById('btnAddCoffeeHero')?.addEventListener('click', () => openCreateModal('coffeeshop'));
    document.getElementById('btnAddFireHero')?.addEventListener('click', () => openCreateModal('firestation'));
    document.getElementById('btnAddCoffeeTable')?.addEventListener('click', () => openCreateModal('coffeeshop'));
    document.getElementById('btnAddFireTable')?.addEventListener('click', () => openCreateModal('firestation'));
    document.getElementById('crudForm')?.addEventListener('submit', saveCrudForm);
    document.getElementById('btnCloseCrudModal')?.addEventListener('click', () => document.getElementById('crudModal')?.classList.remove('open'));
    document.getElementById('btnCancelModal')?.addEventListener('click', () => document.getElementById('crudModal')?.classList.remove('open'));
    document.getElementById('btnPickOnMap')?.addEventListener('click', startPicker);
    document.getElementById('btnCancelPick')?.addEventListener('click', () => { stopPicker(); document.getElementById('crudModal')?.classList.add('open'); });
    document.getElementById('btnCloseDelete')?.addEventListener('click', () => document.getElementById('deleteModal')?.classList.remove('open'));
    document.getElementById('btnCancelDelete')?.addEventListener('click', () => document.getElementById('deleteModal')?.classList.remove('open'));
    document.getElementById('btnConfirmDelete')?.addEventListener('click', confirmDeleteData);

    // Emergency Damkar Contact Modal
    const emgModal = document.getElementById('emergencyModal');
    const openEmg = () => emgModal && emgModal.classList.add('open');
    const closeEmg = () => emgModal && emgModal.classList.remove('open');
    document.getElementById('btnEmergencyModal')?.addEventListener('click', openEmg);
    document.getElementById('btnCloseEmergency')?.addEventListener('click', closeEmg);
    document.getElementById('btnOkEmergency')?.addEventListener('click', closeEmg);
    emgModal?.addEventListener('click', (e) => { if (e.target === emgModal) closeEmg(); });
  }

  window.__copyPhone = function (num) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(num).then(() => showToast(`Nomor ${num} berhasil disalin!`)).catch(() => showToast(`Nomor: ${num}`));
    } else {
      showToast(`Nomor: ${num}`);
    }
  };

  let weatherData = null;
  let activeWeatherDay = 'saat_ini';

  function formatShortDateID(isoDate) {
    if (!isoDate) return '';
    const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    return `${parseInt(parts[2], 10)} ${monthsShort[parseInt(parts[1], 10) - 1] || ''} ${parts[0]}`;
  }

  function renderWeatherCards() {
    const grid = document.getElementById('weatherCardsGrid');
    if (!grid || !weatherData || !weatherData.regions) return;

    const titles = {
      saat_ini: 'Cuaca Saat Ini',
      hari_ini: 'Cuaca Hari Ini',
      besok: 'Cuaca Besok',
      lusa: 'Cuaca Lusa',
    };
    const h = document.getElementById('weatherSectionTitle');
    if (h) h.textContent = titles[activeWeatherDay] || 'Cuaca Wilayah';

    const levelKeys = ['kelurahan', 'kecamatan', 'kota'];
    grid.innerHTML = weatherData.regions.map((reg, idx) => {
      const slot = reg[activeWeatherDay] || reg.saat_ini;
      const tempTxt = String(slot.temp).replace('.', ',');
      const extraTxt = activeWeatherDay === 'saat_ini'
        ? `Kelembaban ${slot.humidity}% · Angin ${slot.wind_kmh} km/j`
        : `Min ${String(slot.temp_min).replace('.', ',')}°C · Maks ${String(slot.temp_max).replace('.', ',')}°C`;
      const dateStr = formatShortDateID(slot.date) || reg.subtitle;
      return `
        <div class="bmkg-card" onclick="window.__selectWeatherRegion('${levelKeys[idx]}')" title="Klik untuk filter peta ke ${esc(reg.name)}">
          <div class="bmkg-loc">${esc(reg.name)}</div>
          <div class="bmkg-date">${esc(dateStr)}</div>
          <span class="bmkg-icon">${slot.icon || '⛅'}</span>
          <div class="bmkg-temp">${tempTxt} °C</div>
          <div class="bmkg-cond">${esc(slot.condition)}</div>
          <div class="bmkg-extra">${esc(extraTxt)}</div>
        </div>`;
    }).join('');
  }

  window.__selectWeatherRegion = function (lvl) {
    setLevel(lvl);
    document.getElementById('map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  function startLiveClock() {
    const days = ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];
    const months = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'];
    function tick() {
      const now = new Date();
      const dName = days[now.getDay()];
      const dNum = now.getDate();
      const mName = months[now.getMonth()];
      const yr = now.getFullYear();

      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');

      const uh = String(now.getUTCHours()).padStart(2, '0');
      const um = String(now.getUTCMinutes()).padStart(2, '0');
      const us = String(now.getUTCSeconds()).padStart(2, '0');

      const dateEl = document.getElementById('liveDateText');
      const clkEl = document.getElementById('liveClockText');
      const utcEl = document.getElementById('liveUtcText');
      if (dateEl) dateEl.textContent = `${dName}, ${dNum} ${mName} ${yr}`;
      if (clkEl) clkEl.textContent = `${hh} : ${mm} : ${ss} WIB`;
      if (utcEl) utcEl.textContent = `${uh} : ${um} : ${us} UTC`;
    }
    tick();
    setInterval(tick, 1000);
  }

  async function loadWeather() {
    try {
      const res = await fetch('/api/weather/');
      weatherData = await res.json();
      document.getElementById('weatherIcon').textContent = weatherData.icon || '⛅';
      document.getElementById('weatherTemp').textContent = `${String(weatherData.temperature).replace('.', ',')}°C`;
      document.getElementById('weatherCond').textContent = weatherData.condition;
      renderWeatherCards();
    } catch (_) {
      document.getElementById('weatherCond').textContent = 'Cerah Berawan';
    }
  }

  function initHeroVideo() {
    const vid = document.getElementById('heroVideo');
    if (!vid) return;

    vid.volume = 0.85;
    vid.muted = false;
    const playPromise = vid.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        // Browser policy blocked initial unmuted autoplay; play immediately muted and unmute on first user interaction
        vid.muted = true;
        vid.play().catch(() => {});

        const unlockAudio = () => {
          vid.muted = false;
          vid.volume = 0.85;
          vid.play().catch(() => {});
          window.removeEventListener('pointerdown', unlockAudio);
          window.removeEventListener('keydown', unlockAudio);
          window.removeEventListener('touchstart', unlockAudio);
        };
        window.addEventListener('pointerdown', unlockAudio, { once: true });
        window.addEventListener('keydown', unlockAudio, { once: true });
        window.addEventListener('touchstart', unlockAudio, { once: true });
      });
    }

    const goMap = document.getElementById('btnHeroGoMap');
    if (goMap) {
      goMap.addEventListener('click', () => {
        switchView('view-dashboard');
        document.getElementById('map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
    const goData = document.getElementById('btnHeroGoData');
    if (goData) {
      goData.addEventListener('click', () => {
        switchView('view-data');
        document.querySelector('.shell-body')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initHeroVideo();
    document.querySelectorAll('.w-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeWeatherDay = btn.dataset.wday;
        document.querySelectorAll('.w-tab').forEach((b) => b.classList.toggle('active', b === btn));
        renderWeatherCards();
      });
    });
    startLiveClock();
    loadWeather();
    initMap();
    bindEvents();
    await loadBoundaries();
    await loadData(true);
  });
})();
