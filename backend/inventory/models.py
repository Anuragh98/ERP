from django.db import models

from catalog.models import ProductVariant


class StockLedger(models.Model):
    REASON_SALE = "SALE"
    REASON_PURCHASE = "PURCHASE"
    REASON_RETURN = "RETURN"
    REASON_ADJUSTMENT = "ADJUSTMENT"
    REASON_CHOICES = [
        (REASON_SALE, "Sale"),
        (REASON_PURCHASE, "Purchase"),
        (REASON_RETURN, "Return"),
        (REASON_ADJUSTMENT, "Adjustment"),
    ]

    variant = models.ForeignKey(
        ProductVariant, on_delete=models.PROTECT, related_name="stock_ledger_entries"
    )
    change_qty = models.DecimalField(max_digits=12, decimal_places=3)
    balance_after = models.DecimalField(max_digits=12, decimal_places=3)
    reason = models.CharField(max_length=16, choices=REASON_CHOICES, db_index=True)
    reference_id = models.CharField(max_length=64, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.variant.sku} {self.change_qty:+} -> {self.balance_after} ({self.reason})"
