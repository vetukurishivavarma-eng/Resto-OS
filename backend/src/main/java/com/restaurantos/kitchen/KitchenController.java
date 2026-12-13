package com.restaurantos.kitchen;

import com.restaurantos.auth.Ctx;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/kitchen")
public class KitchenController {
    private final KitchenService kitchen;

    public KitchenController(KitchenService kitchen) { this.kitchen = kitchen; }

    @GetMapping("/tickets")
    public List<KitchenService.TicketView> board(@RequestParam(required = false) Station station) { return kitchen.board(Ctx.get(), station); }

    @PostMapping("/tickets/{id}/{action}")
    public void act(@PathVariable UUID id, @PathVariable String action) {
        kitchen.act(Ctx.get(), id, KitchenService.Action.valueOf(action.toUpperCase()));
    }
}
