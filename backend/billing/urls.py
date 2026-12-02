from django.urls import path

from .views import (
    checkout,
    credit_note_list,
    credit_note_lookup,
    held_bill_delete,
    held_bills_list,
    hold_bill,
    invoice_list,
    invoice_lookup,
    print_receipt,
    process_return,
)

urlpatterns = [
    path("checkout/", checkout, name="billing-checkout"),
    path("hold/", hold_bill, name="billing-hold"),
    path("held/", held_bills_list, name="billing-held-list"),
    path("held/<int:pk>/", held_bill_delete, name="billing-held-delete"),
    path("invoices/", invoice_list, name="invoice-list"),
    path("invoices/lookup/", invoice_lookup, name="invoice-lookup"),
    path("invoices/<int:pk>/return/", process_return, name="invoice-return"),
    path("invoices/<int:pk>/print/", print_receipt, name="invoice-print"),
    path("credit-notes/", credit_note_list, name="credit-note-list"),
    path("credit-notes/<str:code>/", credit_note_lookup, name="credit-note-lookup"),
]
