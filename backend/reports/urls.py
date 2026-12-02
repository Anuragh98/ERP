from django.urls import path

from .views import daily_sales_summary, export_sales_report

urlpatterns = [
    path("daily-summary/", daily_sales_summary, name="daily-summary"),
    path("export/", export_sales_report, name="export-sales-report"),
]
