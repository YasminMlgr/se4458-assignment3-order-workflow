// All money is kept as integer cents to avoid floating point errors.
export const DISCOUNT_THRESHOLD_CENTS = 500_00;
export const DISCOUNT_RATE = 0.1;
export const EXPRESS_FEE_CENTS = 15_00;

export function calculate(items, deliveryType) {
  const lines = items.map((i) => ({
    productId: i.productId,
    quantity: i.quantity,
    unitPriceCents: i.unitPriceCents,
    lineTotalCents: i.unitPriceCents * i.quantity,
  }));
  const subtotalCents = lines.reduce((sum, l) => sum + l.lineTotalCents, 0);
  // Discount applies only when the item subtotal is strictly above $500.
  const discountCents =
    subtotalCents > DISCOUNT_THRESHOLD_CENTS ? Math.round(subtotalCents * DISCOUNT_RATE) : 0;
  const deliveryFeeCents = deliveryType === 'EXPRESS' ? EXPRESS_FEE_CENTS : 0;
  return {
    items: lines,
    subtotalCents,
    discountCents,
    deliveryFeeCents,
    totalCents: subtotalCents - discountCents + deliveryFeeCents,
  };
}
