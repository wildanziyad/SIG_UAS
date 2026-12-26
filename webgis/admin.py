from django.contrib import admin
from .models import RegionBoundary, CoffeeShop, FireStation, UmkmBekasi


@admin.register(RegionBoundary)
class RegionBoundaryAdmin(admin.ModelAdmin):
    list_display = ('name', 'level', 'parent_kecamatan', 'kota', 'centroid_lat', 'centroid_lng')
    list_filter = ('level', 'parent_kecamatan')
    search_fields = ('name', 'parent_kecamatan')


@admin.register(CoffeeShop)
class CoffeeShopAdmin(admin.ModelAdmin):
    list_display = ('nama', 'kategori', 'kelurahan', 'kecamatan', 'rating', 'jumlah_ulasan', 'sumber_data')
    list_filter = ('kategori', 'kecamatan', 'kelurahan', 'sumber_data')
    search_fields = ('nama', 'alamat', 'kelurahan', 'kecamatan')


@admin.register(FireStation)
class FireStationAdmin(admin.ModelAdmin):
    list_display = ('nama', 'tipe_pos', 'sektor', 'kelurahan', 'kecamatan', 'call_center', 'nomor_darurat')
    list_filter = ('tipe_pos', 'sektor', 'kecamatan')
    search_fields = ('nama', 'alamat', 'sektor', 'kelurahan', 'kecamatan')


@admin.register(UmkmBekasi)
class UmkmBekasiAdmin(admin.ModelAdmin):
    list_display = ('nama', 'afiliasi_franchise', 'kategori', 'kecamatan', 'rating', 'jumlah_ulasan', 'order_online')
    list_filter = ('kategori', 'afiliasi_franchise', 'kecamatan', 'order_online')
    search_fields = ('nama', 'afiliasi_franchise', 'kecamatan', 'alamat', 'jenis_jalan')
