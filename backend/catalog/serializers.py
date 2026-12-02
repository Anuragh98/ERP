from rest_framework import serializers

from .models import Category, Department, Product, ProductVariant


class DepartmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Department
        fields = ["id", "name", "code"]


class CategorySerializer(serializers.ModelSerializer):
    department_code = serializers.CharField(source="department.code", read_only=True)

    class Meta:
        model = Category
        fields = ["id", "department", "department_code", "name"]


class ProductVariantSerializer(serializers.ModelSerializer):
    product_id = serializers.IntegerField(source="product.id", read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    hsn_code = serializers.CharField(source="product.hsn_code", read_only=True)
    tax_inclusive = serializers.BooleanField(
        source="product.tax_inclusive", read_only=True
    )
    is_apparel_slab = serializers.BooleanField(
        source="product.is_apparel_slab", read_only=True
    )
    department_id = serializers.IntegerField(
        source="product.department_id", read_only=True
    )
    department_name = serializers.CharField(
        source="product.department.name", read_only=True
    )
    department_code = serializers.CharField(
        source="product.department.code", read_only=True
    )
    category_name = serializers.CharField(
        source="product.category.name", read_only=True
    )

    class Meta:
        model = ProductVariant
        fields = [
            "id",
            "product",
            "product_id",
            "product_name",
            "department_id",
            "department_name",
            "department_code",
            "category_name",
            "hsn_code",
            "tax_inclusive",
            "is_apparel_slab",
            "sku",
            "barcode",
            "plu_code",
            "size",
            "color",
            "unit_type",
            "mrp",
            "selling_price",
            "cost_price",
            "gst_rate",
            "stock_qty",
        ]

    def validate_mrp(self, value):
        if value < 0:
            raise serializers.ValidationError("MRP cannot be negative.")
        return value

    def validate_selling_price(self, value):
        if value < 0:
            raise serializers.ValidationError("Selling price cannot be negative.")
        return value

    def validate_cost_price(self, value):
        if value < 0:
            raise serializers.ValidationError("Cost price cannot be negative.")
        return value

    def validate_gst_rate(self, value):
        if value < 0 or value > 100:
            raise serializers.ValidationError("GST rate must be between 0 and 100.")
        return value


class ProductSerializer(serializers.ModelSerializer):
    department_name = serializers.CharField(source="department.name", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)

    class Meta:
        model = Product
        fields = [
            "id",
            "name",
            "department",
            "department_name",
            "category",
            "category_name",
            "hsn_code",
            "tax_inclusive",
            "is_apparel_slab",
            "variants",
        ]
