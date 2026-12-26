import csv
import json
import math
import ssl
import time
import urllib.request
from collections import Counter
from functools import wraps

from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required, user_passes_test
from django.db.models import Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods

from .models import CoffeeShop, FireStation, RegionBoundary, UmkmBekasi

ALLOWED_KOTA = 'Jakarta Selatan'
ALLOWED_KOTA_BEKASI = 'Kota Bekasi'
ALLOWED_KECAMATAN = 'Pasar Minggu'
ALLOWED_KELURAHAN = 'Jati Padang'


def is_admin_user(user):
    return user.is_authenticated and (user.is_staff or user.is_superuser)


def admin_api_required(view_func):
    @wraps(view_func)
    def _wrapped(request, *args, **kwargs):
        if not is_admin_user(request.user):
            return JsonResponse(
                {'error': 'Akses ditolak. Silakan login sebagai Admin terlebih dahulu.'},
                status=403,
            )
        return view_func(request, *args, **kwargs)
    return _wrapped


def admin_write_required(view_func):
    """Izinkan GET untuk publik (read-only), wajibkan login Admin untuk POST/PUT/PATCH/DELETE."""
    @wraps(view_func)
    def _wrapped(request, *args, **kwargs):
        if request.method != 'GET':
            return admin_api_required(view_func)(request, *args, **kwargs)
        return view_func(request, *args, **kwargs)
    return _wrapped


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, a)))


def _point_in_ring(lon, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _point_in_geom(lon, lat, geom):
    gtype = geom.get('type')
    coords = geom.get('coordinates', [])
    if gtype == 'Polygon' and coords:
        return _point_in_ring(lon, lat, coords[0])
    if gtype == 'MultiPolygon':
        return any(_point_in_ring(lon, lat, poly[0]) for poly in coords if poly)
    return False


def detect_region_by_coords(lat, lon):
    # Prioritize the 3 selected boundaries (Jati Padang -> Pasar Minggu -> Jakarta Selatan)
    for kel in RegionBoundary.objects.filter(level='kelurahan', name__iexact=ALLOWED_KELURAHAN):
        try:
            if _point_in_geom(lon, lat, json.loads(kel.geojson_geometry)):
                return ALLOWED_KECAMATAN, ALLOWED_KELURAHAN
        except Exception:
            pass
    for kec in RegionBoundary.objects.filter(level='kecamatan', name__iexact=ALLOWED_KECAMATAN):
        try:
            if _point_in_geom(lon, lat, json.loads(kec.geojson_geometry)):
                return ALLOWED_KECAMATAN, ''
        except Exception:
            pass
    for kel in RegionBoundary.objects.filter(level='kelurahan'):
        try:
            if _point_in_geom(lon, lat, json.loads(kel.geojson_geometry)):
                return kel.parent_kecamatan, kel.name
        except Exception:
            continue
    for kec in RegionBoundary.objects.filter(level='kecamatan'):
        try:
            if _point_in_geom(lon, lat, json.loads(kec.geojson_geometry)):
                return kec.name, ''
        except Exception:
            continue
    return '', ''


# ==================== PAGES (USER vs ADMIN) ====================

@ensure_csrf_cookie
def dashboard_view(request):
    """Halaman Dashboard Publik (User) — Read-Only (peta interaktif, filter wilayah, grafik, dan ekspor)."""
    context = {
        'coffee_categories': [c[0] for c in CoffeeShop.KATEGORI_CHOICES],
        'fire_types': [t[0] for t in FireStation.TIPE_CHOICES],
        'is_admin': is_admin_user(request.user),
    }
    return render(request, 'webgis/dashboard.html', context)


@ensure_csrf_cookie
def admin_login_view(request):
    """Halaman Login khusus Admin untuk masuk ke Panel Admin Database."""
    if is_admin_user(request.user):
        return redirect('admin_panel')

    error = ''
    username_val = ''
    next_url = request.GET.get('next') or request.POST.get('next') or '/panel-admin/'

    if request.method == 'POST':
        username_val = (request.POST.get('username') or '').strip()
        password = request.POST.get('password') or ''
        user = authenticate(request, username=username_val, password=password)
        if user is not None and (user.is_staff or user.is_superuser):
            login(request, user)
            return redirect(next_url if next_url.startswith('/') else '/panel-admin/')
        error = 'Username atau password Admin salah, atau akun tidak memiliki hak akses Admin.'

    return render(request, 'webgis/login.html', {
        'error': error,
        'username': username_val,
        'next': next_url,
    })


@require_http_methods(['GET', 'POST'])
def admin_logout_view(request):
    logout(request)
    return redirect('dashboard')


@login_required(login_url='/login/')
@user_passes_test(is_admin_user, login_url='/login/')
@ensure_csrf_cookie
def admin_panel_view(request):
    """Halaman Panel Admin DB (Khusus Admin Login) — CRUD Penuh + Peta Editor."""
    context = {
        'coffee_categories': [c[0] for c in CoffeeShop.KATEGORI_CHOICES],
        'fire_types': [t[0] for t in FireStation.TIPE_CHOICES],
        'admin_username': request.user.username,
    }
    return render(request, 'webgis/admin_panel.html', context)


# ==================== PUBLIC SPATIAL APIs ====================

@require_http_methods(['GET'])
def api_boundaries(request):
    """Mengembalikan batas wilayah GeoJSON untuk Kota terpilih (default: Jakarta Selatan, 10 Kec, 65 Kel; atau Kota Bekasi, 11 Kec) beserta regions_tree dinamis."""
    kota_param = (request.GET.get('kota') or '').strip()
    is_bekasi = kota_param.lower() in ('kota bekasi', 'bekasi')
    active_kota = ALLOWED_KOTA_BEKASI if is_bekasi else ALLOWED_KOTA

    if is_bekasi:
        item_by_kec = Counter(UmkmBekasi.objects.values_list('kecamatan', flat=True))
        fire_by_kec = Counter()
        item_by_kel = Counter()
        fire_by_kel = Counter()
    else:
        item_by_kec = Counter(CoffeeShop.objects.values_list('kecamatan', flat=True))
        fire_by_kec = Counter(FireStation.objects.values_list('kecamatan', flat=True))
        item_by_kel = Counter(CoffeeShop.objects.values_list('kelurahan', flat=True))
        fire_by_kel = Counter(FireStation.objects.values_list('kelurahan', flat=True))

    kota_feats = []
    kec_feats = []
    kel_feats = []
    regions_tree = {}

    for b in RegionBoundary.objects.filter(kota__iexact=active_kota).order_by('level', 'parent_kecamatan', 'name'):
        if b.level == 'kota':
            c_cnt = UmkmBekasi.objects.count() if is_bekasi else CoffeeShop.objects.filter(kota__iexact=b.name).count()
            f_cnt = 0 if is_bekasi else FireStation.objects.filter(kota__iexact=b.name).count()
            kota_feats.append(b.to_geojson_feature({
                'coffee_count': c_cnt,
                'fire_count': f_cnt,
                'total_count': c_cnt + f_cnt,
            }))
        elif b.level == 'kecamatan':
            c_cnt = item_by_kec.get(b.name, 0)
            f_cnt = fire_by_kec.get(b.name, 0)
            kec_feats.append(b.to_geojson_feature({
                'coffee_count': c_cnt,
                'fire_count': f_cnt,
                'total_count': c_cnt + f_cnt,
            }))
            regions_tree.setdefault(b.name, [])
        elif b.level == 'kelurahan':
            c_cnt = item_by_kel.get(b.name, 0)
            f_cnt = fire_by_kel.get(b.name, 0)
            kel_feats.append(b.to_geojson_feature({
                'coffee_count': c_cnt,
                'fire_count': f_cnt,
                'total_count': c_cnt + f_cnt,
            }))
            parent_kec = b.parent_kecamatan or ''
            if parent_kec:
                regions_tree.setdefault(parent_kec, []).append({
                    'name': b.name,
                    'coffee_count': c_cnt,
                    'fire_count': f_cnt,
                    'total_count': c_cnt + f_cnt,
                    'is_focus': (not is_bekasi) and (b.name == ALLOWED_KELURAHAN),
                })

    # Urutkan kelurahan secara alfabetis di tiap kecamatan
    for kec_name in list(regions_tree.keys()):
        regions_tree[kec_name].sort(key=lambda item: item['name'])

    regions_tree = dict(sorted(regions_tree.items(), key=lambda kv: kv[0]))

    return JsonResponse({
        'active_kota': active_kota,
        'available_cities': [
            {'value': ALLOWED_KOTA, 'label': 'Kota Jakarta Selatan'},
            {'value': ALLOWED_KOTA_BEKASI, 'label': 'Kota Bekasi (UMKM)'},
        ],
        'kota': {'type': 'FeatureCollection', 'features': kota_feats},
        'kecamatan': {'type': 'FeatureCollection', 'features': kec_feats},
        'kelurahan': {'type': 'FeatureCollection', 'features': kel_feats},
        'regions_tree': regions_tree,
        'focus': {
            'kota': active_kota,
            'kecamatan': '' if is_bekasi else ALLOWED_KECAMATAN,
            'kelurahan': '' if is_bekasi else ALLOWED_KELURAHAN,
        },
    })


@require_http_methods(['GET'])
def api_dashboard_data(request):
    # Scope wilayah: mendukung Kota Jakarta Selatan (default) & Kota Bekasi (UMKM)
    kota_param = (request.GET.get('kota') or '').strip()
    is_bekasi = kota_param.lower() in ('kota bekasi', 'bekasi')
    level = request.GET.get('level', '').strip().lower()  # optional: kota | kecamatan | kelurahan
    kec = request.GET.get('kecamatan', '').strip()
    kel = request.GET.get('kelurahan', '').strip()
    kategori = request.GET.get('kategori', '').strip()
    tipe_pos = request.GET.get('tipe_pos', '').strip()
    q = request.GET.get('q', '').strip()

    if is_bekasi:
        umkm_qs = UmkmBekasi.objects.all()
        if kec:
            umkm_qs = umkm_qs.filter(kecamatan__iexact=kec)
        if kategori:
            umkm_qs = umkm_qs.filter(kategori__iexact=kategori)
        if q:
            umkm_qs = umkm_qs.filter(
                Q(nama__icontains=q)
                | Q(afiliasi_franchise__icontains=q)
                | Q(kecamatan__icontains=q)
                | Q(range_harga__icontains=q)
                | Q(jenis_jalan__icontains=q)
            )

        filtered_umkm = list(umkm_qs)
        all_umkm = list(UmkmBekasi.objects.all())

        umkm_features = []
        for u in filtered_umkm:
            props = u.to_dict()
            props['nearest_fire'] = None
            umkm_features.append({
                'type': 'Feature',
                'geometry': {'type': 'Point', 'coordinates': [u.longitude, u.latitude]},
                'properties': props,
            })

        rated = [u.rating for u in filtered_umkm if u.rating is not None]
        avg_rating = round(sum(rated) / len(rated), 2) if rated else None
        order_online_cnt = sum(1 for u in filtered_umkm if (u.order_online or '').lower() == 'ya')
        franchise_cnt = sum(1 for u in filtered_umkm if u.kategori == 'Jaringan / Franchise')

        by_kec_counter = Counter(u.kecamatan for u in all_umkm)
        by_region = [
            {'name': name, 'coffee_count': cnt, 'fire_count': 0}
            for name, cnt in sorted(by_kec_counter.items(), key=lambda x: -x[1])
        ]
        by_cat = dict(Counter(u.kategori for u in filtered_umkm))
        by_franchise = dict(Counter(u.afiliasi_franchise for u in filtered_umkm).most_common(6))
        recent_umkm = [u.to_dict() for u in UmkmBekasi.objects.order_by('-updated_at')[:4]]

        return JsonResponse({
            'coffeeshops': {'type': 'FeatureCollection', 'features': umkm_features},
            'umkm_bekasi': {'type': 'FeatureCollection', 'features': umkm_features},
            'firestations': {'type': 'FeatureCollection', 'features': []},
            'active_region': {
                'level': 'kecamatan' if kec else 'kota',
                'kota': ALLOWED_KOTA_BEKASI,
                'kecamatan': kec,
                'kelurahan': '',
            },
            'analytics': {
                'kpi': {
                    'total_coffee': len(filtered_umkm),
                    'total_fire': 0,
                    'avg_rating': avg_rating,
                    'rated_count': len(rated),
                    'avg_nearest_km': 0,
                    'pct_within_3km': 0,
                    'pct_within_1500m': 0,
                    'order_online_count': order_online_cnt,
                    'franchise_count': franchise_cnt,
                    'kota_coffee': len(all_umkm),
                    'kota_fire': 0,
                    'pasarminggu_coffee': 0,
                    'pasarminggu_fire': 0,
                    'jatipadang_coffee': 0,
                    'jatipadang_fire': 0,
                    'bekasi_total': len(all_umkm),
                },
                'by_region': by_region,
                'coffee_by_category': by_cat,
                'fire_by_type': {},
                'distance_buckets': by_franchise,
                'recent_coffee': recent_umkm,
                'recent_fire': [],
            },
        })

    # Hanya gunakan default focus dari parameter level jika kecamatan/kelurahan tidak dikirim eksplisit
    if not kec and not kel:
        if level == 'kelurahan':
            kec = ALLOWED_KECAMATAN
            kel = ALLOWED_KELURAHAN
        elif level == 'kecamatan':
            kec = ALLOWED_KECAMATAN
            kel = ''
        elif level == 'kota':
            kec = ''
            kel = ''

    # Default data scope: Kota Jakarta Selatan (atau filter Kec. Pasar Minggu / Kel. Jati Padang)
    coffee_qs = CoffeeShop.objects.filter(kota__iexact=ALLOWED_KOTA)
    fire_qs = FireStation.objects.filter(kota__iexact=ALLOWED_KOTA)

    if kec:
        coffee_qs = coffee_qs.filter(kecamatan__iexact=kec)
        fire_qs = fire_qs.filter(kecamatan__iexact=kec)
    if kel:
        coffee_qs = coffee_qs.filter(kelurahan__iexact=kel)
        fire_qs = fire_qs.filter(kelurahan__iexact=kel)
    if kategori:
        coffee_qs = coffee_qs.filter(kategori__iexact=kategori)
    if tipe_pos:
        fire_qs = fire_qs.filter(tipe_pos__iexact=tipe_pos)
    if q:
        coffee_qs = coffee_qs.filter(
            Q(nama__icontains=q)
            | Q(alamat__icontains=q)
            | Q(kategori__icontains=q)
            | Q(kelurahan__icontains=q)
            | Q(kecamatan__icontains=q)
        )
        fire_qs = fire_qs.filter(
            Q(nama__icontains=q)
            | Q(alamat__icontains=q)
            | Q(tipe_pos__icontains=q)
            | Q(sektor__icontains=q)
            | Q(kelurahan__icontains=q)
            | Q(kecamatan__icontains=q)
        )

    all_fires = list(FireStation.objects.filter(kota__iexact=ALLOWED_KOTA))
    all_coffees = list(CoffeeShop.objects.filter(kota__iexact=ALLOWED_KOTA))
    filtered_coffees = list(coffee_qs)
    filtered_fires = list(fire_qs)

    coffee_features = []
    nearest_distances = []
    dist_buckets = {'< 1 km': 0, '1 - 2 km': 0, '2 - 3 km': 0, '> 3 km': 0}
    within_1500 = 0
    within_3000 = 0

    for cs in filtered_coffees:
        props = cs.to_dict()
        nearest = None
        min_d = float('inf')
        for fs in all_fires:
            d = haversine_km(cs.latitude, cs.longitude, fs.latitude, fs.longitude)
            if d < min_d:
                min_d = d
                nearest = fs
        if nearest is not None:
            est_min = max(1, round((min_d / 28.0) * 60 + 2))
            props['nearest_fire'] = {
                'id': nearest.id,
                'nama': nearest.nama,
                'tipe_pos': nearest.tipe_pos,
                'kecamatan': nearest.kecamatan,
                'distance_km': round(min_d, 2),
                'distance_m': int(round(min_d * 1000)),
                'est_minutes': est_min,
                'latitude': nearest.latitude,
                'longitude': nearest.longitude,
            }
            nearest_distances.append(min_d)
            if min_d <= 1.5:
                within_1500 += 1
            if min_d <= 3.0:
                within_3000 += 1
            if min_d < 1.0:
                dist_buckets['< 1 km'] += 1
            elif min_d < 2.0:
                dist_buckets['1 - 2 km'] += 1
            elif min_d <= 3.0:
                dist_buckets['2 - 3 km'] += 1
            else:
                dist_buckets['> 3 km'] += 1
        else:
            props['nearest_fire'] = None

        coffee_features.append({
            'type': 'Feature',
            'geometry': {'type': 'Point', 'coordinates': [cs.longitude, cs.latitude]},
            'properties': props,
        })

    fire_features = []
    for fs in filtered_fires:
        props = fs.to_dict()
        c_1500 = 0
        c_3000 = 0
        for cs in all_coffees:
            d = haversine_km(fs.latitude, fs.longitude, cs.latitude, cs.longitude)
            if d <= 1.5:
                c_1500 += 1
            if d <= 3.0:
                c_3000 += 1
        props['coffee_within_1500m'] = c_1500
        props['coffee_within_3000m'] = c_3000
        fire_features.append({
            'type': 'Feature',
            'geometry': {'type': 'Point', 'coordinates': [fs.longitude, fs.latitude]},
            'properties': props,
        })

    rated = [c.rating for c in filtered_coffees if c.rating is not None]
    avg_rating = round(sum(rated) / len(rated), 2) if rated else None
    avg_nearest_km = round(sum(nearest_distances) / len(nearest_distances), 2) if nearest_distances else 0
    pct_within_3km = round((within_3000 / len(nearest_distances)) * 100, 1) if nearest_distances else 0
    pct_within_1500m = round((within_1500 / len(nearest_distances)) * 100, 1) if nearest_distances else 0

    # Summary comparison strictly across the 3 administrative levels
    kota_coffee = CoffeeShop.objects.filter(kota__iexact=ALLOWED_KOTA).count()
    kota_fire = FireStation.objects.filter(kota__iexact=ALLOWED_KOTA).count()
    pm_coffee = CoffeeShop.objects.filter(kecamatan__iexact=ALLOWED_KECAMATAN).count()
    pm_fire = FireStation.objects.filter(kecamatan__iexact=ALLOWED_KECAMATAN).count()
    jp_coffee = CoffeeShop.objects.filter(kelurahan__iexact=ALLOWED_KELURAHAN).count()
    jp_fire = FireStation.objects.filter(kelurahan__iexact=ALLOWED_KELURAHAN).count()

    by_region = [
        {'name': 'Kota Jakarta Selatan', 'coffee_count': kota_coffee, 'fire_count': kota_fire},
        {'name': 'Kec. Pasar Minggu', 'coffee_count': pm_coffee, 'fire_count': pm_fire},
        {'name': 'Kel. Jati Padang', 'coffee_count': jp_coffee, 'fire_count': jp_fire},
    ]
    if kec and kec.lower() != ALLOWED_KECAMATAN.lower():
        by_region.append({
            'name': f'Kec. {kec}',
            'coffee_count': CoffeeShop.objects.filter(kota__iexact=ALLOWED_KOTA, kecamatan__iexact=kec).count(),
            'fire_count': FireStation.objects.filter(kota__iexact=ALLOWED_KOTA, kecamatan__iexact=kec).count(),
        })
    if kel and kel.lower() != ALLOWED_KELURAHAN.lower():
        by_region.append({
            'name': f'Kel. {kel}',
            'coffee_count': CoffeeShop.objects.filter(kota__iexact=ALLOWED_KOTA, kelurahan__iexact=kel).count(),
            'fire_count': FireStation.objects.filter(kota__iexact=ALLOWED_KOTA, kelurahan__iexact=kel).count(),
        })

    coffee_by_cat = dict(Counter(c.kategori for c in filtered_coffees))
    fire_by_type = dict(Counter(f.tipe_pos for f in filtered_fires))

    recent_coffee = [c.to_dict() for c in CoffeeShop.objects.order_by('-updated_at')[:4]]
    recent_fire = [f.to_dict() for f in FireStation.objects.order_by('-updated_at')[:4]]

    return JsonResponse({
        'coffeeshops': {'type': 'FeatureCollection', 'features': coffee_features},
        'firestations': {'type': 'FeatureCollection', 'features': fire_features},
        'active_region': {
            'level': 'kelurahan' if kel else ('kecamatan' if kec else 'kota'),
            'kota': ALLOWED_KOTA,
            'kecamatan': kec,
            'kelurahan': kel,
        },
        'analytics': {
            'kpi': {
                'total_coffee': len(filtered_coffees),
                'total_fire': len(filtered_fires),
                'avg_rating': avg_rating,
                'rated_count': len(rated),
                'avg_nearest_km': avg_nearest_km,
                'pct_within_3km': pct_within_3km,
                'pct_within_1500m': pct_within_1500m,
                'kota_coffee': kota_coffee,
                'kota_fire': kota_fire,
                'pasarminggu_coffee': pm_coffee,
                'pasarminggu_fire': pm_fire,
                'jatipadang_coffee': jp_coffee,
                'jatipadang_fire': jp_fire,
                'bekasi_total': UmkmBekasi.objects.count(),
            },
            'by_region': by_region,
            'coffee_by_category': coffee_by_cat,
            'fire_by_type': fire_by_type,
            'distance_buckets': dist_buckets,
            'recent_coffee': recent_coffee,
            'recent_fire': recent_fire,
        },
    })


@require_http_methods(['GET'])
def api_locate_region(request):
    try:
        lat = float(request.GET.get('lat', ''))
        lng = float(request.GET.get('lng', ''))
    except ValueError:
        return JsonResponse({'error': 'Koordinat lat/lng tidak valid'}, status=400)
    kec, kel = detect_region_by_coords(lat, lng)
    return JsonResponse({
        'kota': ALLOWED_KOTA if kec else '',
        'kecamatan': kec or ALLOWED_KECAMATAN,
        'kelurahan': kel or ALLOWED_KELURAHAN,
        'inside_jaksel': bool(kec),
    })


def _parse_json_body(request):
    try:
        return json.loads(request.body.decode('utf-8'))
    except Exception:
        return None


def _validate_coords(data):
    try:
        lat = float(data.get('latitude'))
        lng = float(data.get('longitude'))
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            return None, None, 'Nilai latitude/longitude di luar rentang geografis.'
        return round(lat, 6), round(lng, 6), None
    except (TypeError, ValueError):
        return None, None, 'Latitude dan Longitude wajib berupa angka desimal valid.'


# ==================== CRUD API: COFFEE SHOP (GET PUBLIK, WRITE KHUSUS ADMIN) ====================

@require_http_methods(['GET', 'POST'])
@admin_write_required
def api_coffeeshop_list_create(request):
    if request.method == 'GET':
        rows = [c.to_dict() for c in CoffeeShop.objects.all()]
        return JsonResponse({'count': len(rows), 'results': rows})

    data = _parse_json_body(request)
    if not data:
        return JsonResponse({'error': 'Payload JSON tidak valid.'}, status=400)

    nama = (data.get('nama') or '').strip()
    if not nama:
        return JsonResponse({'error': 'Nama Coffee Shop wajib diisi.'}, status=400)

    lat, lng, err = _validate_coords(data)
    if err:
        return JsonResponse({'error': err}, status=400)

    kec = (data.get('kecamatan') or ALLOWED_KECAMATAN).strip()
    kel = (data.get('kelurahan') or ALLOWED_KELURAHAN).strip()

    rating = data.get('rating')
    try:
        rating_val = round(float(rating), 1) if rating not in (None, '') else None
        if rating_val is not None and not (0.0 <= rating_val <= 5.0):
            return JsonResponse({'error': 'Rating harus antara 0.0 hingga 5.0.'}, status=400)
    except ValueError:
        return JsonResponse({'error': 'Format rating tidak valid.'}, status=400)

    try:
        ulasan_val = int(data.get('jumlah_ulasan') or 0)
    except ValueError:
        ulasan_val = 0

    obj = CoffeeShop.objects.create(
        nama=nama,
        kategori=(data.get('kategori') or 'Kafe Independen').strip(),
        kota=(data.get('kota') or ALLOWED_KOTA).strip(),
        kecamatan=kec,
        kelurahan=kel,
        alamat=(data.get('alamat') or f'Kel. {kel}, Kec. {kec}, {ALLOWED_KOTA}').strip(),
        rating=rating_val,
        jumlah_ulasan=max(0, ulasan_val),
        jam_operasional=(data.get('jam_operasional') or '08.00 - 22.00').strip(),
        sumber_data=(data.get('sumber_data') or 'Google Maps / Input Panel Admin').strip(),
        latitude=lat,
        longitude=lng,
        catatan=(data.get('catatan') or '').strip(),
    )
    return JsonResponse({'message': 'Data Coffee Shop berhasil ditambahkan.', 'data': obj.to_dict()}, status=201)


@require_http_methods(['GET', 'PUT', 'PATCH', 'DELETE'])
@admin_write_required
def api_coffeeshop_detail(request, pk):
    obj = get_object_or_404(CoffeeShop, pk=pk)

    if request.method == 'GET':
        return JsonResponse({'data': obj.to_dict()})

    if request.method == 'DELETE':
        nama = obj.nama
        obj.delete()
        return JsonResponse({'message': f'Coffee Shop "{nama}" berhasil dihapus.'})

    data = _parse_json_body(request)
    if not data:
        return JsonResponse({'error': 'Payload JSON tidak valid.'}, status=400)

    if 'nama' in data:
        nama = (data.get('nama') or '').strip()
        if not nama:
            return JsonResponse({'error': 'Nama Coffee Shop wajib diisi.'}, status=400)
        obj.nama = nama

    if 'latitude' in data or 'longitude' in data:
        lat, lng, err = _validate_coords({
            'latitude': data.get('latitude', obj.latitude),
            'longitude': data.get('longitude', obj.longitude),
        })
        if err:
            return JsonResponse({'error': err}, status=400)
        obj.latitude = lat
        obj.longitude = lng

    for field in ('kategori', 'kota', 'kecamatan', 'kelurahan', 'alamat', 'jam_operasional', 'sumber_data', 'catatan'):
        if field in data and data[field] is not None:
            setattr(obj, field, str(data[field]).strip())

    if 'rating' in data:
        r = data.get('rating')
        if r in (None, ''):
            obj.rating = None
        else:
            try:
                rv = round(float(r), 1)
                if not (0.0 <= rv <= 5.0):
                    return JsonResponse({'error': 'Rating harus antara 0.0 hingga 5.0.'}, status=400)
                obj.rating = rv
            except ValueError:
                return JsonResponse({'error': 'Format rating tidak valid.'}, status=400)

    if 'jumlah_ulasan' in data:
        try:
            obj.jumlah_ulasan = max(0, int(data.get('jumlah_ulasan') or 0))
        except ValueError:
            pass

    obj.save()
    return JsonResponse({'message': 'Data Coffee Shop berhasil diperbarui.', 'data': obj.to_dict()})


# ==================== CRUD API: POS PEMADAM KEBAKARAN (GET PUBLIK, WRITE KHUSUS ADMIN) ====================

@require_http_methods(['GET', 'POST'])
@admin_write_required
def api_firestation_list_create(request):
    if request.method == 'GET':
        rows = [f.to_dict() for f in FireStation.objects.all()]
        return JsonResponse({'count': len(rows), 'results': rows})

    data = _parse_json_body(request)
    if not data:
        return JsonResponse({'error': 'Payload JSON tidak valid.'}, status=400)

    nama = (data.get('nama') or '').strip()
    if not nama:
        return JsonResponse({'error': 'Nama Pos Pemadam Kebakaran wajib diisi.'}, status=400)

    lat, lng, err = _validate_coords(data)
    if err:
        return JsonResponse({'error': err}, status=400)

    kec = (data.get('kecamatan') or ALLOWED_KECAMATAN).strip()
    kel = (data.get('kelurahan') or ALLOWED_KELURAHAN).strip()

    obj = FireStation.objects.create(
        nama=nama,
        tipe_pos=(data.get('tipe_pos') or 'Pos Pemadam').strip(),
        sektor=(data.get('sektor') or f'Sektor {kec}').strip(),
        kota=(data.get('kota') or ALLOWED_KOTA).strip(),
        kecamatan=kec,
        kelurahan=kel,
        alamat=(data.get('alamat') or f'Kel. {kel}, Kec. {kec}, {ALLOWED_KOTA}').strip(),
        call_center=(data.get('call_center') or '021-7694519').strip(),
        nomor_darurat=(data.get('nomor_darurat') or '112').strip(),
        whatsapp=(data.get('whatsapp') or '085892099310').strip(),
        email=(data.get('email') or 'damkar.jaksel@jakarta.go.id').strip(),
        jam_operasional=(data.get('jam_operasional') or 'Siaga 24 Jam').strip(),
        sumber_data=(data.get('sumber_data') or 'pemadam.jakarta.go.id (Sudin Gulkarmat Jakarta Selatan)').strip(),
        latitude=lat,
        longitude=lng,
        catatan=(data.get('catatan') or '').strip(),
    )
    return JsonResponse({'message': 'Data Pos Pemadam Kebakaran berhasil ditambahkan.', 'data': obj.to_dict()}, status=201)


@require_http_methods(['GET', 'PUT', 'PATCH', 'DELETE'])
@admin_write_required
def api_firestation_detail(request, pk):
    obj = get_object_or_404(FireStation, pk=pk)

    if request.method == 'GET':
        return JsonResponse({'data': obj.to_dict()})

    if request.method == 'DELETE':
        nama = obj.nama
        obj.delete()
        return JsonResponse({'message': f'Pos Pemadam "{nama}" berhasil dihapus.'})

    data = _parse_json_body(request)
    if not data:
        return JsonResponse({'error': 'Payload JSON tidak valid.'}, status=400)

    if 'nama' in data:
        nama = (data.get('nama') or '').strip()
        if not nama:
            return JsonResponse({'error': 'Nama Pos Pemadam wajib diisi.'}, status=400)
        obj.nama = nama

    if 'latitude' in data or 'longitude' in data:
        lat, lng, err = _validate_coords({
            'latitude': data.get('latitude', obj.latitude),
            'longitude': data.get('longitude', obj.longitude),
        })
        if err:
            return JsonResponse({'error': err}, status=400)
        obj.latitude = lat
        obj.longitude = lng

    for field in (
        'tipe_pos', 'sektor', 'kota', 'kecamatan', 'kelurahan', 'alamat',
        'call_center', 'nomor_darurat', 'whatsapp', 'email', 'jam_operasional',
        'sumber_data', 'catatan',
    ):
        if field in data and data[field] is not None:
            setattr(obj, field, str(data[field]).strip())

    obj.save()
    return JsonResponse({'message': 'Data Pos Pemadam Kebakaran berhasil diperbarui.', 'data': obj.to_dict()})


# ==================== CRUD API: UMKM BEKASI (GET PUBLIK, WRITE KHUSUS ADMIN) ====================

@require_http_methods(['GET', 'POST'])
@admin_write_required
def api_umkm_list_create(request):
    if request.method == 'GET':
        rows = [u.to_dict() for u in UmkmBekasi.objects.all()]
        return JsonResponse({'count': len(rows), 'results': rows})

    data = _parse_json_body(request)
    if not data:
        return JsonResponse({'error': 'Payload JSON tidak valid.'}, status=400)

    nama = (data.get('nama') or '').strip()
    if not nama:
        return JsonResponse({'error': 'Nama UMKM wajib diisi.'}, status=400)

    lat, lng, err = _validate_coords(data)
    if err:
        return JsonResponse({'error': err}, status=400)

    kec = (data.get('kecamatan') or 'Bekasi Selatan').strip()
    rating = data.get('rating')
    try:
        rating_val = round(float(rating), 1) if rating not in (None, '') else None
        if rating_val is not None and not (0.0 <= rating_val <= 5.0):
            return JsonResponse({'error': 'Rating harus antara 0.0 hingga 5.0.'}, status=400)
    except ValueError:
        return JsonResponse({'error': 'Format rating tidak valid.'}, status=400)

    try:
        ulasan_val = int(data.get('jumlah_ulasan') or 0)
    except ValueError:
        ulasan_val = 0

    obj = UmkmBekasi.objects.create(
        nama=nama,
        afiliasi_franchise=(data.get('afiliasi_franchise') or 'Independen / Lainnya').strip(),
        kategori=(data.get('kategori') or 'Kafe Independen').strip(),
        kota=ALLOWED_KOTA_BEKASI,
        kecamatan=kec,
        kelurahan=(data.get('kelurahan') or '').strip(),
        alamat=(data.get('alamat') or f'Kec. {kec}, {ALLOWED_KOTA_BEKASI}, Jawa Barat').strip(),
        rating=rating_val,
        jumlah_ulasan=max(0, ulasan_val),
        range_harga=(data.get('range_harga') or '').strip(),
        jenis_jalan=(data.get('jenis_jalan') or '').strip(),
        order_online=(data.get('order_online') or 'Ya').strip(),
        sumber_data=(data.get('sumber_data') or 'Input Dashboard UMKM Bekasi').strip(),
        latitude=lat,
        longitude=lng,
        catatan=(data.get('catatan') or '').strip(),
    )
    return JsonResponse({'message': 'Data UMKM Bekasi berhasil ditambahkan.', 'data': obj.to_dict()}, status=201)


@require_http_methods(['GET', 'PUT', 'PATCH', 'DELETE'])
@admin_write_required
def api_umkm_detail(request, pk):
    obj = get_object_or_404(UmkmBekasi, pk=pk)

    if request.method == 'GET':
        return JsonResponse({'data': obj.to_dict()})

    if request.method == 'DELETE':
        nama = obj.nama
        obj.delete()
        return JsonResponse({'message': f'UMKM Bekasi "{nama}" berhasil dihapus.'})

    data = _parse_json_body(request)
    if not data:
        return JsonResponse({'error': 'Payload JSON tidak valid.'}, status=400)

    if 'nama' in data:
        nama = (data.get('nama') or '').strip()
        if not nama:
            return JsonResponse({'error': 'Nama UMKM wajib diisi.'}, status=400)
        obj.nama = nama

    if 'latitude' in data or 'longitude' in data:
        lat, lng, err = _validate_coords({
            'latitude': data.get('latitude', obj.latitude),
            'longitude': data.get('longitude', obj.longitude),
        })
        if err:
            return JsonResponse({'error': err}, status=400)
        obj.latitude = lat
        obj.longitude = lng

    for field in (
        'afiliasi_franchise', 'kategori', 'kecamatan', 'kelurahan', 'alamat',
        'range_harga', 'jenis_jalan', 'order_online', 'sumber_data', 'catatan',
    ):
        if field in data and data[field] is not None:
            setattr(obj, field, str(data[field]).strip())

    if 'rating' in data:
        r = data.get('rating')
        if r in (None, ''):
            obj.rating = None
        else:
            try:
                rv = round(float(r), 1)
                if not (0.0 <= rv <= 5.0):
                    return JsonResponse({'error': 'Rating harus antara 0.0 hingga 5.0.'}, status=400)
                obj.rating = rv
            except ValueError:
                return JsonResponse({'error': 'Format rating tidak valid.'}, status=400)

    if 'jumlah_ulasan' in data:
        try:
            obj.jumlah_ulasan = max(0, int(data.get('jumlah_ulasan') or 0))
        except ValueError:
            pass

    obj.save()
    return JsonResponse({'message': 'Data UMKM Bekasi berhasil diperbarui.', 'data': obj.to_dict()})


# ==================== EXPORT GEOJSON & CSV ====================

@require_http_methods(['GET'])
def api_export_geojson(request):
    layer = request.GET.get('layer', 'all')
    kota_param = (request.GET.get('kota') or '').strip()
    is_bekasi = kota_param.lower() in ('kota bekasi', 'bekasi') or layer == 'umkm_bekasi'
    kec = request.GET.get('kecamatan', '').strip()
    kel = request.GET.get('kelurahan', '').strip()

    features = []
    if is_bekasi:
        qs = UmkmBekasi.objects.all()
        if kec:
            qs = qs.filter(kecamatan__iexact=kec)
        for u in qs:
            features.append({
                'type': 'Feature',
                'geometry': {'type': 'Point', 'coordinates': [u.longitude, u.latitude]},
                'properties': u.to_dict(),
            })
        fc = {'type': 'FeatureCollection', 'features': features}
        resp = HttpResponse(json.dumps(fc, ensure_ascii=False, indent=2), content_type='application/geo+json; charset=utf-8')
        resp['Content-Disposition'] = 'attachment; filename="webgis_umkm_bekasi.geojson"'
        return resp

    if layer in ('all', 'coffeeshop'):
        qs = CoffeeShop.objects.filter(kota__iexact=ALLOWED_KOTA)
        if kec:
            qs = qs.filter(kecamatan__iexact=kec)
        if kel:
            qs = qs.filter(kelurahan__iexact=kel)
        for c in qs:
            features.append({
                'type': 'Feature',
                'geometry': {'type': 'Point', 'coordinates': [c.longitude, c.latitude]},
                'properties': c.to_dict(),
            })

    if layer in ('all', 'firestation'):
        qs = FireStation.objects.filter(kota__iexact=ALLOWED_KOTA)
        if kec:
            qs = qs.filter(kecamatan__iexact=kec)
        if kel:
            qs = qs.filter(kelurahan__iexact=kel)
        for f in qs:
            features.append({
                'type': 'Feature',
                'geometry': {'type': 'Point', 'coordinates': [f.longitude, f.latitude]},
                'properties': f.to_dict(),
            })

    fc = {'type': 'FeatureCollection', 'features': features}
    resp = HttpResponse(json.dumps(fc, ensure_ascii=False, indent=2), content_type='application/geo+json; charset=utf-8')
    resp['Content-Disposition'] = f'attachment; filename="webgis_jaksel_{layer}.geojson"'
    return resp


@require_http_methods(['GET'])
def api_export_csv(request):
    layer = request.GET.get('layer', 'coffeeshop')
    kota_param = (request.GET.get('kota') or '').strip()
    is_bekasi = kota_param.lower() in ('kota bekasi', 'bekasi') or layer == 'umkm_bekasi'
    kec = request.GET.get('kecamatan', '').strip()
    kel = request.GET.get('kelurahan', '').strip()

    resp = HttpResponse(content_type='text/csv; charset=utf-8')
    filename = 'webgis_umkm_bekasi.csv' if is_bekasi else f'webgis_jaksel_{layer}.csv'
    resp['Content-Disposition'] = f'attachment; filename="{filename}"'
    resp.write('\ufeff')
    writer = csv.writer(resp)

    if is_bekasi:
        writer.writerow(['ID', 'Nama UMKM', 'Afiliasi Franchise', 'Kategori', 'Kota', 'Kecamatan', 'Alamat', 'Rating', 'Jumlah Ulasan', 'Range Harga', 'Jenis Jalan', 'Order Online', 'Latitude', 'Longitude', 'Sumber Data'])
        qs = UmkmBekasi.objects.all()
        if kec:
            qs = qs.filter(kecamatan__iexact=kec)
        for u in qs:
            writer.writerow([u.id, u.nama, u.afiliasi_franchise, u.kategori, u.kota, u.kecamatan, u.alamat, u.rating or '', u.jumlah_ulasan, u.range_harga, u.jenis_jalan, u.order_online, u.latitude, u.longitude, u.sumber_data])
        return resp

    if layer == 'firestation':
        writer.writerow(['ID', 'Nama Pos', 'Tipe Pos', 'Sektor', 'Kota', 'Kecamatan', 'Kelurahan', 'Alamat', 'Call Center', 'Darurat', 'Jam Operasional', 'Latitude', 'Longitude', 'Sumber Data'])
        qs = FireStation.objects.filter(kota__iexact=ALLOWED_KOTA)
        if kec:
            qs = qs.filter(kecamatan__iexact=kec)
        if kel:
            qs = qs.filter(kelurahan__iexact=kel)
        for f in qs:
            writer.writerow([f.id, f.nama, f.tipe_pos, f.sektor, f.kota, f.kecamatan, f.kelurahan, f.alamat, f.call_center, f.nomor_darurat, f.jam_operasional, f.latitude, f.longitude, f.sumber_data])
    else:
        writer.writerow(['ID', 'Nama Coffee Shop', 'Kategori', 'Kota', 'Kecamatan', 'Kelurahan', 'Alamat', 'Rating', 'Jumlah Ulasan', 'Jam Operasional', 'Latitude', 'Longitude', 'Sumber Data'])
        qs = CoffeeShop.objects.filter(kota__iexact=ALLOWED_KOTA)
        if kec:
            qs = qs.filter(kecamatan__iexact=kec)
        if kel:
            qs = qs.filter(kelurahan__iexact=kel)
        for c in qs:
            writer.writerow([c.id, c.nama, c.kategori, c.kota, c.kecamatan, c.kelurahan, c.alamat, c.rating or '', c.jumlah_ulasan, c.jam_operasional, c.latitude, c.longitude, c.sumber_data])

    return resp


# ==================== REAL-TIME WEATHER API (OPEN-METEO JAKARTA SELATAN) ====================

_WEATHER_CACHE = {'ts': 0, 'data': None}

WMO_WEATHER_ID = {
    0: ('Cerah', '☀️'),
    1: ('Cerah Berawan', '🌤️'),
    2: ('Berawan Sebagian', '⛅'),
    3: ('Berawan', '☁️'),
    45: ('Berkabut', '🌫️'),
    48: ('Kabut Tebal', '🌫️'),
    51: ('Gerimis Ringan', '🌦️'),
    53: ('Gerimis Sedang', '🌦️'),
    55: ('Gerimis Lebat', '🌧️'),
    61: ('Hujan Ringan', '🌧️'),
    63: ('Hujan Sedang', '🌧️'),
    65: ('Hujan Lebat', '⛈️'),
    80: ('Hujan Lokal Ringan', '🌦️'),
    81: ('Hujan Lokal Sedang', '🌧️'),
    82: ('Hujan Deras', '⛈️'),
    95: ('Hujan Petir', '⛈️'),
    96: ('Badai Petir', '⛈️'),
    99: ('Badai Petir Lebat', '⛈️'),
}


@require_http_methods(['GET'])
def api_weather(request):
    """Mengambil cuaca real-time & prakiraan (Saat ini, Hari ini, Besok, Lusa) dari Open-Meteo untuk Jati Padang, Pasar Minggu, dan Jakarta Selatan."""
    now = time.time()
    if _WEATHER_CACHE['data'] and (now - _WEATHER_CACHE['ts']) < 600:
        return JsonResponse(_WEATHER_CACHE['data'])

    spots = [
        {'name': 'Kel. Jati Padang', 'subtitle': 'Pasar Minggu', 'lat': -6.2890, 'lon': 106.8320},
        {'name': 'Kec. Pasar Minggu', 'subtitle': 'Jakarta Selatan', 'lat': -6.2850, 'lon': 106.8435},
        {'name': 'Kota Jakarta Selatan', 'subtitle': 'DKI Jakarta', 'lat': -6.2615, 'lon': 106.8106},
    ]

    lats = ','.join(str(s['lat']) for s in spots)
    lons = ','.join(str(s['lon']) for s in spots)
    url = (
        'https://api.open-meteo.com/v1/forecast'
        f'?latitude={lats}&longitude={lons}'
        '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m'
        '&daily=weather_code,temperature_2m_max,temperature_2m_min'
        '&forecast_days=4&timezone=Asia%2FJakarta'
    )

    try:
        ctx = ssl._create_unverified_context()
        req = urllib.request.Request(url, headers={'User-Agent': 'TitikSkena-WebGIS/1.0'})
        with urllib.request.urlopen(req, timeout=7, context=ctx) as resp:
            raw = json.loads(resp.read().decode('utf-8'))

        items = raw if isinstance(raw, list) else [raw]
        regions_weather = []
        for idx, spot in enumerate(spots):
            r = items[idx] if idx < len(items) else items[0]
            cur = r.get('current', {})
            daily = r.get('daily', {})
            c_code = int(cur.get('weather_code', 2))
            c_desc, c_icon = WMO_WEATHER_ID.get(c_code, ('Berawan', '⛅'))

            d_dates = daily.get('time', [])
            d_codes = daily.get('weather_code', [])
            d_max = daily.get('temperature_2m_max', [])
            d_min = daily.get('temperature_2m_min', [])

            def build_day(day_i):
                if day_i < len(d_codes):
                    dc = int(d_codes[day_i])
                    dd, di = WMO_WEATHER_ID.get(dc, ('Berawan', '⛅'))
                    avg_t = round((float(d_max[day_i]) + float(d_min[day_i])) / 2.0, 1)
                    return {
                        'date': d_dates[day_i],
                        'temp': avg_t,
                        'temp_min': round(float(d_min[day_i]), 1),
                        'temp_max': round(float(d_max[day_i]), 1),
                        'condition': dd,
                        'icon': di,
                    }
                return {'date': '', 'temp': 30.0, 'temp_min': 25.0, 'temp_max': 32.0, 'condition': 'Berawan', 'icon': '⛅'}

            regions_weather.append({
                'name': spot['name'],
                'subtitle': spot['subtitle'],
                'saat_ini': {
                    'date': cur.get('time', '')[:10],
                    'temp': round(float(cur.get('temperature_2m', 30)), 1),
                    'humidity': int(cur.get('relative_humidity_2m', 72)),
                    'wind_kmh': round(float(cur.get('wind_speed_10m', 8)), 1),
                    'condition': c_desc,
                    'icon': c_icon,
                },
                'hari_ini': build_day(0),
                'besok': build_day(1),
                'lusa': build_day(2),
            })

        jp_cur = regions_weather[0]['saat_ini']
        payload = {
            'location': 'Jati Padang, Jakarta Selatan',
            'temperature': jp_cur['temp'],
            'humidity': jp_cur['humidity'],
            'wind_kmh': jp_cur['wind_kmh'],
            'condition': jp_cur['condition'],
            'icon': jp_cur['icon'],
            'regions': regions_weather,
            'source': 'Open-Meteo Real-Time',
        }
        _WEATHER_CACHE['ts'] = now
        _WEATHER_CACHE['data'] = payload
        return JsonResponse(payload)
    except Exception:
        fallback_regions = [
            {
                'name': s['name'],
                'subtitle': s['subtitle'],
                'saat_ini': {'date': '', 'temp': 30.5, 'humidity': 74, 'wind_kmh': 8.5, 'condition': 'Cerah Berawan', 'icon': '⛅'},
                'hari_ini': {'date': '', 'temp': 30.0, 'temp_min': 25.0, 'temp_max': 32.5, 'condition': 'Hujan Ringan', 'icon': '🌦️'},
                'besok': {'date': '', 'temp': 29.0, 'temp_min': 24.5, 'temp_max': 31.5, 'condition': 'Berawan', 'icon': '☁️'},
                'lusa': {'date': '', 'temp': 29.5, 'temp_min': 25.0, 'temp_max': 32.0, 'condition': 'Cerah Berawan', 'icon': '🌤️'},
            }
            for s in spots
        ]
        return JsonResponse({
            'location': 'Jati Padang, Jakarta Selatan',
            'temperature': 30.5,
            'humidity': 74,
            'wind_kmh': 8.5,
            'condition': 'Cerah Berawan',
            'icon': '⛅',
            'regions': fallback_regions,
            'source': 'Estimasi Jakarta Selatan',
        })

