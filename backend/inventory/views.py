from decimal import Decimal

from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import StockLedger
from .services import InsufficientStockError, adjust_stock


class StockLedgerSerializer(serializers.ModelSerializer):
    sku = serializers.CharField(source="variant.sku", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)

    class Meta:
        model = StockLedger
        fields = [
            "id",
            "variant",
            "sku",
            "product_name",
            "change_qty",
            "balance_after",
            "reason",
            "reference_id",
            "created_at",
        ]


@api_view(["GET"])
def stock_ledger_list(request):
    qs = StockLedger.objects.select_related("variant", "variant__product").all()
    variant_id = request.query_params.get("variant")
    if variant_id:
        qs = qs.filter(variant_id=variant_id)
    serializer = StockLedgerSerializer(qs[:200], many=True)
    return Response(serializer.data)


@api_view(["POST"])
def manual_stock_adjustment(request):
    try:
        variant_id = int(request.data["variant_id"])
        delta_qty = Decimal(str(request.data["delta_qty"]))
        if delta_qty == Decimal("0"):
            raise ValueError("delta_qty must be non-zero.")
        reason = request.data.get("reason", StockLedger.REASON_ADJUSTMENT)
        valid_reasons = {choice[0] for choice in StockLedger.REASON_CHOICES}
        if reason not in valid_reasons:
            raise ValueError(f"Invalid reason '{reason}'.")
        reference_id = (request.data.get("reference_id") or "MANUAL-ADJ").strip()
        client_op_id = (request.data.get("client_op_id") or "").strip()
    except (KeyError, ValueError, TypeError) as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    if client_op_id:
        op_tag = f"[{client_op_id}]"
        existing = StockLedger.objects.filter(
            variant_id=variant_id, reference_id__endswith=op_tag
        ).first()
        if existing:
            return Response(StockLedgerSerializer(existing).data, status=status.HTTP_200_OK)
        max_base = max(1, 64 - len(op_tag) - 1)
        stored_ref = f"{reference_id[:max_base]} {op_tag}"
    else:
        stored_ref = reference_id[:64]

    try:
        entry = adjust_stock(variant_id, delta_qty, reason, stored_ref)
    except InsufficientStockError as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    return Response(StockLedgerSerializer(entry).data, status=status.HTTP_201_CREATED)
