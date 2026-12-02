"""
Concurrency-safe inventory mutation services using SELECT ... FOR UPDATE.
"""
from __future__ import annotations

from decimal import Decimal
from typing import Iterable, Tuple

from django.db import transaction

from catalog.models import ProductVariant
from .models import StockLedger


class InsufficientStockError(ValueError):
    """Raised when a sale attempts to deduct more stock than available."""


@transaction.atomic
def adjust_stock(
    variant_id: int,
    delta_qty: Decimal,
    reason: str,
    reference_id: str,
    allow_negative: bool = False,
) -> StockLedger:
    """Lock variant row and apply a single stock adjustment with ledger entry."""
    variant = ProductVariant.objects.select_for_update().get(pk=variant_id)
    new_balance = variant.stock_qty + Decimal(delta_qty)
    if not allow_negative and new_balance < Decimal("0.000"):
        raise InsufficientStockError(
            f"Insufficient stock for {variant.sku} ({variant.product.name}): "
            f"available {variant.stock_qty}, requested {-delta_qty}."
        )
    variant.stock_qty = new_balance
    variant.save(update_fields=["stock_qty"])
    return StockLedger.objects.create(
        variant=variant,
        change_qty=delta_qty,
        balance_after=new_balance,
        reason=reason,
        reference_id=reference_id,
    )


def apply_bulk_stock_movements(
    movements: Iterable[Tuple[int, Decimal]],
    reason: str,
    reference_id: str,
    allow_negative: bool = False,
) -> dict[int, ProductVariant]:
    """
    Lock all affected ProductVariant rows in deterministic primary-key order
    using select_for_update() inside an active atomic transaction to avoid
    cross-counter deadlocks and stock race conditions.
    """
    aggregated: dict[int, Decimal] = {}
    for variant_id, delta in movements:
        aggregated[variant_id] = aggregated.get(variant_id, Decimal("0.000")) + Decimal(delta)

    if not aggregated:
        return {}

    ordered_ids = sorted(aggregated.keys())
    locked_variants = {
        v.id: v
        for v in ProductVariant.objects.select_related("product")
        .select_for_update()
        .filter(id__in=ordered_ids)
        .order_by("id")
    }

    if len(locked_variants) != len(ordered_ids):
        missing = set(ordered_ids) - set(locked_variants.keys())
        raise ValueError(f"Unknown product variant ID(s): {sorted(missing)}")

    ledger_rows = []
    for vid in ordered_ids:
        variant = locked_variants[vid]
        delta = aggregated[vid]
        new_balance = variant.stock_qty + delta
        if not allow_negative and new_balance < Decimal("0.000"):
            raise InsufficientStockError(
                f"Insufficient stock for {variant.sku} ({variant.product.name}): "
                f"available {variant.stock_qty}, requested {-delta}."
            )
        variant.stock_qty = new_balance
        variant.save(update_fields=["stock_qty"])
        ledger_rows.append(
            StockLedger(
                variant=variant,
                change_qty=delta,
                balance_after=new_balance,
                reason=reason,
                reference_id=reference_id,
            )
        )

    StockLedger.objects.bulk_create(ledger_rows)
    return locked_variants
