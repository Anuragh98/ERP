from django.urls import path

from .views import manual_stock_adjustment, stock_ledger_list

urlpatterns = [
    path("ledger/", stock_ledger_list, name="stock-ledger-list"),
    path("adjust/", manual_stock_adjustment, name="stock-adjust"),
]
