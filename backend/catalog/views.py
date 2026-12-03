from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET
from rest_framework import generics, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from inventory.models import StockLedger

from .barcode_utils import is_valid_ean13, render_barcode_png, render_barcode_svg
from .models import Category, Department, Product, ProductVariant
from .serializers import (
    CategorySerializer,
    DepartmentSerializer,
    ProductSerializer,
    ProductVariantSerializer,
)


class DepartmentListCreateView(generics.ListCreateAPIView):
    queryset = Department.objects.all()
    serializer_class = DepartmentSerializer


class CategoryListCreateView(generics.ListCreateAPIView):
    serializer_class = CategorySerializer

    def get_queryset(self):
        qs = Category.objects.select_related("department")
        dept_id = self.request.query_params.get("department")
        if dept_id:
            qs = qs.filter(department_id=dept_id)
        return qs


class ProductListCreateView(generics.ListCreateAPIView):
    serializer_class = ProductSerializer

    def get_queryset(self):
        qs = Product.objects.select_related("department", "category").prefetch_related(
            "variants"
        )
        q = self.request.query_params.get("q", "").strip()
        if q:
            qs = qs.filter(
                Q(name__icontains=q)
                | Q(hsn_code__icontains=q)
                | Q(variants__sku__icontains=q)
                | Q(variants__barcode__icontains=q)
            ).distinct()
        return qs


class ProductVariantListCreateView(generics.ListCreateAPIView):
    serializer_class = ProductVariantSerializer

    def get_queryset(self):
        qs = ProductVariant.objects.select_related(
            "product", "product__department", "product__category"
        )
        q = self.request.query_params.get("q", "").strip()
        dept = self.request.query_params.get("department", "").strip()
        if dept:
            qs = qs.filter(product__department__code__iexact=dept)
        if q:
            qs = qs.filter(
                Q(product__name__icontains=q)
                | Q(sku__icontains=q)
                | Q(barcode__icontains=q)
                | Q(plu_code__iexact=q)
                | Q(product__hsn_code__icontains=q)
            )
        return qs[:100]


class ProductVariantDetailView(generics.RetrieveUpdateAPIView):
    queryset = ProductVariant.objects.select_related(
        "product", "product__department", "product__category"
    )
    serializer_class = ProductVariantSerializer


@api_view(["GET"])
def catalog_sync(request):
    """Return full denormalized variant list for IndexedDB offline cache sync."""
    variants = ProductVariant.objects.select_related(
        "product", "product__department", "product__category"
    ).all()
    serializer = ProductVariantSerializer(variants, many=True)
    return Response(
        {
            "synced_at": timezone.now().isoformat(),
            "count": len(serializer.data),
            "variants": serializer.data,
        }
    )


@api_view(["GET"])
def barcode_lookup(request):
    """
    Resolve a scanned barcode, SKU, or weighing-scale EAN-13 (20-29 prefix: PP IIIII WWWWW C).
    """
    code = (request.query_params.get("code") or "").strip()
    if not code:
        return Response(
            {"detail": "Query parameter 'code' is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    qs = ProductVariant.objects.select_related(
        "product", "product__department", "product__category"
    )

    # Check weighing-scale EAN-13 (prefix 20..29)
    if (
        len(code) == 13
        and code.isdigit()
        and 20 <= int(code[:2]) <= 29
        and is_valid_ean13(code)
    ):
        plu_code = code[2:7]
        weight_grams = int(code[7:12])
        weight_kg = round(weight_grams / 1000.0, 3)
        variant = qs.filter(plu_code=plu_code).first()
        if variant:
            data = ProductVariantSerializer(variant).data
            data["detected_weight_kg"] = weight_kg
            data["is_weight_barcode"] = True
            return Response(data)

    variant = qs.filter(Q(barcode=code) | Q(sku__iexact=code) | Q(plu_code=code)).first()
    if not variant:
        return Response(
            {"detail": f"No product found for code '{code}'."},
            status=status.HTTP_404_NOT_FOUND,
        )

    data = ProductVariantSerializer(variant).data
    data["detected_weight_kg"] = None
    data["is_weight_barcode"] = False
    return Response(data)


@require_GET
def variant_barcode_label(request, pk: int):
    """Render printable SVG or PNG barcode label for a ProductVariant."""
    variant = get_object_or_404(ProductVariant.objects.select_related("product"), pk=pk)
    fmt = (request.GET.get("format") or "svg").lower()
    if fmt == "png":
        img_bytes = render_barcode_png(
            variant.barcode,
            title=variant.product.name,
            sku=variant.sku,
            mrp=str(variant.mrp),
            selling_price=str(variant.selling_price),
        )
        return HttpResponse(img_bytes, content_type="image/png")

    svg_bytes = render_barcode_svg(variant.barcode)
    return HttpResponse(svg_bytes, content_type="image/svg+xml")


@api_view(["POST"])
def quick_add_product_variant(request):
    """
    Atomically create (or attach to) a Product and a new ProductVariant,
    auto-assigning an EAN-13 barcode when omitted and logging opening stock.
    """
    data = request.data
    try:
        department = Department.objects.get(pk=int(data["department_id"]))
        cat_id = data.get("category_id")
        cat_name = (data.get("category_name") or "").strip()
        if cat_id:
            category = Category.objects.get(pk=int(cat_id), department=department)
        elif cat_name:
            category, _ = Category.objects.get_or_create(
                department=department, name=cat_name
            )
        else:
            category, _ = Category.objects.get_or_create(
                department=department, name="General"
            )

        product_name = (data.get("product_name") or "").strip()
        hsn_code = (data.get("hsn_code") or "").strip()
        sku = (data.get("sku") or "").strip().upper()
        client_op_id = (data.get("client_op_id") or "").strip()
        if not product_name or not hsn_code or not sku:
            raise ValueError("product_name, hsn_code, and sku are required.")

        if client_op_id:
            existing = (
                ProductVariant.objects.select_related(
                    "product", "product__department", "product__category"
                )
                .filter(sku=sku, product__name=product_name)
                .first()
            )
            if existing:
                return Response(
                    ProductVariantSerializer(existing).data, status=status.HTTP_200_OK
                )

        tax_inclusive = bool(data.get("tax_inclusive", True))
        is_apparel_slab = bool(data.get("is_apparel_slab", False))
        mrp = Decimal(str(data["mrp"]))
        selling_price = Decimal(str(data["selling_price"]))
        cost_price = Decimal(str(data.get("cost_price") or "0"))
        gst_rate = Decimal(str(data.get("gst_rate") or "5"))
        opening_stock = Decimal(str(data.get("opening_stock") or "0"))
        if opening_stock < Decimal("0"):
            raise ValueError("opening_stock cannot be negative.")

        plu_raw = (data.get("plu_code") or "").strip() or None
        if plu_raw and (len(plu_raw) != 5 or not plu_raw.isdigit()):
            raise ValueError("plu_code must be exactly 5 numeric digits.")

        unit_type = (data.get("unit_type") or ProductVariant.UNIT_PCS).upper()
        if unit_type not in {
            ProductVariant.UNIT_PCS,
            ProductVariant.UNIT_KG,
            ProductVariant.UNIT_MTR,
        }:
            raise ValueError("unit_type must be PCS, KG, or MTR.")

        with transaction.atomic():
            product, _ = Product.objects.get_or_create(
                name=product_name,
                department=department,
                category=category,
                defaults={
                    "hsn_code": hsn_code,
                    "tax_inclusive": tax_inclusive,
                    "is_apparel_slab": is_apparel_slab,
                },
            )
            variant = ProductVariant.objects.create(
                product=product,
                sku=sku,
                barcode=(data.get("barcode") or "").strip(),
                plu_code=plu_raw,
                size=(data.get("size") or "").strip(),
                color=(data.get("color") or "").strip(),
                unit_type=unit_type,
                mrp=mrp,
                selling_price=selling_price,
                cost_price=cost_price,
                gst_rate=gst_rate,
                stock_qty=opening_stock,
            )
            if opening_stock > Decimal("0"):
                op_ref = (
                    f"OPENING [{client_op_id}]"[:64]
                    if client_op_id
                    else "OPENING-STOCK"
                )
                StockLedger.objects.create(
                    variant=variant,
                    change_qty=opening_stock,
                    balance_after=opening_stock,
                    reason=StockLedger.REASON_PURCHASE,
                    reference_id=op_ref,
                )
    except (KeyError, ValueError, TypeError, Department.DoesNotExist, Category.DoesNotExist) as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except IntegrityError as exc:
        if client_op_id:
            existing = (
                ProductVariant.objects.select_related(
                    "product", "product__department", "product__category"
                )
                .filter(sku=sku, product__name=product_name)
                .first()
            )
            if existing:
                return Response(
                    ProductVariantSerializer(existing).data, status=status.HTTP_200_OK
                )
        return Response(
            {"detail": f"Duplicate SKU, barcode, or PLU code: {exc}"},
            status=status.HTTP_409_CONFLICT,
        )

    return Response(
        ProductVariantSerializer(variant).data, status=status.HTTP_201_CREATED
    )
