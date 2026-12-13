package com.restaurantos.billing;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.List;

/**
 * Pure bill maths, no I/O. Rules (all configurable data, nothing assumed about a restaurant):
 *  - Inclusive-tax lines are converted back to their taxable value first.
 *  - Discount is taken off the pre-tax subtotal and spread across lines by value.
 *  - Service charge is a % of the discounted subtotal and is taxed at the same rate as the
 *    food it was charged on (each line's tax base grows by the service-charge %).
 *  - Split lines report tax as CGST + SGST halves; other lines as "other tax".
 *  - Optional round-off of the grand total to the nearest rupee.
 */
public final class BillCalculator {
    private static final MathContext MC = MathContext.DECIMAL64;
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    public record Line(BigDecimal unitPrice, int quantity, BigDecimal taxRatePct, boolean inclusive, boolean split) {}

    public record Totals(BigDecimal subtotal, BigDecimal discount, BigDecimal serviceCharge, BigDecimal cgst, BigDecimal sgst,
                         BigDecimal otherTax, BigDecimal taxTotal, BigDecimal roundOff, BigDecimal total) {}

    private BillCalculator() {}

    /** @param discountType "PERCENT", "FLAT" or null */
    public static Totals compute(List<Line> lines, String discountType, BigDecimal discountValue, BigDecimal serviceChargePct, boolean roundOff) {
        BigDecimal[] base = new BigDecimal[lines.size()];
        BigDecimal subtotal = BigDecimal.ZERO;
        for (int i = 0; i < lines.size(); i++) {
            Line l = lines.get(i);
            BigDecimal gross = l.unitPrice().multiply(BigDecimal.valueOf(l.quantity()));
            base[i] = l.inclusive() ? gross.divide(BigDecimal.ONE.add(l.taxRatePct().divide(HUNDRED, MC)), MC) : gross;
            subtotal = subtotal.add(base[i]);
        }
        subtotal = money(subtotal);

        BigDecimal discount = BigDecimal.ZERO;
        BigDecimal dv = discountValue == null ? BigDecimal.ZERO : discountValue;
        if ("PERCENT".equals(discountType)) discount = subtotal.multiply(dv.min(HUNDRED)).divide(HUNDRED, MC);
        else if ("FLAT".equals(discountType)) discount = dv.min(subtotal);
        discount = money(discount.max(BigDecimal.ZERO));

        BigDecimal afterDiscount = subtotal.subtract(discount);
        BigDecimal sc = serviceChargePct == null ? BigDecimal.ZERO : serviceChargePct;
        BigDecimal serviceCharge = money(afterDiscount.multiply(sc).divide(HUNDRED, MC));

        BigDecimal factor = subtotal.signum() == 0 ? BigDecimal.ZERO : afterDiscount.divide(subtotal, MC); // discount spread
        BigDecimal scFactor = BigDecimal.ONE.add(sc.divide(HUNDRED, MC));
        BigDecimal splitTax = BigDecimal.ZERO, otherTax = BigDecimal.ZERO;
        for (int i = 0; i < lines.size(); i++) {
            Line l = lines.get(i);
            BigDecimal tax = base[i].multiply(factor).multiply(scFactor).multiply(l.taxRatePct()).divide(HUNDRED, MC);
            if (l.split()) splitTax = splitTax.add(tax); else otherTax = otherTax.add(tax);
        }
        splitTax = money(splitTax);
        otherTax = money(otherTax);
        BigDecimal cgst = splitTax.divide(BigDecimal.valueOf(2), 2, RoundingMode.HALF_UP);
        BigDecimal sgst = splitTax.subtract(cgst);
        BigDecimal taxTotal = splitTax.add(otherTax);

        BigDecimal raw = afterDiscount.add(serviceCharge).add(taxTotal);
        BigDecimal total = roundOff ? raw.setScale(0, RoundingMode.HALF_UP).setScale(2) : raw;
        return new Totals(subtotal, discount, serviceCharge, cgst, sgst, otherTax, taxTotal, total.subtract(raw), total);
    }

    static BigDecimal money(BigDecimal v) { return v.setScale(2, RoundingMode.HALF_UP); }
}
