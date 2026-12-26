import json
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from webgis.models import CoffeeShop, FireStation, RegionBoundary


class WebGISRoleAndCrudTests(TestCase):
    def setUp(self):
        self.client = Client()
        User = get_user_model()
        self.admin_user = User.objects.create_superuser('admin', 'admin@sig.local', 'admin123')

        RegionBoundary.objects.create(
            name='Jakarta Selatan',
            level='kota',
            centroid_lat=-6.261,
            centroid_lng=106.810,
            bbox_json=json.dumps([106.74, -6.36, 106.87, -6.20]),
            geojson_geometry=json.dumps({
                'type': 'Polygon',
                'coordinates': [[[106.74, -6.36], [106.87, -6.36], [106.87, -6.20], [106.74, -6.20], [106.74, -6.36]]],
            }),
        )
        RegionBoundary.objects.create(
            name='Pasar Minggu',
            level='kecamatan',
            centroid_lat=-6.288,
            centroid_lng=106.835,
            bbox_json=json.dumps([106.81, -6.32, 106.86, -6.26]),
            geojson_geometry=json.dumps({
                'type': 'Polygon',
                'coordinates': [[[106.81, -6.32], [106.86, -6.32], [106.86, -6.26], [106.81, -6.26], [106.81, -6.32]]],
            }),
        )
        RegionBoundary.objects.create(
            name='Jati Padang',
            level='kelurahan',
            parent_kecamatan='Pasar Minggu',
            centroid_lat=-6.289,
            centroid_lng=106.832,
            bbox_json=json.dumps([106.82, -6.30, 106.842, -6.28]),
            geojson_geometry=json.dumps({
                'type': 'Polygon',
                'coordinates': [[[106.82, -6.30], [106.842, -6.30], [106.842, -6.28], [106.82, -6.28], [106.82, -6.30]]],
            }),
        )
        self.fire = FireStation.objects.create(
            nama='Kantor Sektor Pasar Minggu',
            tipe_pos='Kantor Sektor',
            sektor='Sektor Pasar Minggu',
            kecamatan='Pasar Minggu',
            kelurahan='Jati Padang',
            alamat='Jl. Salihara 1, Jati Padang',
            latitude=-6.284293,
            longitude=106.837817,
        )
        self.coffee = CoffeeShop.objects.create(
            nama='Toko Kopi TUKU - Salihara',
            kategori='Jaringan / Franchise',
            kecamatan='Pasar Minggu',
            kelurahan='Jati Padang',
            alamat='Jl. Salihara No.13, Jati Padang',
            rating=4.6,
            jumlah_ulasan=682,
            latitude=-6.284218,
            longitude=106.838057,
        )

    def test_public_dashboard_hides_admin_crud_and_fokus_text(self):
        r = self.client.get('/')
        self.assertEqual(r.status_code, 200)
        self.assertContains(r, 'Dashboard WebGIS Titik')
        self.assertContains(r, 'brand-skena')
        self.assertContains(r, 'logo_titik_skena.png')
        self.assertContains(r, 'liveDatePill')
        self.assertContains(r, 'liveWeatherPill')
        self.assertNotContains(r, 'Login Admin')
        self.assertNotContains(r, 'Panel Admin')
        self.assertNotContains(r, 'Fokus')
        self.assertNotContains(r, 'Admin DB')

    def test_weather_api_endpoint(self):
        r = self.client.get('/api/weather/')
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn('temperature', body)
        self.assertIn('condition', body)

    def test_admin_panel_requires_login(self):
        r = self.client.get('/panel-admin/')
        self.assertEqual(r.status_code, 302)
        self.assertIn('/login/', r['Location'])

    def test_public_dashboard_is_read_only(self):
        r = self.client.get('/')
        self.assertEqual(r.status_code, 200)
        self.assertNotContains(r, 'btnAddCoffeeHero')
        self.assertNotContains(r, 'btnAddFireHero')
        self.assertNotContains(r, 'btnAddCoffeeTable')
        self.assertNotContains(r, 'btnAddFireTable')
        self.assertContains(r, 'btnExportGeoJSON')
        self.assertContains(r, 'btnExportCSV')

    def test_public_write_endpoints_require_admin_login(self):
        # GET tetap publik (200)
        self.assertEqual(self.client.get('/api/coffeeshops/').status_code, 200)
        self.assertEqual(self.client.get('/api/firestations/').status_code, 200)
        self.assertEqual(self.client.get('/api/umkm-bekasi/').status_code, 200)

        # POST/PUT/DELETE tanpa login wajib ditolak (403)
        self.assertEqual(
            self.client.post('/api/coffeeshops/', data=json.dumps({'nama': 'Unauth'}), content_type='application/json').status_code,
            403,
        )
        self.assertEqual(
            self.client.put(f'/api/coffeeshops/{self.coffee.pk}/', data=json.dumps({'nama': 'Unauth'}), content_type='application/json').status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f'/api/coffeeshops/{self.coffee.pk}/').status_code,
            403,
        )
        self.assertEqual(
            self.client.post('/api/firestations/', data=json.dumps({'nama': 'Unauth'}), content_type='application/json').status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f'/api/firestations/{self.fire.pk}/').status_code,
            403,
        )
        self.assertEqual(
            self.client.post('/api/umkm-bekasi/', data=json.dumps({'nama': 'Unauth'}), content_type='application/json').status_code,
            403,
        )

    def test_boundaries_only_three_regions(self):
        r = self.client.get('/api/boundaries/')
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(len(body['kota']['features']), 1)
        self.assertEqual(len(body['kecamatan']['features']), 1)
        self.assertEqual(len(body['kelurahan']['features']), 1)
        self.assertEqual(body['kelurahan']['features'][0]['properties']['name'], 'Jati Padang')

    def test_admin_login_and_full_crud(self):
        login_res = self.client.post('/login/', {'username': 'admin', 'password': 'admin123'})
        self.assertEqual(login_res.status_code, 302)
        self.assertEqual(login_res['Location'], '/panel-admin/')

        panel_res = self.client.get('/panel-admin/')
        self.assertEqual(panel_res.status_code, 200)
        self.assertContains(panel_res, 'Titik Skena Admin')

        # Create CoffeeShop as Admin
        res = self.client.post(
            '/api/coffeeshops/',
            data=json.dumps({
                'nama': 'Kafe Admin Test',
                'kategori': 'Specialty / Roastery',
                'kecamatan': 'Pasar Minggu',
                'kelurahan': 'Jati Padang',
                'alamat': 'Jl. Jati Padang Raya No.10',
                'rating': 4.8,
                'latitude': -6.2901,
                'longitude': 106.8295,
            }),
            content_type='application/json',
        )
        self.assertEqual(res.status_code, 201)
        pk = res.json()['data']['id']

        # Update
        res_u = self.client.put(
            f'/api/coffeeshops/{pk}/',
            data=json.dumps({'nama': 'Kafe Admin Updated', 'rating': 4.9}),
            content_type='application/json',
        )
        self.assertEqual(res_u.status_code, 200)
        self.assertEqual(res_u.json()['data']['nama'], 'Kafe Admin Updated')

        # Delete
        res_d = self.client.delete(f'/api/coffeeshops/{pk}/')
        self.assertEqual(res_d.status_code, 200)
        self.assertFalse(CoffeeShop.objects.filter(pk=pk).exists())

        # Create/Update/Delete UMKM Bekasi as Admin
        u_res = self.client.post(
            '/api/umkm-bekasi/',
            data=json.dumps({
                'nama': 'UMKM Bekasi Test',
                'kecamatan': 'Rawalumbu',
                'afiliasi_franchise': 'Kopi Kenangan',
                'range_harga': 'Rp. 15.000 s.d 25.000',
                'jenis_jalan': 'Jalan lokal',
                'order_online': 'Ya',
                'rating': 4.6,
                'jumlah_ulasan': 50,
                'latitude': -6.27,
                'longitude': 107.0,
            }),
            content_type='application/json',
        )
        self.assertEqual(u_res.status_code, 201)
        upk = u_res.json()['data']['id']
        self.assertEqual(
            self.client.put(f'/api/umkm-bekasi/{upk}/', data=json.dumps({'nama': 'UMKM Bekasi Updated'}), content_type='application/json').status_code,
            200,
        )
        self.assertEqual(self.client.delete(f'/api/umkm-bekasi/{upk}/').status_code, 200)
