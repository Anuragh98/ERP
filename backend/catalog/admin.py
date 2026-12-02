from django.contrib import admin

from .models import Category, Department, Product, ProductVariant

admin.site.register(Department)
admin.site.register(Category)
admin.site.register(Product)
admin.site.register(ProductVariant)
