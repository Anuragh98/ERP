"""
Management command to seed realistic multi-department Indian retail catalog & cashier user.
Usage: python manage.py seed_pos
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from catalog.barcode_utils import generate_ean13_barcode
from catalog.models import Category, Department, Product, ProductVariant


class Command(BaseCommand):
    help = "Seed Mega-Retail POS with departments, categories, products, variants, and cashier user."

    @transaction.atomic
    def handle(self, *args, **options):
        User = get_user_model()
        cashier, created = User.objects.get_or_create(
            username="cashier1",
            defaults={"first_name": "Ramesh", "last_name": "Kumar", "is_staff": True},
        )
        if created:
            cashier.set_password("pos12345")
            cashier.save()

        dept_specs = [
            ("TEXTILE", "Textiles & Silks"),
            ("GARMENT", "Readymade Garments"),
            ("GROCERY", "Groceries & Staples"),
            ("UTENSIL", "Utensils & Kitchenware"),
            ("ELEC", "Electronics & Appliances"),
        ]
        departments = {}
        for code, name in dept_specs:
            dept, _ = Department.objects.get_or_create(code=code, defaults={"name": name})
            departments[code] = dept

        cat_specs = [
            ("TEXTILE", "Silk Sarees"),
            ("TEXTILE", "Running Fabric"),
            ("GARMENT", "Mens Shirts"),
            ("GARMENT", "Womens Ethnic"),
            ("GARMENT", "Kids Wear"),
            ("GROCERY", "Loose Staples (Scale)"),
            ("GROCERY", "Packaged FMCG"),
            ("UTENSIL", "Cookware"),
            ("UTENSIL", "Dining & Pooja"),
            ("ELEC", "Home Appliances"),
            ("ELEC", "Audio & Lighting"),
        ]
        categories = {}
        for dept_code, cat_name in cat_specs:
            cat, _ = Category.objects.get_or_create(
                department=departments[dept_code], name=cat_name
            )
            categories[(dept_code, cat_name)] = cat

        # (dept, cat, name, hsn, tax_inclusive, is_apparel_slab, variants[])
        # variant: (sku, barcode_or_none, plu, size, color, unit, mrp, sp, cost, gst, stock)
        catalog_data = [
            (
                "TEXTILE",
                "Silk Sarees",
                "Kanchipuram Pure Zari Silk Saree",
                "5007",
                True,
                False,
                [
                    ("TEX-KAN-RED", generate_ean13_barcode(100000001), None, "6.2m", "Crimson Red", "PCS", "8500.00", "7950.00", "5900.00", "5.00", "18.000"),
                    ("TEX-KAN-GLD", generate_ean13_barcode(100000002), None, "6.2m", "Temple Gold", "PCS", "11200.00", "10500.00", "7800.00", "5.00", "12.000"),
                ],
            ),
            (
                "TEXTILE",
                "Running Fabric",
                "Pure Mull Cotton Suiting Fabric",
                "5208",
                True,
                False,
                [
                    ("TEX-FAB-IVR", generate_ean13_barcode(100000003), None, "44-inch", "Ivory", "MTR", "320.00", "285.00", "195.00", "5.00", "250.000"),
                ],
            ),
            (
                "GARMENT",
                "Mens Shirts",
                "Classic Linen Blend Formal Shirt",
                "6205",
                True,
                True,
                [
                    ("GAR-SH-M-WHT", generate_ean13_barcode(200000001), None, "M", "White", "PCS", "999.00", "899.00", "520.00", "5.00", "45.000"),
                    ("GAR-SH-L-BLU", generate_ean13_barcode(200000002), None, "L", "Sky Blue", "PCS", "1599.00", "1450.00", "840.00", "12.00", "32.000"),
                ],
            ),
            (
                "GARMENT",
                "Womens Ethnic",
                "Embroidered Chanderi Kurti",
                "6204",
                True,
                True,
                [
                    ("GAR-KU-M-PEA", generate_ean13_barcode(200000003), None, "M", "Peacock Green", "PCS", "1499.00", "1299.00", "760.00", "12.00", "28.000"),
                    ("GAR-KU-S-YLW", generate_ean13_barcode(200000004), None, "S", "Marigold", "PCS", "999.00", "949.00", "560.00", "5.00", "36.000"),
                ],
            ),
            (
                "GARMENT",
                "Kids Wear",
                "Festive Cotton Kurta Pajama Set",
                "6203",
                True,
                True,
                [
                    ("GAR-KD-28-SAF", generate_ean13_barcode(200000005), None, "28", "Saffron", "PCS", "850.00", "799.00", "440.00", "5.00", "40.000"),
                ],
            ),
            (
                "GROCERY",
                "Loose Staples (Scale)",
                "Sona Masoori Raw Rice (Loose)",
                "1006",
                True,
                False,
                [
                    ("GRO-RICE-SM", generate_ean13_barcode(300000001), "10101", "Loose", "Aged White", "KG", "72.00", "64.00", "51.00", "5.00", "850.000"),
                ],
            ),
            (
                "GROCERY",
                "Loose Staples (Scale)",
                "Unpolished Toor Dal (Loose)",
                "0713",
                True,
                False,
                [
                    ("GRO-DAL-TOOR", generate_ean13_barcode(300000002), "10202", "Loose", "Yellow", "KG", "185.00", "168.00", "138.00", "0.00", "420.000"),
                ],
            ),
            (
                "GROCERY",
                "Loose Staples (Scale)",
                "California Badam Almonds (Loose)",
                "0802",
                True,
                False,
                [
                    ("GRO-DRY-BADAM", generate_ean13_barcode(300000003), "10404", "Loose", "Natural", "KG", "960.00", "880.00", "710.00", "12.00", "125.000"),
                ],
            ),
            (
                "GROCERY",
                "Packaged FMCG",
                "Refined Sunflower Oil 1L Pouch",
                "1512",
                True,
                False,
                [
                    ("GRO-OIL-SUN1L", generate_ean13_barcode(300000004), None, "1L", "Standard", "PCS", "165.00", "152.00", "132.00", "5.00", "180.000"),
                ],
            ),
            (
                "GROCERY",
                "Packaged FMCG",
                "Iodized Crystal Salt 1Kg",
                "2501",
                True,
                False,
                [
                    ("GRO-SALT-1KG", generate_ean13_barcode(300000005), None, "1Kg", "White", "PCS", "28.00", "26.00", "19.00", "0.00", "320.000"),
                ],
            ),
            (
                "UTENSIL",
                "Cookware",
                "Hard Anodised Pressure Cooker 5L",
                "7615",
                True,
                False,
                [
                    ("UTN-COOK-5L", generate_ean13_barcode(400000001), None, "5L", "Black", "PCS", "2450.00", "2190.00", "1620.00", "12.00", "24.000"),
                ],
            ),
            (
                "UTENSIL",
                "Dining & Pooja",
                "Heavy Gauge SS Dinner Set 24pc",
                "7323",
                True,
                False,
                [
                    ("UTN-DIN-24P", generate_ean13_barcode(400000002), None, "24pc", "Mirror Steel", "PCS", "3200.00", "2750.00", "1980.00", "12.00", "15.000"),
                ],
            ),
            (
                "ELEC",
                "Home Appliances",
                "2000W Digital Induction Cooktop",
                "8516",
                True,
                False,
                [
                    ("ELC-IND-2000", generate_ean13_barcode(500000001), None, "2000W", "Matte Black", "PCS", "3995.00", "3290.00", "2450.00", "18.00", "16.000"),
                ],
            ),
            (
                "ELEC",
                "Audio & Lighting",
                "9W Cool Daylight LED Bulb",
                "8539",
                True,
                False,
                [
                    ("ELC-LED-9W", "", None, "9W B22", "Cool White", "PCS", "140.00", "99.00", "58.00", "18.00", "210.000"),
                ],
            ),
        ]

        created_variants = 0
        for dept_code, cat_name, prod_name, hsn, tax_inc, apparel_slab, variants in catalog_data:
            product, _ = Product.objects.get_or_create(
                name=prod_name,
                department=departments[dept_code],
                category=categories[(dept_code, cat_name)],
                defaults={
                    "hsn_code": hsn,
                    "tax_inclusive": tax_inc,
                    "is_apparel_slab": apparel_slab,
                },
            )
            for sku, barcode_val, plu, size, color, unit, mrp, sp, cost, gst, stock in variants:
                obj, was_created = ProductVariant.objects.get_or_create(
                    sku=sku,
                    defaults={
                        "product": product,
                        "barcode": barcode_val or "",
                        "plu_code": plu,
                        "size": size,
                        "color": color,
                        "unit_type": unit,
                        "mrp": Decimal(mrp),
                        "selling_price": Decimal(sp),
                        "cost_price": Decimal(cost),
                        "gst_rate": Decimal(gst),
                        "stock_qty": Decimal(stock),
                    },
                )
                if was_created:
                    created_variants += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Seed complete. Total variants in catalog: {ProductVariant.objects.count()} (newly created: {created_variants})."
            )
        )
