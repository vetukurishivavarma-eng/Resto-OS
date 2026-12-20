package com.restaurantos.bookings;

import com.restaurantos.auth.Ctx;
import com.restaurantos.common.ApiException;
import com.restaurantos.realtime.Live;
import com.restaurantos.setup.DiningTable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import static com.restaurantos.auth.Perm.ORDER_TAKE;

/** Bookings and the walk-in waitlist for the current outlet. */
@RestController
@RequestMapping("/api/reservations")
public class ReservationController {
    private final Reservation.Repo repo;
    private final DiningTable.Repo tables;
    private final Live.Publisher live;
    private final ZoneId zone;

    public ReservationController(Reservation.Repo repo, DiningTable.Repo tables, Live.Publisher live, @Value("${app.timezone}") String zone) {
        this.repo = repo; this.tables = tables; this.live = live; this.zone = ZoneId.of(zone);
    }

    public record Req(@NotNull Reservation.Kind kind, @NotBlank @Size(max = 120) String name,
                      @Pattern(regexp = "^$|^[+0-9 ]{10,16}$", message = "Enter a valid phone number") String phone,
                      @Min(1) @Max(50) int partySize, Instant at, UUID tableId, @Size(max = 300) String notes) {}
    public record StatusReq(@NotNull Reservation.Status status, UUID tableId) {}

    @GetMapping
    @Transactional(readOnly = true)
    public List<Reservation> day(@RequestParam(required = false) LocalDate date) {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        LocalDate d = date == null ? LocalDate.now(zone) : date;
        return repo.forDay(ctx.outlet(), d.atStartOfDay(zone).toInstant(), d.plusDays(1).atStartOfDay(zone).toInstant());
    }

    @PostMapping
    @Transactional
    public Reservation create(@Valid @RequestBody Req r) {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        if (r.kind() == Reservation.Kind.BOOKING && r.at() == null) throw ApiException.bad("Choose a date and time for the booking");
        var x = new Reservation();
        x.tenantId = ctx.tenantId();
        x.outletId = ctx.outlet();
        x.kind = r.kind();
        apply(ctx, x, r);
        repo.save(x);
        live.send(ctx.outlet(), "bookings", null);
        return x;
    }

    @PutMapping("/{id}")
    @Transactional
    public Reservation update(@PathVariable UUID id, @Valid @RequestBody Req r) {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        var x = repo.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Booking"));
        apply(ctx, x, r);
        live.send(ctx.outlet(), "bookings", null);
        return x;
    }

    @PostMapping("/{id}/status")
    @Transactional
    public Reservation status(@PathVariable UUID id, @Valid @RequestBody StatusReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        var x = repo.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Booking"));
        if (r.tableId() != null) x.tableId = table(ctx, r.tableId());
        x.status = r.status();
        live.send(ctx.outlet(), "bookings", null);
        return x;
    }

    private void apply(Ctx ctx, Reservation x, Req r) {
        x.name = r.name().trim();
        x.phone = r.phone() == null || r.phone().isBlank() ? null : r.phone().trim();
        x.partySize = r.partySize();
        x.at = r.kind() == Reservation.Kind.BOOKING ? r.at() : null;
        x.tableId = r.tableId() == null ? null : table(ctx, r.tableId());
        x.notes = r.notes() == null || r.notes().isBlank() ? null : r.notes().trim();
    }

    private UUID table(Ctx ctx, UUID id) {
        return tables.findByIdAndOutletId(id, ctx.outlet()).map(t -> t.id).orElseThrow(() -> ApiException.bad("Unknown table"));
    }
}
