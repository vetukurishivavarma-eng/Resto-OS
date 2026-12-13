package com.restaurantos.billing;

import com.restaurantos.auth.Ctx;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/orders/{id}")
public class BillingController {
    private final BillingService billing;

    public BillingController(BillingService billing) { this.billing = billing; }

    @PostMapping("/bill")
    public BillingService.ReceiptView bill(@PathVariable UUID id) { return billing.bill(Ctx.get(), id); }

    @PostMapping("/settle")
    public BillingService.ReceiptView settle(@PathVariable UUID id, @Valid @RequestBody BillingService.SettleReq r) { return billing.settle(Ctx.get(), id, r); }

    @PostMapping("/refund")
    public BillingService.ReceiptView refund(@PathVariable UUID id, @Valid @RequestBody BillingService.RefundReq r) { return billing.refund(Ctx.get(), id, r); }

    @GetMapping("/receipt")
    public BillingService.ReceiptView receipt(@PathVariable UUID id) { return billing.receipt(Ctx.get(), id); }

    @PostMapping("/receipt/printed")
    public void printed(@PathVariable UUID id) { billing.printed(Ctx.get(), id); }
}
