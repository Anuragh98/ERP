from django.contrib import admin

from .models import CreditNote, Invoice, InvoiceItem, Payment

admin.site.register(Invoice)
admin.site.register(InvoiceItem)
admin.site.register(Payment)
admin.site.register(CreditNote)
