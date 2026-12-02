from decimal import Decimal
import uuid

from django.core.validators import RegexValidator
from django.db import models

from .barcode_utils import generate_ean13_barcode


class Department(models.Model):
    name = models.CharField(max_length=120, unique=True)
    code = models.CharField(max_length=24, unique=True, db_index=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class Category(models.Model):
    department = models.ForeignKey(
        Department, on_delete=models.PROTECT, related_name="categories"
    )
    name = models.CharField(max_length=120)

    class Meta:
        ordering = ["department__name", "name"]
        unique_together = ("department", "name")
        verbose_name_plural = "Categories"

    def __str__(self) -> str:
        return f"{self.department.code} / {self.name}"


class Product(models.Model):
    name = models.CharField(max_length=255, db_index=True)
    department = models.ForeignKey(
        Department, on_delete=models.PROTECT, related_name="products"
    )
    category = models.ForeignKey(
        Category, on_delete=models.PROTECT, related_name="products"
    )
    hsn_code = models.CharField(max_length=16, db_index=True)
    tax_inclusive = models.BooleanField(default=True)
    is_apparel_slab = models.BooleanField(default=False)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return f"{self.name} (HSN: {self.hsn_code})"


class ProductVariant(models.Model):
    UNIT_PCS = "PCS"
    UNIT_KG = "KG"
    UNIT_MTR = "MTR"
    UNIT_CHOICES = [
        (UNIT_PCS, "Pieces"),
        (UNIT_KG, "Kilograms"),
        (UNIT_MTR, "Meters"),
    ]

    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="variants"
    )
    sku = models.CharField(max_length=64, unique=True)
    barcode = models.CharField(max_length=32, unique=True, db_index=True, blank=True)
    plu_code = models.CharField(
        max_length=5,
        unique=True,
        null=True,
        blank=True,
        db_index=True,
        validators=[RegexValidator(r"^\d{5}$", "PLU code must be exactly 5 digits.")],
    )
    size = models.CharField(max_length=32, blank=True, default="")
    color = models.CharField(max_length=48, blank=True, default="")
    unit_type = models.CharField(
        max_length=8, choices=UNIT_CHOICES, default=UNIT_PCS
    )
    mrp = models.DecimalField(max_digits=12, decimal_places=2)
    selling_price = models.DecimalField(max_digits=12, decimal_places=2)
    cost_price = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0.00")
    )
    gst_rate = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("5.00")
    )
    stock_qty = models.DecimalField(
        max_digits=12, decimal_places=3, default=Decimal("0.000")
    )

    class Meta:
        ordering = ["product__name", "sku"]

    def _generate_unique_barcode(self) -> str:
        for _ in range(20):
            seed = int(uuid.uuid4().int % 10**9)
            candidate = generate_ean13_barcode(sequence_num=seed, prefix="890")
            if not ProductVariant.objects.filter(barcode=candidate).exists():
                return candidate
        raise RuntimeError("Unable to generate a unique EAN-13 barcode.")

    def save(self, *args, **kwargs):
        if self.plu_code == "":
            self.plu_code = None
        if not self.barcode:
            self.barcode = self._generate_unique_barcode()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        attrs = " ".join(part for part in [self.size, self.color] if part)
        suffix = f" ({attrs})" if attrs else ""
        return f"{self.product.name}{suffix} [{self.sku}]"
