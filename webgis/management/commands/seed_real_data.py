import json
from pathlib import Path
from django.core.management.base import BaseCommand
from django.db import transaction
from webgis.models import RegionBoundary, CoffeeShop, FireStation


class Command(BaseCommand):
    help = 'Memuat seluruh dataset resmi (Pos Pemadam Kebakaran pemadam.jakarta.go.id, Coffee Shop Google Maps & OSM, dan Batas Wilayah GeoJSON Jakarta Selatan) ke database SQLite.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--reset',
            action='store_true',
            help='Hapus data lama sebelum memuat ulang dataset real.',
        )

    @transaction.atomic
    def handle(self, *args, **options):
        data_dir = Path(__file__).resolve().parents[2] / 'data'

        if options['reset']:
            RegionBoundary.objects.all().delete()
            CoffeeShop.objects.all().delete()
            FireStation.objects.all().delete()
            self.stdout.write(self.style.WARNING('Data lama berhasil dibersihkan.'))

        # 1. Seed Administrative Boundaries (Kota, 10 Kecamatan, 65 Kelurahan)
        boundary_files = [
            ('kota_jaksel.geojson', 'kota'),
            ('kecamatan_jaksel.geojson', 'kecamatan'),
            ('kelurahan_jaksel.geojson', 'kelurahan'),
        ]
        b_count = 0
        for fname, level in boundary_files:
            fc = json.loads((data_dir / fname).read_text(encoding='utf-8'))
            for feat in fc.get('features', []):
                props = feat['properties']
                parent_kec = props.get('kecamatan', '') if level == 'kelurahan' else ''
                centroid = props.get('centroid', [106.8106, -6.2615])
                _, created = RegionBoundary.objects.update_or_create(
                    name=props['name'],
                    level=level,
                    parent_kecamatan=parent_kec,
                    defaults={
                        'kota': 'Jakarta Selatan',
                        'osm_id': props.get('osm_id'),
                        'centroid_lng': centroid[0],
                        'centroid_lat': centroid[1],
                        'bbox_json': json.dumps(props.get('bbox', [])),
                        'geojson_geometry': json.dumps(feat['geometry']),
                    },
                )
                b_count += 1

        self.stdout.write(self.style.SUCCESS(f'Batas Wilayah GeoJSON dimuat: {b_count} poligon (1 Kota, 10 Kecamatan, 65 Kelurahan).'))

        # 2. Seed Official Fire Stations (pemadam.jakarta.go.id)
        # Apply verified exact coordinate corrections for Mampang Prapatan posts
        DAMKAR_CORRECTIONS = {
            'Pos Kuningan Barat': ('Mampang Prapatan', 'Kuningan Barat', -6.239866, 106.826709),
            'Pos Bangka': ('Mampang Prapatan', 'Bangka', -6.256412, 106.814780),
        }
        damkar_rows = json.loads((data_dir / 'damkar_jaksel_official.json').read_text(encoding='utf-8'))
        fs_count = 0
        for row in damkar_rows:
            kec = row['kecamatan']
            kel = row['kelurahan']
            lat = row['latitude']
            lon = row['longitude']
            if row['nama'] in DAMKAR_CORRECTIONS:
                kec, kel, lat, lon = DAMKAR_CORRECTIONS[row['nama']]
            FireStation.objects.update_or_create(
                nama=row['nama'],
                defaults={
                    'tipe_pos': row['tipe_pos'],
                    'sektor': row['sektor'],
                    'kota': row.get('kota', 'Jakarta Selatan'),
                    'kecamatan': kec,
                    'kelurahan': kel,
                    'alamat': row['alamat'],
                    'call_center': row.get('call_center', '021-7694519'),
                    'nomor_darurat': row.get('nomor_darurat', '112'),
                    'whatsapp': row.get('whatsapp', '085892099310'),
                    'email': row.get('email', 'damkar.jaksel@jakarta.go.id'),
                    'jam_operasional': row.get('jam_operasional', 'Siaga 24 Jam'),
                    'sumber_data': row.get('sumber_data', 'pemadam.jakarta.go.id (Resmi Sudin Gulkarmat Jakarta Selatan)'),
                    'latitude': lat,
                    'longitude': lon,
                },
            )
            fs_count += 1

        self.stdout.write(self.style.SUCCESS(f'Pos Pemadam Kebakaran Resmi dimuat: {fs_count} lokasi (pemadam.jakarta.go.id).'))

        # 3. Seed Verified Coffee Shops (Google Maps + OpenStreetMap)
        coffee_rows = json.loads((data_dir / 'coffeeshop_jaksel_verified.json').read_text(encoding='utf-8'))
        cs_count = 0
        for row in coffee_rows:
            CoffeeShop.objects.update_or_create(
                nama=row['nama'],
                kecamatan=row['kecamatan'],
                kelurahan=row['kelurahan'],
                defaults={
                    'kategori': row.get('kategori', 'Kafe Independen'),
                    'kota': row.get('kota', 'Jakarta Selatan'),
                    'alamat': row['alamat'],
                    'rating': row.get('rating'),
                    'jumlah_ulasan': row.get('jumlah_ulasan', 0) or 0,
                    'jam_operasional': row.get('jam_operasional') or '08.00 - 22.00',
                    'sumber_data': row.get('sumber_data', 'Google Maps (Terverifikasi)'),
                    'latitude': row['latitude'],
                    'longitude': row['longitude'],
                },
            )
            cs_count += 1

        self.stdout.write(self.style.SUCCESS(f'Persebaran Coffee Shop Terverifikasi dimuat: {cs_count} lokasi.'))
        self.stdout.write(self.style.SUCCESS('Selesai! Database SQLite siap digunakan.'))
