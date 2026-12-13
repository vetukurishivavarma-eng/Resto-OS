package com.restaurantos.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.UUID;

@Component
public class JwtFilter extends OncePerRequestFilter {
    private final JwtService jwt;
    private final AccessResolver access;

    public JwtFilter(JwtService jwt, AccessResolver access) {
        this.jwt = jwt;
        this.access = access;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String h = req.getHeader("Authorization");
        if (h != null && h.startsWith("Bearer ")) {
            UUID userId = jwt.verify(h.substring(7));
            if (userId != null) {
                Ctx ctx;
                try {
                    ctx = access.resolve(userId, req.getHeader("X-Outlet-Id"));
                } catch (AccessResolver.OutletDenied e) {
                    res.setStatus(403);
                    res.setContentType("application/json");
                    res.getWriter().write("{\"code\":\"OUTLET_FORBIDDEN\",\"message\":\"You don't have access to this outlet\"}");
                    return;
                }
                if (ctx != null) {
                    var authorities = new ArrayList<SimpleGrantedAuthority>();
                    authorities.add(new SimpleGrantedAuthority("ROLE_" + ctx.role().name()));
                    ctx.perms().forEach(p -> authorities.add(new SimpleGrantedAuthority("PERM_" + p.name())));
                    SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(ctx, null, authorities));
                }
            }
        }
        chain.doFilter(req, res);
    }
}
