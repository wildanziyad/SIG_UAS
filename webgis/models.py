import json
from django.db import models


class RegionBoundary(models.Model):
    LEVEL_CHOICES = [
        ('kota', 'Kabupaten / Kota'),
        ('kecamatan', 'Kecamatan'),
        ('kelurahan', 'Kelurahan'),
    ]

    name = models.CharField(max_length=120, db_index=True)
    level = models.CharField(max_length=20, choices=LEVEL_CHOICES, db_index=True)
    kota = models.CharField(max_length=100, default='Jakarta Selatan')
    parent_kecamatan = models.CharField(max_length=120, blank=True, default='', db_index=True)
    osm_id = models.BigIntegerField(null=True, blank=True)
    centroid_lat = models.FloatField()
    centroid_lng = models.FloatField()
    bbox_json = models.TextField(help_text='[minLng, minLat, maxLng, maxLat]')
    geojson_geometry = models.TextField(help_text='GeoJSON Polygon/MultiPolygon geometry')

    class Meta:
        verbose_name = 'Batas Wilayah Administrasi'
        verbose_name_plural = 'Batas Wilayah Administrasi'
        ordering = ['level', 'parent_kecamatan', 'name']
        unique_together = ('name', 'level', 'parent_kecamatan')

    def __str__(self):
        if self.level == 'kelurahan' and self.parent_kecamatan:
            return f"Kel. {self.name} (Kec. {self.parent_kecamatan})"
        return f"{self.get_level_display()}: {self.name}"

    def to_geojson_feature(self, extra_props=None):
        props = {
            'id': self.id,
            'name': self.name,
            'level': self.level,
            'kota': self.kota,
            'kecamatan': self.parent_kecamatan if self.level == 'kelurahan' else (self.name if self.level == 'kecamatan' else ''),
            'centroid': [self.centroid_lng, self.centroid_lat],
            'bbox': json.loads(self.bbox_json),
            'is_focus': (
                (self.level == 'kota' and self.name == 'Jakarta Selatan')
                or (self.level == 'kecamatan' and self.name == 'Pasar Minggu')
                or (self.level == 'kelurahan' and self.name == 'Jati Padang')
            ),
        }
        if extra_props:
            props.update(extra_props)
        return {
            'type': 'Feature',
            'properties': props,
            'geometry': json.loads(self.geojson_geometry),
        }


class CoffeeShop(models.Model):
    KATEGORI_CHOICES = [
        ('Jaringan / Franchise', 'Jaringan / Franchise'),
        ('Specialty / Roastery', 'Specialty / Roastery'),
        ('Kafe Independen', 'Kafe Independen'),
        ('Kedai Kopi Lokal', 'Kedai Kopi Lokal'),
    ]

    nama = models.CharField(max_length=200)
    kategori = models.CharField(max_length=60, choices=KATEGORI_CHOICES, default='Kafe Independen', db_index=True)
    kota = models.CharField(max_length=100, default='Jakarta Selatan', db_index=True)
    kecamatan = models.CharField(max_length=100, db_index=True)
    kelurahan = models.CharField(max_length=100, db_index=True)
    alamat = models.TextField()
    rating = models.FloatField(null=True, blank=True)
    jumlah_ulasan = models.IntegerField(default=0)
    jam_operasional = models.CharField(max_length=120, blank=True, default='08.00 - 22.00')
    sumber_data = models.CharField(max_length=150, default='Google Maps (Terverifikasi)')
    latitude = models.FloatField()
    longitude = models.FloatField()
    catatan = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Coffee Shop'
        verbose_name_plural = 'Persebaran Coffee Shop'
        ordering = ['kecamatan', 'kelurahan', 'nama']

    def __str__(self):
        return f"{self.nama} ({self.kelurahan}, {self.kecamatan})"

    def to_dict(self):
        return {
            'id': self.id,
            'layer': 'coffeeshop',
            'nama': self.nama,
            'kategori': self.kategori,
            'kota': self.kota,
            'kecamatan': self.kecamatan,
            'kelurahan': self.kelurahan,
            'alamat': self.alamat,
            'rating': self.rating,
            'jumlah_ulasan': self.jumlah_ulasan,
            'jam_operasional': self.jam_operasional,
            'sumber_data': self.sumber_data,
            'latitude': self.latitude,
            'longitude': self.longitude,
            'catatan': self.catatan,
            'updated_at': self.updated_at.strftime('%Y-%m-%d %H:%M') if self.updated_at else '',
        }


class FireStation(models.Model):
    TIPE_CHOICES = [
        ('Kantor Suku Dinas', 'Kantor Suku Dinas'),
        ('Kantor Sektor', 'Kantor Sektor'),
        ('Pos Pemadam', 'Pos Pemadam'),
    ]

    nama = models.CharField(max_length=200)
    tipe_pos = models.CharField(max_length=50, choices=TIPE_CHOICES, default='Pos Pemadam', db_index=True)
    sektor = models.CharField(max_length=120, db_index=True)
    kota = models.CharField(max_length=100, default='Jakarta Selatan', db_index=True)
    kecamatan = models.CharField(max_length=100, db_index=True)
    kelurahan = models.CharField(max_length=100, db_index=True)
    alamat = models.TextField()
    call_center = models.CharField(max_length=50, default='021-7694519')
    nomor_darurat = models.CharField(max_length=30, default='112')
    whatsapp = models.CharField(max_length=50, blank=True, default='085892099310')
    email = models.CharField(max_length=120, blank=True, default='damkar.jaksel@jakarta.go.id')
    jam_operasional = models.CharField(max_length=100, default='Siaga 24 Jam')
    sumber_data = models.CharField(
        max_length=180,
        default='pemadam.jakarta.go.id (Resmi Sudin Gulkarmat Jakarta Selatan)',
    )
    latitude = models.FloatField()
    longitude = models.FloatField()
    catatan = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Pos Pemadam Kebakaran'
        verbose_name_plural = 'Persebaran Pos Pemadam Kebakaran'
        ordering = ['kecamatan', 'tipe_pos', 'nama']

    def __str__(self):
        return f"{self.nama} ({self.kecamatan})"

    def to_dict(self):
        return {
            'id': self.id,
            'layer': 'firestation',
            'nama': self.nama,
            'tipe_pos': self.tipe_pos,
            'sektor': self.sektor,
            'kota': self.kota,
            'kecamatan': self.kecamatan,
            'kelurahan': self.kelurahan,
            'alamat': self.alamat,
            'call_center': self.call_center,
            'nomor_darurat': self.nomor_darurat,
            'whatsapp': self.whatsapp,
            'email': self.email,
            'jam_operasional': self.jam_operasional,
            'sumber_data': self.sumber_data,
            'latitude': self.latitude,
            'longitude': self.longitude,
            'catatan': self.catatan,
            'updated_at': self.updated_at.strftime('%Y-%m-%d %H:%M') if self.updated_at else '',
        }


class UmkmBekasi(models.Model):
    KATEGORI_CHOICES = [
        ('Jaringan / Franchise', 'Jaringan / Franchise'),
        ('Kafe Independen', 'Kafe Independen'),
        ('Kedai Kopi Lokal', 'Kedai Kopi Lokal'),
        ('Specialty / Roastery', 'Specialty / Roastery'),
    ]

    nama = models.CharField(max_length=200)
    afiliasi_franchise = models.CharField(max_length=120, blank=True, default='Independen / Lainnya')
    kategori = models.CharField(max_length=60, choices=KATEGORI_CHOICES, default='Jaringan / Franchise', db_index=True)
    kota = models.CharField(max_length=100, default='Kota Bekasi', db_index=True)
    kode_kecamatan = models.CharField(max_length=20, blank=True, default='')
    kecamatan = models.CharField(max_length=100, db_index=True)
    kelurahan = models.CharField(max_length=100, blank=True, default='', db_index=True)
    alamat = models.TextField(blank=True, default='')
    rating = models.FloatField(null=True, blank=True)
    jumlah_ulasan = models.IntegerField(default=0)
    range_harga = models.CharField(max_length=150, blank=True, default='')
    jenis_jalan = models.CharField(max_length=220, blank=True, default='')
    order_online = models.CharField(max_length=20, blank=True, default='Ya')
    sumber_data = models.CharField(max_length=180, default='Survei UMKM Bekasi (Google Form Mahasiswa)')
    latitude = models.FloatField()
    longitude = models.FloatField()
    catatan = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'UMKM Bekasi'
        verbose_name_plural = 'Persebaran UMKM Bekasi'
        ordering = ['kecamatan', 'nama']

    def __str__(self):
        return f"{self.nama} ({self.kecamatan}, {self.kota})"

    def to_dict(self):
        return {
            'id': self.id,
            'layer': 'umkm_bekasi',
            'nama': self.nama,
            'afiliasi_franchise': self.afiliasi_franchise,
            'kategori': self.kategori,
            'kota': self.kota,
            'kode_kecamatan': self.kode_kecamatan,
            'kecamatan': self.kecamatan,
            'kelurahan': self.kelurahan,
            'alamat': self.alamat,
            'rating': self.rating,
            'jumlah_ulasan': self.jumlah_ulasan,
            'range_harga': self.range_harga,
            'jenis_jalan': self.jenis_jalan,
            'order_online': self.order_online,
            'sumber_data': self.sumber_data,
            'latitude': self.latitude,
            'longitude': self.longitude,
            'catatan': self.catatan,
            'updated_at': self.updated_at.strftime('%Y-%m-%d %H:%M') if self.updated_at else '',
        }
