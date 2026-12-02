from django.urls import path

from .views import (
    CategoryListCreateView,
    DepartmentListCreateView,
    ProductListCreateView,
    ProductVariantDetailView,
    ProductVariantListCreateView,
    barcode_lookup,
    catalog_sync,
    quick_add_product_variant,
    variant_barcode_label,
)

urlpatterns = [
    path("departments/", DepartmentListCreateView.as_view(), name="department-list"),
    path("categories/", CategoryListCreateView.as_view(), name="category-list"),
    path("products/", ProductListCreateView.as_view(), name="product-list"),
    path("variants/", ProductVariantListCreateView.as_view(), name="variant-list"),
    path("variants/<int:pk>/", ProductVariantDetailView.as_view(), name="variant-detail"),
    path("quick-add/", quick_add_product_variant, name="catalog-quick-add"),
    path("sync/", catalog_sync, name="catalog-sync"),
    path("lookup/", barcode_lookup, name="barcode-lookup"),
    path("variants/<int:pk>/label/", variant_barcode_label, name="variant-label"),
]
