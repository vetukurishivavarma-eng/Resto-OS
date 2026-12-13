package com.restaurantos.menu;

import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.Perm;
import com.restaurantos.common.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/menu")
public class MenuController {
    private final MenuService menu;
    private final Path uploadDir;

    public MenuController(MenuService menu, @Value("${app.upload-dir}") String uploadDir) throws IOException {
        this.menu = menu;
        this.uploadDir = Path.of(uploadDir).toAbsolutePath().normalize();
        Files.createDirectories(this.uploadDir);
    }

    public record CategoryReq(@NotBlank @Size(max = 80) String name, Integer sortOrder) {}

    public record AvailabilityReq(boolean available) {}

    @GetMapping
    public MenuService.MenuView get() { return menu.menu(Ctx.get().tenantId()); }

    @PostMapping("/categories") @PreAuthorize("hasAuthority('PERM_MENU_MANAGE')")
    public MenuCategory createCategory(@Valid @RequestBody CategoryReq r) { return menu.saveCategory(Ctx.get(), null, r.name(), r.sortOrder()); }

    @PutMapping("/categories/{id}") @PreAuthorize("hasAuthority('PERM_MENU_MANAGE')")
    public MenuCategory updateCategory(@PathVariable UUID id, @Valid @RequestBody CategoryReq r) { return menu.saveCategory(Ctx.get(), id, r.name(), r.sortOrder()); }

    @DeleteMapping("/categories/{id}") @PreAuthorize("hasAuthority('PERM_MENU_MANAGE')")
    public void deleteCategory(@PathVariable UUID id) { menu.archiveCategory(Ctx.get(), id); }

    @PostMapping("/items") @PreAuthorize("hasAuthority('PERM_MENU_MANAGE')")
    public Map<String, UUID> createItem(@Valid @RequestBody MenuService.ItemReq r) { return Map.of("id", menu.saveItem(Ctx.get(), null, r).id); }

    @PutMapping("/items/{id}") @PreAuthorize("hasAuthority('PERM_MENU_MANAGE')")
    public Map<String, UUID> updateItem(@PathVariable UUID id, @Valid @RequestBody MenuService.ItemReq r) { return Map.of("id", menu.saveItem(Ctx.get(), id, r).id); }

    /** Kitchen staff may mark a dish "sold out" too. */
    @PatchMapping("/items/{id}/availability") @PreAuthorize("hasAnyAuthority('PERM_MENU_MANAGE','PERM_KITCHEN_OPERATE')")
    public void availability(@PathVariable UUID id, @RequestBody AvailabilityReq r) { menu.setAvailable(Ctx.get(), id, r.available()); }

    @DeleteMapping("/items/{id}") @PreAuthorize("hasAuthority('PERM_MENU_MANAGE')")
    public void deleteItem(@PathVariable UUID id) { menu.archiveItem(Ctx.get(), id); }

    @PostMapping("/items/{id}/image") @PreAuthorize("hasAuthority('PERM_MENU_MANAGE')")
    public Map<String, String> image(@PathVariable UUID id, @RequestParam("file") MultipartFile file) throws IOException {
        Ctx ctx = Ctx.get();
        byte[] bytes = file.getBytes();
        String ext = sniffImage(bytes);
        if (ext == null) throw ApiException.bad("Upload a JPG, PNG or WebP image");
        // Name comes from us, never from the client: no path traversal, no executable extensions.
        String name = ctx.tenantId() + "/" + UUID.randomUUID() + "." + ext;
        Path target = uploadDir.resolve(name).normalize();
        if (!target.startsWith(uploadDir)) throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID", "Bad path");
        Files.createDirectories(target.getParent());
        Files.write(target, bytes);
        menu.setImage(ctx, id, name);
        return Map.of("imageUrl", "/uploads/" + name);
    }

    /** Trust the bytes, not the declared content type. */
    static String sniffImage(byte[] b) {
        if (b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) return "jpg";
        if (b.length > 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "png";
        if (b.length > 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "webp";
        return null;
    }
}
