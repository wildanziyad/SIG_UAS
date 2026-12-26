from django.urls import path
from . import views

urlpatterns = [
    # Public User Dashboard (Read-Only)
    path('', views.dashboard_view, name='dashboard'),

    # Admin Authentication & Protected Admin DB Panel (CRUD)
    path('login/', views.admin_login_view, name='admin_login'),
    path('logout/', views.admin_logout_view, name='admin_logout'),
    path('panel-admin/', views.admin_panel_view, name='admin_panel'),

    # Spatial & CRUD APIs
    path('api/boundaries/', views.api_boundaries, name='api_boundaries'),
    path('api/dashboard-data/', views.api_dashboard_data, name='api_dashboard_data'),
    path('api/locate-region/', views.api_locate_region, name='api_locate_region'),
    path('api/coffeeshops/', views.api_coffeeshop_list_create, name='api_coffeeshop_list_create'),
    path('api/coffeeshops/<int:pk>/', views.api_coffeeshop_detail, name='api_coffeeshop_detail'),
    path('api/firestations/', views.api_firestation_list_create, name='api_firestation_list_create'),
    path('api/firestations/<int:pk>/', views.api_firestation_detail, name='api_firestation_detail'),
    path('api/umkm-bekasi/', views.api_umkm_list_create, name='api_umkm_list_create'),
    path('api/umkm-bekasi/<int:pk>/', views.api_umkm_detail, name='api_umkm_detail'),
    path('api/export/geojson/', views.api_export_geojson, name='api_export_geojson'),
    path('api/export/csv/', views.api_export_csv, name='api_export_csv'),
    path('api/weather/', views.api_weather, name='api_weather'),
]
