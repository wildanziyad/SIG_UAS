/* =====================================================================
   TITIK SKENA ADMIN PANEL SCRIPT — Dedicated Pages + Full CRUD + Calm Video
   ===================================================================== */
(function () {
  'use strict';

  const state = {
    boundaries: null,
    bekasiBoundaries: null,
    data: null,
    umkmList: [],
    activePage: 'page-overview',
    mapCity: 'jaksel',
    level: 'kelurahan',
    search: '',
    picking: false,
    deleteTarget: null,
  };

  let map, boundaryGroup, coffeeGroup, fireGroup, umkmGroup;
  let coffeeMarkers = {}, fireMarkers = {}, umkmMarkers = {};
  let adminChart = null;
  let imgBarista = '', imgDamkar = '';

  function getCsrf() {
    const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg, type = 'success') {
    const w = document.getElementById('toastWrap');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    w.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function initAdminVideo() {
    const vid = document.getElementById('adminHeroVideo');
    if (!vid) return;
    vid.volume = 0.45;
    vid.muted = false;
    const p = vid.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        vid.muted = true;
        vid.play().catch(() => {});
        const unlock = () => {
          vid.muted = false;
          vid.volume = 0.45;
          vid.play().catch(() => {});
        };
        document.addEventListener('pointerdown', unlock, { once: true });
        document.addEventListener('keydown', unlock, { once: true });
      });
    }
  }

  function initMap() {
    map = L.map('adminMap', { center: [-6.289, 106.832], zoom: 14 });
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri', maxZoom: 19,
    }).addTo(map);

    boundaryGroup = L.layerGroup().addTo(map);
    coffeeGroup = L.layerGroup().addTo(map);
    fireGroup = L.layerGroup().addTo(map);
    umkmGroup = L.layerGroup().addTo(map);

    map.on('click', async (e) => {
      if (!state.picking) return;
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      stopPicker();
      document.getElementById('formLat').value = lat;
      document.getElementById('formLng').value = lng;
      const activeLayer = document.getElementById('formLayer').value;
      if (activeLayer !== 'umkm_bekasi' && state.mapCity !== 'bekasi') {
        try {
          const res = await fetch(`/api/locate-region/?lat=${lat}&lng=${lng}`);
          const info = await res.json();
          if (info.kecamatan) document.getElementById('formKecamatan').value = info.kecamatan;
          if (info.kelurahan) document.getElementById('formKelurahan').value = info.kelurahan;
        } catch (_) {}
      }
      toast(`Koordinat dipilih (${lat}, ${lng})`);
      document.getElementById('crudModal').classList.add('open');
    });
  }

  async function loadAll(zoom = false) {
    const [bRes, dRes, uRes, bbRes] = await Promise.all([
      fetch('/api/boundaries/'),
      fetch('/api/dashboard-data/?' + new URLSearchParams({ level: state.level, q: state.search }).toString()),
      fetch('/api/umkm-bekasi/'),
      fetch('/api/boundaries/?kota=' + encodeURIComponent('Kota Bekasi')),
    ]);
    state.boundaries = await bRes.json();
    state.data = await dRes.json();
    const uJson = await uRes.json();
    state.umkmList = uJson.results || [];
    state.bekasiBoundaries = await bbRes.json();

    renderOverview();
    renderAdminChart();
    renderCoffeeTable();
    renderFireTable();
    renderUmkmTable();
    renderRecent();
    renderMapLayers();
    if (zoom) zoomMap();
  }

  function renderOverview() {
    const k = state.data.analytics.kpi;
    const jpTot = k.jatipadang_coffee + k.jatipadang_fire;
    const pmTot = k.pasarminggu_coffee + k.pasarminggu_fire;
    const jsTot = k.kota_coffee + k.kota_fire;
    const umkmTot = state.umkmList.length || (k.bekasi_total || 0);

    document.getElementById('sideCntCoffee').textContent = k.kota_coffee;
    document.getElementById('sideCntFire').textContent = k.kota_fire;
    document.getElementById('sideCntUmkm').textContent = umkmTot;
    document.getElementById('scCntCoffee').textContent = k.kota_coffee;
    document.getElementById('scCntFire').textContent = k.kota_fire;
    document.getElementById('scCntUmkm').textContent = umkmTot;

    document.getElementById('ovJpTotal').textContent = `${jpTot} titik`;
    document.getElementById('ovJpSplit').textContent = `${k.jatipadang_coffee} Coffee · ${k.jatipadang_fire} Damkar`;
    document.getElementById('ovPmTotal').textContent = `${pmTot} titik`;
    document.getElementById('ovPmSplit').textContent = `${k.pasarminggu_coffee} Coffee · ${k.pasarminggu_fire} Damkar`;
    document.getElementById('ovJsTotal').textContent = `${jsTot} titik`;
    document.getElementById('ovJsSplit').textContent = `${k.kota_coffee} Coffee · ${k.kota_fire} Damkar`;

    document.getElementById('ovAvgDist').textContent = k.total_coffee ? `${k.avg_nearest_km} km` : '—';
    document.getElementById('ovPct1500').textContent = `${k.pct_within_1500m}% dalam radius ≤ 1.5 km`;

    if (jsTot > 0) {
      document.getElementById('progJp').style.width = `${Math.max(12, Math.round((jpTot / jsTot) * 100))}%`;
      document.getElementById('progPm').style.width = `${Math.max(18, Math.round((pmTot / jsTot) * 100))}%`;
    }
    document.getElementById('progSp').style.width = `${Math.max(10, Math.round(k.pct_within_1500m || 0))}%`;

    document.getElementById('dscCoffee').textContent = k.kota_coffee;
    document.getElementById('dscFire').textContent = k.kota_fire;
    document.getElementById('dscUmkm').textContent = umkmTot;
    document.getElementById('dscRating').textContent = k.avg_rating ? `${k.avg_rating} ★` : '—';
    document.getElementById('dscTotal').textContent = `${jsTot + umkmTot} lokasi`;
  }

  function renderAdminChart() {
    const k = state.data.analytics.kpi;
    const ctx = document.getElementById('adminDistChart');
    if (!ctx) return;
    if (adminChart) adminChart.destroy();
    adminChart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Jaksel Lainnya', 'Pasar Minggu', 'Jati Padang', 'Pos Damkar'],
        datasets: [{
          data: [
            Math.max(0, k.kota_coffee - k.pasarminggu_coffee),
            Math.max(0, k.pasarminggu_coffee - k.jatipadang_coffee),
            k.jatipadang_coffee,
            k.kota_fire,
          ],
          backgroundColor: ['#fdba74', '#f97316', '#fde047', '#ef4444'],
          borderWidth: 2,
          borderColor: '#3a170c',
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: '#ffedd5',
              boxWidth: 10,
              padding: 10,
              font: { size: 10.5, weight: '700' },
            },
          },
        },
      },
    });
  }

  function renderCoffeeTable() {
    const tbody = document.getElementById('coffeeTbody');
    const rows = state.data.coffeeshops.features.map((f) => f.properties);
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:2.2rem;color:#8f725f;">Tidak ada Coffee Shop yang cocok dengan filter / pencarian ini.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((p) => `
      <tr>
        <td>
          <div class="item-cell">
            <img class="item-avatar-img" src="${imgBarista}" alt="Coffee">
            <div>
              <strong>${esc(p.nama)}</strong>
              <div style="font-size:0.74rem;color:#8f725f">${esc(p.alamat).slice(0, 72)}</div>
            </div>
          </div>
        </td>
        <td>
          <span class="tag-soft indigo">${esc(p.kelurahan)}</span>
          <span class="tag-soft">${esc(p.kecamatan)}</span>
          <div style="margin-top:0.25rem;"><span class="tag-soft amber">${esc(p.kategori)}</span></div>
        </td>
        <td>
          <div>${p.rating ? `<strong>⭐ ${p.rating}</strong> (${p.jumlah_ulasan})` : '—'}</div>
          <div class="mono" style="font-size:0.72rem;color:#8f725f">${p.latitude}, ${p.longitude}</div>
        </td>
        <td>
          <div style="display:flex;gap:0.35rem;">
            <button type="button" class="btn btn-outline btn-sm" onclick="window.__adminFocus('coffeeshop',${p.id})" title="Lihat di Peta">📍</button>
            <button type="button" class="btn btn-orange btn-sm" onclick="window.__adminEdit('coffeeshop',${p.id})">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="window.__adminDelete('coffeeshop',${p.id},'${esc(p.nama).replace(/'/g,"\\'")}')">Hapus</button>
          </div>
        </td>
      </tr>`).join('');
  }

  function renderFireTable() {
    const tbody = document.getElementById('fireTbody');
    const rows = state.data.firestations.features.map((f) => f.properties);
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:2.2rem;color:#8f725f;">Tidak ada Pos Damkar yang cocok dengan filter / pencarian ini.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((p) => `
      <tr>
        <td>
          <div class="item-cell">
            <img class="item-avatar-img" src="${imgDamkar}" alt="Damkar">
            <div>
              <strong>${esc(p.nama)}</strong>
              <div style="font-size:0.74rem;color:#8f725f">${esc(p.alamat).slice(0, 72)}</div>
            </div>
          </div>
        </td>
        <td>
          <span class="tag-soft indigo">${esc(p.kelurahan)}</span>
          <span class="tag-soft">${esc(p.kecamatan)}</span>
          <div style="margin-top:0.25rem;"><span class="tag-soft red">${esc(p.tipe_pos)}</span></div>
        </td>
        <td>
          <div><strong>Darurat ${esc(p.nomor_darurat)}</strong> · ${esc(p.call_center)}</div>
          <div class="mono" style="font-size:0.72rem;color:#8f725f">${p.latitude}, ${p.longitude}</div>
        </td>
        <td>
          <div style="display:flex;gap:0.35rem;">
            <button type="button" class="btn btn-outline btn-sm" onclick="window.__adminFocus('firestation',${p.id})" title="Lihat di Peta">📍</button>
            <button type="button" class="btn btn-orange btn-sm" onclick="window.__adminEdit('firestation',${p.id})">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="window.__adminDelete('firestation',${p.id},'${esc(p.nama).replace(/'/g,"\\'")}')">Hapus</button>
          </div>
        </td>
      </tr>`).join('');
  }

  function renderUmkmTable() {
    const tbody = document.getElementById('umkmTbody');
    if (!tbody) return;
    const q = (state.search || '').toLowerCase();
    const rows = state.umkmList.filter((p) => {
      if (!q) return true;
      return `${p.nama} ${p.kecamatan} ${p.alamat} ${p.afiliasi_franchise} ${p.range_harga} ${p.jenis_jalan} ${p.order_online}`.toLowerCase().includes(q);
    });
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:2.2rem;color:#8f725f;">Tidak ada UMKM Bekasi yang cocok dengan pencarian ini.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map((p) => `
      <tr>
        <td>
          <div class="item-cell">
            <img class="item-avatar-img" src="${imgBarista}" alt="UMKM Bekasi">
            <div>
              <strong>${esc(p.nama)}</strong>
              <div style="margin-top:0.2rem;"><span class="tag-soft indigo">Kec. ${esc(p.kecamatan)}</span></div>
              <div style="font-size:0.73rem;color:#8f725f">${esc(p.alamat || '-').slice(0, 72)}</div>
            </div>
          </div>
        </td>
        <td>
          <div><span class="tag-soft amber">${esc(p.afiliasi_franchise || p.kategori)}</span></div>
          <div style="font-size:0.73rem;color:#5c4334;margin-top:0.25rem;">${esc(p.range_harga || '-')}</div>
          <div style="font-size:0.71rem;color:#8f725f">${esc(p.jenis_jalan || '-').slice(0, 56)}</div>
        </td>
        <td>
          <div>${p.rating ? `<strong>⭐ ${p.rating}</strong> (${p.jumlah_ulasan || 0} review)` : '—'}</div>
          <div style="margin-top:0.25rem;"><span class="tag-soft ${(p.order_online || '').toLowerCase() === 'ya' ? 'mint' : 'red'}">Order Online: ${esc(p.order_online || '-')}</span></div>
        </td>
        <td>
          <div class="mono" style="font-size:0.72rem;color:#8f725f;margin-bottom:0.35rem;">${p.latitude}, ${p.longitude}</div>
          <div style="display:flex;gap:0.35rem;">
            <button type="button" class="btn btn-orange btn-sm" onclick="window.__adminEdit('umkm_bekasi',${p.id})">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" onclick="window.__adminDelete('umkm_bekasi',${p.id},'${esc(p.nama).replace(/'/g,"\\'")}')">Hapus</button>
          </div>
        </td>
      </tr>`).join('');
  }

  function renderRecent() {
    const a = state.data.analytics;
    const list = [
      ...(a.recent_coffee || []).slice(0, 2),
      ...(a.recent_fire || []).slice(0, 2),
      ...(state.umkmList.slice(0, 2)),
    ];
    document.getElementById('recentRecordsStack').innerHTML = list.map((item) => {
      const isF = item.layer === 'firestation';
      const isU = item.layer === 'umkm_bekasi';
      const badgeLabel = isF ? 'Pos Damkar' : (isU ? 'UMKM Bekasi' : 'Coffee Shop');
      const badgeCls = isF ? 'red' : 'amber';
      const regionTxt = isU ? `Kec. ${item.kecamatan}` : item.kelurahan;
      return `
        <div class="recent-card">
          <div class="rc-head">
            <img class="rc-thumb" src="${isF ? imgDamkar : imgBarista}" alt="">
            <div style="min-width:0;flex:1;">
              <div>
                <span class="tag-soft ${badgeCls}">${badgeLabel}</span>
                <span class="tag-soft indigo">${esc(regionTxt)}</span>
              </div>
              <div class="rc-title" style="margin-top:0.24rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(item.nama)}</div>
              <div class="rc-sub">${esc(item.alamat).slice(0, 62)}</div>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:0.65rem;">
            <span class="mono" style="font-size:0.71rem;color:#8f725f">${item.latitude}, ${item.longitude}</span>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.__adminEdit('${item.layer}',${item.id})">✏️ Edit</button>
          </div>
        </div>`;
    }).join('');
  }

  function renderMapLayers() {
    boundaryGroup.clearLayers();
    coffeeGroup.clearLayers();
    fireGroup.clearLayers();
    umkmGroup.clearLayers();
    coffeeMarkers = {};
    fireMarkers = {};
    umkmMarkers = {};

    if (state.mapCity === 'bekasi') {
      if (state.bekasiBoundaries) {
        L.geoJSON(state.bekasiBoundaries.kota, {
          interactive: false,
          style: { color: '#7c2d12', weight: 2.2, dashArray: '5,4', fillColor: '#fdba74', fillOpacity: 0.04 },
        }).addTo(boundaryGroup);
        L.geoJSON(state.bekasiBoundaries.kecamatan, {
          interactive: false,
          style: { color: '#ea580c', weight: 2, fillColor: '#fb923c', fillOpacity: 0.08 },
        }).addTo(boundaryGroup);
      }

      state.umkmList.forEach((p) => {
        const isChain = p.kategori === 'Jaringan / Franchise';
        const pinCls = isChain ? 'pin-coffee-chain' : 'pin-coffee';
        const m = L.marker([p.latitude, p.longitude], {
          icon: L.divIcon({
            className: '',
            html: `<div class="custom-pin ${pinCls}" style="width:28px;height:28px;">🏪</div>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14],
          }),
        });
        const safeName = esc(p.nama).replace(/'/g, "\\'");
        m.bindPopup(`
          <div style="font-family:inherit;min-width:220px;">
            <strong>🏪 ${esc(p.nama)}</strong><br>
            <span style="font-size:0.75rem;color:#5c4334">Kec. ${esc(p.kecamatan)}, Kota Bekasi</span><br>
            <span style="font-size:0.72rem;color:#8f725f">${esc(p.afiliasi_franchise || p.kategori)}${p.rating ? ` · ⭐ ${p.rating}` : ''}</span>
            <div style="display:flex;gap:0.4rem;margin-top:0.6rem;">
              <button class="btn btn-orange btn-sm" onclick="window.__adminEdit('umkm_bekasi',${p.id})">Edit</button>
              <button class="btn btn-danger btn-sm" onclick="window.__adminDelete('umkm_bekasi',${p.id},'${safeName}')">Hapus</button>
            </div>
          </div>`);
        m.addTo(umkmGroup);
        umkmMarkers[p.id] = m;
      });
      return;
    }

    if (state.boundaries) {
      L.geoJSON(state.boundaries.kota, { interactive: false, style: { color: '#a8a29e', weight: 1.5, dashArray: '5,4', fillOpacity: 0.01 } }).addTo(boundaryGroup);
      L.geoJSON(state.boundaries.kecamatan, { interactive: false, style: { color: '#ea580c', weight: 2, fillColor: '#f97316', fillOpacity: 0.05 } }).addTo(boundaryGroup);
      L.geoJSON(state.boundaries.kelurahan, { interactive: false, style: { color: '#7c2d12', weight: 3, fillColor: '#ea580c', fillOpacity: 0.14 } }).addTo(boundaryGroup);
    }

    state.data.coffeeshops.features.forEach((f) => {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const m = L.marker([lat, lng], {
        icon: L.divIcon({ className: '', html: '<div class="custom-pin pin-coffee" style="width:28px;height:28px;">☕</div>', iconSize: [28, 28], iconAnchor: [14, 14] }),
      });
      m.bindPopup(`
        <div style="font-family:inherit;min-width:210px;">
          <strong>☕ ${esc(p.nama)}</strong><br>
          <span style="font-size:0.75rem;color:#5c4334">${esc(p.kelurahan)}, ${esc(p.kecamatan)}</span>
          <div style="display:flex;gap:0.4rem;margin-top:0.6rem;">
            <button class="btn btn-orange btn-sm" onclick="window.__adminEdit('coffeeshop',${p.id})">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="window.__adminDelete('coffeeshop',${p.id},'${esc(p.nama).replace(/'/g,"\\'")}')">Hapus</button>
          </div>
        </div>`);
      m.addTo(coffeeGroup);
      coffeeMarkers[p.id] = m;
    });

    state.data.firestations.features.forEach((f) => {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const cls = p.tipe_pos === 'Pos Pemadam' ? 'pin-fire' : 'pin-fire-sektor';
      const m = L.marker([lat, lng], {
        icon: L.divIcon({ className: '', html: `<div class="custom-pin ${cls}" style="width:32px;height:32px;">🚒</div>`, iconSize: [32, 32], iconAnchor: [16, 16] }),
        zIndexOffset: 300,
      });
      m.bindPopup(`
        <div style="font-family:inherit;min-width:210px;">
          <strong>🚒 ${esc(p.nama)}</strong><br>
          <span style="font-size:0.75rem;color:#5c4334">${esc(p.kelurahan)}, ${esc(p.kecamatan)}</span>
          <div style="display:flex;gap:0.4rem;margin-top:0.6rem;">
            <button class="btn btn-orange btn-sm" onclick="window.__adminEdit('firestation',${p.id})">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="window.__adminDelete('firestation',${p.id},'${esc(p.nama).replace(/'/g,"\\'")}')">Hapus</button>
          </div>
        </div>`);
      m.addTo(fireGroup);
      fireMarkers[p.id] = m;
    });
  }

  function zoomMap() {
    if (state.mapCity === 'bekasi') {
      const feat = state.bekasiBoundaries?.kota?.features?.[0];
      if (feat && feat.properties.bbox) {
        const [minLng, minLat, maxLng, maxLat] = feat.properties.bbox;
        map.fitBounds([[minLat, minLng], [maxLat, maxLng]], { padding: [24, 24], maxZoom: 12 });
      } else {
        map.setView([-6.2615, 106.9896], 12);
      }
      return;
    }
    if (!state.boundaries) return;
    const feat = state.level === 'kelurahan'
      ? state.boundaries.kelurahan.features[0]
      : (state.level === 'kecamatan' ? state.boundaries.kecamatan.features[0] : state.boundaries.kota.features[0]);
    if (feat && feat.properties.bbox) {
      const [minLng, minLat, maxLng, maxLat] = feat.properties.bbox;
      map.fitBounds([[minLat, minLng], [maxLat, maxLng]], { padding: [24, 24], maxZoom: state.level === 'kelurahan' ? 15 : 13 });
    }
  }

  function switchPage(pageId) {
    state.activePage = pageId;
    document.querySelectorAll('.admin-page').forEach((p) => p.classList.toggle('active', p.id === pageId));
    document.querySelectorAll('.rail-item[data-page]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.page === pageId);
    });
    if (pageId === 'page-map') {
      setTimeout(() => { map.invalidateSize(); zoomMap(); }, 110);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setLevel(lvl) {
    state.mapCity = 'jaksel';
    state.level = lvl;
    document.querySelectorAll('.chip[data-level]').forEach((c) => c.classList.toggle('active', c.dataset.level === lvl));
    document.getElementById('btnMapCityBekasi')?.classList.remove('active');
    const phC = {
      kota: 'Cari Coffee Shop di Jakarta Selatan...',
      kecamatan: 'Cari Coffee Shop di Pasar Minggu...',
      kelurahan: 'Cari Coffee Shop di Jati Padang...',
    };
    const phF = {
      kota: 'Cari Pos Damkar di Jakarta Selatan...',
      kecamatan: 'Cari Pos Damkar di Pasar Minggu...',
      kelurahan: 'Cari Pos Damkar di Jati Padang...',
    };
    const ci = document.getElementById('coffeeTableSearch');
    const fi = document.getElementById('fireTableSearch');
    if (ci) ci.placeholder = phC[lvl] || phC.kota;
    if (fi) fi.placeholder = phF[lvl] || phF.kota;
    loadAll(true);
  }

  function openCreate(layer) {
    document.getElementById('crudForm').reset();
    document.getElementById('formLayer').value = layer;
    document.getElementById('formId').value = '';
    const isU = layer === 'umkm_bekasi';
    const isC = layer === 'coffeeshop' || isU;
    document.getElementById('crudModalTitle').textContent = isU
      ? '🏪 Tambah UMKM Bekasi Baru'
      : (layer === 'coffeeshop' ? '☕ Tambah Coffee Shop Baru' : '🚒 Tambah Pos Pemadam Kebakaran Baru');
    document.getElementById('coffeeFields').style.display = isC ? 'grid' : 'none';
    const uEl = document.getElementById('umkmFields');
    if (uEl) uEl.style.display = isU ? 'grid' : 'none';
    document.getElementById('fireFields').style.display = isC ? 'none' : 'grid';
    document.getElementById('formLat').value = isU ? -6.261500 : -6.288500;
    document.getElementById('formLng').value = isU ? 106.989600 : 106.831500;
    document.getElementById('formKecamatan').value = isU ? 'Bekasi Selatan' : 'Pasar Minggu';
    document.getElementById('formKelurahan').value = isU ? '' : 'Jati Padang';
    document.getElementById('formSumber').value = isU
      ? 'Survei UMKM Bekasi / Input Admin'
      : (layer === 'coffeeshop' ? 'Google Maps / Survei Admin' : 'pemadam.jakarta.go.id (Sudin Gulkarmat Jakarta Selatan)');
    if (isC) document.getElementById('formJam').value = '08.00 - 22.00';
    else {
      document.getElementById('formSektor').value = 'Sektor Pasar Minggu';
      document.getElementById('formCallCenter').value = '021-7694519';
      document.getElementById('formDarurat').value = '112';
    }
    document.getElementById('crudModal').classList.add('open');
  }

  window.__adminEdit = async function (layer, id) {
    const url = layer === 'umkm_bekasi'
      ? `/api/umkm-bekasi/${id}/`
      : (layer === 'coffeeshop' ? `/api/coffeeshops/${id}/` : `/api/firestations/${id}/`);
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
    const uEl = document.getElementById('umkmFields');
    if (uEl) uEl.style.display = isU ? 'grid' : 'none';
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
  };

  window.__adminDelete = function (layer, id, nama) {
    state.deleteTarget = { layer, id, nama };
    document.getElementById('deleteName').textContent = nama;
    document.getElementById('deleteModal').classList.add('open');
  };

  window.__adminFocus = function (layer, id) {
    switchPage('page-map');
    setTimeout(() => {
      const m = layer === 'coffeeshop' ? coffeeMarkers[id] : fireMarkers[id];
      if (m) { map.setView(m.getLatLng(), 16, { animate: true }); m.openPopup(); }
    }, 180);
  };

  async function saveForm(e) {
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
    if (!res.ok) { toast(json.error || 'Gagal menyimpan data.', 'error'); return; }
    document.getElementById('crudModal').classList.remove('open');
    toast(json.message || 'Data tersimpan!');
    await loadAll(false);
  }

  async function doDelete() {
    if (!state.deleteTarget) return;
    const { layer, id } = state.deleteTarget;
    const url = layer === 'umkm_bekasi'
      ? `/api/umkm-bekasi/${id}/`
      : (layer === 'coffeeshop' ? `/api/coffeeshops/${id}/` : `/api/firestations/${id}/`);
    const res = await fetch(url, { method: 'DELETE', headers: { 'X-CSRFToken': getCsrf() } });
    const json = await res.json();
    if (!res.ok) { toast(json.error || 'Gagal menghapus data.', 'error'); return; }
    document.getElementById('deleteModal').classList.remove('open');
    state.deleteTarget = null;
    toast(json.message || 'Data berhasil dihapus.');
    await loadAll(false);
  }

  function startPicker() {
    state.picking = true;
    const isU = document.getElementById('formLayer').value === 'umkm_bekasi';
    if (isU && state.mapCity !== 'bekasi') {
      state.mapCity = 'bekasi';
      document.querySelectorAll('#page-map .chip[data-level]').forEach((c) => c.classList.remove('active'));
      document.getElementById('btnMapCityBekasi')?.classList.add('active');
      renderMapLayers();
    }
    document.getElementById('crudModal').classList.remove('open');
    switchPage('page-map');
    document.getElementById('pickBanner').classList.add('visible');
    document.getElementById('adminMap').style.cursor = 'crosshair';
  }

  function stopPicker() {
    state.picking = false;
    document.getElementById('pickBanner').classList.remove('visible');
    document.getElementById('adminMap').style.cursor = '';
  }

  function bind() {
    // Sidebar page switching
    document.querySelectorAll('.rail-item[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => switchPage(btn.dataset.page));
    });

    // Any quick goto button
    document.querySelectorAll('[data-goto]').forEach((el) => {
      el.addEventListener('click', () => switchPage(el.dataset.goto));
    });

    // Overview region cards jump cleanly to Coffee Shop filtered by that region
    document.querySelectorAll('[data-quick-jump]').forEach((card) => {
      card.addEventListener('click', () => {
        setLevel(card.dataset.quickJump);
        switchPage('page-coffee');
      });
    });

    // Region filter chips across all pages
    document.querySelectorAll('.chip[data-level]').forEach((c) => {
      c.addEventListener('click', () => setLevel(c.dataset.level));
    });

    // Map Editor city toggle: Kota Bekasi (UMKM)
    document.getElementById('btnMapCityBekasi')?.addEventListener('click', () => {
      state.mapCity = 'bekasi';
      document.querySelectorAll('#page-map .chip[data-level]').forEach((c) => c.classList.remove('active'));
      document.getElementById('btnMapCityBekasi').classList.add('active');
      renderMapLayers();
      zoomMap();
    });

    // Synced search across topbar + Coffee table + Fire table
    let searchTimer = null;
    function syncSearch(val, fromGlobal = false) {
      state.search = val.trim();
      const g = document.getElementById('adminGlobalSearch');
      const c = document.getElementById('coffeeTableSearch');
      const f = document.getElementById('fireTableSearch');
      const u = document.getElementById('umkmTableSearch');
      [g, c, f, u].forEach((inp) => { if (inp && inp.value !== val) inp.value = val; });

      const has = Boolean(state.search);
      document.getElementById('btnClearGlobalSearch')?.classList.toggle('visible', has);
      document.getElementById('btnClearCoffeeSearch')?.classList.toggle('visible', has);
      document.getElementById('btnClearFireSearch')?.classList.toggle('visible', has);
      document.getElementById('btnClearUmkmSearch')?.classList.toggle('visible', has);

      if (fromGlobal && has && state.activePage === 'page-overview') {
        switchPage('page-coffee');
      }
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { loadAll(false); }, 180);
    }

    document.getElementById('adminGlobalSearch').addEventListener('input', (e) => syncSearch(e.target.value, true));
    document.getElementById('coffeeTableSearch').addEventListener('input', (e) => syncSearch(e.target.value, false));
    document.getElementById('fireTableSearch').addEventListener('input', (e) => syncSearch(e.target.value, false));
    document.getElementById('umkmTableSearch')?.addEventListener('input', (e) => syncSearch(e.target.value, false));

    document.getElementById('btnClearGlobalSearch').addEventListener('click', () => syncSearch(''));
    document.getElementById('btnClearCoffeeSearch').addEventListener('click', () => syncSearch(''));
    document.getElementById('btnClearFireSearch').addEventListener('click', () => syncSearch(''));
    document.getElementById('btnClearUmkmSearch')?.addEventListener('click', () => syncSearch(''));

    // Create buttons
    ['btnOvAddCoffee', 'btnAddCoffee', 'btnMapAddCoffee'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => openCreate('coffeeshop'));
    });
    ['btnOvAddFire', 'btnAddFire', 'btnMapAddFire'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => openCreate('firestation'));
    });
    ['btnAddUmkm', 'btnMapAddUmkm'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => openCreate('umkm_bekasi'));
    });

    // Export buttons
    ['btnOvGeoJSON', 'btnPageExportGeoJSON'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => { window.location.href = '/api/export/geojson/?layer=all'; });
    });
    ['btnExportCoffeeCSV', 'btnPageExportCoffeeCSV'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => { window.location.href = '/api/export/csv/?layer=coffeeshop'; });
    });
    ['btnExportFireCSV', 'btnPageExportFireCSV'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => { window.location.href = '/api/export/csv/?layer=firestation'; });
    });
    ['btnExportUmkmCSV', 'btnPageExportUmkmCSV'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => { window.location.href = '/api/export/csv/?kota=Kota+Bekasi&layer=umkm_bekasi'; });
    });
    ['btnExportUmkmGeoJSON', 'btnPageExportUmkmGeoJSON'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => { window.location.href = '/api/export/geojson/?kota=Kota+Bekasi&layer=umkm_bekasi'; });
    });

    // Modals & map picker
    document.getElementById('crudForm').addEventListener('submit', saveForm);
    document.getElementById('btnCloseCrudModal').addEventListener('click', () => document.getElementById('crudModal').classList.remove('open'));
    document.getElementById('btnCancelModal').addEventListener('click', () => document.getElementById('crudModal').classList.remove('open'));
    document.getElementById('btnPickOnMap').addEventListener('click', startPicker);
    document.getElementById('btnCancelPick').addEventListener('click', () => { stopPicker(); document.getElementById('crudModal').classList.add('open'); });

    document.getElementById('btnCloseDelete').addEventListener('click', () => document.getElementById('deleteModal').classList.remove('open'));
    document.getElementById('btnCancelDelete').addEventListener('click', () => document.getElementById('deleteModal').classList.remove('open'));
    document.getElementById('btnConfirmDelete').addEventListener('click', doDelete);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    imgBarista = document.body.dataset.imgBarista || '';
    imgDamkar = document.body.dataset.imgDamkar || '';
    initAdminVideo();
    initMap();
    bind();
    await loadAll(true);
  });
})();
