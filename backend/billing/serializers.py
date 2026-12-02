from rest_framework import serializers

from .models import CreditNote, Invoice, InvoiceItem, Payment


class InvoiceItemSerializer(serializers.ModelSerializer):
    sku = serializers.CharField(source="variant.sku", read_only=True)
    barcode = serializers.CharField(source="variant.barcode", read_only=True)
    product_name = serializers.CharField(source="variant.product.name", read_only=True)
    hsn_code = serializers.CharField(source="variant.product.hsn_code", read_only=True)
    unit_type = serializers.CharField(source="variant.unit_type", read_only=True)
    size = serializers.CharField(source="variant.size", read_only=True)
    color = serializers.CharField(source="variant.color", read_only=True)

    class Meta:
        model = InvoiceItem
        fields = [
            "id",
            "variant",
            "sku",
            "barcode",
            "product_name",
            "hsn_code",
            "unit_type",
            "size",
            "color",
            "quantity",
            "unit_price",
            "discount_percent",
            "taxable_value",
            "cgst_rate",
            "cgst_amount",
            "sgst_rate",
            "sgst_amount",
            "igst_rate",
            "igst_amount",
            "line_total",
            "returned_qty",
        ]


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = ["id", "mode", "amount", "reference_number"]


class CreditNoteSerializer(serializers.ModelSerializer):
    original_invoice_number = serializers.CharField(
        source="original_invoice.invoice_number", read_only=True
    )

    class Meta:
        model = CreditNote
        fields = [
            "id",
            "code",
            "original_invoice",
            "original_invoice_number",
            "amount",
            "is_redeemed",
            "expires_at",
            "created_at",
        ]


class InvoiceSerializer(serializers.ModelSerializer):
    items = InvoiceItemSerializer(many=True, read_only=True)
    payments = PaymentSerializer(many=True, read_only=True)
    cashier_username = serializers.CharField(
        source="cashier.username", read_only=True, default=""
    )
    issued_credit_notes = CreditNoteSerializer(many=True, read_only=True)

    class Meta:
        model = Invoice
        fields = [
            "id",
            "invoice_number",
            "counter_id",
            "cashier",
            "cashier_username",
            "customer_name",
            "customer_phone",
            "subtotal",
            "total_cgst",
            "total_sgst",
            "total_igst",
            "discount_amount",
            "round_off",
            "grand_total",
            "status",
            "is_interstate",
            "client_offline_id",
            "created_at",
            "items",
            "payments",
            "issued_credit_notes",
        ]
