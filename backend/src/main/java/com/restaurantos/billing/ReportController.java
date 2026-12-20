package com.restaurantos.billing;

import com.restaurantos.audit.AuditLog;
import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.Perm;
import org.springframework.data.domain.PageRequest;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/reports")
public class ReportController {
    private final ReportService reports;
    private final AuditLog.Repo auditLogs;

    public ReportController(ReportService reports, AuditLog.Repo auditLogs) {
        this.reports = reports;
        this.auditLogs = auditLogs;
    }

    @GetMapping("/day")
    public ReportService.DayClose day(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) { return reports.dayClose(Ctx.get(), date); }

    @GetMapping("/overview")
    public ReportService.Overview overview(@RequestParam(defaultValue = "false") boolean allOutlets) { return reports.overview(Ctx.get(), allOutlets); }

    @GetMapping("/kitchen")
    public ReportService.KitchenSpeed kitchen(@RequestParam(defaultValue = "7") int days) { return reports.kitchen(Ctx.get(), days); }

    @GetMapping("/audit")
    public List<AuditLog> audit() {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.REPORTS_VIEW);
        return auditLogs.findByTenantIdOrderByCreatedAtDesc(ctx.tenantId(), PageRequest.of(0, 200));
    }
}
