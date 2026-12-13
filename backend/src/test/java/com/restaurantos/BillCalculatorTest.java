package com.restaurantos;

import com.restaurantos.billing.BillCalculator;
import com.restaurantos.billing.BillCalculator.Line;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class BillCalculatorTest {
    static BigDecimal d(String s) { return new BigDecimal(s); }

    @Test
    void exclusiveGstSplitIntoHalves() {
        // 2 x 250 biryani + 1 x 60 lassi at 5% exclusive
        var t = BillCalculator.compute(List.of(new Line(d("250"), 2, d("5"), false, true), new Line(d("60"), 1, d("5"), false, true)),
                null, null, BigDecimal.ZERO, false);
        assertEquals(d("560.00"), t.subtotal());
        assertEquals(d("28.00"), t.taxTotal());
        assertEquals(d("14.00"), t.cgst());
        assertEquals(d("14.00"), t.sgst());
        assertEquals(d("588.00"), t.total());
    }

    @Test
    void percentDiscountServiceChargeAndRoundOff() {
        // 999 subtotal, 10% off -> 899.10, 5% service charge -> 44.96 (44.955), tax 5% on (899.10 * 1.05) = 47.20
        var t = BillCalculator.compute(List.of(new Line(d("333"), 3, d("5"), false, true)), "PERCENT", d("10"), d("5"), true);
        assertEquals(d("999.00"), t.subtotal());
        assertEquals(d("99.90"), t.discount());
        assertEquals(d("44.96"), t.serviceCharge());
        assertEquals(d("47.20"), t.taxTotal());
        assertEquals(d("991.00"), t.total());                 // 899.10 + 44.96 + 47.20 = 991.26 -> 991
        assertEquals(d("-0.26"), t.roundOff());
    }

    @Test
    void inclusivePriceExtractsTax() {
        // 105 inclusive of 5% => taxable 100, tax 5, total stays 105
        var t = BillCalculator.compute(List.of(new Line(d("105"), 1, d("5"), true, true)), null, null, null, false);
        assertEquals(d("100.00"), t.subtotal());
        assertEquals(d("5.00"), t.taxTotal());
        assertEquals(d("105.00"), t.total());
    }

    @Test
    void flatDiscountCappedAndMixedRates() {
        var t = BillCalculator.compute(List.of(new Line(d("100"), 1, d("5"), false, true), new Line(d("100"), 1, d("18"), false, false)),
                "FLAT", d("500"), null, false);
        assertEquals(d("200.00"), t.discount());               // never more than the bill
        assertEquals(d("0.00"), t.total());
        var u = BillCalculator.compute(List.of(new Line(d("100"), 1, d("5"), false, true), new Line(d("100"), 1, d("18"), false, false)),
                "FLAT", d("20"), null, false);
        // discount spread 10 + 10 -> tax 4.50 (split) + 16.20 (other)
        assertEquals(d("2.25"), u.cgst());
        assertEquals(d("16.20"), u.otherTax());
        assertEquals(d("200.70"), u.total());
    }
}
