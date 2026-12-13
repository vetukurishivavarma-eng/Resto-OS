package com.restaurantos.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;
    private final LoginRateLimiter limiter;

    public AuthController(AuthService auth, LoginRateLimiter limiter) {
        this.auth = auth;
        this.limiter = limiter;
    }

    public record LoginReq(@NotBlank String username, @NotBlank String password) {}
    public record SignupReq(@NotBlank @Size(max = 160) String restaurantName, @NotBlank @Size(max = 120) String ownerName,
                            @NotBlank @Size(min = 3, max = 120) String username, @NotBlank @Size(min = 8, max = 100) String password) {}
    public record RefreshReq(@NotBlank String refreshToken) {}

    @PostMapping("/login")
    public AuthService.Tokens login(@Valid @RequestBody LoginReq r, HttpServletRequest req) { return auth.login(r.username(), r.password(), req.getRemoteAddr()); }

    @PostMapping("/signup")
    public AuthService.Tokens signup(@Valid @RequestBody SignupReq r, HttpServletRequest req) {
        limiter.check(req.getRemoteAddr(), "signup");
        return auth.signup(r.restaurantName(), r.ownerName(), r.username(), r.password());
    }

    @PostMapping("/refresh")
    public AuthService.Tokens refresh(@Valid @RequestBody RefreshReq r) { return auth.refresh(r.refreshToken()); }

    @PostMapping("/logout")
    public void logout(@RequestBody(required = false) RefreshReq r) { auth.logout(r == null ? null : r.refreshToken()); }

    @GetMapping("/me")
    public AuthService.Me me() { return auth.me(Ctx.get().userId()); }
}
