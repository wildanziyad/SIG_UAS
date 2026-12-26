from django.contrib import admin
from django.urls import path, include

admin.site.site_header = "Admin WebGIS SIG - Jakarta Selatan"
admin.site.site_title = "WebGIS SIG Jakarta Selatan"
admin.site.index_title = "Pengelolaan Data Spasial Coffee Shop & Pos Pemadam Kebakaran"

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', include('webgis.urls')),
]
