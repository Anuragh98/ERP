from decimal import Decimal

from django.conf import settings
from django.db import models

from catalog.models import ProductVariant


class Invoice(models.Model):
    STATUS_PAID = "PAID"
    STATUS_HELD = "HELD"
    STATUS_RETURNED = "RETURNED"
    STATUS_PARTIAL_RETURN = "PARTIAL_RETURN"
    STATUS_CHOICES = [
        (STATUS_PAID, "Paid"),
        (STATUS_HELD, "Held"),
        (STATUS_RETURNED, "Returned"),
        (STATUS_PARTIAL_RETURN, "Partial Return"),
    ]

    invoice_number = models.CharField(max_length=32, unique=True, db_index=True)
    counter_id = models.CharField(max_length=32, default="CTR-01", db_index=True)
    cashier = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="invoices",
    )
    customer_name = models.CharField(max_length=120, blank=True, default="Walk-in Customer")
    customer_phone = models.CharField(max_length=20, blank=True, default="")
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    total_cgst = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    total_sgst = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    total_igst = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    round_off = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal("0.00"))
    grand_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    status = models.CharField(
        max_length=20, choices=STATUS_CHOICES, default=STATUS_PAID, db_index=True
    )
    is_interstate = models.BooleanField(default=False)
    client_offline_id = models.CharField(
        max_length=64, unique=True, null=True, blank=True, db_index=True
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.invoice_number} ({self.status}) - Rs.{self.grand_total}"


class InvoiceItem(models.Model):
    invoice = models.ForeignKey(
        Invoice, on_delete=models.CASCADE, related_name="items"
    )
    variant = models.ForeignKey(
        ProductVariant, on_delete=models.PROTECT, related_name="invoice_items"
    )
    quantity = models.DecimalField(max_digits=10, decimal_places=3)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    discount_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("0.00")
    )
    taxable_value = models.DecimalField(max_digits=12, decimal_places=2)
    cgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0.00"))
    cgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    sgst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0.00"))
    sgst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    igst_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0.00"))
    igst_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    line_total = models.DecimalField(max_digits=12, decimal_places=2)
    returned_qty = models.DecimalField(
        max_digits=10, decimal_places=3, default=Decimal("0.000")
    )

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return f"{self.invoice.invoice_number} - {self.variant.sku} x {self.quantity}"


class Payment(models.Model):
    MODE_CASH = "CASH"
    MODE_UPI = "UPI"
    MODE_CARD = "CARD"
    MODE_CREDIT_NOTE = "CREDIT_NOTE"
    MODE_CHOICES = [
        (MODE_CASH, "Cash"),
        (MODE_UPI, "UPI"),
        (MODE_CARD, "Card"),
        (MODE_CREDIT_NOTE, "Credit Note"),
    ]

    invoice = models.ForeignKey(
        Invoice, on_delete=models.CASCADE, related_name="payments"
    )
    mode = models.CharField(max_length=16, choices=MODE_CHOICES, db_index=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    reference_number = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return f"{self.mode} Rs.{self.amount} ({self.invoice.invoice_number})"


class CreditNote(models.Model):
    code = models.CharField(max_length=32, unique=True, db_index=True)
    original_invoice = models.ForeignKey(
        Invoice, on_delete=models.PROTECT, related_name="issued_credit_notes"
    )
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    is_redeemed = models.BooleanField(default=False, db_index=True)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.code} - Rs.{self.amount} ({'Redeemed' if self.is_redeemed else 'Active'})"
